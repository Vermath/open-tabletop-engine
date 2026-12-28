import { routes } from "@open-tabletop/api-contracts";
import { isRecord } from "./route-input.js";

interface PublicClient {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
}

export interface McpOAuthConfig {
  issuer: string;
  web: string;
  resource: string;
  clients: PublicClient[];
}

function trustedUrl(value: unknown, origin = false): value is string {
  if (typeof value !== "string" || !value || value.length > 2048 || /[\s#\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.origin === "null") return false;
    if (origin && url.origin !== value.replace(/\/$/, "")) return false;
    if (["code", "state", "error", "iss"].some(key => url.searchParams.has(key))) return false;
    return url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname));
  } catch { return false; }
}

// RFC 8252 §7.3 allows a native app to choose its listener port. Only an
// explicitly portless HTTP loopback IP callback opts in. Keep the rest of
// the URI byte-for-byte identical, including path and any query.
function matchesRedirect(registered: string, requested: string) {
  if (registered === requested) return true;
  const match = /^(http:\/\/(?:127\.0\.0\.1|\[::1\])):([1-9]\d{0,4})(\/.*)$/.exec(requested);
  return !!match && Number(match[2]) <= 65535 && registered === match[1]! + match[3]!;
}

export function acceptsMcpRedirect(client: PublicClient, uri: string) {
  return typeof uri === "string" && client.redirect_uris.some(registered => matchesRedirect(registered, uri));
}

// Only operator-supplied clients. No client-controlled metadata fetch,
// wildcard hosts, or trust decision based on Host or forwarding headers.
export function mcpOAuthConfig(): McpOAuthConfig | undefined {
  const configured = process.env.OTTE_MCP_OAUTH_CLIENTS?.trim();
  if (!configured) return;
  const api = process.env.OTTE_PUBLIC_URL?.trim() || process.env.OTTE_WEB_ORIGIN?.trim();
  const web = process.env.OTTE_WEB_ORIGIN?.trim() || api;
  if (!trustedUrl(api, true) || !trustedUrl(web, true)) {
    throw new Error("MCP OAuth requires an HTTPS or loopback OTTE_PUBLIC_URL or OTTE_WEB_ORIGIN.");
  }
  const clients: PublicClient[] = [];
  const invalid = new Error("Invalid OTTE_MCP_OAUTH_CLIENTS. Configure unique public client IDs, names and exact callback URLs.");
  let parsed: unknown;
  try { parsed = JSON.parse(configured); } catch { throw invalid; }
  if (!Array.isArray(parsed) || !parsed.length) throw invalid;
  for (const value of parsed) {
    if (!isRecord(value)) throw invalid;
    const { client_id, client_name, redirect_uris } = value;
    if (typeof client_id !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(client_id) ||
        typeof client_name !== "string" || !client_name.trim() || client_name.length > 80 ||
        !Array.isArray(redirect_uris) || !redirect_uris.length || !redirect_uris.every(uri => trustedUrl(uri)) ||
        clients.some(existing => existing.client_id === client_id || existing.redirect_uris.some(uri =>
          redirect_uris.some(other => matchesRedirect(uri, other) || matchesRedirect(other, uri))))) {
      throw invalid;
    }
    clients.push({ client_id, client_name: client_name.trim(), redirect_uris });
  }
  const issuer = new URL(api).origin;
  return { issuer, web: new URL(web).origin, resource: issuer + routes.mcp, clients };
}

export function bearerChallenge(config?: McpOAuthConfig) {
  if (!config) return 'Bearer realm="Open Tabletop Engine"';
  return 'Bearer resource_metadata="' + config.issuer + routes.mcpResourceMetadata + '", scope="table"';
}
