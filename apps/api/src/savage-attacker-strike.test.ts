import { createTimestamped } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { rollFormulaWithFairness, verifyDiceRollRecord } from "./fair-dice.js";
import { campaignId, duel, gm, player, request, route, systemId } from "./fixtures/strike-duel.js";
import type { FairActionRollResult } from "./prepared-actor-roll.js";

const fair = rollFormulaWithFairness;
const savage = { savageAttacker: true };
const spent = "rulesEngine.actionEconomy.standardActions.fight.savageAttacker";

async function fighter(natural: number, first = 1, second = 3) {
  const t = await duel(natural);
  t.actor("hero").data.feats = ["Savage Attacker"];
  // Keep the duel's chosen d20, then draw two distinct reproducible pools.
  t.generated.mockImplementationOnce(t.generated.getMockImplementation()!)
    .mockImplementationOnce((formula) => fair(formula, { serverSeed: "savage-" + first }))
    .mockImplementationOnce((formula) => fair(formula, { serverSeed: "savage-" + second }));
  const current = () => t.store.state.combats[0]!.actions![0]!;
  const decide = (path: string, input: object) => t.post("/api/v1/combats/fight/actions/" + current().id + path,
    { expectedUpdatedAt: current().expectedCombatUpdatedAt, ...input });
  return { ...t, current, decide };
}

async function submit(t: Awaited<ReturnType<typeof fighter>>) {
  const review = await t.review(player, savage);
  expect(review.statusCode, review.body.slice(0, 250)).toBe(200);
  const saved = await t.apply(player);
  expect(saved.statusCode, saved.body.slice(0, 250)).toBe(200);
  expect(saved.json().combatAction.status).toBe("pending_gm");
  expect(t.actor("hero").data).not.toHaveProperty(spent, true);
  expect(t.actor("foe").data.hp).toMatchObject({ current: 30 });
  return review;
}

describe("Savage Attacker on a combined strike", () => {
  it("keeps two verified critical pools in the review, selects after Great Weapon Fighting and publishes only the winner", async () => {
    const t = await fighter(20, 52, 37);
    Object.assign(t.actor("hero").data, { level: 5, features: ["Extra Attack", "Great Weapon Fighting"] });
    Object.assign(t.store.state.items.find((item) => item.id === "sword")!.data, { weaponKind: "melee", properties: ["two-handed"] });
    t.actor("foe").data.resistance = ["slashing"];
    const preview = await t.post(route, { ...request, ...savage, preview: true }, player);
    expect(preview.statusCode, preview.body.slice(0, 250)).toBe(200);
    expect(t.generated).not.toHaveBeenCalled();

    const review = await t.review(player, savage);
    expect(review.statusCode, review.body.slice(0, 250)).toBe(200);
    expect((await t.review(player, savage)).body).toBe(review.body);
    const record = t.store.state.idempotencyRecords.find((row) => row.key === t.key)!;
    const proof: FairActionRollResult[] = JSON.parse(record.actorReview!).rolledResults;
    // 3 + 4 + 4 beats 5 + 1 + 4 before the second pool's 1 becomes a 3.
    expect(proof.slice(1).map(({ rolled }) => rolled.total)).toEqual([11, 10]);
    for (const { rolled, fairness } of proof.slice(1)) {
      expect(rolled.formula).toBe("2d8+4");
      expect(verifyDiceRollRecord({ id: "damage", ...rolled, fairness }).verified).toBe(true);
    }
    const { rolls, preparation, resolution } = review.json();
    expect(resolution.action.metadata.savageAttacker).toEqual({ totals: [11, 12], kept: 1 });
    expect(rolls).toHaveLength(2);
    expect(rolls[1]).toMatchObject(proof[2]!.rolled);
    expect(preparation.rolledResults).toHaveLength(2);
    expect(preparation.rolledResults[1].fairness).toEqual(proof[2]!.fairness);
    expect(review.body).not.toContain(proof[1]!.fairness.serverSeed);
    const pending = await t.apply(player);
    expect(pending.statusCode, pending.body.slice(0, 250)).toBe(200);
    expect((await t.apply(player)).body).toBe(pending.body);
    expect(t.current().rolls).toHaveLength(2);
    expect(t.actor("hero").data).not.toHaveProperty(spent, true);
    const action = t.current();
    const confirmed = await t.confirm(action);
    expect(confirmed.statusCode, confirmed.body.slice(0, 240)).toBe(200);
    expect((await t.confirm(action)).headers["idempotency-replayed"]).toBe("true");
    expect(t.actor("hero").data).toHaveProperty(spent, true);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 24 });
    expect(t.store.state.rolls).toHaveLength(2);
    expect(t.store.state.chat).toHaveLength(2);
    expect(t.store.state.rolls[1]).toMatchObject({ ...proof[2]!.rolled, fairness: proof[2]!.fairness });
    expect(t.store.state.rolls.every((row) => verifyDiceRollRecord(row).verified)).toBe(true);

    // The fighter still has an Extra Attack, but cannot use the feat again.
    const again = await t.post(route, { ...request, ...savage, prepare: true, expectedUpdatedAt: t.actor("hero").updatedAt }, player);
    expect(again.statusCode, again.body.slice(0, 200)).toBe(409);
    expect(t.generated).toHaveBeenCalledTimes(3);
  });

  it("rolls neither damage pool and leaves the feat available on a miss", async () => {
    const t = await fighter(1);
    const review = await t.review(player, savage);
    expect(review.statusCode, review.body.slice(0, 250)).toBe(200);
    expect(review.json().resolution.action.metadata.savageAttacker).toBeUndefined();
    expect((await t.apply(player)).statusCode).toBe(200);
    expect(t.generated).toHaveBeenCalledTimes(1);
    expect(t.actor("hero").data).not.toHaveProperty(spent, true);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 });
  });

  it("discards both damage pools and the proposed use when Shield cancels the hit", async () => {
    const t = await fighter(7);
    Object.assign(t.actor("foe").data, { class: "Wizard", spellcasting: { ability: "intelligence", preparedSpells: ["shield"] },
      spellSlots: { level1: { current: 2, max: 2 } } });
    t.store.state.items.push(createTimestamped("itm", {
      id: "ward", campaignId, systemId, actorId: "foe", name: "Shield", type: "spell",
      data: { compendiumId: "shield", action: "reaction", level: 1, prepared: true, known: true, range: "self",
        effectArmorClassBonus: 5, blocksDamageFrom: ["magic-missile"] }
    }));
    const review = await submit(t);
    expect(review.json().resolution.action.metadata.savageAttacker).toEqual({ totals: [6, 11], kept: 1 });
    const answer = await t.decide("/defense", { choice: "shield", slot: 1, expectedUserId: gm });
    expect(answer.statusCode, answer.body.slice(0, 240)).toBe(200);
    expect(t.current().criticalOutcomes?.[0]?.outcome).toBe("miss");
    expect(t.current().rolls).toHaveLength(1);
    expect((await t.confirm(t.current())).statusCode).toBe(200);
    expect(t.actor("hero").data).not.toHaveProperty(spent, true);
    expect(t.actor("foe").data).toMatchObject({ hp: { current: 30 }, spellSlots: { level1: { current: 1 } } });
    expect(t.store.state.rolls).toHaveLength(1);
    expect(t.generated).toHaveBeenCalledTimes(3);
  });

  it.each([
    { decision: "confirm", first: 1, second: 3, totals: [6, 11], kept: 1 },
    { decision: "reject", first: 3, second: 1, totals: [11, 6], kept: 0 }
  ])("retains pool $kept through Uncanny Dodge and GM $decision", async ({ decision, first, second, totals, kept }) => {
    const t = await fighter(15, first, second);
    Object.assign(t.actor("foe").data, { class: "Rogue", level: 5 });
    const before = structuredClone(t.store.state.actors);
    await submit(t);
    const rolls = t.current().rolls;
    expect(rolls[1]?.total).toBe(11);
    const answer = await t.decide("/defense", { choice: "dodge", expectedUserId: gm });
    expect(answer.statusCode, answer.body.slice(0, 240)).toBe(200);
    expect(t.current().rolls).toEqual(rolls);
    expect(answer.json().combatAction.resolution.action.metadata.savageAttacker).toEqual({ totals, kept });
    expect(t.current().effects).toContainEqual(expect.objectContaining({ type: "damage", amount: 5 }));
    expect(t.store.state.actors).toEqual(before);
    if (decision === "confirm") {
      expect((await t.confirm(t.current())).statusCode).toBe(200);
      expect(t.actor("hero").data).toHaveProperty(spent, true);
      expect(t.actor("foe").data.hp).toMatchObject({ current: 25 });
    } else {
      expect((await t.decide("/reject", { reason: "Wrong target" })).statusCode).toBe(200);
      expect(t.store.state.actors).toEqual(before);
      expect(t.store.state.rolls).toHaveLength(0);
    }
    expect(t.generated).toHaveBeenCalledTimes(3);
  });

  it("blocks unearned or out-of-turn uses before rolling", async () => {
    const t = await duel(20);
    const payload = { ...request, ...savage, prepare: true, expectedUpdatedAt: t.expectedUpdatedAt };
    expect((await t.post(route, payload, player)).statusCode).toBe(400);
    t.actor("hero").data.feats = ["Savage Attacker"];
    t.store.state.combats[0]!.turnIndex = 1;
    expect((await t.post(route, payload, player)).statusCode).toBe(409);
    expect(t.generated).not.toHaveBeenCalled();
  });
});
