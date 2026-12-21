import { describe, expect, it } from "vitest";
import { DND_5E_SRD_MONSTER_STAT_BLOCKS } from "./dnd-monster-stat-blocks.js";

describe("SRD mixed damage", () => {
  it("only splits fixed two-type hits with no additional ruling", () => {
    let count = 0;
    for (const [id, monster] of Object.entries(DND_5E_SRD_MONSTER_STAT_BLOCKS)) {
      for (const action of monster.actions) {
        const parts = action.damageComponents;
        const label = `${id} ${action.name}`;
        const eligible = action.kind === "action" && typeof action.attackBonus === "number" &&
          action.damageType?.includes("/") && action.damageType !== "slashing/origin" &&
          !action.save && !action.condition && !action.effects && !action.recharge && !action.summary && !action.summaryMetadata;
        expect(Boolean(parts), label).toBe(Boolean(eligible));
        if (!parts) continue;
        expect(parts.map((part) => part.formula).join("+"), label).toBe(action.damageFormula);
        expect(parts.map((part) => part.damageType).join("/"), label).toBe(action.damageType);
        count++;
      }
    }
    expect(count).toBe(88);
  });

  it.each([
    ["giant-spider", "Bite", "piercing", "1d8+3", "poison", "2d6"],
    ["ancient-gold-dragon", "Rend", "slashing", "2d8+10", "fire", "2d8"],
    ["knight", "Heavy Crossbow", "piercing", "2d10", "radiant", "1d8"],
    ["scorpion", "Sting", "piercing", "1", "poison", "1d6"],
    ["cultist", "Ritual Sickle", "slashing", "1d4+1", "necrotic", "1"],
  ] as const)("keeps the exact dice and constants for %s %s", (id, name, physical, base, extra, bonus) => {
    const action = DND_5E_SRD_MONSTER_STAT_BLOCKS[id]!.actions.find((entry) => entry.name === name);
    expect(action?.damageComponents).toEqual([
      { damageType: physical, formula: base },
      { damageType: extra, formula: bonus },
    ]);
  });
});
