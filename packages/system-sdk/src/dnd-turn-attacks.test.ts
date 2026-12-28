import type { Actor, Combat, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  advanceDnd5eSrdCombatRules,
  dnd5eGearStack,
  dnd5eInventoryApplyPatch,
  dnd5eInventoryMetadata,
  dnd5eSrdCompendiumEntry,
  dnd5eSrdActionFormula,
  dnd5eSrdQuickRolls,
  dnd5eSrdTurnActionLedger,
  grantDnd5eSrdContinuations,
  resolveDnd5eSrdAction,
  type Dnd5eSrdActionResolutionInput,
  type RulesActionResolutionResult
} from "./index.js";
import { timestampedFixture } from "./test-fixtures.js";

const campaignId = "camp-turn";
const systemId = "dnd-5e-srd";
const hero: Actor = timestampedFixture({
  id: "hero", type: "character", name: "Hero", permissions: {}, campaignId, systemId,
  data: {
    class: "Fighter", level: 5, hp: { max: 40, current: 40 },
    attributes: { strength: 16, dexterity: 14, intelligence: 14 },
    resources: { actionSurge: { current: 1, max: 1, recovery: "short" } }
  }
});
const foe: Actor = { ...hero, id: "foe", name: "Foe" };
const combat: Combat = timestampedFixture({
  id: "combat", campaignId, active: true, round: 1, turnIndex: 0,
  combatants: [hero, foe].map(({ id, name }, index) => ({
    id: "turn-" + id, actorId: id, name, tokenId: "token-" + id, initiative: 20 - index, defeated: false
  }))
});
const shifted = { ...combat, combatants: [...combat.combatants].reverse(), turnIndex: 1 };

function gear(id: string): Item {
  const entry = dnd5eSrdCompendiumEntry(id)!;
  return timestampedFixture({ id, type: "item", name: entry.name, actorId: hero.id, systemId, campaignId,
    data: { ...dnd5eGearStack(entry.data, 1), compendiumId: id } });
}

function after(actor: Actor, result: RulesActionResolutionResult) {
  expect(result.blocked).toBeUndefined();
  return { ...actor, data: result.actorUpdates.find((update) => update.actorId === actor.id)!.after };
}

const sword = gear("longsword");
const rolls = dnd5eSrdQuickRolls(hero, [sword]);
const attack = rolls.find((roll) => roll.id === "item-longsword-attack")!;
const damage = rolls.find((roll) => roll.id === "item-longsword-damage")!;
const surge = rolls.find((roll) => roll.id === "feature-action-surge")!;
const hit = { actor: foe, rollTotal: 25, naturalD20: 18 };
const strike = (actor: Actor, override: Partial<Dnd5eSrdActionResolutionInput> = {}) =>
  resolveDnd5eSrdAction({ actor, combat, items: [sword], roll: attack, targets: [hit], ...override });

describe("Attack actions across separate transactions", () => {
  it("keeps two hits on one target distinct, including critical damage and reordering", () => {
    const first = strike(hero, { targets: [{ ...hit, naturalD20: 20 }] });
    const second = strike(after(hero, first), { combat: shifted });
    const spent = after(after(hero, first), second);
    expect(first.action.ledger?.uses[0]?.attack).toMatchObject({ used: 1, limit: 2 });
    expect(second.action.ledger).toMatchObject({ actionsUsed: 1, uses: [{ attack: { used: 2, limit: 2 } }] });
    expect(second.auditEvents).toContainEqual(expect.objectContaining({ code: "attack.continued" }));
    expect(strike(spent).blocked?.code).toBe("action_already_used");
    const criticalId = String(first.action.metadata.continuationId);
    const ordinaryId = String(second.action.metadata.continuationId);
    expect(ordinaryId).not.toBe(criticalId);
    expect(strike(spent, { roll: damage }).blocked?.code).toBe("continuation_ambiguous");
    const ordinary = strike(spent, { roll: damage, options: { continuationId: ordinaryId } });
    expect(ordinary.rolls[0]?.formula).toBe("1d8+3");
    const remaining = after(spent, ordinary);
    expect(strike(remaining, { roll: damage, options: { continuationId: ordinaryId } }).blocked?.code).toBe("continuation_missing");
    expect(strike(remaining, { roll: damage, options: { continuationId: criticalId } }).rolls[0]?.formula).toBe("2d8+3");
  });

  it.each([[4, 1], [5, 2], [11, 3], [20, 4]])("derives a level %i fighter's full Attack allowance twice with Action Surge", (level, limit) => {
    let actor: Actor = { ...hero, data: { ...hero.data, level } };
    for (let action = 1; action <= 2; action++) {
      if (action === 2) actor = after(actor, strike(actor, { roll: surge, targets: [], options: { consumeResources: true } }));
      for (let index = 0; index < limit; index++) {
        const result = strike(actor, { targets: index % 2 ? [{ actor: { ...foe, id: "another" }, naturalD20: 1, rollTotal: 1 }] : [] });
        actor = after(actor, result);
        expect(result.action.ledger?.actionsUsed).toBe(action);
      }
      expect(strike(actor).blocked?.code).toBe("action_already_used");
    }
  });

  it("reserves one attack for each attempted target and never trusts supplied attack metadata", () => {
    const actor = { ...hero, data: { ...hero.data, classes: [{ className: "Fighter", level: 4 }, { className: "Wizard", level: 1 }] } };
    const targets = [hit, { actor: { ...foe, id: "another" } }];
    expect(strike(actor, { targets }).blocked?.code).toBe("attack_limit");
    expect(strike(after(hero, strike(hero)), { targets }).blocked?.code).toBe("attack_limit");
    const reaction = { ...attack, metadata: { ...attack.metadata, activation: "reaction" } };
    const reacted = strike(hero, { roll: reaction, combat: { ...combat, turnIndex: 1 } });
    expect(reacted.action.ledger).toBeUndefined();
    expect(strike(after(hero, reacted)).action.ledger?.uses[0]?.attack?.used).toBe(1);
    expect(strike(hero, { roll: reaction, targets }).blocked?.code).toBe("attack_limit");
    expect(strike(hero, { combat: undefined, targets }).action.ledger).toBeUndefined();
  });

  it("spends linked ammunition per d20 and protects a Loading weapon's one shot per action", () => {
    const arrows = gear("arrows");
    const bow = dnd5eInventoryApplyPatch(gear("shortbow"), { ammunitionSourceItemId: arrows.id });
    const items = [bow, arrows];
    const roll = dnd5eSrdQuickRolls(hero, items).find((roll) => roll.id === "item-shortbow-attack")!;
    const attempt = { items, roll, targets: [hit, { actor: { ...foe, id: "another" } }], options: { consumeResources: true } };
    const grouped = strike(hero, attempt);
    expect(grouped.blocked).toBeUndefined();
    expect(grouped.resourceConsumption).toMatchObject([{ amount: 2, remaining: 18 }]);
    expect(dnd5eInventoryMetadata(grouped.itemUpdates[0]!)).toMatchObject({ quantity: 18, ammunitionSpent: 2 });
    const short = strike(hero, { ...attempt, items: [bow, dnd5eInventoryApplyPatch(arrows, { quantity: 1 })] });
    expect(short.blocked?.code).toBe("resource_unavailable");
    expect(short.itemUpdates).toEqual([]);
    expect(short.actorUpdates).toEqual([]);
    const loading = { ...bow, data: { ...bow.data, properties: ["Ammunition", "Loading"] } };
    const shot = { roll, items: [loading, arrows], options: { consumeResources: true } };
    expect(strike(hero, { ...attempt, ...shot }).blocked?.code).toBe("attack_once");
    const once = after(hero, strike(hero, shot));
    expect(strike(once, shot).blocked?.code).toBe("attack_once");
    expect(strike(once).blocked).toBeUndefined();
  });

  it("treats Sacred Weapon as part of Attack and area Breath Weapon as one replacement", () => {
    const sacred = { ...attack, id: "feature-devotion-sacred-weapon", formula: "0", metadata: { action: "part of the Attack action" } };
    const breath = { ...attack, id: "species-dragonborn-breath-weapon", formula: "2d10", metadata: { action: "replace one attack from the Attack action" } };
    const started = after(hero, strike(hero, { roll: sacred }));
    expect(strike(started, { roll: sacred }).blocked?.code).toBe("attack_once");
    const breathed = after(started, strike(started, { roll: breath, targets: [hit, { actor: hero }] }));
    expect(strike(breathed, { roll: breath }).blocked?.code).toBe("attack_once");
    const unarmed = rolls.find((roll) => roll.id === "unarmed-strike")!;
    expect(strike(breathed, { roll: unarmed }).action.ledger?.uses[0]?.attack?.used).toBe(2);
  });
});

describe("Savage Attacker", () => {
  const attacker: Actor = { ...hero, data: {
    ...hero.data, feats: ["Savage Attacker"], levelOneChoices: { fightingStyle: { id: "great-weapon-fighting" } }
  } };
  const items = [sword, gear("dagger"), gear("shortsword")].map((item) => ({ ...item, data: { ...item.data, equipped: true } }));
  const use = (actor: Actor, id: string, input: Partial<Dnd5eSrdActionResolutionInput> = {}) =>
    strike(actor, { items, roll: dnd5eSrdQuickRolls(actor, items).find((row) => row.id === "item-" + id)!, ...input });
  const options = { savageAttacker: true, applyEffect: true, consumeResources: false };
  const deal = (actor: Actor, input: Partial<Dnd5eSrdActionResolutionInput> = {}) =>
    use(actor, "longsword-damage", { options, targets: [{ actor: foe, rollTotal: 8 }], ...input });

  it("spends one turn-wide use on the chosen Versatile critical and still applies Great Weapon Fighting", () => {
    const trigger = use(attacker, "longsword-attack", { targets: [{ ...hit, naturalD20: 20 }] });
    const armed = after(attacker, trigger);
    const before = structuredClone(armed);
    const damage = use(armed, "longsword-versatile-damage", {
      options: { ...options, continuationId: String(trigger.action.metadata.continuationId) },
      targets: [{ actor: foe, rollTotal: 6, rollTerms: [{ type: "die", count: 2, sides: 10, kept: [1, 2] }, { type: "modifier", value: 3 }] }]
    });
    expect(armed).toEqual(before);
    expect(damage.rolls[0]?.formula).toBe("2d10+3");
    expect(damage.effects[0]).toMatchObject({ type: "damage", targetActorId: foe.id, amount: 9, after: 31 });
    expect(damage.action).toMatchObject({ metadata: { savageAttackerUsed: true }, ledger: { savageAttacker: true, actionsUsed: 1 } });
    const spent = after(armed, damage);
    expect(use(spent, "longsword-damage").blocked?.code).toBe("continuation_missing");
    const nextHit = after(spent, use(spent, "dagger-attack", { combat: shifted }));
    const duplicate = use(nextHit, "dagger-damage", { options, combat: shifted });
    expect(duplicate.blocked?.code).toBe("savage_attacker_used");
    expect(duplicate.actorUpdates).toEqual([]);
    expect(duplicate.effects).toEqual([]);
    expect(duplicate.action.metadata.savageAttackerUsed).toBeUndefined();
    expect(use(nextHit, "dagger-damage", { options: { applyEffect: true } }).blocked).toBeUndefined();
    const surged = after(nextHit, strike(nextHit, { roll: surge, targets: [], options: { consumeResources: true } }));
    expect(use(surged, "dagger-damage", { options }).blocked?.code).toBe("savage_attacker_used");
    const reset = advanceDnd5eSrdCombatRules({ actors: [nextHit], combat, phase: "start_turn", now: hero.createdAt });
    const refreshed = { ...nextHit, data: reset.actorDataPatches.find((row) => row.actorId === hero.id)!.data };
    expect(deal(refreshed).blocked?.code).toBe("continuation_missing");
    expect(deal(after(refreshed, use(refreshed, "longsword-attack"))).action.ledger?.savageAttacker).toBe(true);
  });

  it("keeps Light's modifier rule, the feat and the hit available throughout planning and previews", () => {
    const first = after(attacker, use(attacker, "shortsword-attack"));
    const armed = after(first, use(first, "dagger-attack", { options: { lightExtraAttack: true } }));
    const plan = use(armed, "dagger-damage", { options, targets: [{ actor: foe }] });
    expect(plan.blocked).toBeUndefined();
    expect(plan.rolls[0]?.formula).toBe("1d4");
    expect(plan.actorUpdates).toEqual([]);
    expect(plan.action.metadata.savageAttackerUsed).toBeUndefined();
    const targets = [{ actor: foe, rollTotal: 3 }];
    const preview = use(armed, "dagger-damage", { options: { ...options, commit: false }, targets });
    expect(preview.actorUpdates.some((row) => row.actorId === hero.id)).toBe(false);
    expect(preview.action.metadata.savageAttackerUsed).toBeUndefined();
    const result = use(armed, "dagger-damage", { options, targets });
    expect(result.effects[0]?.amount).toBe(3);
    const spent = after(armed, result);
    expect(dnd5eSrdTurnActionLedger(spent.data, combat, hero.id)).toMatchObject({ lightExtraAttack: "bonus", savageAttacker: true });
  });

  it("proposes damage and its cost together through a pending concentration save without changing live actors", () => {
    const armed = after(attacker, use(attacker, "longsword-attack"));
    const caster = { ...foe, data: { ...foe.data, rulesEngine: { concentration: { rollId: "spell-bless", sourceActorId: foe.id } } } };
    const targets = [{ actor: caster, rollTotal: 8 }];
    const before = structuredClone([armed, caster]);
    const pending = deal(armed, { targets });
    expect(pending.pendingSaves).toContainEqual(expect.objectContaining({ actorId: foe.id, ability: "constitution", dc: 10 }));
    expect(pending.action.metadata.savageAttackerUsed).toBe(true);
    expect(pending.actorUpdates.map((row) => row.actorId).sort()).toEqual([foe.id, hero.id]);
    expect([armed, caster]).toEqual(before);
    expect(dnd5eSrdTurnActionLedger(armed.data, combat, hero.id).savageAttacker).toBeUndefined();
    const confirmed = deal(armed, { targets, options: { ...options, saveOutcomes: { [foe.id + ":concentration"]: "success" } } });
    expect(confirmed.pendingSaves).toEqual([]);
    const committed = after(armed, confirmed);
    expect(dnd5eSrdTurnActionLedger(committed.data, combat, hero.id).savageAttacker).toBe(true);
    expect(deal(committed).blocked?.code).toBe("savage_attacker_used");
  });

  it("requires an eligible character, one other combatant, an active turn and a real damage application", () => {
    const armed = after(attacker, use(attacker, "longsword-attack"));
    expect(use(attacker, "longsword-attack", { options }).blocked?.code).toBe("savage_attacker_weapon");
    expect(deal({ ...armed, data: { ...armed.data, feats: [] } }).blocked?.code).toBe("savage_attacker_weapon");
    expect(deal({ ...armed, type: "npc" }).blocked?.code).toBe("savage_attacker_weapon");
    expect(deal(armed, { roll: { ...damage, formula: "3d12+9" } }).blocked?.code).toBe("savage_attacker_weapon");
    expect(deal(armed, { roll: { ...damage, metadata: { ...damage.metadata, calculationOverride: {} } } }).blocked?.code).toBe("savage_attacker_weapon");
    for (const input of [
      { combat: undefined }, { combat: { ...combat, active: false } }, { combat: { ...combat, turnIndex: 1 } },
      { targets: [] }, { targets: [hit, hit] }, { targets: [{ actor: armed }] }, { targets: [{ actor: { ...foe, id: "missing" } }] },
      { options: { ...options, reactionUse: true } }, { options: { ...options, applyEffect: false } }
    ]) {
      const denied = deal(armed, input);
      expect(denied.blocked?.code).toBe("savage_attacker_turn");
      expect(denied.actorUpdates).toEqual([]);
      expect(denied.effects).toEqual([]);
    }
    expect(deal(armed).blocked).toBeUndefined();
  });

  it("does not trust a comparison or a spend supplied by the roll definition", () => {
    const armed = after(attacker, use(attacker, "longsword-attack"));
    const result = deal(armed, {
      options: { applyEffect: true },
      roll: { ...damage, metadata: { ...damage.metadata, savageAttackerUsed: true, savageAttacker: { totals: [1, 90], kept: 1 } } },
    });
    expect(result.blocked).toBeUndefined();
    expect(result.action.metadata.savageAttackerUsed).toBeUndefined();
    expect(result.action.metadata.savageAttacker).toBeUndefined();
    expect(result.effects[0]?.amount).toBe(8);
  });

  it("cannot spend a grouped hit's entire weapon allowance on Savage Attacker for just one enemy", () => {
    const other = { ...foe, id: "another", name: "Guard" };
    const fight = { ...combat, combatants: [...combat.combatants,
      { ...combat.combatants[1]!, id: "turn-another", actorId: other.id, name: other.name, tokenId: "token-another" }] };
    const attack = use(attacker, "longsword-attack", { combat: fight, targets: [hit, { ...hit, actor: other }] });
    const armed = after(attacker, attack);
    const continuationId = String(attack.action.metadata.continuationId);
    const partial = deal(armed, { combat: fight, options: { ...options, continuationId } });
    expect(partial.blocked?.code).toBe("savage_attacker_hit");
    expect(partial.actorUpdates).toEqual([]);
    expect(partial.effects).toEqual([]);
    const both = deal(armed, { combat: fight, options: { applyEffect: true, continuationId },
      targets: [{ actor: foe, rollTotal: 7 }, { actor: other, rollTotal: 9 }] });
    expect(both.blocked).toBeUndefined();
    expect(both.effects).toMatchObject([{ targetActorId: foe.id, amount: 7 }, { targetActorId: other.id, amount: 9 }]);
  });

  it("rejects misses, reactions, stale or ambiguous tickets and unverified hit claims without consuming anything", () => {
    const miss = after(attacker, use(attacker, "longsword-attack", { targets: [{ ...hit, naturalD20: 1 }] }));
    expect(deal(miss).blocked?.code).toBe("continuation_missing");
    const reacted = after(attacker, use(attacker, "longsword-attack", { options: { reactionUse: true } }));
    expect(deal(reacted).blocked?.code).toBe("savage_attacker_hit");
    expect(deal(reacted, { options: { applyEffect: true } }).blocked).toBeUndefined();
    for (const [sourceRollId, outcome] of [
      [attack.id, undefined], [attack.id, "unresolved"], [attack.id, "miss"], ["item-dagger-attack", "hit"]
    ] as const) {
      const grant = grantDnd5eSrdContinuations(attacker.data, attacker.id, {
        sourceRollId, allowances: [{ rollId: damage.id }], targetActorIds: [foe.id],
        criticalOutcomes: outcome && [{ targetActorId: foe.id, criticalMinimum: 20, outcome, criticalNegated: false, finalCritical: false }]
      }, combat, hero.createdAt);
      const unverified = deal({ ...attacker, data: grant.data }, { options: { ...options, criticalHit: true } });
      expect(unverified.blocked?.code).toBe("savage_attacker_hit");
      expect(unverified.actorUpdates).toEqual([]);
    }
    const first = after(miss, use(miss, "longsword-attack"));
    expect(deal(first, { combat: { ...combat, round: 2 } }).blocked?.code).toBe("continuation_missing");
    expect(deal(first, { options: { ...options, continuationId: "stale" } }).blocked?.code).toBe("continuation_missing");
    const armed = after(attacker, use(attacker, "longsword-attack"));
    const second = use(armed, "longsword-attack");
    const both = after(armed, second);
    expect(deal(both).blocked?.code).toBe("continuation_ambiguous");
    const chosen = deal(both, { options: { ...options, continuationId: String(second.action.metadata.continuationId) } });
    expect(chosen.action.metadata.savageAttackerUsed).toBe(true);
    expect(deal(after(both, chosen)).blocked?.code).toBe("savage_attacker_used");
  });
});

describe("Magic on the current turn", () => {
  const caster: Actor = { ...hero, data: { ...hero.data, spellSlots: { level1: { current: 4, max: 4, recovery: "long" } } } };
  function cast(actor: Actor, action: string, current = combat, level = 1) {
    const spell: Item = { ...sword, id: "bolt", type: "spell", name: "Bolt",
      data: { action, level, spellAttack: true, prepared: true, damageFormula: "1d6", damageType: "force" } };
    const roll = dnd5eSrdQuickRolls(actor, [spell]).find((roll) => roll.id === "spell-bolt-attack")!;
    return strike(actor, { roll, items: [spell], options: { consumeResources: true }, combat: current });
  }

  it("distinguishes the turn's slotted cast from an Action, a free cantrip and a later Reaction", () => {
    const spent = after(caster, cast(caster, "Bonus Action"));
    for (const action of ["Action", "Reaction"]) {
      const denied = cast(spent, action, shifted);
      expect(denied.blocked?.code).toBe("spell_slot_cast");
      expect(denied.actorUpdates).toEqual([]);
      expect(denied.resourceConsumption).toEqual([]);
    }
    const active = after(spent, cast(spent, "Action", shifted, 0));
    expect(active.data.spellSlots).toMatchObject({ level1: { current: 3 } });
    const reacted = after(active, cast(active, "Reaction", { ...combat, turnIndex: 1 }));
    expect(cast(reacted, "Reaction", { ...combat, turnIndex: 1, round: 2 }).blocked?.code).toBe("reaction_already_used");
    const reset = advanceDnd5eSrdCombatRules({ actors: [reacted], combat, phase: "start_turn", now: hero.createdAt });
    const ready = { ...reacted, data: reset.actorUpdates[0]!.after };
    expect(cast(ready, "Reaction").blocked).toBeUndefined();
    expect(cast(ready, "Action").blocked).toBeUndefined();
  });

  it("permits Attack and Magic in either order but never two Magic actions via Action Surge", () => {
    const empowered = after(caster, strike(caster, { roll: surge, options: { consumeResources: true }, targets: [] }));
    const firstMagic = after(empowered, cast(empowered, "Action", combat, 0));
    expect(cast(firstMagic, "Action").blocked?.code).toBe("magic_action_used");
    expect(strike(firstMagic).blocked).toBeUndefined();
    const firstAttack = after(empowered, strike(empowered));
    const thenMagic = after(firstAttack, cast(firstAttack, "Action"));
    expect(strike(thenMagic).blocked).toBeUndefined();
  });
});

describe("hit-bound class features", () => {
  const dagger = gear("dagger");
  const rogue: Actor = { ...hero, data: { ...hero.data, level: 8,
    classes: [{ className: "Fighter", level: 5 }, { className: "Rogue", level: 3 }] } };
  const knife = dnd5eSrdQuickRolls(rogue, [dagger]);
  const stab = knife.find(({ id }) => id === "item-dagger-attack")!;
  const sneak = knife.find(({ id }) => id === "feature-sneak-attack-damage")!;
  const restrained: Actor = { ...foe, id: "restrained", data: { ...foe.data, conditions: [{ id: "restrained" }] } };
  const exposed = { ...hit, actor: restrained, naturalD20: 20 };

  it("records Sneak Attack after lethal weapon damage without taking the target through death twice", () => {
    const items = [dagger];
    const goblin: Actor = { ...foe, type: "monster", data: { hp: { current: 4, max: 10 }, armorClass: 15 } };
    const target = { ...hit, actor: goblin };
    const first = strike(rogue, { roll: stab, items, targets: [target], options: { sneakAttackEligible: true } });
    const armed = after(rogue, first);
    const rolled = { actor: goblin, rollTotal: 6 };
    const blade = knife.find(({ id }) => id === "item-dagger-damage")!;
    const ordinary = strike(armed, { roll: blade, items, targets: [rolled], options: { applyEffect: true } });
    const defeated = after(goblin, ordinary);
    expect(defeated.data).toMatchObject({ hp: { current: 0 }, lifeState: "defeated", defeated: true });
    const attacker = after(armed, ordinary);
    const followUp = { roll: sneak, items, targets: [{ ...rolled, actor: defeated }], options: { applyEffect: true } };
    const extra = strike(attacker, followUp);
    expect(extra.blocked).toBeUndefined();
    expect(extra.action).toMatchObject({ kind: "free", metadata: { activation: "on-hit", damageType: "piercing" } });
    expect(extra.rolls[0]?.formula).toBe("2d6");
    expect(extra.effects).toEqual([]);
    expect(extra.actorUpdates.some(update => update.actorId === defeated.id)).toBe(false);
    expect(extra.warnings).toContainEqual(expect.stringMatching(/already dead or defeated/));
    expect(strike(after(attacker, extra), followUp).blocked).toBeDefined();
  });

  it("restricts Sneak Attack to a qualifying target while keeping both ordinary hits", () => {
    expect(stab.metadata?.sneakAttackWeapon).toBe(true);
    const items = [dagger];
    const first = strike(rogue, { roll: stab, items, targets: [hit, exposed] });
    expect(first.rolls.map((row) => row.d20Mode)).toEqual(["normal", "advantage"]);
    const armed = after(rogue, first);
    expect(strike(armed, { roll: sneak, items }).blocked?.code).toBe("continuation_missing");
    expect(strike(armed, { roll: sneak, items, targets: [hit, exposed] }).blocked?.code).toBe("single_hit_required");
    const extra = strike(armed, { roll: sneak, items, targets: [exposed], options: { applyEffect: true } });
    expect(extra.rolls[0]?.formula).toBe("4d6"); // Rogue 3, critical hit.
    expect(extra.effects[0]).toMatchObject({ damageType: "piercing", targetActorId: restrained.id });
    const blade = knife.find(({ id }) => id === "item-dagger-damage")!;
    const ordinary = strike(after(armed, extra), { roll: blade, items, targets: [hit, exposed] });
    expect(ordinary.blocked).toBeUndefined();
    expect(ordinary.rolls.map((row) => row.targetActorId)).toEqual([foe.id, restrained.id]);
  });

  it("checks the ally ruling on the primary target only, after Advantage and Disadvantage cancel", () => {
    const items = [dagger];
    const poisoned = { ...rogue, data: { ...rogue.data, conditions: [{ id: "poisoned" }] } };
    const poison = strike(poisoned, { roll: stab, items, targets: [hit, exposed], options: { sneakAttackEligible: true } });
    expect(poison.rolls.map((row) => row.d20Mode)).toEqual(["disadvantage", "normal"]);
    const spent = after(poisoned, poison);
    for (const target of [hit, exposed]) {
      expect(strike(spent, { roll: sneak, items, targets: [target] }).blocked?.code).toBe("continuation_missing");
    }
    const allied = strike(poisoned, { roll: stab, items, targets: [exposed], options: { sneakAttackEligible: true } });
    expect(strike(after(poisoned, allied), { roll: sneak, items, targets: [exposed] }).blocked).toBeUndefined();
    const missed = strike(rogue, { roll: stab, items, targets: [{ ...exposed, naturalD20: 1 }] });
    expect(strike(after(rogue, missed), { roll: sneak, items, targets: [exposed] }).blocked?.code).toBe("continuation_missing");
  });

  const paladin: Actor = { ...hero, data: { ...hero.data, class: "Paladin", level: 8,
    classes: [{ className: "Paladin", level: 5 }, { className: "Warlock", level: 3 }],
    resources: { paladinsSmite: { current: 1, max: 1, recovery: "long" } },
    spellSlots: { level1: { current: 4, max: 4 }, level2: { current: 2, max: 2 } },
    pactSlots: { level2: { current: 2, max: 2, recovery: "short" } } } };
  it.each(["bonus", "bonus reaction after hit"])("uses a Bonus Action after a qualifying hit for Shining Smite (%s)", action => {
    const source = gear("shining-smite");
    expect(source.data.action).toBe("bonus");
    const spell = { ...source, type: "spell", data: { ...source.data, action, prepared: true } };
    const items = [sword, gear("longbow"), spell];
    const rolls = dnd5eSrdQuickRolls(paladin, items);
    const roll = rolls.find(candidate => candidate.id === "spell-shining-smite-effect")!;
    expect(roll.metadata).toMatchObject({ action: "bonus", trigger: expect.stringMatching(/hitting/i) });
    const cast = (actor: Actor) => strike(actor, { items, roll, options: { consumeResources: true } });
    const reaction = (actor: Actor) => strike(actor, { items, roll: { id: "reaction", label: "Reaction", formula: "0", metadata: { action: "reaction" } } });
    expect(cast(paladin).blocked?.code).toBe("continuation_missing");
    const missed = after(paladin, strike(paladin, { items, targets: [{ ...hit, naturalD20: 1, rollTotal: 5 }] }));
    expect(cast(missed).blocked?.code).toBe("continuation_missing");
    const ranged = after(paladin, strike(paladin, { items, roll: rolls.find(candidate => candidate.id === "item-longbow-attack")! }));
    expect(cast(ranged).blocked?.code).toBe("continuation_missing");
    for (const priorReaction of [false, true]) {
      const ready = priorReaction ? after(paladin, reaction(paladin)) : paladin;
      const armed = after(ready, strike(ready, { items }));
      expect(strike(armed, { items, roll, targets: [] }).blocked?.code).toBe("single_hit_required");
      const use = cast(armed);
      const next = after(armed, use);
      expect(use.action.kind).toBe("bonusAction");
      expect(next.data.spellSlots).toMatchObject({ level2: { current: 1 } });
      expect(strike(next, { items, roll: { id: "another", label: "Bonus", formula: "0", metadata: { action: "bonus" } } }).blocked?.code).toBe("bonus_action_already_used");
      expect(reaction(next).blocked?.code).toBe(priorReaction ? "reaction_already_used" : undefined);
    }
  });

  const spell = { ...gear("divine-smite"), type: "spell" };
  const items = [sword, spell];
  const smites = dnd5eSrdQuickRolls(paladin, items);
  const smite = smites.find(({ id }) => id === "feature-divine-smite-damage")!;

  it.each(["feature-divine-smite-damage", "spell-divine-smite-damage"])("binds %s to a melee hit and spends a Pact slot for a critical hit against Undead", (id) => {
    const options = { consumeResources: true, usePactSlot: true, applyEffect: true };
    const formula = dnd5eSrdActionFormula(paladin, items, id, options)!;
    const roll = { ...smites.find((candidate) => candidate.id === id)!, formula };
    const undead = { ...exposed, actor: { ...foe, data: { ...foe.data, monster: { statBlock: { creatureType: "Undead" } } } } };
    const targets = [undead];
    expect(strike(paladin, { items, roll, options, targets }).blocked?.code).toBe("continuation_missing");
    const hitActor = after(paladin, strike(paladin, { items, targets }));
    const cast = strike(hitActor, { items, roll, options, targets });
    expect(cast.blocked).toBeUndefined();
    expect(cast.action).toMatchObject({ kind: "bonusAction", ledger: { spellSlotCast: true } });
    expect(cast.rolls[0]?.formula).toBe(id === "feature-divine-smite-damage" ? "6d8+2d8" : "4d8+2d8+2d8");
    expect(cast.effects[0]).toMatchObject({ damageType: "radiant" });
    expect(cast.resourceConsumption).toMatchObject([{ type: "pactSlot", key: "level2", remaining: 1 }]);
    const spent = after(hitActor, cast);
    expect(spent.data.spellSlots).toEqual(paladin.data.spellSlots);
    expect(strike(spent, { items, roll, options, targets }).blocked?.code).toBe("continuation_missing");
  });

  it("limits the free Divine Smite to base level, consumes a Bonus Action and preserves the slotted spell allowance", () => {
    const armed = after(paladin, strike(paladin, { items }));
    const apply = { items, roll: smite, options: { applyEffect: true } };
    expect(strike(armed, apply).blocked?.code).toBe("divine_smite_spend_required");
    const options = { ...apply.options, consumeResources: true, useFreeResource: true };
    expect(strike(armed, { ...apply, options: { ...options, spellSlotLevel: 2 } }).blocked?.code).toBe("casting_choice_invalid");
    const cast = strike(armed, { ...apply, options });
    expect(cast.blocked).toBeUndefined();
    expect(cast.rolls[0]?.formula).toBe("2d8");
    expect(cast.resourceConsumption).toMatchObject([{ key: "paladinsSmite", remaining: 0 }]);
    expect(cast.action.ledger?.spellSlotCast).toBeUndefined();
    const fiend = { ...hit, actor: { ...foe, data: { ...foe.data, creatureType: "fiend" } } };
    expect(strike(armed, { ...apply, options, targets: [fiend] }).rolls[0]?.formula).toBe("2d8+1d8");
    expect(strike(armed, { ...apply, options, targets: [hit, exposed] }).blocked?.code).toBe("single_hit_required");
    const other = smites.find((roll) => roll.id === "spell-divine-smite-damage")!;
    expect(strike(after(armed, cast), { items, roll: other, options: { consumeResources: true } }).blocked?.code).toBe("bonus_action_already_used");
  });

  it("prevents free or misdirected Second Wind healing and empty Action Surge uses", () => {
    const roll = rolls.find((candidate) => candidate.id === "feature-second-wind-healing")!;
    const options = { consumeResources: true, applyEffect: true };
    const target = { ...hit, actor: hero };
    expect(strike(hero, { roll, options }).blocked?.code).toBe("second_wind_self");
    expect(strike(hero, { roll, options, targets: [target, hit] }).blocked?.code).toBe("second_wind_self");
    expect(strike(hero, { roll, targets: [target], options: { applyEffect: true } }).blocked?.code).toBe("second_wind_spend_required");
    expect(strike(hero, { roll, targets: [target], options }).resourceConsumption).toMatchObject([{ key: "secondWind" }]);
    expect(strike(hero, { roll: surge }).blocked?.code).toBe("action_surge_spend_required");
  });
});

describe("Light weapons", () => {
  const dagger = gear("dagger");
  const shortsword = gear("shortsword");
  const items = [dagger, shortsword, sword];
  const wielder = { ...hero, data: { ...hero.data, weaponMasteries: [{ weaponId: dagger.id }] } };
  const light = { lightExtraAttack: true };
  const nick = { weaponMastery: { use: true, nickExtraAttack: true } };
  const use = (actor: Actor, id: string, input: Partial<Dnd5eSrdActionResolutionInput> = {}) =>
    strike(actor, { items, roll: dnd5eSrdQuickRolls(actor, items).find((row) => row.id === "item-" + id)!, ...input });
  function opening(actor: Actor) {
    return after(actor, use(actor, "shortsword-attack", { targets: [{ ...hit, naturalD20: 1, rollTotal: 1 }] }));
  }

  it("requires another Light weapon in this Attack action, even on a miss, and spends only one extra attack", () => {
    expect(use(wielder, "dagger-attack", { options: light }).blocked?.code).toBe("light_attack_required");
    expect(use(after(wielder, strike(wielder)), "dagger-attack", { options: light }).blocked?.code).toBe("light_attack_required");
    const actor = opening(wielder);
    const same = use(actor, "shortsword-attack", { options: light });
    expect(same.blocked?.code).toBe("light_attack_required");
    expect(same.actorUpdates).toEqual([]);
    expect(use(actor, "longsword-attack", { options: light }).blocked?.code).toBe("light_attack_unavailable");
    expect(use(actor, "dagger-attack", { options: { ...nick, ...light } }).blocked?.code).toBe("light_attack_choice");
    expect(use(actor, "dagger-attack", { options: light, combat: { ...combat, round: 2 } }).blocked?.code).toBe("light_attack_required");
    expect(use(actor, "dagger-attack", { options: light, combat: { ...combat, turnIndex: 1 } }).blocked?.code).toBe("bonus_action_out_of_turn");
    const bonus = use(actor, "dagger-attack", { options: light, combat: shifted });
    expect(bonus.action.metadata.lightDamage).toBe("1d4 piercing");
    expect(bonus.action).toMatchObject({ kind: "bonusAction", ledger: { lightExtraAttack: "bonus", actionsUsed: 1 } });
    const spent = after(actor, bonus);
    expect(use(spent, "dagger-attack", { options: nick }).blocked?.code).toBe("weapon_mastery_nick_already_used");
    expect(use(spent, "dagger-attack", { options: light }).blocked?.code).toBe("bonus_action_already_used");
    expect(use(spent, "dagger-attack").action.ledger?.uses[0]?.attack?.used).toBe(2);

    const folded = use(actor, "dagger-attack", { options: nick });
    expect(folded.action).toMatchObject({ kind: "action", ledger: { lightExtraAttack: "nick", actionsUsed: 1 } });
    const used = after(actor, folded);
    expect(use(used, "dagger-attack", { options: light }).blocked?.code).toBe("light_attack_used");
    expect(use(used, "dagger-damage").rolls[0]?.formula).toBe("1d4");
  });

  it("binds omission to the exact triggering hit and retains critical dice", () => {
    const actor = opening(wielder);
    const ordinary = use(actor, "dagger-attack");
    const pending = after(actor, ordinary);
    const bonus = use(pending, "dagger-attack", { options: light, targets: [{ ...hit, naturalD20: 20 }] });
    const spent = after(pending, bonus);
    expect(use(spent, "dagger-damage").blocked?.code).toBe("continuation_ambiguous");
    const critical = use(spent, "dagger-damage", { options: { continuationId: String(bonus.action.metadata.continuationId) } });
    expect(critical.rolls[0]?.formula).toBe("2d4");
    expect(use(after(spent, critical), "dagger-damage").rolls[0]?.formula).toBe("1d4+2");
  });

  it.each([
    { dexterity: 8, style: false, formula: "1d4-1" },
    { dexterity: 14, style: true, formula: "1d4+2" },
    { dexterity: 14, style: false, formula: "1d4" }
  ])("preserves negative modifiers and Two-Weapon Fighting ($formula)", ({ dexterity, style, formula }) => {
    const actor = opening({ ...wielder, data: { ...wielder.data, attributes: { dexterity },
      levelOneChoices: style ? { fightingStyle: { id: "two-weapon-fighting" } } : {} } });
    const extra = use(actor, "dagger-attack", { options: light });
    expect(use(after(actor, extra), "dagger-damage").rolls[0]?.formula).toBe(formula);
  });

  it("keeps a Monk's attack on a d20 and applies the same ability to normal damage, keeping item bonuses on the extra attack", () => {
    const actor = opening({ ...hero, data: { ...hero.data, class: "Monk", level: 1, attributes: { strength: 8, dexterity: 16 } } });
    const weapon = { ...dagger, data: { ...dagger.data, ability: "strength", damageBonus: 1 } };
    const options = dnd5eSrdQuickRolls(actor, [weapon]);
    const stab = options.find((row) => row.id === "item-dagger-attack")!;
    expect(dnd5eSrdActionFormula(actor, [weapon], stab.id)).toBe(stab.formula);
    expect(stab.formula).toContain("d20");
    expect(dnd5eSrdActionFormula(actor, [weapon], "item-dagger-damage")).toBe("1d6+4");
    const extra = strike(actor, { items: [weapon], roll: stab, options: light });
    const follow = options.find((row) => row.id === "item-dagger-damage")!;
    expect(strike(after(actor, extra), { items: [weapon], roll: follow }).rolls[0]?.formula).toBe("1d6+1");
  });
});
