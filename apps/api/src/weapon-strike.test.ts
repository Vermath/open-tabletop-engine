import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createTimestamped } from "@open-tabletop/core";
import { dnd5eSrdMonsterActorData } from "@open-tabletop/system-sdk";
import * as dice from "./fair-dice.js";
import { base, campaignId, duel, gm, player, request, route, systemId } from "./fixtures/strike-duel.js";

describe("one reviewed weapon strike", () => {
  it("uses the monster's own critical and damage roll, never an equipped player weapon", async () => {
    const t = await duel(20);
    Object.assign(t.actor("hero"), { type: "monster", data: dnd5eSrdMonsterActorData("ogre")! });
    const prepared = await t.review(gm, { rollId: "monster-greatclub-attack" });
    expect(prepared.statusCode, prepared.body.slice(0, 300)).toBe(200);
    const receipt = prepared.json();
    expect(receipt.rolls).toHaveLength(2);
    expect(receipt.resolution.effects).toContainEqual(expect.objectContaining({
      targetActorId: "foe", type: "damage", damageType: "bludgeoning", amount: receipt.rolls[1].total,
    }));
    expect(receipt.resolution.action.metadata.criticalOutcomes[0].finalCritical).toBe(true);
    const applied = await t.apply();
    expect(applied.statusCode, applied.body.slice(0, 200)).toBe(200);
    expect(t.actor("foe").data.hp).toMatchObject({ current: Math.max(0, 30 - receipt.rolls[1].total) });
    expect(t.generated).toHaveBeenCalledTimes(2);
  });

  it("requires a separate ruling when a monster's hit has a rider or mixed damage", async () => {
    const t = await duel(20);
    for (const [id, name] of [["wolf", "bite"], ["adult-red-dragon", "rend"]] as const) {
      Object.assign(t.actor("hero"), { type: "monster", data: dnd5eSrdMonsterActorData(id)! });
      const response = await t.post(route, { ...request, rollId: "monster-" + name + "-attack", prepare: true });
      expect(response.statusCode).toBe(400);
      expect(response.json().message).toMatch(/one damage type/);
    }
    expect(t.generated).not.toHaveBeenCalled();
  });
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

it("resolves Light extra strike damage from the new hit ticket without charging a second Action", async () => {
  const t = await duel(1, 20);
  const blade = t.store.state.items.find((row) => row.id === "sword")!;
  Object.assign(blade.data, { weaponKind: "melee", properties: ["light"] });
  t.store.state.items.push({ ...structuredClone(blade), id: "other", name: "Off hand" });
  const opening = await t.review();
  expect(opening.statusCode).toBe(200);
  expect((await t.apply()).statusCode).toBe(200);
  const expectedUpdatedAt = t.actor("hero").updatedAt;
  const preparedPreviewKey = randomUUID();
  const ready = await t.post(route, { ...request, expectedUpdatedAt, prepare: true, rollId: "item-other-attack",
    lightExtraAttack: true }, gm, preparedPreviewKey);
  expect(ready.statusCode, ready.body.slice(0, 200)).toBe(200);
  const { rolls, resolution } = ready.json();
  expect(rolls[1].formula).toBe("2d8");
  expect(resolution.action).toMatchObject({ kind: "bonusAction", ledger: { actionsUsed: 1, lightExtraAttack: "bonus" } });
  const saved = await t.post(route, { preparedPreviewKey, expectedUpdatedAt });
  expect(saved.statusCode, saved.body.slice(0, 200)).toBe(200);
  expect(t.actor("foe").data.hp).toMatchObject({ current: 30 - rolls[1].total });
  expect(t.generated).toHaveBeenCalledTimes(3);
});

it("applies Great Weapon Fighting to critical weapon dice before resistance and leaves the original roll verifiable", async () => {
  const t = await duel(20);
  const blade = t.store.state.items.find((row) => row.id === "sword")!;
  // Every d2 face qualifies. The critical 4d2+4 always adjusts to 16 before resistance.
  Object.assign(blade.data, { weaponKind: "melee", damage: "2d2", properties: ["two-handed"] });
  t.actor("hero").data.features = ["Great Weapon Fighting"];
  t.actor("foe").data.resistance = ["slashing"];
  const ready = await t.review();
  expect(ready.statusCode, ready.body.slice(0, 200)).toBe(200);
  const { rolls, resolution } = ready.json();
  expect(rolls[1].formula).toBe("4d2+4");
  expect(rolls[1].total).toBeLessThan(16);
  expect(resolution.warnings.join(" ")).toContain("for 16 damage before defenses");
  expect((await t.apply()).statusCode).toBe(200);
  expect(t.actor("foe").data.hp).toMatchObject({ current: 22 });
  expect(t.store.state.rolls.every((row) => dice.verifyDiceRollRecord(row).verified)).toBe(true);
  expect(t.generated).toHaveBeenCalledTimes(2);
});
