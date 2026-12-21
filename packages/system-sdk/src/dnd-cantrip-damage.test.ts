import type { Actor, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import { dnd5eSrdActionFormula, dnd5eSrdCompendiumEntry, dnd5eSrdQuickRolls } from "./index.js";

const shared = {
  campaignId: "court", systemId: "dnd-5e-srd", createdAt: "2026-12-20T00:00:00.000Z", updatedAt: "2026-12-20T00:00:00.000Z",
};
const caster: Actor = {
  ...shared, id: "scholar", type: "character", name: "Scholar", permissions: {},
  data: { level: 5, class: "Wizard", attributes: { intelligence: 14 } },
};

function cantrip(id: string): Item {
  const record = dnd5eSrdCompendiumEntry(id)!;
  return { ...shared, id, type: "spell", actorId: caster.id, name: record.name, data: { ...record.data, compendiumId: id } };
}

describe("spell action compatibility", () => {
  it.each([
    ["produce-flame", 8], ["ray-of-frost", 8], ["shocking-grasp", 8], ["sacred-flame", 8],
    ["vicious-mockery", 6], ["acid-splash", 6], ["eldritch-blast", 10],
  ] as const)("scales numeric and named cantrip tiers for %s with total character level", (id, sides) => {
    const item = cantrip(id);
    const damage = "spell-" + id + "-damage";
    for (const [level, count] of [[4, 1], [5, 2], [10, 2], [11, 3], [16, 3], [17, 4], [20, 4]] as const) {
      const actor = { ...caster, data: { ...caster.data, level } };
      const expected = count + "d" + sides;
      expect(dnd5eSrdActionFormula(actor, [item], damage, {})).toBe(expected);
      expect(dnd5eSrdQuickRolls(actor, [item]).find(row => row.id === damage)?.formula).toBe(expected);
    }
    const mixed = { ...caster, data: { ...caster.data, classes: [{ className: "Wizard", level: 5 }, { className: "Cleric", level: 6 }] } };
    expect(dnd5eSrdActionFormula(mixed, [item], damage, {})).toBe("3d" + sides);
  });

  it("honors named overrides at the same level and keeps sheet-specific modifiers", () => {
    const item = cantrip("ray-of-frost");
    item.data.cantripScaling = { level5: "2d8+@spellcasting", 5: "2d8" };
    item.data.spellcastingAbility = "intelligence";
    expect(dnd5eSrdActionFormula(caster, [item], "spell-ray-of-frost-damage", {})).toBe("2d8+2");
  });

  it.each(["ray-of-frost", "shocking-grasp"])("keeps %s attack and damage paired on earlier stored grants", id => {
    const item = cantrip(id);
    delete item.data.spellAttack;
    const rolls = dnd5eSrdQuickRolls(caster, [item]);
    expect(rolls.find(row => row.id === "spell-" + id + "-attack")?.metadata).toMatchObject({ attackType: "spell" });
    expect(rolls.find(row => row.id === "spell-" + id + "-damage")?.metadata).toMatchObject({ activation: "on-hit" });
    item.data.spellAttack = false;
    expect(dnd5eSrdQuickRolls(caster, [item]).some(row => row.id === "spell-" + id + "-attack")).toBe(false);
  });

  it("does not turn a bonus action light source into an immediate attack", () => {
    expect(dnd5eSrdQuickRolls(caster, [cantrip("produce-flame")]).some(row => row.id === "spell-produce-flame-attack")).toBe(false);
  });
});
