import type { Actor, DiceRollTerm } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import { dnd5eSrdMonsterActionRolls, dnd5eSrdMonsterActorData, resolveDnd5eSrdAction } from "./index.js";
import { timestampedFixture } from "./test-fixtures.js";

function actor(id: string, data: Actor["data"]): Actor {
  return timestampedFixture({ id, campaignId: "camp", systemId: "dnd-5e-srd", type: "monster", name: id, data, permissions: {} });
}

function dice(sides: number, ...results: number[]): DiceRollTerm {
  return { type: "die", count: results.length, sides, kept: results, results };
}

const three: DiceRollTerm = { type: "modifier", value: 3 };
const target = actor("target", { hp: { current: 100, max: 100 }, immunity: ["poison"] });

function bite(rollTotal?: number, rollTerms?: DiceRollTerm[], criticalHit = false) {
  const spider = actor("spider", dnd5eSrdMonsterActorData("giant-spider")!);
  // A saved actor from before the catalog split has only the combined formula.
  const saved = spider.data.monster as { statBlock: { actions: { damageComponents?: unknown }[] } };
  delete saved.statBlock.actions[0]!.damageComponents;
  const roll = dnd5eSrdMonsterActionRolls(spider).find((entry) => entry.id === "monster-bite-damage")!;
  return resolveDnd5eSrdAction({
    actor: spider, roll, targets: [{ actor: target, rollTotal, rollTerms }],
    options: { applyEffect: true, criticalHit, commit: rollTotal !== undefined },
  });
}

describe("catalog monster hit components", () => {
  it("shows a legacy sheet's two formulas before rolling without inventing damage", () => {
    const preview = bite();
    expect(preview.manualResolutionRequired).toBeUndefined();
    expect(preview.action.metadata.damageComponents).toEqual([
      { damageType: "piercing", formula: "1d8+3" }, { damageType: "poison", formula: "2d6" },
    ]);
    expect(preview.action.metadata.damageBreakdown).toBeUndefined();
    expect(preview.effects).toEqual([]);
  });

  it("doubles both dice pools on a critical but adds the flat modifier once", () => {
    const result = bite(30, [dice(8, 8, 4), three, dice(6, 1, 3, 5, 6)], true);
    expect(result.rolls[0]?.formula).toBe("2d8+3+4d6");
    expect(result.action.metadata.damageComponents).toEqual([
      { damageType: "piercing", formula: "2d8+3" }, { damageType: "poison", formula: "4d6" },
    ]);
    expect(result.action.metadata.damageBreakdown).toEqual({ piercing: 15, poison: 15 });
    expect(result.effects).toMatchObject([{ amount: 15, after: 85, immunity: ["poison"] }]);
  });

  it("preserves a flat point of damage when only the second pool rolls dice", () => {
    const scorpion = actor("scorpion", dnd5eSrdMonsterActorData("scorpion")!);
    const roll = dnd5eSrdMonsterActionRolls(scorpion).find((entry) => entry.id === "monster-sting-damage")!;
    const result = resolveDnd5eSrdAction({
      actor: scorpion, roll, options: { applyEffect: true, criticalHit: true },
      targets: [{ actor: target, rollTotal: 6, rollTerms: [{ type: "modifier", value: 1 }, dice(6, 3, 2)] }],
    });
    expect(result.action.metadata.damageBreakdown).toEqual({ piercing: 1, poison: 5 });
    expect(result.effects).toMatchObject([{ amount: 1, after: 99 }]);
  });

  it("never assigns a total across types when dice, faces or sums are missing or disagree", () => {
    for (const result of [
      bite(11), bite(11, [dice(8, 4), three]), bite(11, [dice(6, 4), three, dice(6, 1, 3)]),
      bite(11, [dice(8, 4), three, dice(6, 0, 4)]), bite(12, [dice(8, 4), three, dice(6, 1, 3)]),
    ]) {
      expect(result.manualResolutionRequired?.supportStatus).toBe("manual");
      expect(result.effects).toEqual([]);
      expect(result.action.metadata.damageBreakdown).toBeUndefined();
    }
  });
});
