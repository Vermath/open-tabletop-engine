import { createHash, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routes } from "@open-tabletop/api-contracts";
import { buildApp } from "./app.js";
import { mcpOAuthConfig } from "./mcp-oauth.js";
import { createUserSession } from "./request-access.js";
import { MemoryStateStore } from "./store.js";

const origin = "https://table.example.org";
const callback = "http://127.0.0.1:9555/return";
const client = { client_id: "desktop", client_name: "Table helper", redirect_uris: [callback] };
function configure() {
  vi.stubEnv("OTTE_PUBLIC_URL", origin);
  vi.stubEnv("OTTE_WEB_ORIGIN", origin);
  vi.stubEnv("OTTE_MCP_OAUTH_CLIENTS", JSON.stringify([client]));
}

async function setup() {
  configure();
  const store = new MemoryStateStore();
  const app = await buildApp({ store });
  const { token, session } = createUserSession(store, "usr_demo_player");
  const verifier = randomBytes(32).toString("base64url");
  const parameters = {
    client_id: client.client_id, redirect_uri: callback, state: "original=&state",
    scope: "table", response_type: "code", resource: origin + routes.mcp,
    code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  };
  const authorize = (decision: string, extra = {}, changed = {}) => app.inject({
    method: "POST", url: routes.mcpAuthorize, headers: { authorization: "Bearer " + token },
    payload: { parameters: { ...parameters, ...changed }, decision, ...extra },
  });
  const preview = await authorize("preview");
  expect(preview.statusCode, preview.body).toBe(200);
  const consent = { expectedSessionId: session.id, expectedOrganizationId: preview.json().organizationId, lifetimeHours: 1 };
  const mint = async () => {
    const approval = await authorize("approve", consent);
    expect(approval.statusCode, approval.body).toBe(200);
    const redirect = new URL(approval.json().redirect);
    expect(redirect.searchParams.get("state")).toBe(parameters.state);
    expect(redirect.searchParams.get("iss")).toBe(origin);
    expect(redirect.origin + redirect.pathname).toBe(callback);
    return redirect.searchParams.get("code")!;
  };
  const exchange = (code: string, extra = {}) => app.inject({
    method: "POST", url: routes.mcpToken, headers: { "content-type": "application/x-www-form-urlencoded" },
    payload: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code,
      code_verifier: verifier, redirect_uri: callback, resource: parameters.resource, ...extra }).toString(),
  });
  return { app, store, mint, authorize, consent, exchange, session, token };
}

afterEach(() => vi.unstubAllEnvs());

describe("MCP OAuth", () => {
  it("only enables discovery for configured origins and public client callbacks", () => {
    configure();
    expect(mcpOAuthConfig()?.resource).toBe(origin + routes.mcp);
    vi.stubEnv("OTTE_PUBLIC_URL", "");
    expect(mcpOAuthConfig()?.resource).toBe(origin + routes.mcp);
    vi.stubEnv("OTTE_WEB_ORIGIN", "");
    expect(() => mcpOAuthConfig()).toThrow(/requires an HTTPS or loopback/);
    configure();
    for (const uri of ["http://client.example.org", "https://user@client.example.org/", "javascript:alert(1)", callback + "#fragment"]) {
      vi.stubEnv("OTTE_MCP_OAUTH_CLIENTS", JSON.stringify([{ ...client, redirect_uris: [uri] }]));
      expect(() => mcpOAuthConfig()).toThrow(/Invalid OTTE_MCP_OAUTH_CLIENTS/);
    }
    vi.stubEnv("OTTE_MCP_OAUTH_CLIENTS", "");
    expect(mcpOAuthConfig()).toBeUndefined();
  });

  it("challenges unauthenticated clients with trusted metadata and only registers configured callbacks", async () => {
    const { app } = await setup();
    const challenge = await app.inject({ method: "POST", url: routes.mcp, headers: { host: "other.invalid" },
      payload: { jsonrpc: "2.0", id: 1, method: "initialize" } });
    expect(challenge.statusCode).toBe(401);
    expect(challenge.headers["www-authenticate"]).toContain(origin + routes.mcpResourceMetadata);
    expect((await app.inject({ url: routes.mcpResourceMetadata })).json()).toMatchObject({ resource: origin + routes.mcp, authorization_servers: [origin] });
    expect((await app.inject({ url: routes.mcpAuthorizationMetadata })).json()).toMatchObject({ issuer: origin, code_challenge_methods_supported: ["S256"] });
    const untrusted = await app.inject({ method: "POST", url: routes.mcp, headers: { host: "other.invalid", origin: "http://other.invalid" },
      payload: { jsonrpc: "2.0", id: 1, method: "initialize" } });
    expect(untrusted.statusCode).toBe(403);
    const register = (uri: string) => app.inject({ method: "POST", url: routes.mcpRegister,
      payload: { redirect_uris: [uri], client_name: "Spoofed", token_endpoint_auth_method: "none" } });
    expect((await register("https://wrong.invalid")).statusCode).toBe(400);
    expect((await register(callback)).json()).toMatchObject(client);
    await app.close();
  });

  it("binds consent to the session and workspace, rejects altered clients and honors denial", async () => {
    const { app, session, mint, authorize, consent, exchange } = await setup();
    for (const changed of [{ client_id: "other" }, { redirect_uri: callback + "/other" }, { resource: "https://other.invalid/" },
      { code_challenge_method: "plain" }, { code_challenge: "" }, { scope: "admin" }]) {
      expect((await authorize("approve", consent, changed)).statusCode).toBe(400);
    }
    expect((await authorize("approve", { ...consent, expectedSessionId: "other" })).statusCode).toBe(409);
    expect((await authorize("approve", { ...consent, expectedOrganizationId: "other" })).statusCode).toBe(409);
    const denied = new URL((await authorize("deny", consent)).json().redirect);
    expect(denied.searchParams.get("error")).toBe("access_denied");
    expect(denied.searchParams.has("code")).toBe(false);
    expect(session.mcpAuthorizations).toBeUndefined();
    const expired = await mint();
    session.mcpAuthorizations![0]!.expiresAt = new Date(0).toISOString();
    expect((await exchange(expired)).statusCode).toBe(400);
    expect(session.mcpGrants).toBeUndefined();
    await app.close();
  });

  it("exchanges a single PKCE code once, never stores either secret and honors revocation", async () => {
    const { app, store, mint, exchange, token, session } = await setup();
    const code = await mint();
    expect(code).toHaveLength(43);
    expect(JSON.stringify(store.state)).not.toContain(code);
    for (const extra of [{ client_id: "other" }, { code_verifier: "z".repeat(43) }, { redirect_uri: callback + "/other" },
      { resource: "https://other.invalid/" }, { grant_type: "refresh_token" }]) {
      expect((await exchange(code, extra)).statusCode).toBe(400);
    }
    const replies = await Promise.all([exchange(code), exchange(code)]);
    expect(replies.map(response => response.statusCode).sort()).toEqual([200, 400]);
    const issued = replies.find(response => response.statusCode === 200)!;
    const access = issued.json().access_token;
    expect(issued.headers["cache-control"]).toBe("no-store");
    expect(issued.json()).toMatchObject({ token_type: "Bearer", scope: "table" });
    expect(issued.json().expires_in).toBeLessThanOrEqual(3600);
    expect(JSON.stringify(store.state)).not.toContain(access);
    const list = () => app.inject({ method: "POST", url: routes.mcp, headers: { authorization: "Bearer " + access },
      payload: { jsonrpc: "2.0", id: 3, method: "tools/list" } });
    expect((await list()).statusCode).toBe(200);
    expect(session.mcpGrants).toHaveLength(1);
    const revoke = await app.inject({ method: "DELETE", url: routes.mcpGrant(session.mcpGrants![0]!.id), headers: { authorization: "Bearer " + token } });
    expect(revoke.statusCode).toBe(200);
    expect((await list()).statusCode).toBe(401);
    await app.close();
  });
});
