import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PartyRest, PartyRestChoice } from "@open-tabletop/api-contracts";
import { createTimestamped, makeArchive, seedState, type Actor } from "@open-tabletop/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { firstRest } from "./party-rest-plan.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore, type StateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const other = "other";
const campaignId = "camp_demo";
const base = "/api/v1/campaigns/camp_demo";
const url = base + "/party-rest";
const hero = "act_valen";
const ally = "act_ally";
let app: Awaited<ReturnType<typeof buildApp>>;
let store: StateStore;
const character = (id: string) => store.state.actors.find(actor => actor.id === id)!;
const target = (actorId: string) => ({ actorId, expectedActorUpdatedAt: character(actorId).updatedAt });
const roster = () => [target(hero), target(ally)];
const post = (body: object, user = gm, key: string = randomUUID(), path = url) => app.inject({
  url: path, method: "POST", headers: { "x-user-id": user, "idempotency-key": key }, payload: { expectedUserId: user, ...body },
});
const board = async (user = gm) => {
  const response = await app.inject({ url: base + "/snapshot", headers: { "x-user-id": user } });
  expect(response.statusCode, response.body.slice(0, 100)).toBe(200);
  return response.json().partyRest as PartyRest | undefined;
};
async function send(body: object, user = gm, key: string = randomUUID()) {
  const response = await post(body, user, key);
  expect(response.statusCode, response.body).toBe(200);
  expect(response.json()).toEqual({ updated: true });
}
const invite = () => send({ action: "invite", targets: roster(), expectedUpdatedAt: firstRest });
const reply = (plan: PartyRest, actorId: string, choice: PartyRestChoice) => ({
  action: "choose", id: plan.id, actorId, expectedUpdatedAt: plan.participants.find(row => row.actorId === actorId)!.updatedAt, choice,
});
const prepare = (restType = "short", expectedUpdatedAt = firstRest) => ({ action: "prepare", restType, targets: roster(), expectedUpdatedAt });
const finish = (plan: PartyRest, action = "apply") => ({ action, id: plan.id, expectedUpdatedAt: plan.updatedAt });

async function socket(userId: string) {
  await app.ready();
  const client = new Socket();
  const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + userId, wsUpgradeContext(client));
  const events: object[] = [];
  ws.on("message", (raw: unknown) => {
    const event = JSON.parse(String(raw));
    if (event.type === "partyRest.updated") events.push(event);
  });
  return { events, close() { ws.terminate(); client.destroy(); } };
}

class RestStore extends MemoryStateStore {
  fail = false;
  override flush() {
    if (this.fail) { this.fail = false; throw new Error("simulated failure before publication"); }
    super.flush();
  }
}

function party() {
  const state = seedState();
  for (const userId of [other, "witness"]) {
    state.users.push(createTimestamped("usr", { id: userId, displayName: userId }));
    state.members.push(createTimestamped("mem", { campaignId, userId, role: "player" }));
    state.organizationMembers.push(createTimestamped("om", { organizationId: "org_demo", userId, role: "member" }));
  }
  const fighter = state.actors.find(a => a.id === hero)!;
  const sorcerer: Actor = { ...structuredClone(fighter), id: ally, name: "Echo", ownerUserId: other };
  Object.assign(fighter.data, {
    level: 3, classes: [{ className: "Fighter", level: 2, hitDie: "d10" }, { className: "Wizard", level: 1, hitDie: "d6" }],
    hp: { current: 3, max: 29 }, hitDice: { current: 3, max: 3, size: "d10" },
    hitDicePools: [{ className: "Fighter", current: 2, max: 2, size: "d10" }, { className: "Wizard", current: 1, max: 1, size: "d6" }],
    resources: { secondWind: { current: 0, max: 2, recovery: "short" } }, notes: "Secret telescope",
  });
  Object.assign(sorcerer.data, {
    class: "Sorcerer", level: 5, hitDice: { current: 4, max: 5, size: "d6" }, hp: { current: 4, max: 27 },
    resources: { sorceryPoints: { current: 2, max: 5, recovery: "long" }, sorcerousRestoration: { current: 1, max: 1, recovery: "long" } },
    conditions: [{ id: "exhaustion", level: 2 }], temporaryHitPoints: 3,
  });
  state.actors.push(sorcerer);
  return state;
}

beforeEach(async () => {
  store = new RestStore(party());
  app = await buildApp({ store, rateLimit: { enabled: false } });
});
afterEach(async () => { await app?.close(); });

it("keeps simultaneous owner choices separate, reviews ordered server dice and consumes only approved options", async () => {
  const watcher = await socket("witness");
  const seat = await socket(player);
  try {
    await invite();
    const initial = (await board())!;
    const alice = (await board(player))!;
    const bob = (await board(other))!;
    expect(alice.participants.map(row => row.actorId)).toEqual([hero]);
    expect(alice.participants[0]?.pools?.map(pool => pool.size)).toEqual(["d10", "d6"]);
    expect(initial.participants[0]?.pools).toBeUndefined();
    expect(bob.participants.map(row => row.actorId)).toEqual([ally]);
    expect(await board("witness")).toBeUndefined();
    expect(JSON.stringify(initial)).not.toMatch(/binding|Secret telescope|resultHash/);
    const choose = reply(alice, hero, { hitDice: [{ className: "Wizard" }, { className: "Fighter" }] });
    expect((await post(choose, gm)).statusCode).toBe(409);
    expect((await post(choose, other)).statusCode).toBe(409);
    expect((await post({ ...choose, choice: { hitDice: [{ roll: 10 }] } }, player)).statusCode).toBe(400);
    expect((await post(reply(alice, hero, { hitDice: [{}] }), player)).statusCode).toBe(409);
    await send(choose, player, "owner-choice");
    expect((await post(choose, player, "owner-choice")).headers["idempotency-replayed"]).toBe("true");
    expect(await board(other)).toEqual(bob);
    await send(reply(bob, ally, { hitDice: [], sorcerousRestoration: true }), other);
    expect((await post(prepare("short", initial.updatedAt))).statusCode).toBe(409);
    const request = prepare("short", (await board())!.updatedAt);
    const before = structuredClone(store.state.actors);
    await send(request, gm, "prepare-rest");
    const preview = (await board())!;
    const [first, second] = preview.participants;
    expect(first!.recovery!.spent.map(row => row.className)).toEqual(["Wizard", "Fighter"]);
    expect(first!.recovery!.spent[0]!.roll).toBeLessThanOrEqual(6);
    expect(first!.recovery!.spent[1]!.roll).toBeLessThanOrEqual(10);
    expect(second!.recovery!.changes).toContainEqual(expect.objectContaining({ before: 2, after: 4 }));
    expect(store.state.actors).toEqual(before);
    expect(await board(player)).toBeUndefined();
    await vi.waitFor(() => expect(seat.events).toHaveLength(3));
    expect(seat.events.every(event => JSON.stringify(event).includes("refreshRequired"))).toBe(true);
    expect(JSON.stringify(seat.events)).not.toMatch(/telescope|act_ally|choices|Wizard|actorUserId/);
    expect(watcher.events).toEqual([]);
    expect((await post(request, gm, "prepare-rest")).headers["idempotency-replayed"]).toBe("true");
    expect(await board()).toEqual(preview);
    await send(finish(preview), gm, "apply-rest");
    expect(character(hero).data.hp).toMatchObject({ current: first!.recovery!.hp.after });
    expect(character(hero).data.hitDicePools).toMatchObject([{ current: 1 }, { current: 0 }]);
    expect(character(ally).data.resources).toMatchObject({ sorceryPoints: { current: 4 }, sorcerousRestoration: { current: 0 } });
    expect(character(hero).data.notes).toBe("Secret telescope");
    expect((await post(finish(preview), gm, "apply-rest")).headers["idempotency-replayed"]).toBe("true");
    expect((await post(finish(preview))).statusCode).toBe(409);
    expect((await board())!).toMatchObject({ phase: "applied", appliedCount: 2, participants: [] });
  } finally { seat.close(); watcher.close(); }
});

it("finishes without spending for a silent owner or reusing a stale choice after a seat change", async () => {
  await invite();
  const alice = (await board(player))!;
  const chosen = reply(alice, hero, { hitDice: [{ className: "Wizard" }] });
  await send(chosen, player);
  const member = store.state.members.find(row => row.userId === player)!;
  member.id = "replacement";
  store.save();
  expect(await board(player)).toBeUndefined();
  const gmReview = (await board())!;
  expect(gmReview.participants[0]).toMatchObject({ stale: true });
  expect(gmReview.participants[0]!.choice).toBeUndefined();
  expect((await post(chosen, player)).statusCode).toBe(409);
  const request = prepare("short", gmReview.updatedAt);
  expect((await post(request)).statusCode).toBe(409);
  await send({ ...request, targets: [{ ...target(hero), skipStaleChoice: true }, target(ally)] });
  await send(finish((await board())!));
  expect(character(hero).data.hitDice).toMatchObject({ current: 3 });
  expect(character(hero).data.resources).toMatchObject({ secondWind: { current: 1 } });
  expect(character(ally).data.hitDice).toMatchObject({ current: 4 });
  expect(character(ally).data.resources).toMatchObject({ sorceryPoints: { current: 2 }, sorcerousRestoration: { current: 1 } });
});

it("allows omission of a changed character and rejects stale apply, malformed, cross-account and unauthorized operations", async () => {
  expect((await post(prepare(), player)).statusCode).toBe(403);
  expect((await post({ ...prepare(), expectedUserId: "other" })).statusCode).toBe(403);
  expect((await post({ ...prepare(), targets: [target(hero), target(hero)] })).statusCode).toBe(400);
  expect((await post({ ...prepare(), targets: [target("act_generic_demo")] })).statusCode).toBe(409);
  expect((await post({ ...prepare(), hitDice: [{ roll: 10 }] })).statusCode).toBe(400);
  await invite();
  character(ally).updatedAt = nextRevisionTimestamp(character(ally).updatedAt);
  store.save();
  await send({ ...prepare("short", (await board())!.updatedAt), targets: [target(hero)] });
  const single = (await board())!;
  expect(single.participants.map(row => row.actorId)).toEqual([hero]);
  await send(finish(single, "cancel"));
  expect((await post(finish(single))).statusCode).toBe(409);
  await send(prepare("long", (await board())!.updatedAt));
  const plan = (await board())!;
  character(ally).updatedAt = nextRevisionTimestamp(character(ally).updatedAt);
  store.save();
  const before = structuredClone(store.state.actors);
  expect((await post(finish(plan))).statusCode).toBe(409);
  expect(store.state.actors).toEqual(before);
});

it("keeps dead, defeated and zero HP characters out of both kinds of rest without partial writes", async () => {
  const original = structuredClone(character(ally).data);
  for (const update of [{ hp: { current: 0, max: 22 } }, { lifeState: "dead" }, { lifeState: "defeated" }, { conditions: ["dead"] }]) {
    character(ally).data = { ...original, ...update };
    store.save();
    for (const kind of ["short", "long"]) {
      const response = await post(prepare(kind));
      expect(response.statusCode, JSON.stringify(update) + response.body).toBe(409);
      expect(store.state.partyRests).toEqual([]);
      expect(character(hero).data.hp).toMatchObject({ current: 3 });
    }
  }
});

it("honors a safety pause, rolls back a failed save and triggers each actor's rest rule exactly once", async () => {
  const act = async (action: object) => {
    const response = await post({ ...action, expectedUpdatedAt: store.state.tableRules[0]?.updatedAt ?? null }, gm, randomUUID(), base + "/table-rules");
    expect(response.statusCode, response.body).toBe(200);
    return response.json().rules[0];
  };
  const rule = await act({ action: "create", rule: {
    name: "Dawn", mode: "automatic", repeat: true, effects: { notice: "The watch ends" }, trigger: { kind: "game", event: "longRest" },
  } });
  await act({ action: "arm", id: rule.id, previewKey: rule.preview.key });
  await send(prepare("long"));
  const plan = (await board())!;
  expect(plan.participants[1]!.recovery).toMatchObject({ hp: { before: 4, after: 27 }, effects: expect.arrayContaining(["Exhaustion reduced by 1"]) });
  const before = structuredClone(store.state.actors);
  const pause = await app.inject({ method: "POST", url: base + "/table-tools",
    headers: { "x-user-id": player, "idempotency-key": randomUUID() }, payload: { action: "pause.request" } });
  expect(pause.statusCode).toBe(200);
  expect((await post(finish(plan))).statusCode).toBe(409);
  expect(store.state.actors).toEqual(before);
  const resume = await app.inject({ method: "POST", url: base + "/table-tools",
    headers: { "x-user-id": gm, "idempotency-key": randomUUID() },
    payload: { action: "pause.resolve", expectedUpdatedAt: pause.json().pauseRequestedAt } });
  expect(resume.statusCode, resume.body).toBe(200);
  (store as RestStore).fail = true;
  expect((await post(finish(plan), gm, "recover-dawn")).statusCode).toBeGreaterThanOrEqual(500);
  expect(store.state.actors).toEqual(before);
  expect(store.state.tableRules[0]!.history).toHaveLength(0);
  await send(finish(plan), gm, "recover-dawn");
  expect((await post(finish(plan), gm, "recover-dawn")).headers["idempotency-replayed"]).toBe("true");
  expect(character(ally).data.hp).toMatchObject({ current: 27 });
  expect(character(ally).data.conditions).toMatchObject([{ id: "exhaustion", level: 1 }]);
  const ran = store.state.tableRules[0]!.history.filter(row => row.status === "ran");
  expect(ran.map(entry => entry.reason).sort()).toEqual(["Echo · Long rest", "Valen Ash · Long rest"]);
});

it("retains a review with fixed dice over SQLite restart but excludes consent from portable files", async () => {
  const dir = mkdtempSync(join(tmpdir(), "otte-rest-"));
  const file = join(dir, "state.sqlite");
  let host = new SqliteStateStore(file);
  try {
    await app.close();
    store = host;
    store.replace(party());
    app = await buildApp({ store });
    await invite();
    await send(reply((await board(player))!, hero, { hitDice: [{ className: "Fighter" }] }), player);
    const request = prepare("short", (await board())!.updatedAt);
    await send(request, gm, "sqlite-review");
    const review = (await board())!;
    const archive = makeArchive(store.state, campaignId);
    expect(archive.data.partyRests).toEqual([]);
    archive.data.partyRests = store.state.partyRests;
    expect(validateCampaignArchiveShape(archive, { maxAssetBytes: 100_000 })).toMatchObject({ ok: false });
    await app.close();
    host.close();
    store = host = new SqliteStateStore(file);
    app = await buildApp({ store });
    expect(await board()).toEqual(review);
    expect((await post(request, gm, "sqlite-review")).headers["idempotency-replayed"]).toBe("true");
    await send(finish(review));
    expect(character(hero).data.hp).toMatchObject({ current: review.participants[0]!.recovery!.hp.after });
  } finally {
    await app.close();
    host.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
