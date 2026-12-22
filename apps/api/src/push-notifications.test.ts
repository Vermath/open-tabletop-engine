import { randomUUID } from "node:crypto";
import type { PushMessage, PushSettings } from "@open-tabletop/api-contracts";
import { createTimestamped, seedState, type Combat } from "@open-tabletop/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { createPushNotifier } from "./push-notifier.js";
import { MemoryStateStore } from "./store.js";
import { createPushSenderKey, type PushSendResult } from "./web-push.js";

const gm = "usr_demo_gm", player = "usr_demo_player", campaignId = "camp_demo";
const path = "/api/v1/notifications/push";
const close: Array<() => Promise<void>> = [];
afterEach(async () => { while (close.length) await close.pop()!(); });

async function table() {
  const state = seedState();
  for (const [id, ownerUserId] of [["hero", player], ["foe", gm]] as const) state.actors.push(createTimestamped("act", {
    id, campaignId, systemId: "dnd-5e-srd", ownerUserId, name: id, type: id === "hero" ? "character" : "monster", permissions: {}, data: { hp: { current: 9, max: 9 } } }));
  state.combats = [createTimestamped("cmb", { id: "fight", campaignId, active: true, round: 1, turnIndex: 1,
    combatants: ["hero", "foe"].map((id, index) => ({ id: "turn-" + id, name: id, actorId: id, tokenId: "tok-" + id, initiative: 15 - index, defeated: false })) }) satisfies Combat];
  const store = new MemoryStateStore(state);
  const sent: Array<PushMessage & { endpoint: string }> = [];
  const answer: { value: PushSendResult } = { value: "sent" };
  const app = await buildApp({ store, rateLimit: { enabled: false }, pushTransport: async (target, message) => {
    sent.push({ endpoint: target.endpoint, ...JSON.parse(message) as PushMessage });
    return answer.value;
  } });
  close.push(() => app.close());
  const send = async (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object, user = player) => {
    const response = await app.inject({ method, url, headers: { "x-user-id": user, "idempotency-key": randomUUID() }, payload });
    return { status: response.statusCode, body: response.json() };
  };
  const subscribe = async (user = player, device = user, topics = { turns: true, rolls: true, sessions: true }) => {
    const { publicKey } = (await send("GET", path, undefined, user)).body as PushSettings;
    return send("POST", path, { endpoint: "https://fcm.googleapis.com/fcm/send/" + device, topics, senderKey: publicKey,
      keys: { p256dh: createPushSenderKey().publicKey, auth: Buffer.alloc(16, 7).toString("base64url") } }, user);
  };
  return { store, sent, answer, send, subscribe };
}

describe("push notifications", () => {
  it("keeps devices private to their account and never returns an address or key", async () => {
    const { store, send, subscribe } = await table();
    expect((await send("GET", path)).body).toEqual({ publicKey: expect.stringMatching(/^[\w-]{87}$/), devices: 0 });
    expect(store.state.pushKeys).toEqual([]);
    const mine = await subscribe();
    expect(mine).toEqual({ status: 200, body: { id: expect.stringMatching(/^push_/), topics: { turns: true, rolls: true, sessions: true } } });
    expect(store.state.pushKeys).toHaveLength(1);
    expect((await send("GET", path)).body.devices).toBe(1);
    expect((await send("GET", path, undefined, gm)).body.devices).toBe(0);
    expect((await send("DELETE", `${path}/${mine.body.id}`, undefined, gm)).status).toBe(404);
    // Signing in as someone else on the same browser moves the device.
    await subscribe(gm, player);
    expect(store.state.pushSubscriptions.map((row) => row.userId)).toEqual([gm]);
    expect((await send("DELETE", `${path}/${mine.body.id}`, undefined, gm)).status).toBe(200);
    expect(store.state.pushSubscriptions).toEqual([]);
  });

  it("refuses addresses outside the browser push services and stale sender keys", async () => {
    const { send, subscribe, store } = await table();
    await subscribe();
    const { publicKey } = (await send("GET", path)).body as PushSettings;
    const good = { endpoint: "https://fcm.googleapis.com/x", topics: { turns: true, rolls: true, sessions: true }, senderKey: publicKey,
      keys: { p256dh: createPushSenderKey().publicKey, auth: Buffer.alloc(16).toString("base64url") } };
    expect((await send("POST", path, { ...good, endpoint: "https://169.254.169.254/latest" })).status).toBe(400);
    expect((await send("POST", path, { ...good, keys: { ...good.keys, p256dh: "A".repeat(87) } })).status).toBe(400);
    expect((await send("POST", path, { ...good, senderKey: createPushSenderKey().publicKey })).status).toBe(409);
    expect(store.state.pushSubscriptions).toHaveLength(1);
  });

  it("tells the character's player about a new turn once", async () => {
    const { store, sent, send, subscribe } = await table();
    await subscribe();
    await subscribe(gm);
    const combat = store.state.combats[0]!;
    const turn = (turnIndex: number, round: number) => send("PATCH", `/api/v1/combats/${combat.id}`, { turnIndex, round, expectedUpdatedAt: combat.updatedAt }, gm);
    const moved = await turn(0, 2);
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(sent).toEqual([{ endpoint: "https://fcm.googleapis.com/fcm/send/" + player, title: "Your turn", body: expect.stringContaining("hero is up in"), tag: "turn:fight", path: "/#/c/camp_demo/live" }]);
    await turn(1, 2);
    expect(sent).toHaveLength(1);
  });

  it("sends each requested check to its own player", async () => {
    const { sent, send, subscribe } = await table();
    await subscribe();
    const asked = await send("POST", `/api/v1/campaigns/${campaignId}/party-roll-requests`, { rollId: "skill-perception", actorIds: ["hero"] }, gm);
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    expect(sent).toEqual([expect.objectContaining({ title: expect.stringContaining("Perception"), body: expect.stringContaining("asked hero for a check") })]);
  });

  it("respects each device's topics and stops after sign-out", async () => {
    const { store, sent, send, subscribe } = await table();
    await subscribe(player, "quiet", { turns: false, rolls: true, sessions: true });
    await subscribe(player, "signed-out");
    store.state.pushSubscriptions.find((row) => row.endpoint.endsWith("signed-out"))!.sessionId = "ses_gone";
    const combat = store.state.combats[0]!;
    const moved = await send("PATCH", `/api/v1/combats/${combat.id}`, { turnIndex: 0, round: 2, expectedUpdatedAt: combat.updatedAt }, gm);
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(sent).toEqual([]);
  });

  it("forgets a device after its browser withdraws the address", async () => {
    const { store, answer, send, subscribe } = await table();
    const { body } = await subscribe();
    answer.value = "failed";
    expect((await send("POST", `${path}/${body.id}/test`)).status).toBe(409);
    expect(store.state.pushSubscriptions).toHaveLength(1);
    answer.value = "gone";
    expect((await send("POST", `${path}/${body.id}/test`)).status).toBe(404);
    await expect.poll(() => store.state.pushSubscriptions.length).toBe(0);
  });

  it("reminds people once, and players only after the date is shared", async () => {
    const state = seedState();
    const now = Date.parse("2026-02-01T18:00:00Z"), scheduledFor = "2026-02-01T18:45:00.000Z";
    state.campaignSessions = [createTimestamped("csn", { id: "game", campaignId, title: "Game", status: "planned" as const, scheduledFor })] as never;
    const store = new MemoryStateStore(state);
    const sent: string[] = [];
    const build = () => createPushNotifier(store, async (change) => change(), async (target, message) => {
      sent.push(target.endpoint + " " + (JSON.parse(message) as PushMessage).body);
      return "sent";
    });
    const push = build();
    push.keepSenderKey();
    for (const userId of [gm, player]) store.state.pushSubscriptions.push(createTimestamped("push", { userId, endpoint: userId, keys: { p256dh: "", auth: "" },
      topics: { turns: true, rolls: true, sessions: true }, senderKey: push.senderKey().publicKey, origin: "https://table.example" }));
    push.remind(now - 60 * 60_000);
    expect(sent).toEqual([]);
    push.remind(now);
    expect(sent).toEqual([gm + " Your session starts in 45 minutes"]);
    store.state.tableTools = [{ campaignId, schedules: [{ sessionId: "game", times: [scheduledFor], replies: [] }] }] as never;
    push.remind(now);
    // A restart remembers who has already been told.
    build().remind(now);
    expect(sent.slice(1)).toEqual([player + " Your session starts in 45 minutes"]);
  });
});
