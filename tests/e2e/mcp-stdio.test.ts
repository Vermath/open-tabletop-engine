import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import test from "node:test";

const token = "otm_" + randomBytes(32).toString("base64url");

function launch(endpoint: string) {
  return spawn(process.execPath, ["scripts/mcp-stdio.mjs"], {
    env: { ...process.env, OTTE_MCP_URL: endpoint, OTTE_MCP_TOKEN: token },
    stdio: ["pipe", "pipe", "pipe"],
  });
}

test("the stdio adapter rejects insecure destinations without printing credentials", async () => {
  const child = launch("http://example.org/api/v1/mcp");
  const errors: string[] = [];
  child.stderr.on("data", chunk => errors.push(String(chunk)));
  const [code] = await once(child, "close");
  assert.equal(code, 1);
  assert.match(errors.join(""), /OTTE_MCP_URL/);
  assert.ok(!errors.join("").includes(token));
});

test("the stdio adapter preserves request IDs, negotiates the version and keeps stdout protocol-only", { timeout: 15_000 }, async () => {
  const received: string[] = [];
  let redirects = 0;
  const server = createServer(async (request, response) => {
    if (request.url === "/unexpected") { redirects++; response.writeHead(403).end(); return; }
    let body = "";
    for await (const part of request) body += String(part);
    const { id, method } = JSON.parse(body);
    if (request.url !== "/api/v1/mcp" || request.headers.authorization !== "Bearer " + token ||
      (method !== "initialize" && request.headers["mcp-protocol-version"] !== "2025-11-25")) {
      response.writeHead(401).end();
      return;
    }
    received.push(method);
    if (method === "notifications/initialized") { response.writeHead(202).end(); return; }
    if (method === "tools/call") { response.writeHead(403).end("private diagnostic"); return; }
    if (method === "tools/list") { response.writeHead(307, { location: "/unexpected" }).end(); return; }
    const result = method === "initialize" ? { protocolVersion: "2025-11-25" } : {};
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const child = launch("http://127.0.0.1:" + address.port + "/api/v1/mcp");
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const send = (method: string, id?: number | string) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, id }) + "\n");
  const read = async () => JSON.parse((await lines.next()).value as string);
  try {
    send("initialize", 1);
    assert.equal((await read()).result.protocolVersion, "2025-11-25");
    send("notifications/initialized");
    send("ping", "round-trip");
    assert.deepEqual(await read(), { jsonrpc: "2.0", id: "round-trip", result: {} });
    child.stdin.write("{\n");
    assert.equal((await read()).error.code, -32700);
    send("tools/call", 2);
    const denied = await read();
    assert.equal(denied.id, 2);
    assert.match(denied.error.message, /HTTP 403/);
    assert.ok(!JSON.stringify(denied).includes("private diagnostic"));
    send("tools/list", 3);
    assert.equal((await read()).error.code, -32000);
    assert.equal(redirects, 0);
    assert.deepEqual(received, ["initialize", "notifications/initialized", "ping", "tools/call", "tools/list"]);
    const exit = once(child, "close");
    child.stdin.end();
    assert.equal((await exit)[0], 0);
  } finally {
    if (child.exitCode === null) child.kill();
    server.closeAllConnections();
    server.close();
  }
});
