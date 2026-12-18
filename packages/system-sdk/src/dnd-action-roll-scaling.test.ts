import type { Actor, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import { dnd5eSrdActionFormula, dnd5eSrdActionRolls, startDnd5eSrdRage } from "./index.js";

const updatedAt = "2026-11-17T00:00:00.000Z";

function actor(className: string, data: Record<string, unknown> = {}): Actor {
  return {
    id: "act_scaling",
    campaignId: "camp_scaling",
    systemId: "dnd-5e-srd",
    ownerUserId: "usr_player",
    type: "character",
    name: "Scaling Hero",
    data: { class: className, level: 5, attributes: { strength: 16, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 10, charisma: 10 }, hp: { current: 30, max: 30 }, resources: {}, conditions: [], ...data },
    permissions: {},
    createdAt: updatedAt,
    updatedAt,
  };
}

function item(id: string, data: Record<string, unknown>): Item {
  return { id, campaignId: "camp_scaling", systemId: "dnd-5e-srd", actorId: "act_scaling", type: "item", name: id, data, createdAt: updatedAt, updatedAt };
}

function weapons(count: number, data: Record<string, unknown> = {}): Item[] {
  return Array.from({ length: count }, (_, index) => item(`weapon-${index}`, { category: "weapon", damage: "1d8", versatileDamage: "1d10", ability: "strength", equipped: true, ...data }));
}

describe("D&D 5e SRD action roll scaling", () => {
  it("keeps Extra Attack metadata on every weapon damage roll and off other rolls", () => {
    const rolls = dnd5eSrdActionRolls(actor("Fighter"), [...weapons(3), item("potion", { category: "consumable", damage: "2d4" })]);
    for (let index = 0; index < 3; index++) {
      for (const suffix of ["damage", "versatile-damage"]) {
        expect(rolls.find((roll) => roll.id === `item-weapon-${index}-${suffix}`)?.metadata).toMatchObject({ attacksPerAction: 2, feature: "Extra Attack" });
      }
    }
    for (const roll of rolls.filter((entry) => entry.id.startsWith("item-potion-"))) expect(roll.metadata?.feature).not.toBe("Extra Attack");
  });

  it("still grants weapon proficiency from proficiency-granting items", () => {
    const martial = weapons(1, { weaponCategory: "martial" });
    const without = dnd5eSrdActionRolls(actor("Wizard"), martial).find((roll) => roll.id === "item-weapon-0-attack")!;
    const withGrant = dnd5eSrdActionRolls(actor("Wizard"), [...martial, item("manual", { category: "gear", weaponProficiencies: ["martial"] })]).find((roll) => roll.id === "item-weapon-0-attack")!;
    expect(without.formula).not.toBe(withGrant.formula);
    expect(withGrant.formula).toBe("1d20+6");
  });

  it("builds rolls for thousands of weapons in near-linear time", () => {
    const startedAt = performance.now();
    const rolls = dnd5eSrdActionRolls(actor("Fighter"), weapons(6000));
    expect(rolls).toHaveLength(18000);
    expect(performance.now() - startedAt).toBeLessThan(2000);
  });
});

describe("D&D 5e SRD action roll isolation", () => {
  it("resolves exact hyphenated IDs while retaining eligible bonuses from other items", () => {
    const wizard = actor("Wizard");
    const inventory = [
      item("wand", { category: "weapon", ability: "strength", damage: "1d4", attackBonus: 4 }),
      item("wand-attack", { category: "weapon", weaponCategory: "martial", ability: "strength", damage: "1d6" }),
      item("wand-attack-effect", { concentration: true }),
      { ...item("ray-1", { spellAttack: true, spellcastingAbility: "intelligence" }), type: "spell" },
      item("manual", { weaponProficiencies: ["martial"], spellAttackBonus: 2 }),
      item("sealed", { requiresAttunement: true, spellAttackBonus: 9, concentration: true }),
    ];
    const formula = (id: string) => dnd5eSrdActionFormula(wizard, inventory, id);
    expect(formula("item-wand-attack")).toBe("1d20+10");
    expect(formula("item-wand-attack-attack")).toBe("1d20+6");
    expect(formula("spell-ray-1-attack")).toBe("1d20+5");
    const effect = dnd5eSrdActionRolls(wizard, inventory).find((roll) => roll.id === "item-wand-attack-effect-effect");
    expect(formula("item-wand-attack-effect-effect")).toBe(effect!.formula);
    expect(formula("spell-wand-attack-attack")).toBeUndefined();
    expect(formula("item-sealed-effect")).toBeUndefined();
  });

  it("preserves attack, effect and damage order while isolating each roll's source lists", () => {
    const fighter = actor("Fighter", { level: 15, subclass: "Champion", conditions: [{ id: "poisoned" }] });
    const spell = { ...item("spark", { spellAttack: true, spellcastingAbility: "intelligence", damageFormula: "1d6" }), type: "spell" };
    const inventory = [item("ward", { concentration: true }), ...weapons(2), spell];
    const inputs = structuredClone([fighter, inventory]);
    const rolls = dnd5eSrdActionRolls(fighter, inventory);
    expect(rolls.map(({ id }) => id)).toEqual([
      "item-weapon-0-attack", "item-weapon-1-attack", "spell-spark-attack", "item-ward-effect",
      "item-weapon-0-damage", "item-weapon-0-versatile-damage", "item-weapon-1-damage", "item-weapon-1-versatile-damage", "spell-spark-damage",
    ]);
    const [first, second, spark] = rolls.map((roll) => roll.metadata!);
    expect(first).toMatchObject({ conditionSources: ["poisoned"], criticalRange: { minimumD20: 18 } });
    for (const attack of [second!, spark!]) {
      expect(attack.conditionSources).toEqual(first!.conditionSources);
      expect(attack.conditionSources).not.toBe(first!.conditionSources);
      expect(attack.disadvantageSources).not.toBe(first!.disadvantageSources);
    }
    expect(second!.criticalRange).not.toBe(first!.criticalRange);
    expect(spark!.criticalRange).toBeUndefined();
    expect([fighter, inventory]).toEqual(inputs);
  });

  it("recomputes actor and inventory grants after edits, including lost attunement", () => {
    const wizard = actor("Wizard", { conditions: [{ id: "poisoned" }] });
    const guide = item("guide", { category: "gear", weaponProficiencies: ["martial"] });
    const inventory = [...weapons(1, { weaponCategory: "martial" }), guide];
    expect(dnd5eSrdActionRolls(wizard, inventory)[0]).toMatchObject({ formula: "2d20kl1+6" });
    wizard.data.conditions = [];
    guide.data.requiresAttunement = true;
    expect(dnd5eSrdActionRolls(wizard, inventory)[0]).toMatchObject({ formula: "1d20+3", metadata: { proficient: false } });
    wizard.data.class = "Fighter";
    wizard.data.subclass = "Champion";
    expect(dnd5eSrdActionRolls(wizard, inventory)[0]).toMatchObject({ formula: "1d20+6", metadata: { criticalHitOn: "19-20" } });
  });

  it("applies Rage only to primary and versatile Strength damage while it is active", () => {
    const barbarian = actor("Barbarian", { resources: { rage: { current: 2, max: 3, recovery: "long" } } });
    const resting = barbarian.data;
    const inventory = [
      ...weapons(1, { secondaryDamageFormula: "1d4" }),
      item("bow", { category: "weapon", ability: "dexterity", damage: "1d6" }),
    ];
    barbarian.data = startDnd5eSrdRage({ actor: barbarian, now: updatedAt }).data;
    const boosted = () => dnd5eSrdActionRolls(barbarian, inventory).filter((roll) => roll.metadata?.rageDamageBonus);
    expect(boosted().map((roll) => roll.id)).toEqual(["item-weapon-0-damage", "item-weapon-0-versatile-damage"]);
    barbarian.data = resting;
    expect(boosted()).toEqual([]);
  });
});
