import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTimestamped, seedState, type Actor, type Item, type Combat, type CombatAction } from "@open-tabletop/core";
import { dnd5eSrdNaturalD20FromRollTerms } from "@open-tabletop/system-sdk";
import * as dice from "./fair-dice.js";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player";
const campaignId = "camp_demo", systemId = "dnd-5e-srd";
const base = "/api/v1/campaigns/" + campaignId;
const route = base + "/systems/" + systemId + "/actors/hero/roll";
const request = { rollId: "item-sword-attack", strike: true, consumeResources: true, targetActorId: "foe" };
const close: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (close.length) await close.pop()!();
});

async function duel(...rolls: number[]) {
  const fair = dice.rollFormulaWithFairness;
  const generated = vi.spyOn(dice, "rollFormulaWithFairness").mockImplementation((formula) => {
    const desired = formula.includes("d20") ? rolls.shift() : undefined;
    for (let i = 0; i < 500; i++) {
      const result = fair(formula, { serverSeed: "strike-" + i });
      if (!desired || dnd5eSrdNaturalD20FromRollTerms(result.rolled.terms) === desired) return result;
    }
    throw new Error("Test roll unavailable");
  });
  const state = seedState();
  function fighter(id: string, ownerUserId: string): Actor {
    return createTimestamped("act", { id, campaignId, systemId, ownerUserId, name: id, type: "character", permissions: {},
      data: { class: "Fighter", level: 1, attributes: { strength: 18, constitution: 10, dexterity: 10 }, hp: { current: 30, max: 30 } },
    });
  }
  const hero = fighter("hero", player);
  const foe = fighter("foe", gm);
  const blade: Item = createTimestamped("itm", { id: "sword", campaignId, systemId, actorId: hero.id, type: "item",
    name: "Moonblade", data: { category: "weapon", damage: "1d8", damageType: "slashing", ability: "strength", equipped: true } });
  const combat: Combat = createTimestamped("cmb", { id: "fight", campaignId, active: true, round: 1, turnIndex: 0,
    combatants: [hero, foe].map(({ id, name }, index) => ({ id: "turn-" + id, name, actorId: id, tokenId: "tok-" + id, initiative: 15 - index, defeated: false })) });
  state.combats = [combat];
  state.actors.push(hero, foe);
  state.items.push(blade);
  const store = new MemoryStateStore(state);
  const app = await buildApp({ store, rateLimit: { enabled: false } });
  close.push(() => app.close());
  const post = (url: string, payload: object, user = gm, key: string = randomUUID()) =>
    app.inject({ method: "POST", url, headers: { "x-user-id": user, "idempotency-key": key }, payload });
  const expectedUpdatedAt = hero.updatedAt;
  const key = randomUUID();
  function review(user = gm, options = {}) { return post(route, { ...request, ...options, prepare: true, expectedUpdatedAt }, user, key); }
  function apply(user = gm) { return post(route, { preparedPreviewKey: key, expectedUpdatedAt }, user, "commit-strike"); }
  function confirm(action: CombatAction) {
    return post("/api/v1/combats/fight/actions/" + action.id + "/confirm", {
      expectedUpdatedAt: action.expectedCombatUpdatedAt,
      expectedActorUpdatedAt: action.expectedActorUpdatedAt,
      expectedItemUpdatedAt: action.expectedItemUpdatedAt,
    }, gm, "confirm-strike");
  }
  function actor(id: string) { return store.state.actors.find((entry) => entry.id === id)!; }
  return { store, generated, actor, post, review, apply, confirm, key, expectedUpdatedAt };
}

describe("one reviewed weapon strike", () => {
  it("rolls no damage on a miss, records one attack and cannot reroll on retry", async () => {
    const t = await duel(1);
    const preview = await t.post(route, { ...request, preview: true });
    expect(preview.statusCode, preview.body.slice(0, 250)).toBe(200);
    expect(t.generated).not.toHaveBeenCalled();
    const ready = await t.review(player);
    expect(ready.statusCode, ready.body.slice(0, 250)).toBe(200);
    expect(ready.json().rolls).toHaveLength(1);
    expect(ready.json().resolution.action.metadata.criticalOutcomes[0].outcome).toBe("miss");
    const applied = await t.apply(player);
    expect(applied.statusCode, applied.body.slice(0, 250)).toBe(200);
    expect((await t.apply(player)).body).toBe(applied.body);
    expect(applied.json().combatAction).toBeUndefined();
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 });
    expect(t.generated).toHaveBeenCalledTimes(1);
    expect(t.store.state.rolls.filter((r) => r.actorId === "hero")).toHaveLength(1);
  });

  it("resolves critical dice, resistance, temporary HP, and the attack once and undoes both sheets", async () => {
    const t = await duel(20);
    const heroBefore = structuredClone(t.actor("hero").data);
    Object.assign(t.actor("foe").data, { resistance: ["slashing"], temporaryHitPoints: 1 });
    const ready = await t.review();
    expect(ready.statusCode, ready.body.slice(0, 350)).toBe(200);
    const result = ready.json();
    expect(result.rolls).toHaveLength(2);
    expect(result.rolls[1].formula).toMatch(/2d8/);
    expect(result.resolution.action.metadata.criticalOutcomes[0].finalCritical).toBe(true);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 });
    const applied = await t.apply();
    expect(applied.statusCode, applied.body.slice(0, 350)).toBe(200);
    expect(t.generated).toHaveBeenCalledTimes(2);
    expect(t.actor("foe").data).toMatchObject({ temporaryHitPoints: 0, hp: { current: 31 - Math.floor(result.rolls[1].total / 2) } });
    expect(t.actor("hero").data).not.toEqual(heroBefore);
    const follow = await t.post(route, { rollId: "item-sword-damage", targetActorId: "foe", applyEffect: true, prepare: true });
    expect(follow.statusCode).toBe(409);
    const { mutationId, ...revisions } = applied.json().undo;
    const undo = await t.post(base + "/dnd/rules-mutations/" + mutationId + "/undo", revisions);
    expect(undo.statusCode, undo.body.slice(0, 250)).toBe(200);
    expect(t.actor("hero").data).toEqual(heroBefore);
    expect(t.actor("foe").data).toMatchObject({ temporaryHitPoints: 1, hp: { current: 30 } });
  });

  it("keeps private saves off a player's receipt and applies them only after GM approval", async () => {
    const t = await duel(16, 1);
    const concentration = { rollId: "private-blessing", sourceActorId: "foe", targetActorIds: [], startedAt: t.actor("foe").updatedAt };
    Object.assign(t.actor("foe").data, { rulesEngine: { concentration } });
    t.store.state.items.push(createTimestamped("itm", { id: "private-amulet", campaignId, systemId, actorId: "foe",
      type: "item" as const, name: "Secret", data: { equipped: true } }));
    const ready = await t.review(player);
    expect(ready.statusCode, ready.body.slice(0, 350)).toBe(200);
    expect(ready.json().rolls).toHaveLength(2);
    expect(ready.json().preparation.rolledResults).toHaveLength(2);
    expect(ready.body).not.toMatch(/private-amulet|private-blessing|strike\.concentration/);
    expect((await t.review(player)).body).toBe(ready.body);
    expect(t.generated).toHaveBeenCalledTimes(3);
    const pending = await t.apply(player);
    expect(pending.statusCode, pending.body.slice(0, 350)).toBe(200);
    expect(pending.json().combatAction.status).toBe("pending_gm");
    expect(pending.body).not.toMatch(/private-amulet|private-blessing|strike\.concentration/);
    expect(t.actor("foe").data.rulesEngine).toHaveProperty("concentration");
    const action = t.store.state.combats[0]!.actions![0]!;
    expect(action.resolution).toHaveProperty("auditEvents", expect.arrayContaining([expect.objectContaining({ code: "strike.concentration" })]));
    const granted = await t.confirm(action);
    expect(granted.statusCode, granted.body.slice(0, 250)).toBe(200);
    expect((await t.confirm(action)).statusCode).toBe(200);
    expect(t.generated).toHaveBeenCalledTimes(3);
    expect(t.actor("foe").data.rulesEngine).not.toHaveProperty("concentration");
    const logs = t.store.state.rolls.filter((entry) => entry.actorId === "hero");
    expect(logs).toHaveLength(2);
    expect(logs[1]!.label).toMatch(/damage/i);
    expect(logs.map((roll) => dice.verifyDiceRollRecord(roll).verified)).toEqual([true, true]);
  });

  it("rejects invalid targets, client-supplied saves, non-weapon rolls, and unreviewed commits without rolling", async () => {
    const t = await duel();
    for (const invalid of [
      { targetActorId: "hero" }, { targetActorIds: ["hero"] }, { rollId: "item-sword-damage" },
      { rollId: "ability-strength" }, { saveOutcomes: { "foe:concentration": "failure" } },
      { strike: "yes" }, { effectChoice: "cold" }, { continuationId: "not-a-hit" },
    ]) {
      const response = await t.post(route, { ...request, ...invalid, prepare: true });
      expect(response.statusCode, response.body.slice(0, 250)).toBe(400);
    }
    expect((await t.post(route, request)).statusCode).toBe(409);
    t.store.state.combats[0]!.active = false;
    expect((await t.review()).statusCode).toBe(400);
    expect(t.generated).not.toHaveBeenCalled();
  });

  it.each(["commit", "approval"])("detects a newly equipped item before %s", async (phase) => {
    const t = await duel(18);
    const ready = await t.review(player);
    expect(ready.statusCode, ready.body.slice(0, 180)).toBe(200);
    if (phase === "approval") expect((await t.apply(player)).statusCode).toBe(200);
    t.store.state.items.push(createTimestamped("itm", { id: "new-shield", campaignId, systemId, actorId: "foe",
      type: "item" as const, name: "Shield", data: { equipped: true } }));
    const result = phase === "commit" ? await t.apply(player) : await t.confirm(t.store.state.combats[0]!.actions![0]!);
    expect(result.statusCode, result.body.slice(0, 150)).toBe(409);
    expect(t.actor("foe").data.hp).toEqual({ current: 30, max: 30 });
    expect(t.generated).toHaveBeenCalledTimes(2);
  });

  it("treats a knocked-out target as an automatic end to concentration and keeps linked targets private", async () => {
    const t = await duel(18);
    const linked = { ...t.actor("foe"), id: "hidden-ward", name: "Secret ward" };
    const concentration = { rollId: "private-blessing", sourceActorId: "foe", targetActorIds: [linked.id], startedAt: linked.updatedAt };
    Object.assign(t.actor("foe").data, { hp: { current: 2, max: 30 }, rulesEngine: { concentration } });
    linked.data = { conditions: ["blessed"], rulesEngine: { activeEffects: [{ ...concentration, id: "effect", ownedConditionIds: ["blessed"] }] } };
    t.store.state.actors.push(linked);
    const ready = await t.review(player);
    expect(ready.statusCode, ready.body.slice(0, 160)).toBe(200);
    expect(ready.body).not.toMatch(/hidden-ward|private-blessing|Secret ward/);
    const pending = await t.apply(player);
    expect(pending.body).not.toMatch(/hidden-ward|private-blessing|Secret ward/);
    const response = await t.confirm(t.store.state.combats[0]!.actions![0]!);
    expect(response.statusCode, response.body.slice(0, 160)).toBe(200);
    expect(t.generated).toHaveBeenCalledTimes(2);
    expect(t.actor("hidden-ward").data.conditions).toEqual([]);
    expect(t.actor("foe").data.rulesEngine).not.toHaveProperty("concentration");
    expect(t.actor("foe").data).toMatchObject({ hp: { current: 0 }, lifeState: "unconscious" });
    expect(t.store.state.combats[0]!.combatants[1]).toMatchObject({ defeated: false, deathSaveFailures: 0, conditions: ["unconscious"] });
  });
});
