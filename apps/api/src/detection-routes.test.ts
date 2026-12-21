import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DetectionReview } from "@open-tabletop/api-contracts";
import { createTimestamped, makeArchive, seedState } from "@open-tabletop/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore, type StateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const hero = "tok_valen";
const hidden = "tok_listener";
const campaign = "camp_demo";
const route = (id: string) => "/api/v1/campaigns/camp_demo/tokens/" + id + "/detection";
let store: StateStore;
let app: Awaited<ReturnType<typeof buildApp>>;
const get = (id: string, user = player) => app.inject({ url: route(id), headers: { "x-user-id": user } });
const post = (id: string, payload: object, user = player, key: string = randomUUID()) => app.inject({
  url: route(id), method: "POST", payload, headers: { "x-user-id": user, "idempotency-key": key },
});
const read = async (id: string, user = player) => {
  const response = await get(id, user);
  expect(response.statusCode, response.body).toBe(200);
  expect(response.headers["cache-control"]).toContain("no-store");
  return response.json<DetectionReview>();
};
const act = async (id: string, action: string, user = player, dc?: number) => {
  const revision = (await read(id, user)).revision;
  const result = await post(id, { action, revision, dc }, user);
  expect(result.statusCode, result.body).toBe(200);
  expect(result.json()).toEqual({ updated: true });
  return read(id, user);
};
const actor = () => store.state.actors.find(row => row.id === "act_valen")!;
const token = () => store.state.tokens.find(row => row.id === hero)!;

async function socket(userId: string) {
  await app.ready();
  const client = new Socket();
  const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + userId, wsUpgradeContext(client));
  const events: object[] = [];
  ws.on("message", (raw: unknown) => {
    const event = JSON.parse(String(raw));
    if (event.type === "detection.updated") events.push(event);
  });
  return { events, close() { ws.terminate(); client.destroy(); } };
}

beforeEach(async () => {
  store = new MemoryStateStore(seedState());
  const scene = store.state.scenes.find(row => row.id === token().sceneId)!;
  scene.visibilityMode = "dynamic";
  scene.fog = [];
  scene.walls = [{ id: "wall", x1: 275, x2: 275, y1: 0, y2: 800, blocksMovement: true, blocksVision: true, kind: "wall" }];
  store.state.actors.push(
    { ...structuredClone(actor()), id: "watcher", name: "Watch captain", type: "npc", ownerUserId: undefined },
    { ...structuredClone(actor()), id: "second", name: "Companion" },
  );
  store.state.tokens.push(
    { ...token(), id: hidden, x: 390, hidden: true, actorId: "watcher", name: "Secret captain" },
    { ...token(), id: "second", x: 200, actorId: "second", name: "Companion", visionRadius: 250 },
  );
  store.save();
  app = await buildApp({ store, rateLimit: { enabled: false } });
});

afterEach(async () => { await app?.close(); });

it("keeps private checks out of other seats, ordinary roll history and campaign archives", async () => {
  const host = await socket(gm);
  const guest = await socket(player);
  try {
    const before = await read(hero);
    const ordinary = [store.state.rolls.length, store.state.chat.length];
    const view = await act(hidden, "setDc", gm, 10);
    expect(view).toMatchObject({ canJudge: true, dc: 10, hide: { total: 10 } });
    expect(view.hide?.roll).toBeUndefined();
    await vi.waitFor(() => expect(host.events).toHaveLength(1));
    expect(guest.events).toEqual([]);
    expect(await read(hero)).toEqual(before);
    const blocked = await get(hidden);
    expect(blocked.statusCode).toBe(404);
    expect(blocked.json()).toEqual((await get("missing")).json());
    expect((await post(hidden, { action: "search", revision: view.revision })).statusCode).toBe(404);
    expect((await post(hero, { action: "setDc", revision: before.revision, dc: 15 })).statusCode).toBe(403);
    expect((await post(hero, { action: "hide", revision: before.revision, observers: ["watcher"] })).statusCode).toBe(400);
    const personal = await act(hero, "hide");
    expect(personal).toMatchObject({ canJudge: false, hide: { roll: { formula: "1d20+1" } } });
    expect(personal.observers).toBeUndefined();
    expect(personal.dc).toBe(personal.hide!.total >= 15 ? personal.hide!.total : undefined);
    expect(token().hidden).toBe(false);
    await vi.waitFor(() => expect(guest.events).toHaveLength(1));
    await vi.waitFor(() => expect(host.events).toHaveLength(2));
    expect(guest.events[0]).toMatchObject({ payload: {} });
    expect(host.events.at(-1)).toMatchObject({ payload: { playerCheck: "Valen Ash" } });
    expect(JSON.stringify([personal, host.events, guest.events])).not.toMatch(/Secret captain|watcher|tok_listener|fairness|serverSeed/);
    expect([store.state.rolls.length, store.state.chat.length]).toEqual(ordinary);
    const archive = makeArchive(store.state, campaign);
    expect(archive.data.detectionChecks).toEqual([]);
    archive.data.detectionChecks = store.state.detectionChecks;
    expect(validateCampaignArchiveShape(archive, { maxAssetBytes: 100_000 })).toMatchObject({ ok: false });
  } finally { host.close(); guest.close(); }
});

it("separates token sight from a shared player's map and compares passive and fresh Search without revealing", async () => {
  const first = await act(hidden, "setDc", gm, 10);
  expect(first.observers?.find(row => row.name === "Valen Ash")).toMatchObject({
    clearRays: 5, passive: { score: 10 }, noticedBy: "passive", ownerWouldSee: true,
  });
  expect(first.observers?.find(row => row.name === "Companion")).toMatchObject({
    clearRays: 0, sightNotes: expect.arrayContaining(["Outside individual sight"]), ownerWouldSee: true,
  });
  const easy = await act(hidden, "setDc", gm, 1);
  expect(easy.observers?.[0]?.search).toBeUndefined();
  const search = await act(hero, "search");
  expect(search.matches).toBeUndefined();
  expect((await read(hero, gm)).matches).toContainEqual({ name: "Secret captain", dc: 1, noticedBy: "both" });
  const current = await read(hidden, gm);
  expect(current.observers?.find(row => row.name === "Valen Ash")).toMatchObject({ search: search.search, noticedBy: "both" });
  expect(store.state.tokens.find(row => row.id === hidden)!.hidden).toBe(true);
  token().updatedAt = "2099-03-01T00:00:00.000Z";
  token().x += 5;
  const older = (await read(hidden, gm)).observers?.find(row => row.name === "Valen Ash");
  expect(older).toMatchObject({ staleSearch: true, noticedBy: "passive" });
  expect(older?.search).toBeUndefined();
  actor().data.conditions = [{ id: "unconscious" }];
  expect((await read(hero, gm)).matches).toEqual([]);
  expect((await read(hidden, gm)).observers?.map(row => row.name)).not.toContain("Valen Ash");
  expect((await act(hidden, "endHide", gm)).observers).toBeUndefined();
});

it("uses skill advantage and disadvantage once, combines armor and honors named overrides", async () => {
  const effects = (...kinds: string[]) => {
    actor().data.rulesEngine = { activeEffects: kinds.map(kind => ({ kind: "tableModifier", modifier: { kind, roll: "check", until: "combatEnd" } })) };
  };
  effects("advantage", "advantage");
  store.state.items.push(createTimestamped("itm", {
    actorId: actor().id, campaignId: campaign, name: "Loud plate", type: "armor", systemId: actor().systemId,
    data: { armorBase: 18, dexBonus: false, stealthDisadvantage: true, equipped: true },
  }));
  const keen = await read(hero);
  expect(keen.passive).toMatchObject({ base: 10, score: 15, adjustment: 5 });
  const sheet = async () => {
    const result = await app.inject({ url: "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/act_valen/sheet",
      headers: { "x-user-id": player } });
    expect(result.statusCode, result.body).toBe(200);
    return result.json();
  };
  expect((await sheet()).data.passivePerception).toBe(15);
  expect(keen.stealth).toMatchObject({ formula: "1d20+1", sources: expect.arrayContaining(["Disadvantage from Loud plate"]) });
  effects("disadvantage");
  expect((await read(hero)).passive).toMatchObject({ base: 10, score: 5, adjustment: -5 });
  effects("advantage", "disadvantage");
  expect((await read(hero)).passive.adjustment).toBe(0);
  effects();
  expect((await read(hero)).stealth.formula).toBe("2d20kl1+1");
  expect((await sheet()).quickRolls).toContainEqual(expect.objectContaining({ id: "skill-stealth", formula: "2d20kl1+1" }));
  for (const [fieldId, effectiveValue] of [["passive-perception", 17], ["skill.stealth", "15"]] as const) {
    const response = await app.inject({
      method: "POST", url: "/api/v1/campaigns/camp_demo/actors/act_valen/calculation-overrides",
      headers: { "x-user-id": gm, "idempotency-key": randomUUID() },
      payload: { fieldId, effectiveValue, reason: "Quiet cloak", expectedActorUpdatedAt: actor().updatedAt, source: "gm_manual" },
    });
    expect(response.statusCode, response.body).toBe(201);
  }
  const result = await act(hero, "hide");
  expect(result.passive.score).toBe(17);
  expect((await sheet()).data.passivePerception).toBe(17);
  expect((await sheet()).quickRolls).toContainEqual(expect.objectContaining({ id: "skill-stealth", formula: "15" }));
  expect(result.passive.sources.join(" ")).toContain("Quiet cloak");
  expect(result.hide?.roll?.sources.join(" ")).toContain("Quiet cloak");
  expect(result.dc).toBe(15);
  expect((await act(hero, "endHide")).dc).toBeUndefined();
});

it("rejects stale and unauthorized requests, replays without rerolling and clears state on ownership changes", async () => {
  const original = await read(hero);
  const payload = { action: "search", revision: original.revision };
  const first = await post(hero, payload, player, "same-search");
  expect(first.statusCode, first.body).toBe(200);
  const checked = await read(hero);
  const second = await post(hero, payload, player, "same-search");
  expect(second.headers["idempotency-replayed"]).toBe("true");
  expect(await read(hero)).toEqual(checked);
  expect((await post(hero, payload)).statusCode).toBe(409);
  expect((await post(hero, { action: "endSearch", revision: checked.revision }, player, "same-search")).statusCode).toBe(409);
  actor().ownerUserId = gm;
  store.save();
  expect((await post(hero, payload, player, "same-search")).statusCode).toBe(404);
  expect((await read(hero, gm)).search).toBeUndefined();
});

function beginTurn() {
  const combat = createTimestamped("combat", {
    campaignId: campaign, active: true, round: 1, turnIndex: 0,
    combatants: [
      { id: "scout-turn", tokenId: hero, actorId: actor().id, name: actor().name, initiative: 17, defeated: false },
      { id: "unknown-turn", tokenId: hidden, actorId: "watcher", name: "Secret captain", initiative: 10, hidden: true, defeated: false },
    ],
  });
  store.state.combats.push(combat);
  store.save();
  return combat;
}

it("offers an explicit turn cost, shares the ordinary action ledger, and spends only once", async () => {
  const combat = beginTurn();
  const view = await read(hero);
  expect(view.turn).toEqual({ round: 1 });
  expect(JSON.stringify(view)).not.toMatch(/unknown-turn|turnIndex|Secret captain/);
  const ordinary = await act(hero, "search");
  expect(ordinary.turn?.actionBlocked).toBeUndefined();
  const payload = { action: "hide", revision: ordinary.revision, spend: "action" };
  const prior = actor().updatedAt;
  const committed = await post(hero, payload, player, "hide-this-turn");
  expect(committed.statusCode, committed.body).toBe(200);
  const paid = await read(hero);
  expect(paid.turn?.actionBlocked).toMatch(/Action already used/i);
  expect(paid.hide?.spent).toBe("action");
  expect(actor().updatedAt).not.toBe(prior);
  expect(store.state.dndRulesMutations[0]).toMatchObject({ kind: "action", status: "applied", committedByUserId: player });
  expect(JSON.stringify(actor().data.rulesEngine)).not.toMatch(/Secret captain|detection|skill-stealth|faces/);
  expect((await post(hero, payload, player, "hide-this-turn")).headers["idempotency-replayed"]).toBe("true");
  expect((await post(hero, { action: "search", revision: paid.revision, spend: "action" })).statusCode).toBe(409);
  expect((await post(hero, { action: "hide", revision: paid.revision, spend: "bonusAction" })).statusCode).toBe(409);
  expect(await read(hero)).toEqual(paid);
  expect((await act(hero, "endHide")).turn?.actionBlocked).toBeTruthy();
  expect(store.state.combats[0]?.updatedAt).toEqual(combat.updatedAt);
});

it("supports Cunning Action for Rogue 2, but blocks bonus Search, changed turns and incapacitation", async () => {
  Object.assign(actor().data, { class: "Rogue", level: 2 });
  beginTurn();
  const ready = await read(hero);
  expect(ready.turn?.cunningAction).toEqual({});
  expect((await post(hero, { action: "search", revision: ready.revision, spend: "bonusAction" })).statusCode).toBe(400);
  const paid = await post(hero, { action: "hide", revision: ready.revision, spend: "bonusAction" });
  expect(paid.statusCode, paid.body).toBe(200);
  const next = await read(hero);
  expect(next.hide?.spent).toBe("bonusAction");
  expect(next.turn?.cunningAction?.blocked).toMatch(/Bonus Action already used/i);
  expect(next.turn?.actionBlocked).toBeUndefined();
  store.state.combats[0]!.round++;
  store.save();
  expect((await post(hero, { action: "search", revision: next.revision, spend: "action" })).statusCode).toBe(409);
  actor().data.conditions = [{ id: "incapacitated" }];
  store.save();
  const blocked = await read(hero);
  expect(blocked.turn?.actionBlocked).toMatch(/incapacitated/i);
  expect(blocked.turn?.cunningAction?.blocked).toMatch(/incapacitated/i);
  expect((await post(hero, { action: "search", revision: blocked.revision, spend: "action" })).statusCode).toBe(409);
  expect((await read(hero)).search).toBeUndefined();
});

it("does not disclose an unseen combatant's private check or offer its turn to another token", async () => {
  const combat = beginTurn();
  const guest = await socket(player);
  const host = await socket(gm);
  try {
    combat.turnIndex = 1;
    store.save();
    const before = await read(hero);
    expect(before.turn).toBeUndefined();
    const view = await read(hidden, gm);
    expect(view.turn).toEqual({ round: 1 });
    expect((await post(hidden, { action: "hide", revision: view.revision, spend: "action" }, gm)).statusCode).toBe(200);
    await vi.waitFor(() => expect(host.events).toHaveLength(1));
    expect(host.events[0]).toMatchObject({ payload: { refreshSheet: true } });
    expect(guest.events).toEqual([]);
    expect(await read(hero)).toEqual(before);
    expect((await post(hero, { action: "search", revision: before.revision, spend: "action" })).statusCode).toBe(409);
  } finally { host.close(); guest.close(); }
});

it("persists active checks over a SQLite restart, then clears them with the token", async () => {
  const dir = mkdtempSync(join(tmpdir(), "otte-detection-"));
  const file = join(dir, "state.sqlite");
  let host = new SqliteStateStore(file);
  try {
    await app.close();
    store = host;
    app = await buildApp({ store });
    const result = await act(hero, "search");
    await app.close();
    host.close();
    store = host = new SqliteStateStore(file);
    app = await buildApp({ store });
    expect(await read(hero)).toEqual(result);
    const removed = await app.inject({
      method: "DELETE", url: "/api/v1/tokens/tok_valen?expectedUpdatedAt=" + encodeURIComponent(token().updatedAt),
      headers: { "x-user-id": gm, "idempotency-key": "delete-hero" },
    });
    expect(removed.statusCode, removed.body).toBe(200);
    expect(store.state.detectionChecks).toEqual([]);
  } finally { await app.close(); host.close(); rmSync(dir, { recursive: true, force: true }); }
});
