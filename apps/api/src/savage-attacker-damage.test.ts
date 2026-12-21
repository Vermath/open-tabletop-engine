import { dnd5eSrdCompendiumEntry } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import * as dice from "./fair-dice.js";
import { duel, gm, player, route } from "./fixtures/strike-duel.js";
import type { FairActionRollResult } from "./prepared-actor-roll.js";

const spent = "rulesEngine.actionEconomy.standardActions.fight.savageAttacker";

async function fighter(...attacks: number[]) {
  const fair = dice.rollFormulaWithFairness;
  const t = await duel(...attacks);
  const hero = () => t.actor("hero");
  Object.assign(hero().data, {
    level: 5, feats: ["Savage Attacker"], features: ["Extra Attack", "Great Weapon Fighting"]
  });
  const sword = t.store.state.items.find((row) => row.id === "sword")!;
  const club = dnd5eSrdCompendiumEntry("greatclub")!;
  sword.data = { ...club.data, equipped: true };
  t.store.state.items.push({ ...sword, id: "other", data: { ...sword.data } });
  const rolls = () => t.store.state.rolls.filter((roll) => roll.actorId === "hero");
  async function attack(weapon = "sword") {
    const expectedUpdatedAt = hero().updatedAt;
    const review = await t.post(route, {
      rollId: "item-" + weapon + "-attack", targetActorId: "foe", prepare: true, expectedUpdatedAt
    }, player);
    expect(review.statusCode, review.body.slice(0, 220)).toBe(200);
    const hit = await t.post(route, { preparedPreviewKey: review.json().preparation.preparedPreviewKey, expectedUpdatedAt }, player);
    expect(hit.statusCode, hit.body.slice(0, 220)).toBe(200);
    expect(dice.verifyDiceRollRecord(rolls().at(-1)!).verified).toBe(true);
  }
  function pool(...faces: number[]) {
    t.generated.mockImplementationOnce((formula) => {
      for (let i = 0; i < 1000; i++) {
        const result = fair(formula, { serverSeed: "savage-" + i });
        if (result.rolled.terms[0]?.kept?.join() === faces.join()) return result;
      }
      throw new Error("Expected weapon dice unavailable for " + formula);
    });
  }
  const prepare = (options: { rollId?: string; targetActorId?: string; savageAttacker?: boolean } = {}, key?: string) => t.post(route, {
    rollId: "item-sword-damage", targetActorId: "foe", expectedUpdatedAt: hero().updatedAt,
    prepare: true, applyEffect: true, savageAttacker: true, ...options
  }, player, key);
  const submit = (preparedPreviewKey: string) => t.post(route, {
    preparedPreviewKey, expectedUpdatedAt: hero().updatedAt
  }, player, "submit-" + preparedPreviewKey);
  return { ...t, hero, rolls, attack, pool, prepare, submit };
}

describe("Savage Attacker on a separate weapon damage card", () => {
  it("compares whole adjusted critical pools, publishes one and spends once on GM confirmation", async () => {
    const t = await fighter(20, 16);
    t.actor("foe").data.resistance = ["bludgeoning"];
    await t.attack();
    // Raw 13 beats 12, but Great Weapon Fighting turns the second pool into 14.
    t.pool(4, 5);
    t.pool(1, 7);
    const key = "critical-pools";
    const ready = await t.prepare({}, key);
    expect(ready.statusCode, ready.body.slice(0, 220)).toBe(200);
    const choice = { totals: [13, 14], kept: 1 };
    expect(ready.json().resolution.action.metadata.savageAttacker).toMatchObject(choice);
    expect(ready.json().rolls).toMatchObject([{ formula: "2d8+4", total: 12 }]);
    expect(ready.json().preparation.rolledResults).toHaveLength(1);
    const record = t.store.state.idempotencyRecords.find((row) => row.key === key)!;
    const proof: FairActionRollResult[] = JSON.parse(record.actorReview!).rolledResults;
    expect(proof.map(({ rolled }) => rolled.total).sort()).toEqual([12, 13]);
    for (const { rolled, fairness } of proof) {
      expect(dice.verifyDiceRollRecord({ id: key, ...rolled, fairness }).verified).toBe(true);
    }
    expect((await t.prepare({}, key)).body).toBe(ready.body);
    const response = await t.submit(key);
    expect(response.statusCode, response.body.slice(0, 220)).toBe(200);
    expect(response.json().combatAction.status).toBe("pending_gm");
    expect((await t.submit(key)).headers["idempotency-replayed"]).toBe("true");
    expect(t.hero().data).not.toHaveProperty(spent, true);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 });
    expect(t.rolls()).toHaveLength(1);
    const pending = t.store.state.combats[0]!.actions!.at(-1)!;
    expect(pending.rolls).toHaveLength(1);
    const receipt = await t.confirm(pending);
    expect(receipt.statusCode, receipt.body.slice(0, 220)).toBe(200);
    expect(receipt.json().combatAction.resolution.action.metadata.savageAttacker).toMatchObject(choice);
    expect((await t.confirm(pending)).headers["idempotency-replayed"]).toBe("true");
    expect(t.hero().data).toHaveProperty(spent, true);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 23 });
    expect(t.rolls()).toHaveLength(2);
    expect(t.rolls()[1]).toMatchObject({ total: 12, terms: ready.json().rolls[0].terms });
    expect(dice.verifyDiceRollRecord(t.rolls()[1]!).verified).toBe(true);
    expect(t.generated).toHaveBeenCalledTimes(3);

    await t.attack("other");
    const other = { rollId: "item-other-damage" };
    expect((await t.prepare(other)).statusCode).toBe(409);
    expect(t.generated).toHaveBeenCalledTimes(4);
    expect((await t.prepare({ ...other, savageAttacker: false })).statusCode).toBe(200);
  });

  it("keeps the first pool on ties and holds the use across pending hits with different weapons", async () => {
    const t = await fighter(16, 18);
    await t.attack();
    await t.attack("other");
    // Great Weapon Fighting raises both rolls to the same adjusted value.
    t.pool(1);
    t.pool(3);
    const review = await t.prepare();
    expect(review.statusCode, review.body.slice(0, 220)).toBe(200);
    expect(review.json().resolution.action.metadata.savageAttacker).toEqual({ totals: [7, 7], kept: 0 });
    expect(review.json().rolls).toMatchObject([{ total: 5 }]);
    const pending = await t.submit(review.json().preparation.preparedPreviewKey);
    expect(pending.json().combatAction.status).toBe("pending_gm");
    const second = await t.prepare({ rollId: "item-other-damage" });
    expect(second.statusCode, second.body.slice(0, 220)).toBe(409);
    expect(second.body).toContain("A Savage Attacker hit is awaiting GM confirmation");
    expect(t.generated).toHaveBeenCalledTimes(4);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 });
    expect(t.hero().data).not.toHaveProperty(spent, true);
    const action = t.store.state.combats[0]!.actions!.find(row => row.id === pending.json().combatAction.id)!;
    const confirm = await t.confirm(action);
    expect(confirm.statusCode, confirm.body.slice(0, 220)).toBe(200);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 23 });
    expect(t.hero().data).toHaveProperty(spent, true);
    expect(t.generated).toHaveBeenCalledTimes(4);
  });

  it("leaves both the feat and the hit available after a GM rejection", async () => {
    const t = await fighter(16);
    await t.attack();
    t.pool(8);
    t.pool(5);
    const review = await t.prepare();
    expect(review.json().resolution.action.metadata.savageAttacker).toMatchObject({ totals: [12, 9], kept: 0 });
    const pending = (await t.submit(review.json().preparation.preparedPreviewKey)).json().combatAction;
    const reject = () => t.post("/api/v1/combats/fight/actions/" + pending.id + "/reject",
      { expectedUpdatedAt: pending.expectedCombatUpdatedAt }, gm, "reject-pools");
    expect((await reject()).statusCode).toBe(200);
    expect((await reject()).headers["idempotency-replayed"]).toBe("true");
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 });
    expect(t.hero().data).not.toHaveProperty(spent, true);
    expect(t.rolls()).toHaveLength(1);
    expect(t.generated).toHaveBeenCalledTimes(3);
    expect((await t.prepare()).statusCode).toBe(200);
  });

  it("draws no damage on a miss, for a different target or without the feat", async () => {
    const t = await fighter(1, 16);
    await t.attack();
    expect((await t.prepare()).statusCode).toBe(409);
    await t.attack();
    expect([400, 409]).toContain((await t.prepare({ targetActorId: "hero" })).statusCode);
    t.hero().data.feats = [];
    expect([400, 409]).toContain((await t.prepare()).statusCode);
    expect(t.generated).toHaveBeenCalledTimes(2);
    expect(t.hero().data).not.toHaveProperty(spent, true);
  });
});
