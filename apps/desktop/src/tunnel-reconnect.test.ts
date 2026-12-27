import { createServer, type IncomingMessage, type Server } from "node:http";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import { relayAddressStore, relayClientProof } from "./relay-address.js";
import { RelayTunnelSession, relayHeartbeatMs, relayReconnectDelaysMs, relaySilenceMs } from "./tunnel-client.js";

/** A small relay that issues addresses, drops connections and forgets tables on demand. */
async function startRelay() {
  const tables = new Map<string, string>();
  const connections: Array<{ slug: string; socket: WebSocket }> = [];
  const retired: string[] = [];
  let refusal: { status: number; body: string } | undefined;
  let clientIds = true;
  const server: Server = createServer((request, response) => {
    if (request.method === "POST" && request.url === "/v1/tables") {
      const slug = "tbl_" + String(tables.size + 1).padStart(36, "a");
      tables.set(slug, "ott_host_" + slug);
      response.end(JSON.stringify({ slug, hostToken: tables.get(slug), publicUrl: origin + "/t/" + slug, expiresAt: "2030-01-01T00:00:00.000Z" }));
      return;
    }
    if (request.method === "DELETE") {
      const slug = request.url!.split("/").at(-1)!;
      retired.push(slug);
      tables.delete(slug);
      response.end("{}");
      return;
    }
    response.statusCode = 404;
    response.end();
  });
  const sockets = new WebSocketServer({ noServer: true });
  sockets.on("headers", (headers) => { if (clientIds) headers.push("x-otte-relay-client-id: 1"); });
  server.on("upgrade", (request: IncomingMessage, socket, head) => {
    const slug = request.url!.split("/").at(-1)!;
    const answer = refusal ?? (tables.get(slug) && request.headers.authorization === "Bearer " + tables.get(slug)
      ? undefined : { status: 404, body: JSON.stringify({ error: "unknown_table" }) });
    if (answer) {
      socket.end(`HTTP/1.1 ${answer.status} Refused\r\nContent-Length: ${answer.body.length}\r\nConnection: close\r\n\r\n${answer.body}`);
      return;
    }
    sockets.handleUpgrade(request, socket, head, (client) => connections.push({ slug, socket: client }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  return {
    origin, tables, connections, retired,
    refuse(next?: { status: number; body: string }) { refusal = next; },
    withoutClientIds() { clientIds = false; },
    async close() {
      for (const { socket } of connections) socket.terminate();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

let relay: Awaited<ReturnType<typeof startRelay>>;
let root: string;
const sessions: RelayTunnelSession[] = [];

function session(options: Partial<ConstructorParameters<typeof RelayTunnelSession>[0]> = {}) {
  const created = new RelayTunnelSession({
    relayBaseUrl: relay.origin, localWebBaseUrl: "http://127.0.0.1:9",
    addressStore: relayAddressStore(root, relay.origin), ...options,
  });
  sessions.push(created);
  return created;
}
const state = (current: RelayTunnelSession, expected: string) =>
  vi.waitFor(() => expect(current.status().state).toBe(expected), { timeout: 5_000 });

beforeEach(async () => {
  relay = await startRelay();
  root = await mkdtemp(join(tmpdir(), "otte-address-"));
});
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(sessions.splice(0).map((current) => current.stop()));
  await relay.close();
  await rm(root, { recursive: true, force: true });
});

describe("a lasting table address", () => {
  it("reconnects to the same link after the relay drops the host", async () => {
    const current = session();
    const { publicUrl } = await current.start();
    expect(publicUrl).toMatch(/\/t\/tbl_[\w-]+$/);
    relay.connections[0]!.socket.terminate();
    await state(current, "reconnecting");
    // Players keep the address they already have while the host is away.
    expect(current.status().publicUrl).toBe(publicUrl);
    await state(current, "connected");
    expect(current.status()).toMatchObject({ publicUrl });
    expect(current.status().addressChanged).toBeUndefined();
    expect(relay.tables.size).toBe(1);
    expect(relay.connections).toHaveLength(2);
  });

  it("shares the same link after the desktop app restarts", async () => {
    const first = session();
    const { publicUrl } = await first.start();
    await first.stop();
    expect((await session().start()).publicUrl).toBe(publicUrl);
    const path = join(root, "desktop-relay-address.json");
    if (process.platform !== "win32") expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(JSON.stringify(first.status())).not.toContain("ott_host_");
  });

  it("keeps the address through a proxy error and replaces it only when the relay forgot the table", async () => {
    const current = session();
    const { publicUrl } = await current.start();
    relay.refuse({ status: 404, body: "<h1>Deploying</h1>" });
    relay.connections[0]!.socket.terminate();
    await vi.waitFor(() => expect(current.status().lastError).toContain("404"), { timeout: 5_000 });
    expect(current.status()).toMatchObject({ state: "reconnecting", publicUrl });
    relay.refuse();
    await state(current, "connected");
    expect(current.status()).toMatchObject({ publicUrl });

    relay.tables.clear();
    // The next slug must differ, as it would on a real relay.
    relay.tables.set("tbl_" + "b".repeat(36), "other");
    relay.connections.at(-1)!.socket.terminate();
    await vi.waitFor(() => expect(current.status()).toMatchObject({ state: "connected", addressChanged: true }), { timeout: 5_000 });
    expect(current.status().publicUrl).not.toBe(publicUrl);
    // A background reconnect reports the connection first, then saves the new address.
    await vi.waitFor(async () => {
      const saved = JSON.parse(await readFile(join(root, "desktop-relay-address.json"), "utf8")) as { table: { publicUrl: string } };
      expect(saved.table.publicUrl).toBe(current.status().publicUrl);
    }, { timeout: 5_000 });
  }, 15_000);

  it("stops trying as soon as the host stops sharing", async () => {
    const current = session();
    await current.start();
    relay.connections[0]!.socket.terminate();
    await state(current, "reconnecting");
    await current.stop();
    await new Promise((resolve) => setTimeout(resolve, relayReconnectDelaysMs[0] + 200));
    expect(current.status().state).toBe("stopped");
    expect(relay.connections).toHaveLength(1);
  });

  it("retires the link when asked, then issues a different one", async () => {
    const current = session();
    const { tableSlug } = await current.start();
    await current.retireAddress();
    expect(relay.retired).toEqual([tableSlug]);
    expect(current.status()).toEqual({ state: "stopped", relayBaseUrl: relay.origin });
    // The profile no longer remembers it, so a later launch cannot publish it again.
    relay.tables.set("tbl_" + "c".repeat(36), "other");
    expect((await session().start()).tableSlug).not.toBe(tableSlug);
  });

  it("starts with a new address when the saved file is damaged or belongs to another relay", async () => {
    const path = join(root, "desktop-relay-address.json");
    for (const text of ["{", JSON.stringify({ relayBaseUrl: "https://other.test", table: { slug: "tbl_" + "d".repeat(36), hostToken: "secret", publicUrl: "https://other.test" } })]) {
      await writeFile(path, text);
      expect(await relayAddressStore(root, relay.origin).load()).toBeUndefined();
    }
    expect((await session().start()).state).toBe("connected");
  });

  it("terminates a silent connection so a sleeping laptop does not look connected", async () => {
    const current = session();
    await current.start();
    const internals = current as unknown as { relayHeardAt: number };
    current.checkConnection();
    expect(current.status().state).toBe("connected");
    internals.relayHeardAt = Date.now() - relaySilenceMs;
    current.checkConnection();
    await state(current, "reconnecting");
    await state(current, "connected");
    expect(relaySilenceMs).toBeGreaterThan(relayHeartbeatMs * 2);
  });
});

describe("player identity on the loopback hop", () => {
  const secret = "s".repeat(64);
  const clientId = "abcdefghijklmnopqrstuv";

  async function headersSeenByApi(incoming: Record<string, string>) {
    let seen: IncomingMessage["headers"] | undefined;
    const api = createServer((request, response) => { seen = request.headers; response.end("ok"); });
    await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
    try {
      const localWebBaseUrl = "http://127.0.0.1:" + (api.address() as AddressInfo).port;
      await session({ localWebBaseUrl, clientProof: relayClientProof(secret) }).start();
      const { socket } = relay.connections.at(-1)!;
      socket.send(JSON.stringify({ type: "http.request", requestId: "one", method: "GET", path: "/api/v1/health", headers: incoming }));
      socket.send(JSON.stringify({ type: "http.end", requestId: "one" }));
      await vi.waitFor(() => expect(seen).toBeDefined());
      return seen!;
    } finally {
      api.closeAllConnections();
      await new Promise((resolve) => api.close(resolve));
    }
  }
  it("gives the API an identity it can verify", async () => {
    const headers = await headersSeenByApi({ "x-otte-relay-client": clientId, "x-otte-relay-client-proof": "0".repeat(64) });
    // The API checks this same value in auth-security.test.ts.
    expect(headers).toMatchObject({ "x-otte-relay-client": clientId, "x-otte-relay-client-proof": "e1f6b0b10998d0d10d525326148178baab5827c4034ae848207e5642b75a668c" });
  });

  it("drops the header from a relay that would pass on a player's own value", async () => {
    relay.withoutClientIds();
    const headers = await headersSeenByApi({ "x-otte-relay-client": clientId, "x-otte-relay-client-proof": relayClientProof(secret)(clientId) });
    expect(headers["x-otte-relay-client"]).toBeUndefined();
    expect(headers["x-otte-relay-client-proof"]).toBeUndefined();
  });
});
