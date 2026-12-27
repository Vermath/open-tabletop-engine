import { once } from "node:events";
import { createServer, request, type Server, type IncomingHttpHeaders } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket, { WebSocketServer } from "ws";
import { openCloudflareOrigin } from "./cloudflare-origin.js";
import { verifiedRelayMount, type RelayMount } from "./relay-mount.js";

const host = "my-test-host.trycloudflare.com";
const origin = "https://" + host;
const slug = "tbl_123456789abcdef123456789";
const prefix = "/t/" + slug;
let local: Server;
let gate: Awaited<ReturnType<typeof openCloudflareOrigin>>;
let mount: RelayMount;
let seen: Array<{ headers: IncomingHttpHeaders; path?: string; body: string }>;

function send(path: string, headers: Record<string, string> = {}, body?: string) {
  return new Promise<{ code: number; headers: IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const req = request(gate.url, {
      path, method: body ? "POST" : "GET", headers: { host, "x-forwarded-proto": "https", ...headers }
    }, res => {
      let text = "";
      res.on("data", chunk => { text += chunk; });
      res.on("end", () => resolve({ code: res.statusCode!, headers: res.headers, body: text }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

beforeEach(async () => {
  seen = [];
  local = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += String(chunk);
    seen.push({ path: req.url, headers: req.headers, body });
    if (req.url === "/api/login") {
      res.writeHead(200, {
        "access-control-allow-origin": req.headers.origin!,
        "set-cookie": "__Host-otte_session=ots_test; Secure; Path=/; SameSite=Strict",
        "content-type": "application/json"
      });
      res.end('{"loggedIn":true}');
    } else {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'self'" });
      res.end('<link rel="manifest" href="/tabletop.webmanifest"><script src="/assets/game.js"></script>');
    }
  });
  local.listen(0, "127.0.0.1");
  await once(local, "listening");
  const addr = local.address();
  if (!addr || typeof addr === "string") throw new Error();
  mount = verifiedRelayMount({ relayBaseUrl: origin, localWebBaseUrl: "http://127.0.0.1:" + addr.port }, { slug, publicUrl: origin + prefix });
  gate = await openCloudflareOrigin();
});
afterEach(() => {
  gate.close();
  local.closeAllConnections();
  local.close();
});

describe("Cloudflare's local table gate", () => {
  it("stays closed until ready, then accepts only the exact host, origin and table path", async () => {
    expect((await send(prefix)).code).toBe(404);
    gate.publish(mount);
    expect((await send(prefix, { host: "other.example" })).code).toBe(404);
    expect((await send(prefix, { origin: "https://different.example" })).code).toBe(404);
    expect((await send(prefix, { "x-forwarded-proto": "http" })).code).toBe(404);
    expect((await send("/")).code).toBe(404);
    expect((await send(prefix + "1")).code).toBe(404);
    expect(seen).toEqual([]);
    const page = await send(prefix + "/join?invite=oti_1");
    expect(page.code).toBe(200);
    expect(page.body).toBe('<script src="' + prefix + '/assets/game.js"></script>');
    expect(page.headers["content-security-policy"]).toBe("default-src 'self'");
    expect(seen[0]?.path).toBe("/join?invite=oti_1");
    expect((await send(prefix)).code).toBe(200);
  });

  it("scopes login and cookie requests and drops edge identities", async () => {
    gate.publish(mount);
    const page = await send(prefix + "/api/login", {
      origin, cookie: mount.cookiePrefix + "__Host-otte_session=ots_one; otte_session=ots_other",
      "cf-connecting-ip": "192.0.2.1", "x-otte-relay-client": "unsigned", "x-otte-relay-client-proof": "unsigned"
    }, "login");
    expect(page.code).toBe(200);
    expect(page.headers["access-control-allow-origin"]).toBe(origin);
    expect(page.headers["set-cookie"]?.[0]).toContain(mount.cookiePrefix + "__Host-otte_session=ots_test");
    expect(page.headers["set-cookie"]?.[0]).toContain("Path=" + prefix);
    expect(page.headers["set-cookie"]?.[0]).toContain("HttpOnly");
    expect(page.headers["cache-control"]).toBe("private, no-store");
    expect(seen[0]).toMatchObject({ path: "/api/login", body: "login", headers: { origin: mount.localOrigin, cookie: "__Host-otte_session=ots_one" } });
    expect(seen[0]?.headers).not.toHaveProperty("cf-connecting-ip");
    expect(seen[0]?.headers).not.toHaveProperty("x-otte-relay-client");
    expect(seen[0]?.headers).not.toHaveProperty("x-otte-relay-client-proof");
  });

  it("preserves realtime upgrades and closes established sockets on Stop", async () => {
    gate.publish(mount);
    const server = new WebSocketServer({ server: local });
    server.on("connection", (ws, req) => {
      ws.on("error", () => {});
      ws.on("message", data => ws.send(JSON.stringify([req.url, req.headers.origin, req.headers.cookie, data.toString()])));
    });
    const path = "/api/v1/realtime?campaignId=sample";
    const socket = new WebSocket(gate.url.replace("http:", "ws:") + prefix + path, ["otte.v1"], {
      headers: { host, origin, cookie: mount.cookiePrefix + "otte_session=ots_test" }
    });
    await once(socket, "open");
    socket.send("roll");
    const [reply] = await once(socket, "message");
    expect(JSON.parse(String(reply))).toEqual([path, mount.localOrigin, "otte_session=ots_test", "roll"]);
    const close = once(socket, "close");
    gate.close();
    await close;
    server.close();
  });
});
