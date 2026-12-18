import { isDisabledUser } from "./user-profile.js";
import { isLocalhostUrl, passwordResetTtlMs, sessionTtlDays } from "./auth-links.js";
import { envText, envNumber } from "./runtime-settings.js";
import type { StateStore } from "./store.js";
import { workerIdentityRuntimePosture } from "./worker-identity.js";
import { emailWebhookTimeoutMs } from "./email-outbox.js";
import { type OidcProviderConfig, oidcTokenAuthMethod } from "./oidc-provider.js";
import { findGroupForScimGroupRoleMapping } from "./scim-group-match.js";

interface RuntimeUrlConfig {
  configured: boolean;
  valid: boolean;
  insecureInProduction: boolean;
}

function runtimeUrlConfig(name: string): RuntimeUrlConfig {
  const value = envText(name);
  if (!value) return { configured: false, valid: true, insecureInProduction: false };
  try {
    const url = new URL(value);
    const valid = url.protocol === "http:" || url.protocol === "https:";
    const insecureInProduction = process.env.NODE_ENV === "production" && url.protocol === "http:" && !isLocalhostUrl(url);
    return { configured: true, valid, insecureInProduction };
  } catch {
    return { configured: true, valid: false, insecureInProduction: false };
  }
}

function invalidNumericSetting(name: string): boolean {
  return envText(name) !== undefined && envNumber(name) === undefined;
}

function authRuntimeUrlPosture() {
  const urls = {
    OTTE_PASSWORD_RESET_URL: runtimeUrlConfig("OTTE_PASSWORD_RESET_URL"),
    OTTE_WEB_ORIGIN: runtimeUrlConfig("OTTE_WEB_ORIGIN"),
    OTTE_EMAIL_WEBHOOK_URL: runtimeUrlConfig("OTTE_EMAIL_WEBHOOK_URL"),
  };
  const { OTTE_PASSWORD_RESET_URL: passwordReset, OTTE_WEB_ORIGIN: webOrigin, OTTE_EMAIL_WEBHOOK_URL: webhook } = urls;
  const entries = Object.entries(urls);
  const tokenConfigured = Boolean(envText("OTTE_EMAIL_WEBHOOK_TOKEN"));
  const production = process.env.NODE_ENV === "production";
  return {
    invalidUrlConfig: entries.filter(([, url]) => url.configured && !url.valid).map(([name]) => name),
    insecureUrlConfig: entries.filter(([, url]) => url.insecureInProduction).map(([name]) => name),
    invalidNumericConfig: ["OTTE_EMAIL_WEBHOOK_TIMEOUT_MS", "OTTE_PASSWORD_RESET_TTL_MINUTES"].filter(invalidNumericSetting),
    passwordReset: {
      ...passwordReset,
      webOriginConfigured: webOrigin.configured,
      webOriginValid: webOrigin.valid,
      webOriginInsecureInProduction: webOrigin.insecureInProduction,
      linkMissingInProduction: production && !passwordReset.configured && !webOrigin.configured,
      ttlMinutes: Math.floor(passwordResetTtlMs() / 60_000),
    },
    emailWebhook: {
      ...webhook,
      tokenConfigured,
      tokenMissingInProduction: production && webhook.configured && webhook.valid && !tokenConfigured,
      timeoutMs: emailWebhookTimeoutMs(),
    },
  };
}

function authSessionRuntimePosture() {
  return {
    ttlDays: sessionTtlDays(),
    invalidNumericConfig: ["OTTE_SESSION_TTL_DAYS"].filter(invalidNumericSetting),
  };
}

export function oidcRuntimePosture(): {
  configured: boolean;
  issuerConfigured: boolean;
  clientIdConfigured: boolean;
  clientSecretConfigured: boolean;
  redirectUriConfigured: boolean;
  allowedReturnOriginsConfigured: boolean;
  allowInsecureIssuer: boolean;
  tokenAuth: OidcProviderConfig["tokenAuth"];
  invalidConfig: string[];
  insecureConfig: string[];
  missingInProduction: boolean;
} {
  const issuer = envText("OTTE_OIDC_ISSUER")?.replace(/\/+$/, "");
  const clientId = envText("OTTE_OIDC_CLIENT_ID");
  const clientSecret = envText("OTTE_OIDC_CLIENT_SECRET");
  const redirectUri = runtimeUrlConfig("OTTE_OIDC_REDIRECT_URI");
  const tokenAuthValue = envText("OTTE_OIDC_TOKEN_AUTH");
  const tokenAuth = oidcTokenAuthMethod(tokenAuthValue, clientSecret);
  const allowInsecureIssuer = process.env.OTTE_OIDC_ALLOW_INSECURE === "true";
  const invalidConfig: string[] = [];
  const insecureConfig: string[] = [];
  let issuerAllowed = true;

  if (issuer) {
    try {
      const issuerUrl = new URL(issuer);
      const supportedProtocol = issuerUrl.protocol === "http:" || issuerUrl.protocol === "https:";
      issuerAllowed = supportedProtocol && (issuerUrl.protocol === "https:" || isLocalhostUrl(issuerUrl) || allowInsecureIssuer);
      if (!issuerAllowed) invalidConfig.push("OTTE_OIDC_ISSUER");
      if (process.env.NODE_ENV === "production" && issuerUrl.protocol === "http:" && !isLocalhostUrl(issuerUrl))
        insecureConfig.push("OTTE_OIDC_ISSUER");
    } catch {
      issuerAllowed = false;
      invalidConfig.push("OTTE_OIDC_ISSUER");
    }
  }
  if (issuer && !clientId) invalidConfig.push("OTTE_OIDC_CLIENT_ID");
  if (clientId && !issuer) invalidConfig.push("OTTE_OIDC_ISSUER");
  if (redirectUri.configured && !redirectUri.valid) invalidConfig.push("OTTE_OIDC_REDIRECT_URI");
  if (redirectUri.insecureInProduction) insecureConfig.push("OTTE_OIDC_REDIRECT_URI");
  if (tokenAuthValue && tokenAuthValue !== "client_secret_basic" && tokenAuthValue !== "client_secret_post" && tokenAuthValue !== "none")
    invalidConfig.push("OTTE_OIDC_TOKEN_AUTH");
  if ((tokenAuthValue === "client_secret_basic" || tokenAuthValue === "client_secret_post") && !clientSecret)
    invalidConfig.push("OTTE_OIDC_CLIENT_SECRET");

  const configured = Boolean(issuer && clientId && issuerAllowed);
  return {
    configured,
    issuerConfigured: Boolean(issuer),
    clientIdConfigured: Boolean(clientId),
    clientSecretConfigured: Boolean(clientSecret),
    redirectUriConfigured: redirectUri.configured,
    allowedReturnOriginsConfigured: Boolean(envText("OTTE_OIDC_ALLOWED_RETURN_ORIGINS")),
    allowInsecureIssuer,
    tokenAuth,
    invalidConfig: [...new Set(invalidConfig)],
    insecureConfig: [...new Set(insecureConfig)],
    missingInProduction: process.env.NODE_ENV === "production" && !configured,
  };
}

export function scimRuntimePosture(store?: StateStore): {
  configured: boolean;
  bearerTokenConfigured: boolean;
  serviceProviderConfigPath: string;
  usersPath: string;
  groupsPath: string;
  userCount: number;
  groupCount: number;
  mappingCount: number;
  matchedMappingCount: number;
} {
  const mappings = store?.state.scimGroupRoleMappings ?? [];
  const configured = Boolean(envText("OTTE_SCIM_BEARER_TOKEN"));
  return {
    configured,
    bearerTokenConfigured: configured,
    serviceProviderConfigPath: "/api/v1/scim/v2/ServiceProviderConfig",
    usersPath: "/api/v1/scim/v2/Users",
    groupsPath: "/api/v1/scim/v2/Groups",
    userCount: store?.state.users.filter((user) => Boolean(user.scim)).length ?? 0,
    groupCount: store?.state.scimGroups.length ?? 0,
    mappingCount: mappings.length,
    matchedMappingCount: store ? mappings.filter((mapping) => Boolean(findGroupForScimGroupRoleMapping(store, mapping))).length : 0,
  };
}

export function serverAdminUserIds(): Set<string> {
  return new Set(
    (process.env.OTTE_ADMIN_USER_IDS ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
}

export function serverAdminRuntimePosture(store?: StateStore): { configured: boolean; count: number; missingInProduction: boolean } {
  const ids = serverAdminUserIds();
  for (const user of store?.state.users ?? []) {
    if (user.serverAdmin && !isDisabledUser(user)) ids.add(user.id);
  }
  const count = ids.size;
  return { configured: count > 0, count, missingInProduction: process.env.NODE_ENV === "production" && count === 0 };
}

export function legacyUserHeaderEnabled(): boolean {
  if (process.env.NODE_ENV === "test") return true;
  if (process.env.NODE_ENV === "production") return false;
  return process.env.OTTE_ALLOW_LEGACY_USER_HEADER === "true";
}

export function publicAuthRuntimeConfig(store?: StateStore): {
  nodeEnv: string;
  legacyUserHeader: {
    enabled: boolean;
    compatibilityFlagSet: boolean;
    productionHardFence: boolean;
    mode: "test" | "production_disabled" | "non_production_compatibility" | "disabled";
  };
  authUrls: ReturnType<typeof authRuntimeUrlPosture>;
  sessions: ReturnType<typeof authSessionRuntimePosture>;
  oidc: ReturnType<typeof oidcRuntimePosture>;
  scim: ReturnType<typeof scimRuntimePosture>;
  serverAdmins: ReturnType<typeof serverAdminRuntimePosture>;
  workerPrincipals: ReturnType<typeof workerIdentityRuntimePosture>;
} {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  const compatibilityFlagSet = process.env.OTTE_ALLOW_LEGACY_USER_HEADER === "true";
  const productionHardFence = nodeEnv === "production";
  const enabled = legacyUserHeaderEnabled();
  const mode = nodeEnv === "test" ? "test" : productionHardFence ? "production_disabled" : enabled ? "non_production_compatibility" : "disabled";
  return {
    nodeEnv,
    legacyUserHeader: { enabled, compatibilityFlagSet, productionHardFence, mode },
    authUrls: authRuntimeUrlPosture(),
    sessions: authSessionRuntimePosture(),
    oidc: oidcRuntimePosture(),
    scim: scimRuntimePosture(store),
    serverAdmins: serverAdminRuntimePosture(store),
    workerPrincipals: workerIdentityRuntimePosture(),
  };
}
