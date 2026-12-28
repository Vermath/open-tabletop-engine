import { randomUUID } from "node:crypto";
import { request } from "node:http";
import { PassThrough } from "node:stream";
import { setImmediate } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { campaign, campaignId, gm } from "./fixtures/area-spells.js";
import { DurableMutationCoordinator } from "./request-durability.js";
import type { FastifyRequest } from "fastify";
import { createUserSession } from "./request-access.js";
import { MemoryStateStore } from "./store.js";
import { createPushSenderKey } from "./web-push.js";

function signal() {
  let send!: () => void;
  const received = new Promise<void>(resolve => { send = resolve; });
  return { send, received };
}

const listen = { host: "127.0.0.1", port: 0 };
const headers = () => ({ "x-user-id": gm, "idempotency-key": randomUUID(), "content-type": "application/json", connection: "close" });
async function fixture() {
  const store = new MemoryStateStore();
  const flush = vi.spyOn(store, "flush");
  const releaseStore = vi.fn();
  const app = await buildApp({ store, releaseStore, rateLimit: { enabled: false }, requestLogStream: { write() {} } });
  const closing = signal();
  app.addHook("preClose", async () => closing.send());
  return { app, store, releaseStore, flush, closing };
}

describe("draining HTTP requests before store disposal", () => {
  it("persists a withdrawn push device even if webhook dispatch and its fallback both fail at shutdown", async () => {
    const store = new MemoryStateStore();
    const stamp = new Date().toISOString();
    const times = { createdAt: stamp, updatedAt: stamp };
    const key = createPushSenderKey();
    store.state.pushKeys = [{ ...times, id: "web-push", ...key }];
    store.state.pushSubscriptions = [{
      ...times, id: "device", userId: gm, endpoint: "test", keys: { p256dh: "", auth: "" },
      topics: { turns: true, rolls: true, sessions: true }, senderKey: key.publicKey, origin: "https://table.example",
    }];
    store.state.campaignSessions = [{
      ...times, id: "game", campaignId, title: "Game", status: "planned", number: 1, agenda: "", notes: "",
      scheduledFor: new Date(Date.now() + 30 * 60_000).toISOString(), sceneIds: [], encounterIds: [], createdBy: gm, updatedBy: gm,
    }];
    store.state.campaignWebhooks = [{
      ...times, id: "hook", campaignId, name: "Hook", url: "https://hooks.example.test/events", enabled: true,
      eventTypes: ["campaign.updated"], signingSecret: "otte_whsec_test", secretHint: "test", createdByUserId: gm, updatedByUserId: gm,
    }];
    store.save();
    store.flush();
    const sending = signal(), dispatching = signal(), failed = signal(), completePush = signal(), completeWebhook = signal();
    const releaseStore = vi.fn();
    const app = await buildApp({
      store, releaseStore, requestLogStream: { write() {} }, rateLimit: { enabled: false },
      pushTransport: async () => { sending.send(); await completePush.received; return "gone"; },
      webhookTransport: {
        async validateTarget(url) { return { ok: true, normalizedUrl: url, resolvedAddresses: ["203.0.113.10"] }; },
        async send() { dispatching.send(); await completeWebhook.received; return { ok: true, responseStatus: 204, responseBytes: 0 }; },
      },
    });
    let shutdown: Promise<unknown> | undefined;
    try {
      const changed = await app.inject({
        method: "PATCH", url: campaign, headers: headers(),
        payload: { name: "Updated", expectedUpdatedAt: store.state.campaigns.find(row => row.id === campaignId)!.updatedAt },
      });
      expect(changed.statusCode).toBe(200);
      await Promise.all([sending.received, dispatching.received]);
      const failure = new Error("webhook failure record could not be saved");
      vi.spyOn(store, "flush")
        .mockImplementationOnce(() => { throw new Error("delivery failed"); })
        .mockImplementationOnce(() => { failed.send(); throw failure; });
      shutdown = app.close().catch((error: unknown) => error);
      await setImmediate();
      completeWebhook.send();
      await failed.received;
      await setImmediate();
      expect(releaseStore).not.toHaveBeenCalled();
      completePush.send();
      expect(await shutdown).toBe(failure);
      expect(releaseStore).toHaveBeenCalledOnce();
      store.restoreDurableState();
      expect(store.state.pushSubscriptions).toEqual([]);
    } finally {
      completeWebhook.send();
      completePush.send();
      await (shutdown ?? app.close());
    }
  });

  it.each(["mutation", "phased error", "read"])("finishes a disconnected %s before releasing the store", async kind => {
    const { app, store, releaseStore, flush, closing } = await fixture();
    const entered = signal(), disconnected = signal(), resume = signal();
    const path = kind === "read" ? "/api/v1/health" : campaign + (kind === "mutation" ? "/scenes" : "/ai/threads");
    app.addHook("preHandler", async (req, reply) => {
      if (req.url !== path) return;
      reply.raw.once("close", disconnected.send);
      entered.send();
      await resume.received;
      // Stop before an AI provider could be invoked. Exercise onError too.
      if (kind === "phased error") throw new Error("cancelled test turn");
    });
    const base = await app.listen(listen);
    const client = request(base + path, { method: kind === "read" ? "GET" : "POST", headers: headers() });
    client.on("error", () => {});
    try {
      const input = kind === "mutation" ? { name: "Final scene" } : { prompt: "Test turn" };
      client.end(kind === "read" ? undefined : JSON.stringify({ ...input, expectedUpdatedAt: store.state.campaigns[0]!.updatedAt }));
      await entered.received;
      client.destroy();
      await disconnected.received;
      const stopped = app.close();
      await closing.received;
      await setImmediate();
      expect(releaseStore).not.toHaveBeenCalled();
      resume.send();
      await stopped;
      expect(releaseStore).toHaveBeenCalledOnce();
      expect(flush.mock.invocationCallOrder.at(-1)).toBeLessThan(releaseStore.mock.invocationCallOrder[0]!);
      expect(store.state.scenes.some(row => row.name === "Final scene")).toBe(kind === "mutation");
    } finally {
      client.destroy();
      resume.send();
      await app.close();
    }
  });

  it("rejects nested acquisition by the same owner without poisoning the queue", async () => {
    const writer = new DurableMutationCoordinator();
    const owner = {} as FastifyRequest;
    await writer.runExclusive(async () => {
      await expect(writer.acquire(owner)).rejects.toThrow("twice");
    }, owner);
    await expect(writer.runExclusive(() => "available", owner)).resolves.toBe("available");
  });

  it("uses the matched login route for the entire phase, including on rejection", async () => {
    const { app, store } = await fixture();
    try {
      const payload = { email: "missing@example.test", password: "test-password-rejected" };
      const login = await app.inject({ method: "POST", url: "/api/v1/auth/l%6Fgin?test=1", payload });
      expect(login.statusCode).toBe(401);
      const result = await app.inject({
        method: "POST", url: campaign + "/scenes", headers: headers(),
        payload: { name: "After login", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt },
      });
      expect(result.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("rejects anonymous uploads before buffering a file or joining the write queue", async () => {
    const { app } = await fixture();
    const parsing = vi.fn();
    app.addHook("preParsing", async (_request, _reply, payload) => { parsing(); return payload; });
    try {
      for (const [url, mime] of [
        [campaign + "/assets/upload", "image/png"],
        [campaign + "/content-imports/pdf/ai", "application/pdf"],
        ["/api/v1/actors/act_valen/art", "image/webp"],
        [campaign + "/dnd/beyond-copy/file", "application/json"],
        ["/api/v1/import/campaign", "application/json"],
      ] as const) {
        const response = await app.inject({
          method: "POST", url, headers: { "content-type": mime, "idempotency-key": randomUUID() }, payload: "{}",
        });
        expect(response.statusCode, url).toBe(401);
        expect(parsing, url).not.toHaveBeenCalled();
      }
    } finally {
      await app.close();
    }
  });

  it("admits a complete write while another sender has only started its body", async () => {
    const { app, store } = await fixture();
    const parsing = signal();
    app.addHook("preParsing", async (_request, _reply, payload) => { parsing.send(); return payload; });
    const base = await app.listen(listen);
    const client = request(base + campaign + "/scenes", { method: "POST", headers: { "content-type": "application/json" } });
    client.on("error", () => {});
    try {
      expect(app.server.requestTimeout).toBeGreaterThan(0);
      client.write('{"name":"unfinished');
      await parsing.received;
      const result = await app.inject({
        method: "POST", url: campaign + "/scenes", headers: headers(),
        payload: { name: "During upload", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt },
      });
      expect(result.statusCode).toBe(200);
      expect(store.state.scenes.some(row => row.name === "During upload")).toBe(true);
    } finally {
      client.destroy();
      await app.close();
    }
  });

  it("releases the gate and the drain after an incomplete request body disconnects", async () => {
    const { app, store, releaseStore } = await fixture();
    const parsing = signal(), aborted = signal();
    app.addHook("preParsing", async (_request, _reply, payload) => { parsing.send(); return payload; });
    app.addHook("onRequestAbort", async (_request) => aborted.send());
    const base = await app.listen(listen);
    const client = request(base + campaign + "/scenes", { method: "POST", headers: headers() });
    client.on("error", () => {});
    try {
      client.write('{"name":"unfinished');
      await parsing.received;
      client.destroy();
      await aborted.received;
      const result = await app.inject({
        method: "POST", url: campaign + "/scenes", headers: headers(),
        payload: { name: "After abort", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt },
      });
      expect(result.statusCode).toBe(200);
      expect(store.state.scenes.some(row => row.name === "After abort")).toBe(true);
    } finally {
      client.destroy();
      await app.close();
    }
    expect(releaseStore).toHaveBeenCalledOnce();
  });

  it("releases a stale-session upgrade when the websocket plugin closes a non-realtime route", async () => {
    const { app, store, releaseStore } = await fixture();
    const { session, token } = createUserSession(store, gm);
    session.lastSeenAt = "2020-01-01T00:00:00.000Z";
    const base = await app.listen(listen);
    const socket = new WebSocket(base.replace(/^http/, "ws") + "/api/v1/health", ["otte.v1", "otte.auth." + token]);
    try {
      await new Promise<void>((resolve, reject) => {
        socket.onclose = () => resolve();
        socket.onerror = () => reject(new Error("The websocket upgrade failed"));
      });
      const result = await app.inject({
        method: "POST", url: campaign + "/scenes", headers: headers(),
        payload: { name: "After upgrade", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt },
      });
      expect(result.statusCode).toBe(200);
    } finally {
      socket.close();
      await app.close();
    }
    expect(releaseStore).toHaveBeenCalledOnce();
  });

  it.each(["text/event-stream", "video/mp4"])("does not retain a disconnected %s stream", async type => {
    const { app, releaseStore } = await fixture();
    const stream = new PassThrough();
    app.get("/test/shutdown-stream", async (_request, reply) => {
      stream.write("data: fixture\n\n");
      return reply.type(type).send(stream);
    });
    const base = await app.listen(listen);
    try {
      const response = await fetch(base + "/test/shutdown-stream", { headers: { connection: "close" } });
      expect(response.headers.get("content-type")).toContain(type);
      await response.body!.cancel();
      await app.close();
      expect(releaseStore).toHaveBeenCalledOnce();
    } finally {
      stream.destroy();
      await app.close();
    }
  });
});
