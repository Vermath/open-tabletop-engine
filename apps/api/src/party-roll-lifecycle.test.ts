import { randomUUID } from "node:crypto";
import { Socket } from "node:net";
import type { PartyRollChoice, PartyRollRequest } from "@open-tabletop/api-contracts";
import { expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { partyRollCommand, partyRollFingerprint } from "./party-roll-command.js";
import { partyRollForUser, partyRollsForUser } from "./party-roll-routes.js";
import { boundCampaignSnapshotHistory } from "./snapshot-history.js";
import { MemoryStateStore } from "./store.js";

const campaign = "/api/v1/campaigns/camp_demo";
const path = campaign + "/party-roll-requests";
const gm = "usr_demo_gm";
const player = "usr_demo_player";
const peer = "usr_other";
const instruction = "Listen for footsteps.";
const challenge = { dc: 18, rule: "half", audience: "gm_only" };
const plain = { actorIds: ["act_valen"], rollId: "skill-perception" };

async function harness() {
  const store = new MemoryStateStore();
  const original = store.state.actors.find(({ id }) => id === "act_valen")!;
  store.state.actors.push({ ...structuredClone(original), id: "act_peer", ownerUserId: peer, name: "Rook" });
  store.state.users.push({ ...store.state.users[1]!, id: peer, displayName: "Peer", email: "second@example.test" });
  store.state.members.push({ ...store.state.members[1]!, id: "mem_peer", userId: peer });
  store.state.organizationMembers.push({ ...store.state.organizationMembers[1]!, id: "orgmem_peer", userId: peer });
  const app = await buildApp({ store, rateLimit: { enabled: false } });
  const get = (userId: string, url: string) => app.inject({ method: "GET", url, headers: { "x-user-id": userId } });
  const post = (userId: string, payload: object, key: string = randomUUID()) =>
    app.inject({ method: "POST", url: path, headers: { "x-user-id": userId, "idempotency-key": key }, payload });
  const answer = (userId: string, id: string, actor = "act_valen") =>
    app.inject({ method: "POST", url: path + "/" + id + "/actors/" + actor + "/roll", headers: { "x-user-id": userId } });
  const snapshot = async (userId: string) => (await get(userId, campaign + "/snapshot")).json().partyRollRequests as PartyRollRequest[];
  const socket = async (userId: string) => {
    await app.ready();
    const client = new Socket();
    const connection = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + userId, wsUpgradeContext(client));
    const events: PartyRollRequest[] = [];
    connection.on("message", (raw: unknown) => {
      const event = JSON.parse(String(raw));
      if (event.type === "partyRoll.updated") events.push(event.payload);
    });
    return { events, close: () => { connection.terminate(); client.destroy(); } };
  };
  return { app, store, original, get, post, answer, snapshot, socket };
}

it("keeps instructions, hidden DCs, closures and rolls within the current seat projection on HTTP and sockets", async () => {
  const { app, store, post, answer, snapshot, socket } = await harness();
  const host = await socket(gm);
  const target = await socket(player);
  const other = await socket(peer);
  try {
    const payload = { ...plain, instruction, challenge };
    const first = await post(gm, payload, "create");
    expect(first.statusCode, first.body).toBe(201);
    const { id } = first.json();
    await vi.waitFor(() => expect(target.events).toHaveLength(1));
    const active = (await snapshot(gm))[0]!;
    expect(active).toMatchObject({ id, instruction, challenge });
    expect(host.events).toEqual([active]);
    expect(target.events).toEqual(await snapshot(player));
    expect(target.events[0]).toMatchObject({ id, instruction });
    expect(target.events[0]).not.toHaveProperty("challenge");
    expect(other.events).toEqual([]);
    expect(await snapshot(peer)).toEqual([]);
    const close = { action: "close", requestId: id, expectedUpdatedAt: active.updatedAt };
    expect((await post(player, close)).statusCode).toBe(403);
    expect((await post(gm, close, "create")).statusCode).toBe(409);
    expect((await post(gm, { ...payload, challenge: { ...challenge, audience: "recipients" } }, "create")).statusCode).toBe(409);
    expect((await post(gm, { ...payload, instruction: "A new instruction" }, "create")).statusCode).toBe(409);
    const closed = await post(gm, close, "close");
    expect(closed.statusCode, closed.body).toBe(200);
    const replay = await post(gm, close, "close");
    expect(replay.headers["idempotency-replayed"]).toBe("true");
    expect(replay.json()).toEqual({ id });
    expect((await post(gm, payload, "close")).statusCode).toBe(409);
    expect((await post(gm, close)).statusCode).toBe(409);
    expect((await answer(player, id)).statusCode).toBe(409);
    await vi.waitFor(() => expect(target.events).toHaveLength(2));
    expect(target.events[1]?.closedAt).toBeTruthy();
    expect(other.events).toHaveLength(0);
    expect(host.events).toHaveLength(2);
    expect(JSON.stringify([host.events, target.events])).not.toMatch(/closure|creation|memberId|scopedKeyHash/);
    expect(JSON.stringify(target.events)).not.toMatch(/challenge|recipientVersion|gm_only/);
    expect((await snapshot(player))[0]).toEqual(target.events[1]);
    store.state.members.find((member) => member.userId === gm)!.role = "player";
    expect((await post(gm, close, "close")).statusCode).toBe(403);
    expect((await post(gm, payload, "create")).statusCode).toBe(403);
  } finally { host.close(); target.close(); other.close(); await app.close(); }
});

it("guards the reviewed roster, stale closure and recorded retries without exposing the other seat", async () => {
  const { app, store, get, post, answer, snapshot, original } = await harness();
  try {
    const choices = (await get(gm, path + "/choices")).json<PartyRollChoice[]>();
    const expectedRecipients = choices.filter((row) => ["act_valen", "act_peer"].includes(row.actorId))
      .map(({ actorId, recipientVersion }) => ({ actorId, recipientVersion }));
    expect(expectedRecipients).toHaveLength(2);
    const payload = { ...plain, actorIds: ["act_valen", "act_peer"], instruction,
      challenge: { ...challenge, audience: "recipients" }, expectedRecipients };
    original.ownerUserId = peer;
    expect((await post(gm, payload, "group")).statusCode).toBe(409);
    expect(store.state.partyRollRequests).toHaveLength(0);
    original.ownerUserId = player;
    const created = await post(gm, payload, "group");
    expect(created.statusCode, created.body).toBe(201);
    const replay = await post(gm, { ...payload, expectedRecipients: [...expectedRecipients].reverse(), actorIds: ["act_peer", "act_valen"] }, "group");
    expect(replay.headers["idempotency-replayed"]).toBe("true");
    const { id } = created.json();
    const active = (await snapshot(player))[0]!;
    expect(active.challenge).toEqual(payload.challenge);
    expect(JSON.stringify(active)).not.toMatch(/act_peer|Rook|expectedRecipients/);
    const close = { action: "close", requestId: id, expectedUpdatedAt: active.updatedAt };
    const result = await answer(player, id);
    expect(result.statusCode, result.body).toBe(200);
    expect((await post(gm, close)).statusCode).toBe(409);
    const latest = (await snapshot(gm))[0]!;
    expect((await post(gm, { ...close, expectedUpdatedAt: latest.updatedAt })).statusCode).toBe(200);
    expect((await answer(player, id)).json()).toEqual(result.json());
    expect((await answer(peer, id, "act_peer")).statusCode).toBe(409);
    expect(JSON.stringify(await snapshot(peer))).not.toContain(result.json().id);
    expect(store.state.rolls.find((roll) => roll.id === result.json().id)?.visibility).toBe("whisper");
    expect((await snapshot(gm))[0]?.recipients).toHaveLength(2);
    // A fresh seat for the same account cannot inherit a private request.
    store.state.members.find((member) => member.userId === player)!.id = "fresh";
    expect(await snapshot(player)).toEqual([]);
    expect((await answer(player, id)).statusCode).toBe(404);
  } finally { await app.close(); }
});

it("rejects ambiguous commands, missing audiences and invalid roster guards, preserving legacy retry hashes", () => {
  expect(partyRollFingerprint(plain)).toEqual(["skill-perception", ["act_valen"]]);
  for (const bad of [
    { instruction: "" }, { instruction: "a".repeat(181) }, { challenge: null },
    { challenge: { dc: 10, rule: "any" } }, { challenge: { ...challenge, dc: 1.5 } },
    { challenge: { ...challenge, dc: 101 } }, { challenge: { ...challenge, dc: 0 } },
    { challenge: { ...challenge, rule: "everyone" } }, { challenge: { ...challenge, audience: "public" } },
    { challenge: { ...challenge, effect: "damage" } }, { expectedRecipients: [] },
    { expectedRecipients: [{ actorId: "different", recipientVersion: "a".repeat(64) }] },
    { expectedRecipients: [{ actorId: "act_valen", recipientVersion: "wrong" }] },
    { closedAt: "yesterday" }, { action: "close", requestId: "id", expectedUpdatedAt: new Date().toISOString() },
  ]) expect(partyRollCommand({ ...plain, ...bad })).toBeUndefined();
  expect(partyRollCommand({ action: "close", requestId: "one" })).toBeUndefined();
});

it("skips the actor roster for a seat with no invitations in the history", () => {
  const store = new MemoryStateStore();
  const timestamp = "2026-01-01T00:00:00.000Z";
  store.state.partyRollRequests = ["a", "b"].map((id) => ({
    id, campaignId: "camp_demo", rollId: plain.rollId, label: "Check", createdAt: timestamp, updatedAt: timestamp,
    recipients: [{ actorId: "act_valen", actorName: "Valen", userId: player }],
  }));
  Object.defineProperty(store.state, "actors", { get() { throw new Error("Unexpected actor lookup"); } });
  expect(partyRollsForUser(store, peer, "camp_demo")).toEqual([]);
});

it("keeps batched snapshots equivalent to single party roll projections across roster changes", async () => {
  const { app, store, post, original, snapshot } = await harness();
  try {
    for (const actorIds of [["act_valen"], ["act_valen", "act_peer"]]) {
      const created = await post(gm, { ...plain, actorIds, challenge });
      expect(created.statusCode, created.body).toBe(201);
    }
    const compareSeats = async () => {
      for (const userId of [gm, player, peer]) {
        const expected = store.state.partyRollRequests.flatMap((row) => partyRollForUser(store, userId, row) ?? []);
        expect(await snapshot(userId)).toEqual(expected);
      }
    };
    await compareSeats();
    store.state.actors.unshift({ ...original, type: "npc" }, { ...original, ownerUserId: peer }, { ...original, campaignId: "other" });
    await compareSeats();
    store.state.partyRollRequests[0]!.recipients[0]!.memberId = "former";
    await compareSeats();
    original.ownerUserId = peer;
    await compareSeats();
    original.ownerUserId = player;
    store.state.members.find((member) => member.userId === player)!.id = "replacement";
    await compareSeats();
  } finally { await app.close(); }
});

it("prefers unanswered requests over newer withdrawn history", () => {
  const records = [
    { id: "open", recipients: [{}], createdAt: "2026-04-03" },
    { id: "withdrawn", recipients: [{}], createdAt: "2026-04-04", closedAt: "2026-04-05" },
  ];
  expect(boundCampaignSnapshotHistory({ partyRollRequests: records }, 1).partyRollRequests).toEqual([records[0]]);
});
