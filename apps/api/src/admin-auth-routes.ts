import type { AdminRouteDependencies } from "./admin-route-types.js";
import { badRequest } from "./route-errors.js";
import { nowIso } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import type { StateStore } from "./store.js";
import { normalizeSessionRiskStaleDays } from "./admin-identity-operations.js";
import type { BoundedPasswordVerifier, LoginAttemptThrottle } from "./auth-security.js";
import { oidcProviderConfig, discoverOidc } from "./oidc-provider.js";
import { oidcRuntimePosture, scimRuntimePosture, publicAuthRuntimeConfig } from "./auth-runtime-config.js";
import { adminAuthOperationsSummary } from "./admin-auth-operations.js";

interface AdminAuthRoutes extends Pick<AdminRouteDependencies, "store" | "requireServerAdmin" | "appendReadAudit"> {
  passwordVerifier: Pick<BoundedPasswordVerifier, "status">;
  loginAttemptThrottle: Pick<LoginAttemptThrottle, "status">;
}

interface AdminSessionRiskQuery {
  staleDays?: string | number;
}

export function registerAdminAuthRoutes(app: FastifyInstance, dependencies: AdminAuthRoutes) {
  const { store, requireServerAdmin, appendReadAudit, passwordVerifier, loginAttemptThrottle } = dependencies;

  app.get("/api/v1/admin/auth/config", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const config = publicAuthRuntimeConfig(store);
    appendReadAudit(adminUserId, {
      action: "admin.authConfig.inspect",
      targetType: "auth_config",
      after: { legacyUserHeader: config.legacyUserHeader },
    });
    return config;
  });

  app.get<{ Querystring: AdminSessionRiskQuery }>("/api/v1/admin/auth/operations", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const staleDays = normalizeSessionRiskStaleDays(request.query.staleDays);
    if (!staleDays) return badRequest(reply, "staleDays must be an integer from 1 to 365");
    const operations = adminAuthOperationsSummary(store, staleDays, {
      passwordWork: passwordVerifier.status(),
      loginThrottle: loginAttemptThrottle.status(),
    });
    appendReadAudit(adminUserId, {
      action: "admin.authOperations.inspect",
      targetType: "auth_config",
      after: {
        staleDays,
        actionRequired: operations.actionRequired,
        actionReasons: operations.actionReasons,
        riskSessionCount: operations.sessions.totals.riskSessionCount,
        pendingEmailCount: operations.emailOutbox.statusCounts.pending ?? 0,
        passwordWorkSaturationCount: operations.authenticationCapacity.passwordWork.saturationCount,
        throttledLoginAttemptCount: operations.authenticationCapacity.loginThrottle.limitedAttempts,
      },
    });
    return operations;
  });

  app.post<{ Body: { provider?: string } }>("/api/v1/admin/auth/test-connection", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const provider = request.body?.provider;
    if (provider !== "oidc" && provider !== "scim") return badRequest(reply, "provider must be oidc or scim");
    const result = provider === "oidc" ? await testOidcAdminConnection(request.headers) : testScimAdminConnection(store);
    appendReadAudit(adminUserId, {
      action: "admin.authConnection.test",
      targetType: "auth_config",
      after: {
        provider: result.provider,
        ok: result.ok,
        status: result.status,
        checks: result.checks.map((check) => ({ name: check.name, ok: check.ok })),
      },
    });
    store.save();
    return result;
  });
}

async function testOidcAdminConnection(headers: Record<string, string | string[] | undefined>) {
  const testedAt = nowIso();
  const posture = oidcRuntimePosture();
  const checks = [
    { name: "issuer_configured", ok: posture.issuerConfigured, detail: posture.issuerConfigured ? "set" : "missing" },
    { name: "client_id_configured", ok: posture.clientIdConfigured, detail: posture.clientIdConfigured ? "set" : "missing" },
    {
      name: "config_valid",
      ok: posture.invalidConfig.length === 0,
      detail: posture.invalidConfig.length === 0 ? "valid" : posture.invalidConfig.join(", "),
    },
    {
      name: "config_secure",
      ok: posture.insecureConfig.length === 0,
      detail: posture.insecureConfig.length === 0 ? "secure" : posture.insecureConfig.join(", "),
    },
  ];
  if (!posture.configured || posture.invalidConfig.length > 0 || posture.insecureConfig.length > 0) {
    return {
      provider: "oidc" as const,
      testedAt,
      ok: false,
      status: "blocked" as const,
      checks: [...checks, { name: "discovery_document", ok: false, detail: "configuration must be valid before discovery test" }],
    };
  }
  try {
    const config = oidcProviderConfig(headers);
    if (!config) {
      return {
        provider: "oidc" as const,
        testedAt,
        ok: false,
        status: "blocked" as const,
        checks: [...checks, { name: "discovery_document", ok: false, detail: "oidc provider is not configured" }],
      };
    }
    const discovery = await discoverOidc(config);
    return {
      provider: "oidc" as const,
      testedAt,
      ok: true,
      status: "passed" as const,
      checks: [
        ...checks,
        { name: "discovery_document", ok: true, detail: "reachable" },
        {
          name: "authorization_endpoint",
          ok: Boolean(discovery.authorization_endpoint),
          detail: discovery.authorization_endpoint ? "present" : "missing",
        },
        { name: "token_endpoint", ok: Boolean(discovery.token_endpoint), detail: discovery.token_endpoint ? "present" : "missing" },
        { name: "userinfo_endpoint", ok: Boolean(discovery.userinfo_endpoint), detail: discovery.userinfo_endpoint ? "present" : "missing" },
      ],
    };
  } catch {
    return {
      provider: "oidc" as const,
      testedAt,
      ok: false,
      status: "failed" as const,
      checks: [...checks, { name: "discovery_document", ok: false, detail: "provider discovery failed" }],
    };
  }
}

function testScimAdminConnection(store: StateStore) {
  const testedAt = nowIso();
  const posture = scimRuntimePosture(store);
  const checks = [
    { name: "bearer_token_configured", ok: posture.bearerTokenConfigured, detail: posture.bearerTokenConfigured ? "set" : "missing" },
    { name: "service_provider_config", ok: posture.configured, detail: posture.configured ? "available" : "requires bearer token" },
    { name: "users_endpoint", ok: posture.configured, detail: posture.usersPath },
    { name: "groups_endpoint", ok: posture.configured, detail: posture.groupsPath },
    {
      name: "group_role_mapping_readiness",
      ok: posture.matchedMappingCount === posture.mappingCount,
      detail: `${posture.matchedMappingCount}/${posture.mappingCount} mappings matched`,
    },
  ];
  return {
    provider: "scim" as const,
    testedAt,
    ok: posture.configured && posture.matchedMappingCount === posture.mappingCount,
    status: posture.configured ? ("passed" as const) : ("blocked" as const),
    checks,
  };
}
