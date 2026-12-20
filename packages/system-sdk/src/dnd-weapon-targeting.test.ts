import { describe, expect, it } from "vitest";
import type { Actor, Item } from "@open-tabletop/api-contracts";
import { dnd5eSrdActionRolls, resolveDnd5eSrdAction, type Dnd5eSrdWeaponTargeting } from "./index.js";

const now = "2026-11-20T10:00:00.000Z";
const base = { campaignId: "campaign", systemId: "dnd-5e-srd", createdAt: now, updatedAt: now };
const weapon: Item = { ...base, id: "blade", type: "item", name: "Blade", actorId: "a",
  data: { category: "weapon", weaponKind: "melee", damage: "1d8", ability: "strength", equipped: true } };

function actor(id: string, conditions: string[]): Actor {
  return { ...base, id, type: "character", name: id, permissions: {}, data: {
    class: "Fighter", level: 1, attributes: { strength: 16, dexterity: 10 }, hp: { current: 12, max: 12 }, conditions,
  } };
}

const adjacent: Dnd5eSrdWeaponTargeting = { distanceFt: 5, sourceCanSeeTarget: true, targetCanSeeSource: true, coverBonus: 0 };

function attempt(map: Dnd5eSrdWeaponTargeting | undefined, source: string[] = [], recipient: string[] = [], naturalD20 = 8, items: Item[] = []) {
  const attacker = actor("a", source);
  const roll = dnd5eSrdActionRolls(attacker, [weapon]).find(row => row.id === "item-blade-attack")!;
  const target = { actor: actor("b", recipient), items, weaponTargeting: map, naturalD20, rollTotal: naturalD20 + 5 };
  const result = resolveDnd5eSrdAction({ actor: attacker, items: [weapon], roll, targets: [target], now });
  expect(result.blocked).toBeUndefined();
  return { dice: result.rolls[0], outcomes: result.action.metadata.criticalOutcomes };
}

describe("weapon roll mode for a reviewed map target", () => {
  it.each(["paralyzed", "unconscious"])("upgrades only measured close hits on %s without changing the die or bypassing armor", condition => {
    const attack = (map?: Dnd5eSrdWeaponTargeting, natural = 8, items?: Item[]) => attempt(map, [], [condition], natural, items);
    expect(attack(adjacent).outcomes).toMatchObject([
      { outcome: "critical-hit", naturalD20: 8, criticalMinimum: 20, finalCritical: true },
    ]);
    expect(attack().outcomes).toMatchObject([{ outcome: "hit", finalCritical: false }]);
    expect(attack({ ...adjacent, distanceFt: 5.1 }).outcomes).toMatchObject([{ outcome: "hit" }]);
    expect(attack({ ...adjacent, coverBonus: 5 }).outcomes).toMatchObject([{ outcome: "miss" }]);
    expect(attack(adjacent, 1).outcomes).toMatchObject([{ outcome: "miss" }]);
    const armor = { ...weapon, actorId: "b", id: "armour", data: { equipped: true, criticalHitsBecomeNormalHits: true } };
    expect(attack(adjacent, 8, [armor]).outcomes).toMatchObject([
      { outcome: "critical-hit", criticalNegated: true, finalCritical: false },
    ]);
    expect(attack({ ...adjacent, distanceFt: 10 }).dice?.d20Mode).toBe(condition === "unconscious" ? "normal" : "advantage");
  });

  it("cancels multiple sources either way, with distance determining the benefit of Prone", () => {
    expect(attempt(adjacent, [], ["prone"]).dice).toMatchObject({ formula: "2d20kh1+5" });
    expect(attempt({ ...adjacent, distanceFt: 10 }, [], ["prone"]).dice).toMatchObject({ formula: "2d20kl1+5" });
    const cancelled = attempt({ ...adjacent, longRange: true, threatened: true }, ["poisoned"], ["restrained"]).dice!;
    expect(cancelled.formula).toBe("1d20+5");
    expect(cancelled.disadvantageSources).toEqual(expect.arrayContaining(["Long range", "Ranged attack in close combat", "Poisoned"]));
    expect(cancelled.advantageSources).toContain("b: Restrained");
  });

  it("respects a special sense that sees an Invisible attacker or target", () => {
    expect(attempt(adjacent, ["invisible"]).dice).toMatchObject({ formula: "1d20+5" });
    expect(attempt(adjacent, [], ["invisible"]).dice).toMatchObject({ formula: "1d20+5" });
    expect(attempt({ ...adjacent, targetCanSeeSource: false }, ["invisible"]).dice).toMatchObject({ formula: "2d20kh1+5" });
    expect(attempt({ ...adjacent, sourceCanSeeTarget: false }, [], ["invisible"]).dice).toMatchObject({ formula: "2d20kl1+5" });
    expect(attempt({ ...adjacent, sourceCanSeeTarget: false, targetCanSeeSource: false }).dice).toMatchObject({ d20Mode: "normal" });
  });

  it("does not drop numerical modifiers or force a miss on a natural 20", () => {
    expect(attempt({ ...adjacent, threatened: true, ruling: "advantage" }, ["poisoned"]).dice).toMatchObject({
      formula: "2d20kh1+5", advantageSources: ["GM ruling"], disadvantageSources: [],
    });
    expect(attempt({ ...adjacent, ruling: "normal" }, [], ["prone"]).dice).toMatchObject({ formula: "1d20+5" });
    expect(attempt({ ...adjacent, coverBonus: 2 }).outcomes).toMatchObject([{ outcome: "hit" }]);
    expect(attempt({ ...adjacent, coverBonus: 5 }).outcomes).toMatchObject([{ outcome: "miss" }]);
    expect(attempt({ ...adjacent, coverBonus: 5 }, [], [], 20).outcomes).toMatchObject([{ outcome: "critical-hit" }]);
  });
});
