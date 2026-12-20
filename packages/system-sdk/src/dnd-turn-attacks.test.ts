import type { Actor, Combat, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  advanceDnd5eSrdCombatRules,
  dnd5eGearStack,
  dnd5eInventoryApplyPatch,
  dnd5eInventoryMetadata,
  dnd5eSrdCompendiumEntry,
  dnd5eSrdQuickRolls,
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
