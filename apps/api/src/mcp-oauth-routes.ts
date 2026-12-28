import { createHash, randomBytes } from "node:crypto";
import { routes, type McpConsentPreview, type McpConsentRequest } from "@open-tabletop/api-contracts";
import { nowIso } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply } from "fastify";
import { hashSessionToken } from "./app-values.js";
import { issueMcpGrant } from "./mcp-grant-routes.js";
import { acceptsMcpRedirect, type McpOAuthConfig } from "./mcp-oauth.js";
import { canManageOrganization } from "./organizations.js";
import { activeOrganizationIdForUser, isActiveUserId, isServerAdminUser, requireSessionUser } from "./request-access.js";
import { conflict, notFound } from "./route-errors.js";
import type { StateStore } from "./store.js";

const disabled = (reply: FastifyReply) => notFound(reply, "MCP OAuth is not configured.");
const invalid = (reply: FastifyReply, error = "invalid_request") => reply.code(400).send({ error });

export function registerMcpOAuthRoutes(app: FastifyInstance, store: StateStore, config?: McpOAuthConfig) {
  app.get("/.well-known/oauth-protected-resource/api/v1/mcp", async (_request, reply) => {
    if (!config) return disabled(reply);
    return {
      resource: config.resource, resource_name: "Open Tabletop Engine",
      authorization_servers: [config.issuer], scopes_supported: ["table"], bearer_methods_supported: ["header"],
    };
  });

  app.get("/.well-known/oauth-authorization-server", async (_request, reply) => {
    if (!config) return disabled(reply);
    const { issuer, web } = config;
    return {
      issuer, authorization_endpoint: web + "/?mcp-authorize=1",
      token_endpoint: issuer + routes.mcpToken, registration_endpoint: issuer + routes.mcpRegister,
      scopes_supported: ["table"], response_types_supported: ["code"], grant_types_supported: ["authorization_code"],
      token_endpoint_auth_methods_supported: ["none"], code_challenge_methods_supported: ["S256"],
      authorization_response_iss_parameter_supported: true,
    };
  });

  // Public clients can discover their configured ID via RFC 7591. The operator
  // owns the name and allowed callbacks. Registration creates no authority.
  app.post<{ Body: Record<string, unknown> }>("/api/v1/auth/mcp/register", { bodyLimit: 16_384 }, async (request, reply) => {
    if (!config) return disabled(reply);
    const { redirect_uris, token_endpoint_auth_method } = request.body ?? {};
    if (!Array.isArray(redirect_uris) || !redirect_uris.length || !redirect_uris.every(uri => typeof uri === "string")) {
      return invalid(reply, "invalid_redirect_uri");
    }
    if (token_endpoint_auth_method !== undefined && token_endpoint_auth_method !== "none") return invalid(reply, "invalid_client_metadata");
    const client = config.clients.find(entry => redirect_uris.every(uri => acceptsMcpRedirect(entry, uri)));
    if (!client) return invalid(reply, "invalid_redirect_uri");
    return reply.header("cache-control", "no-store").code(201).send({
      ...client, redirect_uris, token_endpoint_auth_method: "none",
      grant_types: ["authorization_code"], response_types: ["code"], scope: "table",
    });
  });

  app.post<{ Body: McpConsentRequest }>("/api/v1/auth/mcp/authorize", { bodyLimit: 16_384 }, async (request, reply) => {
    reply.header("cache-control", "no-store");
    const identity = requireSessionUser(store, reply, request.headers);
    if (!("session" in identity)) return identity;
    if (!config) return disabled(reply);
    const { session, user } = identity;
    const { parameters, decision, administration, expectedSessionId, expectedOrganizationId, lifetimeHours = 24 } = request.body;
    const { client_id, redirect_uri, code_challenge, state } = parameters;
    const client = config.clients.find(entry => entry.client_id === client_id);
    if (!client || !redirect_uri || !acceptsMcpRedirect(client, redirect_uri)) return invalid(reply);
    if (parameters.resource !== config.resource) return invalid(reply, "invalid_target");
    if (parameters.scope && parameters.scope !== "table") return invalid(reply, "invalid_scope");
    if (parameters.response_type !== "code" || parameters.code_challenge_method !== "S256" ||
        !code_challenge || !/^[a-zA-Z0-9_-]{43}$/.test(code_challenge) || (state && state.length > 2048)) return invalid(reply);
    const org = activeOrganizationIdForUser(store, user.id, session.activeOrganizationId);
    const access = isServerAdminUser(store, user.id) ? "server" : org && canManageOrganization(store, org, user.id) ? "workspace" : undefined;
    if (decision === "preview") {
      return {
        sessionId: session.id, userName: user.displayName, organizationId: org ?? "",
        organizationName: store.state.organizations.find(row => row.id === org)?.name,
        clientName: client.client_name, redirectUri: redirect_uri, administration: access, sessionExpiresAt: session.expiresAt,
      } satisfies McpConsentPreview;
    }
    if (session.id !== expectedSessionId || expectedOrganizationId !== (org ?? "") ||
        session.cookieUpgradeParentSessionId || session.deferredCookieSessionExpiresAt) {
      return conflict(reply, "Sign-in or workspace changed. Restart authorization.");
    }
    const redirect = new URL(redirect_uri);
    if (state !== undefined) redirect.searchParams.set("state", state);
    redirect.searchParams.set("iss", config.issuer);
    if (decision === "deny") {
      redirect.searchParams.set("error", "access_denied");
      return { redirect: redirect.href };
    }
    if (decision !== "approve" || (administration && administration !== access)) return invalid(reply);
    const now = Date.now();
    const pending = session.mcpAuthorizations?.filter(item => Date.parse(item.expiresAt) > now) ?? [];
    if (pending.length >= 10) return conflict(reply, "Too many pending authorization requests. Try again in a minute.");
    const code = randomBytes(32).toString("base64url");
    session.mcpAuthorizations = [...pending, {
      codeHash: hashSessionToken(code), clientId: client.client_id, redirectUri: redirect_uri,
      resource: config.resource, challenge: code_challenge, expiresAt: new Date(now + 60_000).toISOString(),
      grant: { name: client.client_name, administration, expectedSessionId, expectedOrganizationId, lifetimeHours },
    }];
    session.updatedAt = nowIso();
    store.save();
    redirect.searchParams.set("code", code);
    return { redirect: redirect.href };
  });

  // Limit form parsing to this endpoint. Never make other JSON routes accept
  // simple cross-origin form POSTs.
  app.register(async function mcpTokenExchange(app) {
    app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 16_384 },
      (_request, body, done) => done(null, new URLSearchParams(String(body))));
    app.post<{ Body: URLSearchParams }>("/api/v1/auth/mcp/token", { bodyLimit: 16_384 }, async (request, reply) => {
      reply.header("cache-control", "no-store").header("pragma", "no-cache");
      if (!config) return disabled(reply);
      const form = request.body;
      if (!(form instanceof URLSearchParams) || [...form.keys()].some(key => form.getAll(key).length !== 1)) return invalid(reply);
      if (form.get("grant_type") !== "authorization_code") return invalid(reply, "unsupported_grant_type");
      if (form.get("resource") !== config.resource) return invalid(reply, "invalid_target");
      const code = form.get("code");
      const verifier = form.get("code_verifier");
      if (!code || !verifier || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return invalid(reply, "invalid_grant");
      const hash = hashSessionToken(code);
      const now = Date.now();
      const session = store.state.sessions.find(row => Date.parse(row.expiresAt) > now && row.mcpAuthorizations?.some(item => item.codeHash === hash));
      const pending = session?.mcpAuthorizations?.find(item => item.codeHash === hash);
      if (!session || !pending || Date.parse(pending.expiresAt) <= now || !isActiveUserId(store, session.userId) ||
          pending.clientId !== form.get("client_id") || pending.redirectUri !== form.get("redirect_uri") ||
          pending.resource !== config.resource || !config.clients.some(client => client.client_id === pending.clientId && acceptsMcpRedirect(client, pending.redirectUri)) ||
          pending.challenge !== createHash("sha256").update(verifier).digest("base64url")) return invalid(reply, "invalid_grant");
      const org = activeOrganizationIdForUser(store, session.userId, session.activeOrganizationId);
      if ((org ?? "") !== pending.grant.expectedOrganizationId) return invalid(reply, "invalid_grant");
      session.mcpAuthorizations = session.mcpAuthorizations?.filter(item => item !== pending);
      const issued = issueMcpGrant(store, reply, session, pending.grant);
      if (!("grant" in issued)) return issued;
      return {
        access_token: issued.token, token_type: "Bearer", scope: "table",
        expires_in: Math.max(0, Math.floor((Date.parse(issued.grant.expiresAt) - now) / 1_000)),
      };
    });
  });
}
