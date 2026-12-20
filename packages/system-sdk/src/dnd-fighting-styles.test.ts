import type { Actor, DiceRollTerm, Item } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import {
  dnd5eGreatWeaponBonus, dnd5eSrdActionFormula, dnd5eSrdArmorClass, dnd5eSrdCalculationExplanation,
  dnd5eSrdCompendiumEntry, dnd5eSrdQuickRolls, dnd5eSrdTargetArmorClass, resolveDnd5eSrdAction
} from "./index.js";
import { timestampedFixture } from "./test-fixtures.js";

const table = { campaignId: "campaign", systemId: "dnd-5e-srd" };
function fighter(style: string): Actor {
  return timestampedFixture({ ...table, id: "hero", type: "character", permissions: {}, name: "Hero",
    data: { class: "Fighter", level: 2, attributes: { strength: 16, dexterity: 14 },
      levelOneChoices: { fightingStyle: { id: style } }, features: ["Fighting Style"] } });
}
function gear(id: string): Item {
  const source = dnd5eSrdCompendiumEntry(id)!;
  return timestampedFixture({ ...table, id, actorId: "hero", type: "item", name: source.name,
    data: { ...source.data, compendiumId: id, equipped: true } });
}

it("adds Archery once to Ranged weapons, not melee weapons that can be thrown or damage rolls", () => {
  const actor = fighter("archery");
  actor.data.features = ["Archery", "Fighting Style: Archery"];
  actor.data.feats = ["fighting-style-archery"];
  const items = [gear("longbow"), gear("javelin")];
  expect(dnd5eSrdQuickRolls(actor, items)).toContainEqual(expect.objectContaining({
    id: "item-longbow-attack", formula: "1d20+6", metadata: expect.objectContaining({ archeryBonus: 2 })
  }));
  expect(dnd5eSrdActionFormula(actor, items, "item-longbow-damage")).toBe("1d8+2");
  expect(dnd5eSrdActionFormula(actor, items, "item-javelin-attack")).toBe("1d20+5");
  expect(dnd5eSrdActionFormula(fighter("defense"), items, "item-longbow-attack")).toBe("1d20+4");
});

it("adds Defense to worn armor in the sheet, hit check and explanation, never a shield alone", () => {
  const actor = fighter("defense");
  const plate = gear("plate-armor"), shield = gear("shield-armor");
  const items = [plate, shield];
  expect(dnd5eSrdArmorClass(actor, items)).toMatchObject({ value: 21, base: 18, shieldBonus: 2, defenseStyleBonus: 1 });
  expect(dnd5eSrdTargetArmorClass({ actor, items })).toBe(21);
  const explanation = dnd5eSrdCalculationExplanation(actor, items).fields.find(({ id }) => id === "armor-class");
  expect(explanation).toMatchObject({ result: 21, terms: expect.arrayContaining([
    expect.objectContaining({ label: "Fighting Style: Defense", signedValue: 1 })
  ]) });
  expect(dnd5eSrdArmorClass(actor, [gear("leather-armor")]).value).toBe(14);
  plate.data.equipped = false;
  expect(dnd5eSrdArmorClass(actor, items).value).toBe(14);
});

it("floors kept positive weapon dice only for melee damage held in two hands", () => {
  const actor = fighter("great-weapon-fighting");
  const terms: DiceRollTerm[] = [
    { type: "die", sides: 6, count: 4, results: [1, 1, 2, 6], kept: [1, 2, 6] },
    { type: "die", sides: 6, count: 1, sign: -1, results: [1] },
    { type: "modifier", value: 1 }
  ];
  expect(dnd5eGreatWeaponBonus(actor, gear("longsword"), "item-longsword-damage", terms)).toBeUndefined();
  expect(dnd5eGreatWeaponBonus(actor, gear("longsword"), "item-longsword-versatile-damage", terms)).toBe(3);
  expect(dnd5eGreatWeaponBonus(actor, gear("longbow"), "item-longbow-damage", terms)).toBeUndefined();
  expect(dnd5eGreatWeaponBonus(actor, gear("greatsword"), "item-greatsword-attack", terms)).toBeUndefined();
  expect(dnd5eGreatWeaponBonus(fighter("defense"), gear("greatsword"), "item-greatsword-damage", terms)).toBeUndefined();
});

it("keeps the fair critical roll and adjusts damage before resistance, with evidence", () => {
  const actor = fighter("great-weapon-fighting");
  const items = [gear("greatsword")];
  const target = { ...actor, id: "target", data: { resistance: ["slashing"], hp: { current: 30, max: 30 } } };
  const roll = dnd5eSrdQuickRolls(actor, items).find((row) => row.id === "item-greatsword-damage")!;
  const rollTerms: DiceRollTerm[] = [{ type: "die", count: 4, sides: 6, kept: [1, 2, 4, 5] }, { type: "modifier", value: 3 }];
  const original = structuredClone(rollTerms);
  const resolved = resolveDnd5eSrdAction({ actor, items, roll, targets: [{ actor: target, rollTotal: 15, rollTerms }],
    options: { applyEffect: true, criticalHit: true } });
  expect(resolved.blocked).toBeUndefined();
  expect(resolved.rolls[0]?.formula).toBe("4d6+3");
  expect(rollTerms).toEqual(original);
  expect(resolved.effects[0]).toMatchObject({ amount: 9, before: 30, after: 21 });
  expect(resolved.warnings.join(" ")).toContain("Rolled 15, +3 for 18 damage before defenses");
});
