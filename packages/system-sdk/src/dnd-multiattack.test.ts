import type { Actor, Combat } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  dnd5eSrdMonsterActorData, dnd5eSrdMonsterActionRolls, dnd5eSrdSheet, dnd5eSrdTurnActionLedger,
  dnd5eSrdRecoverRechargeState, resolveDnd5eSrdAction, type Dnd5eSrdActionResolutionInput,
} from "./index.js";
import { DND_5E_SRD_MONSTER_STAT_BLOCKS } from "./dnd-monster-stat-blocks.js";
import { dnd5eSrdMonsterRoutines, multiattackProgress, resolveMultiattack } from "./dnd-multiattack.js";
import { evaluateDnd5eSrdEffectSchedules } from "./dnd-advanced-mechanics.js";
import { timestampedFixture } from "./test-fixtures.js";

const campaignId = "camp-multiattack";
const monster = (id: string): Actor => timestampedFixture({
  id: "boss", type: "monster", name: id, permissions: {}, campaignId, systemId: "dnd-5e-srd", data: dnd5eSrdMonsterActorData(id)!,
});
const target = (id: string) => ({ actor: { ...monster("ape"), id }, rollTotal: 28, naturalD20: 17 });
const first = target("first");
const second = target("second");
const combat: Combat = timestampedFixture({
  id: "encounter", campaignId, active: true, round: 1, turnIndex: 0,
  combatants: ["boss", "first", "second"].map((id, i) => ({
    id: "turn-" + id, actorId: id, name: id, tokenId: "token-" + id, initiative: 20 - i, defeated: false,
  })),
});

function attempt(actor: Actor, label: string, override: Partial<Dnd5eSrdActionResolutionInput> = {}) {
  const roll = dnd5eSrdMonsterActionRolls(actor).find((r) => r.label === label);
  expect(roll, actor.name + " " + label).toBeDefined();
  return resolveDnd5eSrdAction({ actor, combat, roll: roll!, targets: [first], ...override });
}

function advance(actor: Actor, label: string, override?: Partial<Dnd5eSrdActionResolutionInput>) {
  const result = attempt(actor, label, override);
  expect(result.blocked, label).toBeUndefined();
  return { ...actor, data: result.actorUpdates.find((a) => a.actorId === actor.id)!.after };
}

describe("Conditional attacks", () => {
  it("binds the extra dice to a confirmed Ram hit and doubles only the dice on a critical", () => {
    const goat = monster("giant-goat");
    const hit = advance(goat, "Ram Attack", { targets: [{ ...first, naturalD20: 20 }] });
    const options = { applyEffect: true, effectChoice: "charge" };
    expect(attempt(goat, "Ram Damage", { options }).blocked?.code).toBe("continuation_missing");
    expect(attempt(hit, "Ram Damage").rolls[0]?.formula).toBe("2d6+3");
    const charged = attempt(hit, "Ram Damage", { options });
    expect(charged.blocked).toBeUndefined();
    expect(charged.rolls[0]?.formula).toBe("2d6+3+4d4");
    expect(charged.conditions).toContainEqual(expect.objectContaining({ conditionId: "prone" }));
    expect(attempt(hit, "Ram Damage", { targets: [second], options }).blocked).toBeDefined();
    const immune = { ...first, actor: { ...first.actor, data: { ...first.actor.data, conditionImmunities: ["prone"] } } };
    const resisted = attempt(hit, "Ram Damage", { options, targets: [immune] });
    expect(resisted.rolls[0]?.formula).toBe("2d6+3+4d4");
    expect(resisted.conditions.some(row => row.conditionId === "prone")).toBe(false);
  });

  it("does not trust edits to the bonus dice or mutate the catalog", () => {
    const goat = monster("giant-goat");
    const { statBlock } = goat.data.monster as { statBlock: { actions: { onHit: { charge: { extraDamageFormula: string } } }[] } };
    statBlock.actions[0]!.onHit.charge.extraDamageFormula = "5d12";
    const hit = advance(goat, "Ram Attack");
    expect(attempt(hit, "Ram Damage", { options: { effectChoice: "charge" } }).blocked?.code).toBe("charge_ineligible");
    const fresh = advance(monster("giant-goat"), "Ram Attack");
    expect(attempt(fresh, "Ram Damage", { options: { effectChoice: "charge" } }).rolls[0]?.formula).toBe("1d6+3+2d4");
  });

  it("gives the Mouther one action and ends the failed save's blindness at the end of its next turn", () => {
    const mouther = monster("gibbering-mouther");
    expect(dnd5eSrdMonsterRoutines(mouther.data)).toEqual([]);
    expect(dnd5eSrdMonsterActionRolls(mouther).map(row => row.id)).toEqual([
      "monster-bite-attack", "monster-bite-damage", "monster-blinding-spittle-damage"
    ]);
    const result = attempt(mouther, "Blinding Spittle Damage", {
      options: { applyEffect: true }, targets: [
        { ...first, rollTotal: 7, saveOutcome: "failure" }, { ...second, rollTotal: 7, saveOutcome: "success" }
      ],
    });
    expect(result.blocked).toBeUndefined();
    expect(result.conditions).toMatchObject([{ actorId: "first", conditionId: "blinded" }]);
    expect(result.effects).toMatchObject([
      { targetActorId: "first", type: "damage", damageType: "radiant", amount: 7 },
      { targetActorId: "first", type: "condition", conditionId: "blinded" },
      { targetActorId: "second", type: "damage", damageType: "radiant", amount: 0 },
    ]);
    const updated = (actor: Actor) => ({ ...actor, data: result.actorUpdates.find(row => row.actorId === actor.id)!.after });
    const spent = updated(mouther);
    expect(attempt(spent, "Bite Attack").blocked?.code).toBe("action_already_used");
    const check = (round: number, turnIndex: number, phase: "start_round" | "end_turn") =>
      evaluateDnd5eSrdEffectSchedules([updated(first.actor)], { ...combat, round, turnIndex }, { phase, now: "2026-01-01T12:00:00Z" });
    expect(check(1, 0, "end_turn").events).toEqual([]);
    expect(check(2, 0, "start_round").events).toEqual([]);
    expect(check(2, 1, "end_turn").events).toEqual([]);
    expect(check(2, 0, "end_turn").actorUpdates[0]?.after.conditions).toEqual([]);
  });
});

describe("Monster recharge", () => {
  it.each([["ape", "Rock", "6"], ["minotaur-of-baphomet", "Gore", "5-6"]] as const)(
    "spends %s's rechargeable attack even on a miss and allows the matching damage once",
    (id, name, recharge) => {
      const attack = name + " Attack";
      const damage = name + " Damage";
      const key = "monster-" + name.toLowerCase() + "-damage";
      const miss = advance(monster(id), attack, { targets: [{ ...first, naturalD20: 1, rollTotal: 1 }] });
      expect(miss.data.rulesEngine).toMatchObject({
        recharge: { [key]: { recharge, available: false, spentRound: 1, spentCombatId: combat.id } },
      });
      expect(attempt(miss, damage).blocked?.code).toBe("continuation_missing");
      const nextTurn = { ...combat, round: 2 };
      expect(attempt(miss, attack, { combat: nextTurn }).blocked?.code).toBe("recharge_unavailable");
      const hit = advance(miss, attack, { combat: nextTurn, options: { rechargeCheck: 6 } });
      const spent = advance(hit, damage, { combat: nextTurn, options: { applyEffect: true } });
      expect(spent.data.rulesEngine).toMatchObject({
        recharge: { [key]: { available: false, lastCheck: 6, spentRound: 2 } },
      });
      expect(attempt(spent, damage, { combat: nextTurn }).blocked?.code).toBe("continuation_missing");
    },
  );

  it("restores spent d6 abilities at either rest and rejects a fractional manual check", () => {
    const dragon = monster("young-red-dragon");
    const breath = "Fire Breath Damage";
    const bad = attempt(dragon, breath, { options: { rechargeCheck: 5.5 } });
    expect(bad.blocked?.code).toBe("recharge_check_invalid");
    const spent = advance(dragon, breath);
    for (const rest of ["short", "long"] as const) {
      const recovered = dnd5eSrdRecoverRechargeState(spent.data, rest);
      expect(recovered.recoveredActionIds).toEqual(["monster-fire-breath-damage"]);
      expect(recovered.data.rulesEngine).toMatchObject({
        recharge: { "monster-fire-breath-damage": { available: true, recoveredBy: rest } },
      });
      expect(dnd5eSrdRecoverRechargeState(recovered.data, rest).recoveredActionIds).toEqual([]);
    }
    expect(spent.data.rulesEngine).toMatchObject({ recharge: { "monster-fire-breath-damage": { available: false } } });
  });

  it("counts Deflect Missile against the giant’s last turn, even when it fires off turn", () => {
    const actor = monster("stone-giant");
    const turns = combat.combatants;
    for (const turnIndex of [0, 2]) {
      const fight = { ...combat, combatants: [turns[1]!, turns[0]!, turns[2]!], round: 2, turnIndex };
      const spent = advance(actor, "Deflect Missile Damage", { combat: fight });
      expect(spent.data.rulesEngine).toMatchObject({ recharge: {
        "monster-deflect-missile-damage": { spentCombatId: fight.id, spentRound: turnIndex === 0 ? 1 : 2 },
      } });
    }
  });
});

describe("Monster Multiattack", () => {
  it("lists whole routines for a simulated fight", () => {
    const routines = (id: string) => dnd5eSrdMonsterRoutines(dnd5eSrdMonsterActorData(id)!);
    expect(routines("giant-scorpion")).toEqual([[["monster-claw-attack"], ["monster-claw-attack"], ["monster-sting-attack"]]]);
    expect(routines("hydra")).toEqual([Array(5).fill(["monster-bite-attack"])]);
    expect(routines("goblin-warrior")).toEqual([]);
  });

  it("binds every bundled fixed routine to available named rolls, excluding variable Hydra heads", () => {
    const missing: string[] = [];
    const missingIds: string[] = [];
    let count = 0;
    for (const [id, block] of Object.entries(DND_5E_SRD_MONSTER_STAT_BLOCKS)) {
      const actor = monster(id);
      const profile = resolveMultiattack(actor.data);
      if (!block.actions.some((a) => a.name === "Multiattack") || id === "hydra") {
        expect(profile, id).toBeUndefined();
        continue;
      }
      if (!profile) { missing.push(id); continue; }
      count++;
      const ids = new Set(dnd5eSrdMonsterActionRolls(actor).map((row) => row.id));
      const initial = multiattackProgress(profile, [])!;
      for (const key of initial.next) if (!ids.has(key)) missingIds.push(id + "/" + key);
      for (const routine of profile.routines) {
        // A valid full path can be taken in reverse order without losing an earlier replacement.
        const reversed = routine.map((slot) => slot[slot.length - 1]!).reverse();
        expect(multiattackProgress(profile, reversed), id).toMatchObject({ next: [], remaining: 0 });
      }
    }
    expect(missing).toEqual([]);
    expect(missingIds).toEqual([]);
    expect(count).toBe(168);
  });

  it("spends misses, keeps independent per-target critical receipts, and rejects wrong turns and stale strikes", () => {
    const knight = monster("knight");
    const strike = "Greatsword Attack";
    const critical = { ...first, naturalD20: 20 };
    expect(attempt(knight, strike, { targets: [first, second] }).blocked?.code).toBe("attack_limit");
    expect(attempt(knight, strike, { combat: { ...combat, turnIndex: 1 } }).blocked?.code).toBe("action_out_of_turn");
    const one = advance(knight, strike, { targets: [critical] });
    expect(one.data).not.toBe(knight.data);
    expect(knight.data.rulesEngine).toBeUndefined();
    expect(dnd5eSrdTurnActionLedger(one.data, combat, one.id)).toMatchObject({
      actionsUsed: 1, uses: [{ multiattack: { remaining: 1, next: ["monster-greatsword-attack", "monster-heavy-crossbow-attack"] } }],
    });
    const shifted = { ...combat, combatants: [...combat.combatants].reverse(), turnIndex: 2 };
    const two = advance(structuredClone(one), "Heavy Crossbow Attack", { targets: [{ ...second, rollTotal: 1, naturalD20: 1 }], combat: shifted });
    expect(attempt(two, strike).blocked?.code).toBe("action_already_used");
    expect(attempt(two, "Greatsword Damage", { targets: [second] }).blocked?.code).toBe("continuation_missing");
    expect(attempt(two, "Heavy Crossbow Damage", { targets: [second] }).blocked?.code).toBe("continuation_missing");
    const damage = attempt(two, "Greatsword Damage");
    expect(damage.blocked).toBeUndefined();
    expect(damage.rolls[0]?.formula).toMatch(/^4d6/);
    expect(attempt(two, strike, { combat: { ...combat, round: 2 } }).blocked).toBeUndefined();
  });

  it("does not exchange a spent Bite for a second Bite, or spend another action on its damage", () => {
    const bearRolls = dnd5eSrdMonsterActionRolls(monster("brown-bear"));
    expect(bearRolls.find((roll) => roll.label === "Claw Attack")).toMatchObject({
      formula: "1d20+5", metadata: { monsterRider: true, range: "reach 5 ft.", damageType: "slashing" },
    });
    expect(bearRolls.find((roll) => roll.label === "Claw Damage")).toMatchObject({
      formula: "1d4+3", metadata: { activation: "on-hit", condition: "Prone" },
    });
    const bear = advance(monster("brown-bear"), "Bite Attack");
    expect(attempt(bear, "Bite Attack").blocked?.code).toBe("multiattack_choice");
    const afterDamage = advance(bear, "Bite Damage", { options: { applyEffect: true } });
    const both = advance(afterDamage, "Claw Attack", { targets: [second] });
    expect(dnd5eSrdTurnActionLedger(both.data, combat, bear.id)).toMatchObject({
      actionsUsed: 1, uses: [{ multiattack: { picks: ["monster-bite-attack", "monster-claw-attack"], remaining: 0 } }],
    });
    expect(attempt(both, "Claw Attack").blocked?.code).toBe("action_already_used");
  });

  it("keeps both hit receipts on one target and binds critical dice to the selected strike", () => {
    const ape = monster("ape");
    const hit = attempt(ape, "Fist Attack", { targets: [{ ...first, naturalD20: 20 }] });
    const after = { ...ape, data: hit.actorUpdates.find((u) => u.actorId === ape.id)!.after };
    const twice = advance(after, "Fist Attack");
    expect(attempt(twice, "Fist Damage").blocked?.code).toBe("continuation_ambiguous");
    const options = { continuationId: String(hit.action.metadata.continuationId) };
    expect(attempt(twice, "Fist Damage", { options }).rolls[0]?.formula).toBe("2d4+3");
    const remaining = advance(twice, "Fist Damage", { options });
    expect(attempt(remaining, "Fist Damage").rolls[0]?.formula).toBe("1d4+3");
    expect(attempt(remaining, "Fist Damage", { options }).blocked?.code).toBe("continuation_missing");
  });

  it("keeps mutually exclusive paths disjoint and handles a two-Rend replacement in either order", () => {
    const medusa = advance(monster("medusa"), "Poison Ray Attack");
    expect(attempt(medusa, "Claw Attack").blocked?.code).toBe("multiattack_choice");
    const afterRay = advance(medusa, "Poison Ray Attack");
    expect(attempt(afterRay, "Poison Ray Attack").blocked).toBeUndefined();
    const dragon = monster("young-brass-dragon");
    const one = advance(dragon, "Rend Attack");
    expect(attempt(advance(one, "Rend Attack"), "Sleep Breath Effect").blocked?.code).toBe("multiattack_choice");
    const breath = advance(dragon, "Sleep Breath Effect", { targets: [first, second] });
    expect(attempt(breath, "Sleep Breath Effect").blocked?.code).toBe("multiattack_choice");
    expect(attempt(advance(breath, "Rend Attack"), "Rend Attack").blocked?.code).toBe("action_already_used");
  });

  it("binds the dragon spell replacement to its listed spell and shares it with the alternate breath", () => {
    const dragon = monster("adult-gold-dragon");
    expect(dnd5eSrdSheet(dragon).data.monsterMultiattack).toMatchObject({ spell: "Guiding Bolt (level 2)" });
    const spell = advance(dragon, "Multiattack Spellcasting Effect");
    expect(attempt(spell, "Weakening Breath Effect").blocked?.code).toBe("multiattack_choice");
    expect(attempt(spell, "Spellcasting Effect").blocked?.code).toBe("multiattack_choice");
    expect(attempt(advance(spell, "Rend Attack"), "Rend Attack").blocked).toBeUndefined();
  });

  it("grants a third Slam only after the Clay Golem actually uses Hasten", () => {
    const twice = advance(advance(monster("clay-golem"), "Slam Attack"), "Slam Attack");
    expect(attempt(twice, "Slam Attack").blocked?.code).toBe("action_already_used");
    const haste = advance(twice, "Hasten Effect", { targets: [] });
    expect(dnd5eSrdTurnActionLedger(haste.data, combat, haste.id).uses[0]?.multiattack?.remaining).toBe(1);
    expect(attempt(advance(haste, "Slam Attack"), "Slam Attack").blocked?.code).toBe("action_already_used");
  });

  it("refuses to infer allowances from prose, edited actions, variants or forged next choices", () => {
    const firstAttack = advance(monster("brown-bear"), "Claw Attack");
    const fake = structuredClone(firstAttack.data);
    const ledger = (fake.rulesEngine as { actionEconomy: { standardActions: Record<string, { uses: Array<{ multiattack: { next: string[] } }> }> } }).actionEconomy.standardActions[combat.id]!;
    ledger.uses[0]!.multiattack.next = ["monster-claw-attack"];
    expect(attempt({ ...firstAttack, data: fake }, "Claw Attack").blocked?.code).toBe("multiattack_choice");
    const source = fake.monster as { statBlock: { actions: Array<{ name: string; attackBonus?: number }> } };
    expect(resolveMultiattack({ monster: { statBlock: source.statBlock } })).toBeUndefined();
    expect(resolveMultiattack({ monster: { ...source, variant: {} } })).toBeUndefined();
    source.statBlock.actions.find((row) => row.name === "Claw")!.attackBonus = 99;
    expect(resolveMultiattack(fake)).toBeUndefined();
    expect(attempt({ ...firstAttack, data: fake }, "Bite Attack").blocked?.code).toBe("action_already_used");
  });
});
