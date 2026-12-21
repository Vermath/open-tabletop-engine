import { randomUUID } from "node:crypto";
import { createTimestamped, seedState, type Actor, type Combat, type Item } from "@open-tabletop/core";
import { dnd5eGearStack, dnd5eInventoryMetadata, dnd5eSrdCompendiumEntry } from "@open-tabletop/system-sdk";
import { afterEach, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { firstRest } from "./party-rest-plan.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player";
const campaignId = "camp_demo", systemId = "dnd-5e-srd";
const campaign = "/api/v1/campaigns/" + campaignId;
const path = campaign + "/systems/" + systemId + "/actors/hero/roll";
const rollId = "item-dose-healing";
let app: Awaited<ReturnType<typeof buildApp>>;
afterEach(async () => { await app?.close(); });

async function table(potionId = "potion-of-healing") {
  const state = seedState();
  function character(id: string, ownerUserId: string): Actor {
    return createTimestamped("act", {
      id, campaignId, systemId, ownerUserId, name: id, type: "character", permissions: {},
      data: {
        class: "Fighter", level: 3, hp: { current: 2, max: 30 }, hitDice: { current: 3, max: 3, size: "d10" },
        attributes: { strength: 14, dexterity: 12, constitution: 14, wisdom: 14, intelligence: 10, charisma: 10 },
      },
    });
  }
  const hero = character("hero", player);
  const ally = character("ally", gm);
  Object.assign(ally.data, { hp: { current: 0, max: 30 }, lifeState: "unconscious", conditions: ["unconscious"],
    deathSaves: { successes: 0, failures: 2 }, notes: "Secret constellation" });
  const healing = dnd5eSrdCompendiumEntry(potionId)!;
  const potion: Item = createTimestamped("itm", {
    id: "dose", campaignId, systemId, actorId: hero.id, type: "item", name: healing.name,
    data: { ...dnd5eGearStack(healing.data, 2, "items"), compendiumId: healing.id },
  });
  const active: Combat = createTimestamped("cmb", {
    id: "rescue", campaignId, round: 1, turnIndex: 0, active: true,
    combatants: [hero, ally].map(({ id, name }, index) => ({
      id: "turn-" + id, actorId: id, tokenId: "tok-" + id, name, initiative: 15 - index, defeated: false,
    })),
  });
  state.combats = [active];
  state.actors.push(hero, ally);
  state.items.push(potion, { ...potion, id: "hidden-amulet", name: "Hidden amulet", actorId: ally.id, data: {} });
  const store = new MemoryStateStore(state);
  app = await buildApp({ store, rateLimit: { enabled: false } });
  const post = (url: string, payload: object, key: string = randomUUID(), user = player) =>
    app.inject({ url, method: "POST", headers: { "x-user-id": user, "idempotency-key": key }, payload });
  const actor = (id = "hero") => store.state.actors.find(row => row.id === id)!;
  const item = () => store.state.items.find(row => row.id === "dose")!;
  const count = () => dnd5eInventoryMetadata(item()).quantity;
  const expectedUpdatedAt = actor().updatedAt;
  const prepare = (targetActorId = hero.id, overrides = {}) => post(path, {
    expectedUpdatedAt, rollId, consumeResources: true, applyEffect: true, targetActorId, prepare: true, commit: false, ...overrides,
  }, "choose-dose");
  const use = () => post(path, { preparedPreviewKey: "choose-dose", expectedUpdatedAt }, "use-dose");
  return { store, actor, item, count, post, prepare, use };
}

async function invisibleHero() {
  const t = await table("potion-of-invisibility");
  const tracker = () => t.store.state.combats.find(row => row.id === "rescue")!;
  tracker().combatants[0]!.conditions = ["prone"];
  tracker().combatants[1]!.conditions = ["invisible:600"];
  t.store.save();
  const ready = await t.prepare("hero", { rollId: "item-dose-effect" });
  expect(ready.statusCode, ready.body.slice(0, 200)).toBe(200);
  const used = await t.use();
  expect(used.statusCode, used.body.slice(0, 200)).toBe(200);
  expect(tracker().combatants[0]!.conditions).toEqual(["prone", "invisible:600"]);
  const actor = t.actor();
  const before = tracker().updatedAt;
  const expectedUpdatedAt = actor.updatedAt;
  const expectClear = () => {
    expect(t.actor().data.conditions).toEqual([]);
    expect(t.actor().data.rulesEngine).toMatchObject({ activeEffects: [] });
    expect(tracker().updatedAt).not.toBe(before);
    expect(tracker().combatants.map(row => row.conditions)).toEqual([["prone"], ["invisible:600"]]);
    expect(t.count()).toBe(1);
  };
  return { ...t, tracker, before, expectedUpdatedAt, expectClear };
}

it("clears only the owner's potion marker after confirming both revisions, exactly once", async () => {
  const t = await invisibleHero();
  const rules = t.actor().data.rulesEngine as { activeEffects: Array<{ id: string }> };
  const id = rules.activeEffects[0]!.id;
  const end = (expectedCombatUpdatedAt?: string, key: string = randomUUID()) => app.inject({
    method: "PATCH", url: "/api/v1/actors/hero", headers: { "x-user-id": player, "idempotency-key": key },
    payload: { expectedUpdatedAt: t.expectedUpdatedAt, endPotionEffect: { expectedUserId: player, id, confirm: true, expectedCombatUpdatedAt } },
  });
  expect((await end()).statusCode).toBe(409);
  expect((await end(t.tracker().createdAt)).statusCode).toBe(409);
  expect(t.actor().updatedAt).toBe(t.expectedUpdatedAt);
  expect(t.tracker().updatedAt).toBe(t.before);
  const result = await end(t.before, "dismiss-potion");
  expect(result.statusCode, result.body.slice(0, 250)).toBe(200);
  t.expectClear();
  const after = t.tracker().updatedAt;
  expect((await end(t.before, "dismiss-potion")).headers["idempotency-replayed"]).toBe("true");
  expect(t.tracker().updatedAt).toBe(after);
});

it.each(["short", "long"])("ends tracked Invisibility after an individually reviewed %s rest", async restType => {
  const t = await invisibleHero();
  const base = path.slice(0, -"/roll".length);
  const review = async () => {
    const response = await t.post(base + "/rules-preview", { operation: "rest", prepare: true, restType });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(200);
    const { preparation, status, blockers } = response.json();
    expect(status, JSON.stringify(blockers)).toBe("ready");
    expect(preparation.combatUpdatedAt).toBe(t.tracker().updatedAt);
    return { expectedUpdatedAt: t.expectedUpdatedAt, preparedPreviewKey: preparation.preparedPreviewKey };
  };
  const stale = await review();
  t.tracker().updatedAt = nextRevisionTimestamp(t.before);
  t.store.save();
  expect((await t.post(base + "/rest", stale)).statusCode).toBe(409);
  expect(t.actor().updatedAt).toBe(t.expectedUpdatedAt);
  const applied = await t.post(base + "/rest", await review());
  expect(applied.statusCode, applied.body.slice(0, 250)).toBe(200);
  t.expectClear();
});

it.each(["short", "long", "stale"])("synchronizes a GM-reviewed party rest with a tracked potion · %s", async mode => {
  const t = await invisibleHero();
  const send = (payload: object) => t.post(campaign + "/party-rest", { expectedUserId: gm, ...payload }, randomUUID(), gm);
  const prepared = await send({
    action: "prepare", expectedUpdatedAt: firstRest, restType: mode === "stale" ? "long" : mode,
    targets: [{ actorId: "hero", expectedActorUpdatedAt: t.expectedUpdatedAt }],
  });
  expect(prepared.statusCode, prepared.body.slice(0, 250)).toBe(200);
  const plan = t.store.state.partyRests.find(row => row.campaignId === campaignId)!;
  if (mode === "stale") {
    t.tracker().updatedAt = nextRevisionTimestamp(t.before);
    t.store.save();
  }
  const applied = await send({ action: "apply", id: plan.id, expectedUpdatedAt: plan.updatedAt });
  if (mode === "stale") {
    expect(applied.statusCode).toBe(409);
    expect(t.actor().updatedAt).toBe(t.expectedUpdatedAt);
    expect(t.tracker().combatants[0]!.conditions).toEqual(["prone", "invisible:600"]);
    return;
  }
  expect(applied.statusCode, applied.body.slice(0, 250)).toBe(200);
  t.expectClear();
});

it("commits the prepared healing die total and dose once, then undoes the item, HP and Bonus Action together", async () => {
  const t = await table();
  const before = structuredClone(t.actor().data);
  const receipt = await t.prepare();
  expect(receipt.statusCode, receipt.body.slice(0, 260)).toBe(200);
  const preview = receipt.json();
  expect(preview.preparation.revisions.itemUpdatedAt).toEqual({ dose: t.item().updatedAt });
  expect(preview.resolution.resourceConsumption).toMatchObject([{ type: "itemQuantity", key: "dose", amount: 1, remaining: 1 }]);
  expect(preview.rolls[0].formula).toBe("2d4+2");
  expect(t.count()).toBe(2);
  expect(t.actor().data).toEqual(before);
  const used = await t.use();
  expect(used.statusCode, used.body.slice(0, 260)).toBe(200);
  expect((await t.use()).body).toBe(used.body);
  expect(t.store.state.rolls.filter(row => row.actorId === "hero")).toHaveLength(1);
  expect(t.count()).toBe(1);
  expect(used.json().resolution.itemUpdates).toMatchObject([{ id: "dose", updatedAt: t.item().updatedAt }]);
  expect(t.actor().data).toMatchObject({
    hp: { current: 2 + preview.rolls[0].total }, rulesEngine: { actionEconomy: { bonusActions: { rescue: { rollId } } } },
  });
  const second = await t.post(path, { rollId, consumeResources: true, applyEffect: true, prepare: true });
  expect(second.statusCode).toBe(409);
  expect(second.body).toContain("Bonus Action");
  expect(t.count()).toBe(1);
  const { mutationId, ...revisions } = used.json().undo;
  const undoPath = campaign + "/dnd/rules-mutations/" + mutationId + "/undo";
  expect((await t.post(undoPath, revisions)).statusCode).toBe(403);
  const undo = await t.post(undoPath, revisions, "gm-undo-dose", gm);
  expect(undo.statusCode, undo.body.slice(0, 260)).toBe(200);
  expect(t.actor().data).toEqual(before);
  expect(t.count()).toBe(2);
});

it("lets the owner undo a drink outside combat without managing combat", async () => {
  const t = await table();
  t.store.state.combats = [];
  t.store.save();
  const before = structuredClone(t.actor().data);
  const review = await t.prepare();
  expect(review.statusCode, review.body.slice(0, 260)).toBe(200);
  const use = await t.use();
  expect(use.statusCode, use.body.slice(0, 260)).toBe(200);
  expect(use.json().resolution.resourceConsumption).toMatchObject([{ label: "Potion of Healing", remaining: 1 }]);
  expect(t.count()).toBe(1);
  const { mutationId, ...revisions } = use.json().undo;
  expect(revisions.expectedCombatUpdatedAt).toBeUndefined();
  const undo = await t.post(campaign + "/dnd/rules-mutations/" + mutationId + "/undo", revisions);
  expect(undo.statusCode, undo.body.slice(0, 260)).toBe(200);
  expect(t.actor().data).toEqual(before);
  expect(t.count()).toBe(2);
});

it("requires GM confirmation before administering a dose to another seat and hides its private item revisions", async () => {
  const t = await table();
  const review = await t.prepare("ally");
  expect(review.statusCode, review.body.slice(0, 260)).toBe(200);
  expect(review.body).not.toMatch(/hidden-amulet|Hidden amulet|Secret constellation/);
  expect(review.json().preparation.revisions.itemUpdatedAt).toEqual({ dose: t.item().updatedAt });
  const pending = await t.use();
  expect(pending.statusCode, pending.body.slice(0, 260)).toBe(200);
  expect(pending.body).not.toMatch(/hidden-amulet|Hidden amulet|Secret constellation/);
  expect(pending.json().combatAction.status).toBe("pending_gm");
  expect(t.count()).toBe(2);
  expect(t.actor("ally").data.hp).toMatchObject({ current: 0 });
  const request = t.store.state.combats[0]!.actions![0]!;
  const grant = () => t.post("/api/v1/combats/rescue/actions/" + request.id + "/confirm", {
    expectedUpdatedAt: request.expectedCombatUpdatedAt, expectedActorUpdatedAt: request.expectedActorUpdatedAt,
    expectedItemUpdatedAt: request.expectedItemUpdatedAt,
  }, "confirm-dose", gm);
  const result = await grant();
  expect(result.statusCode, result.body.slice(0, 260)).toBe(200);
  expect((await grant()).body).toBe(result.body);
  expect(t.count()).toBe(1);
  expect(t.actor("ally").data).toMatchObject({
    hp: { current: review.json().rolls[0].total }, deathSaves: { successes: 0, failures: 0 }, lifeState: "conscious", conditions: [],
  });
  expect(t.actor().data).toMatchObject({ rulesEngine: { actionEconomy: { bonusActions: { rescue: { rollId } } } } });
});

it("rejects cost bypass, duplicate targets, out-of-date gear and unauthorized use without an action or expenditure", async () => {
  const t = await table();
  const input = { rollId, consumeResources: true, applyEffect: true, prepare: true };
  expect((await t.post(path, { ...input, consumeResources: false })).statusCode).toBe(409);
  expect((await t.post(path, { ...input, targetActorIds: ["hero", "ally"] })).statusCode).toBe(409);
  expect((await t.post(path.replace("hero", "ally"), { ...input, rollId: "item-hidden-amulet-effect" })).statusCode).toBe(403);
  const review = await t.prepare();
  expect(review.statusCode).toBe(200);
  t.item().updatedAt = nextRevisionTimestamp(t.item().updatedAt);
  t.store.save();
  expect((await t.use()).statusCode).toBe(409);
  expect(t.count()).toBe(2);
  expect(t.actor().data.hp).toMatchObject({ current: 2 });
  expect(t.actor().data.rulesEngine).toBeUndefined();
});

it.each([player, gm])("allows only the current owner or GM to end a confirmed active drink without refunding it · %s", async user => {
  const t = await table("potion-of-resistance");
  const review = await t.prepare("hero", { rollId: "item-dose-effect", effectChoice: "fire" });
  expect(review.statusCode, review.body.slice(0, 260)).toBe(200);
  const used = await t.use();
  expect(used.statusCode, used.body.slice(0, 260)).toBe(200);
  const actor = t.actor();
  const rules = actor.data.rulesEngine as { activeEffects: Array<{ id: string }> };
  expect(rules.activeEffects).toMatchObject([{ resistance: ["fire"], expiresAtRound: 601, potionCombatId: "rescue" }]);
  const id = rules.activeEffects[0]!.id;
  const command = { id, confirm: true, expectedUserId: user };
  const payload = { expectedUpdatedAt: actor.updatedAt, endPotionEffect: command };
  const patch = (input: object, key: string = randomUUID(), actorId = actor.id) => app.inject({
    method: "PATCH", url: "/api/v1/actors/" + actorId, headers: { "x-user-id": user, "idempotency-key": key }, payload: input,
  });
  if (user === player) {
    expect((await patch({ ...payload, expectedUpdatedAt: t.actor("ally").updatedAt }, randomUUID(), "ally")).statusCode).toBe(403);
  }
  expect((await patch({ ...payload, endPotionEffect: { ...command, expectedUserId: "other" } })).statusCode).toBe(403);
  expect((await patch({ ...payload, name: "unrelated edit" })).statusCode).toBe(400);
  expect((await patch({ ...payload, endPotionEffect: { ...command, confirm: false } })).statusCode).toBe(400);
  expect((await patch({ ...payload, endPotionEffect: { ...command, id: "another" } })).statusCode).toBe(409);
  expect((await patch({ ...payload, expectedUpdatedAt: actor.createdAt })).statusCode).toBe(409);
  expect(t.actor().updatedAt).toBe(payload.expectedUpdatedAt);
  const result = await patch(payload, "end-dose");
  expect(result.statusCode, result.body.slice(0, 260)).toBe(200);
  expect((await patch(payload, "end-dose")).body).toBe(result.body);
  expect((await patch(payload)).statusCode).toBe(409);
  expect(t.actor().data).toMatchObject({ rulesEngine: {
    activeEffects: [], actionEconomy: { bonusActions: { rescue: { rollId: "item-dose-effect" } } },
  } });
  expect(t.count()).toBe(1);
  expect(t.store.state.auditLogs.filter(row => row.action === "actor.potionEnded")).toHaveLength(1);
  if (user === player) {
    t.actor().ownerUserId = gm;
    t.store.save();
    const revoked = await patch(payload, "end-dose");
    expect(revoked.statusCode).toBe(403);
    expect(revoked.body).not.toContain("rulesEngine");
  }
});
