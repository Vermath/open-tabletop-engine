import { isLocalhostUrl } from "./auth-links.js";
import { assertOidcEndpointUrl, oidcJsonRequest, type OidcHttpSecurityOptions } from "./oidc-http-security.js";
import { requestBaseUrl } from "./request-origin.js";

export interface OidcProviderConfig {
  issuer: string;
  clientId: string;
  clientSecret?: string;
  redirectUri: string;
  scope: string;
  displayName: string;
  tokenAuth: "client_secret_basic" | "client_secret_post" | "none";
}

export interface OidcDiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
}

export function oidcProviderConfig(headers: Record<string, string | string[] | undefined>): OidcProviderConfig | undefined {
  const issuer = process.env.OTTE_OIDC_ISSUER?.replace(/\/+$/, "");
  const clientId = process.env.OTTE_OIDC_CLIENT_ID;
  if (!issuer || !clientId) return undefined;
  if (!isAllowedIssuerUrl(issuer)) throw new Error("OTTE_OIDC_ISSUER must use HTTPS unless it is localhost or OTTE_OIDC_ALLOW_INSECURE=true");
  return {
    issuer,
    clientId,
    clientSecret: process.env.OTTE_OIDC_CLIENT_SECRET,
    redirectUri: process.env.OTTE_OIDC_REDIRECT_URI ?? `${requestBaseUrl(headers)}/api/v1/auth/oidc/callback`,
    scope: process.env.OTTE_OIDC_SCOPE ?? "openid email profile",
    displayName: process.env.OTTE_OIDC_DISPLAY_NAME ?? "Single Sign-On",
    tokenAuth: oidcTokenAuthMethod(process.env.OTTE_OIDC_TOKEN_AUTH, process.env.OTTE_OIDC_CLIENT_SECRET),
  };
}

export function oidcTokenAuthMethod(value: string | undefined, clientSecret: string | undefined): OidcProviderConfig["tokenAuth"] {
  if (value === "client_secret_post" || value === "none") return value;
  if (value === "client_secret_basic") return value;
  return clientSecret ? "client_secret_basic" : "none";
}

function isAllowedIssuerUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash) return false;
    if (url.protocol === "https:") return true;
    if (url.protocol !== "http:") return false;
    return process.env.OTTE_OIDC_ALLOW_INSECURE === "true" || isLocalhostUrl(url);
  } catch {
    return false;
  }
}

export function oidcHttpSecurityOptions(config: OidcProviderConfig): OidcHttpSecurityOptions {
  const issuerUrl = new URL(config.issuer);
  const endpointOrigins = (process.env.OTTE_OIDC_ALLOWED_ENDPOINT_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const timeoutMs = Number(process.env.OTTE_OIDC_HTTP_TIMEOUT_MS);
  const maxResponseBytes = Number(process.env.OTTE_OIDC_MAX_RESPONSE_BYTES);
  return {
    issuer: config.issuer,
    allowedEndpointOrigins: endpointOrigins,
    allowInsecure: process.env.OTTE_OIDC_ALLOW_INSECURE === "true" || isLocalhostUrl(issuerUrl),
    allowPrivateNetwork: process.env.OTTE_OIDC_ALLOW_PRIVATE_NETWORK === "true",
    ...(Number.isSafeInteger(timeoutMs) ? { timeoutMs } : {}),
    ...(Number.isSafeInteger(maxResponseBytes) ? { maxResponseBytes } : {}),
  };
}

export async function discoverOidc(config: OidcProviderConfig): Promise<OidcDiscoveryDocument> {
  const discoveryUrl = `${config.issuer}/.well-known/openid-configuration`;
  const security = oidcHttpSecurityOptions(config);
  const document = await oidcJsonRequest<Partial<OidcDiscoveryDocument>>(discoveryUrl, {}, security);
  if (document.issuer !== config.issuer) throw new Error("OIDC discovery issuer mismatch");
  if (typeof document.authorization_endpoint !== "string" || typeof document.token_endpoint !== "string")
    throw new Error("OIDC discovery document is missing required endpoints");
  if (typeof document.userinfo_endpoint !== "string") throw new Error("OIDC discovery document is missing userinfo_endpoint");
  await Promise.all([
    assertOidcEndpointUrl(document.authorization_endpoint, security),
    assertOidcEndpointUrl(document.token_endpoint, security),
    assertOidcEndpointUrl(document.userinfo_endpoint, security),
  ]);
  return {
    issuer: document.issuer,
    authorization_endpoint: document.authorization_endpoint,
    token_endpoint: document.token_endpoint,
    userinfo_endpoint: document.userinfo_endpoint,
  };
}
