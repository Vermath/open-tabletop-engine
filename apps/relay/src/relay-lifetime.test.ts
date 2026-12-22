import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import relay, { TableTunnel, type RelayEnv } from "./index.js";
import { createRelayTable, hostTokenHash, relayClientId, relayLimits, tablePublicUrl, tableSlugFromHost } from "./relay-core.js";

class FakeSocket {
  readyState = 1;
  readonly sent: Array<{ type: string; headers?: Record<string, string> }> = [];
  readonly listeners = new Map<string, Array<(event: never) => void>>();
  closed: { code?: number; reason?: string } | undefined;
  accept() {}
  addEventListener(name: string, listener: (event: never) => void) { this.listeners.set(name, [...this.listeners.get(name) ?? [], listener]); }
  send(data: string) { this.sent.push(JSON.parse(data) as { type: string }); }
  close(code?: number, reason?: string) { this.readyState = 3; this.closed = { code, reason }; }
  emit(name: string, event: unknown) { for (const listener of this.listeners.get(name) ?? []) listener(event as never); }
}

const start = Date.parse("2026-12-22T00:00:00.000Z");
const origin = "https://share.example.test";
let servers: FakeSocket[] = [];

function storage() {
  const data = new Map<string, unknown>();
  const state = { alarm: undefined as number | undefined };
  return {
    data, state,
    get: async (key: string) => structuredClone(data.get(key)),
    put: async (key: string, value: unknown) => void data.set(key, structuredClone(value)),
    setAlarm: async (at: number) => { state.alarm = at; },
    deleteAlarm: async () => { state.alarm = undefined; },
    deleteAll: async () => data.clear(),
  };
}

async function publish(env: Partial<RelayEnv> = {}) {
  const table = createRelayTable({ publicBaseUrl: origin });
  const store = storage();
  const tunnel = new TableTunnel({ storage: store } as unknown as DurableObjectState, env as RelayEnv);
  await tunnel.fetch(new Request("https://table.internal/internal/create", { method: "POST", body: JSON.stringify({
    slug: table.slug, publicUrl: table.publicUrl, expiresAt: table.expiresAt, hostTokenHash: await hostTokenHash(table.hostToken),
  }) }));
  const connect = async () => {
    const response = await tunnel.fetch(new Request("https://table.internal/host", { headers: { authorization: "Bearer " + table.hostToken, upgrade: "websocket" } }));
    return { response, host: servers.at(-1)! };
  };
  const http = (headers: Record<string, string> = {}) => tunnel.fetch(new Request("https://table.internal/http?path=" + encodeURIComponent("/api/v1/health"), { headers }));
  const status = async () => (await (await tunnel.fetch(new Request("https://table.internal/status"))).json()) as { expired: boolean; hostConnected: boolean };
  return { table, store, tunnel, connect, http, status };
}

beforeEach(() => {
  servers = [];
  vi.useFakeTimers({ now: start });
  vi.stubGlobal("WebSocketPair", class { 0 = new FakeSocket(); 1 = new FakeSocket(); constructor() { servers.push(this[1]); } });
  // Node refuses the 101 status that Workers use to hand over a socket.
  const NodeResponse = globalThis.Response;
  vi.stubGlobal("Response", class extends NodeResponse {
    constructor(body?: BodyInit | null, init?: ResponseInit) {
      super(body, init?.status === 101 ? { ...init, status: 200 } : init);
    }
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("table address lifetime", () => {
  it("keeps a connected table open for days, even for a host that only answers pings", async () => {
    const { store, connect, status, tunnel } = await publish();
    const { host } = await connect();
    // Answer as an older desktop does: only when the relay asks.
    const send = host.send.bind(host);
    host.send = (data) => { send(data); if (data.includes("control.ping")) host.emit("message", { data }); };
    for (let day = 0; day < 3; day++) await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(await status()).toMatchObject({ hostConnected: true, expired: false });
    expect(host.sent.some((frame) => frame.type === "control.ping")).toBe(true);
    await tunnel.alarm();
    expect(store.data.has("table")).toBe(true);
  });

  it("notices a host that stopped answering and lets it return to the same address", async () => {
    const { connect, status, http } = await publish();
    const { host } = await connect();
    await vi.advanceTimersByTimeAsync(relayLimits.hostSilenceMs + relayLimits.hostPingIntervalMs);
    expect(host.closed).toMatchObject({ code: 1011 });
    expect(await status()).toMatchObject({ hostConnected: false, expired: false });
    expect((await http()).status).toBe(503);
    // A week later the same credentials still reopen the same link.
    await vi.advanceTimersByTimeAsync(7 * 24 * 60 * 60 * 1000);
    expect((await connect()).response.status).toBe(200);
    expect(await status()).toMatchObject({ hostConnected: true });
  });

  it("deletes addresses nobody claimed, and claimed ones left unused", async () => {
    const unclaimed = await publish();
    expect(unclaimed.store.state.alarm).toBe(start + relayLimits.tableTtlMs);
    vi.setSystemTime(start + relayLimits.tableTtlMs);
    await unclaimed.tunnel.alarm();
    expect(unclaimed.store.data.size).toBe(0);

    const claimed = await publish();
    const { host } = await claimed.connect();
    host.emit("close", {});
    vi.setSystemTime(Date.now() + relayLimits.tableTtlMs * 2);
    await claimed.tunnel.alarm();
    expect(claimed.store.data.size).toBe(1);
    vi.setSystemTime(Date.now() + relayLimits.claimedTableTtlMs);
    await claimed.tunnel.alarm();
    expect(claimed.store.data.size).toBe(0);
  });

  it("writes a renewal at most once an hour", async () => {
    const { store, connect } = await publish();
    const { host } = await connect();
    const put = vi.spyOn(store, "put");
    for (let i = 0; i < 100; i++) {
      await vi.advanceTimersByTimeAsync(60_000);
      host.emit("message", { data: JSON.stringify({ type: "control.ping", sentAt: "now" }) });
    }
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("retires an address only for its host", async () => {
    const { table, tunnel, store, connect } = await publish();
    const { host } = await connect();
    const release = (token: string) => tunnel.fetch(new Request("https://table.internal/release", { method: "DELETE", headers: { authorization: "Bearer " + token } }));
    expect((await release("ott_host_wrong")).status).toBe(401);
    expect(host.closed).toBeUndefined();
    expect((await release(table.hostToken)).status).toBe(200);
    expect(host.closed).toBeDefined();
    expect(store.data.size).toBe(0);
    expect((await connect()).response.status).toBe(404);
  });
});

describe("players behind the relay", () => {
  it("overwrites a player's identity header and tells networks apart without revealing addresses", async () => {
    const { connect, http, table } = await publish();
    const { host, response } = await connect();
    expect(response.headers.get("x-otte-relay-client-id")).toBe("1");
    const requests: Array<ReturnType<typeof http>> = [];
    const players: Array<Record<string, string>> = [
      { "cf-connecting-ip": "192.0.2.10", "x-otte-relay-client": "someone-else-entirely" }, { "cf-connecting-ip": "192.0.2.10" }, { "cf-connecting-ip": "192.0.2.11" },
    ];
    for (const headers of players) {
      requests.push(http(headers));
      await vi.waitFor(() => expect(host.sent.filter((frame) => frame.type === "http.request")).toHaveLength(requests.length));
    }
    const ids = host.sent.filter((frame) => frame.type === "http.request").map((frame) => frame.headers!["x-otte-relay-client"]);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[0]);
    expect(ids[0]).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(JSON.stringify(host.sent)).not.toContain("192.0.2.");
    expect(ids[0]).not.toBe(await relayClientId("192.0.2.10", table.slug));
    await vi.advanceTimersByTimeAsync(relayLimits.maxHttpWaitMs);
    await Promise.all(requests);
  });

  it("treats one IPv6 network as one player", async () => {
    const id = (ip: string) => relayClientId(ip, "secret");
    expect(await id("2001:db8:1:2::5")).toBe(await id("2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd"));
    expect(await id("2001:db8:1:3::5")).not.toBe(await id("2001:db8:1:2::5"));
    expect(await id("2001:db8::1")).toBe(await id("2001:db8:0:0:9::1"));
  });

  it("keeps the connection limit when players join together", async () => {
    const { tunnel, connect } = await publish();
    const { host } = await connect();
    const limits = relayLimits as unknown as { maxClientWebSocketsPerTable: number };
    const original = limits.maxClientWebSocketsPerTable;
    limits.maxClientWebSocketsPerTable = 2;
    try {
      const joins = await Promise.all(Array.from({ length: 5 }, () => tunnel.fetch(new Request(
        "https://table.internal/ws?path=" + encodeURIComponent("/api/v1/realtime"), { headers: { upgrade: "websocket" } }))));
      expect(joins.filter((response) => response.status === 429)).toHaveLength(3);
      expect(host.sent.filter((frame) => frame.type === "ws.open")).toHaveLength(2);
    } finally { limits.maxClientWebSocketsPerTable = original; }
  });

  it("disconnects a player who floods the host, and nobody else", async () => {
    const { tunnel, connect } = await publish();
    const { host } = await connect();
    const open = async () => {
      await tunnel.fetch(new Request("https://table.internal/ws?path=" + encodeURIComponent("/api/v1/realtime"), { headers: { upgrade: "websocket" } }));
      return servers.at(-1)!;
    };
    const [noisy, quiet] = [await open(), await open()];
    for (let i = 0; i < relayLimits.maxClientMessagesPerWindow; i++) noisy.emit("message", { data: "{}" });
    expect(noisy.closed).toBeUndefined();
    await vi.advanceTimersByTimeAsync(relayLimits.clientMessageWindowMs);
    for (let i = 0; i <= relayLimits.maxClientMessagesPerWindow; i++) noisy.emit("message", { data: "{}" });
    expect(noisy.closed).toMatchObject({ code: 1008 });
    quiet.emit("message", { data: "{}" });
    expect(quiet.closed).toBeUndefined();
    expect(host.closed).toBeUndefined();
  });
});

describe("isolated table origins", () => {
  const template = "https://{table}.play.example.test";
  const slug = "tbl_" + "0123456789ab".repeat(3);
  const own = "https://tbl-" + "0123456789ab".repeat(3) + ".play.example.test";

  function worker(isolated = true) {
    const calls: Array<{ name: string; url: string }> = [];
    const env = {
      ...(isolated && { PUBLIC_TABLE_ORIGIN: template }),
      TABLE_TUNNEL: { idFromName: (name: string) => name, get: (name: string) => ({ fetch: async (request: Request) => { calls.push({ name, url: request.url }); return Response.json({}); } }) },
    } as unknown as RelayEnv;
    const send = (url: string, init: RequestInit = {}) => relay.fetch(new Request(url, { ...init, headers: { "cf-connecting-ip": "198.51.100.7", ...init.headers } }), env);
    return { calls, send };
  }

  it("gives each table a valid host name and rejects a template that would share one", () => {
    expect(tablePublicUrl(slug, origin, template)).toBe(own);
    expect(tableSlugFromHost(new URL(own).host, template)).toBe(slug);
    for (const host of ["play.example.test", "tbl-short.play.example.test", "x." + new URL(own).host, new URL(own).host + ".evil.test"]) {
      expect(tableSlugFromHost(host, template)).toBeUndefined();
    }
    for (const bad of ["https://play.example.test", "https://a-{table}.example.test", "https://{table}.example.test/t", "https://{table}.{table}.test"]) {
      expect(() => tablePublicUrl(slug, origin, bad)).toThrow();
    }
  });

  it("serves only its own table from a table origin", async () => {
    const { calls, send } = worker();
    await send(own + "/join?invite=a", { headers: { accept: "text/html" } });
    // Relay administration and other tables are ordinary paths of this table here.
    await send(own + "/v1/tables", { method: "POST" });
    await send(own + "/t/tbl_" + "f".repeat(36) + "/");
    expect(calls.map((call) => call.name)).toEqual([slug, slug, slug]);
    expect(new URL(calls[1]!.url).pathname).toBe("/http");
  });

  it("moves old links to the table origin and never proxies a table on the shared one", async () => {
    const { calls, send } = worker();
    const page = await send(origin + "/t/" + slug + "/join?invite=a", { headers: { accept: "text/html" }, redirect: "manual" });
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toBe(own + "/join?invite=a");
    expect((await send(origin + "/t/" + slug + "/assets/app.js")).status).toBe(421);
    expect(calls).toEqual([]);
    const shared = worker(false);
    await shared.send(origin + "/t/" + slug + "/assets/app.js");
    expect(shared.calls).toHaveLength(1);
  });
});
