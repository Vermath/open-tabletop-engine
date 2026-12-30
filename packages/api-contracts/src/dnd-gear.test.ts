import { describe, expect, it } from "vitest";
import { dnd5eHaggleDiscount, dnd5eShopBuyback, dnd5eShopPrice, dndSavageAttackerWeapon } from "./dnd-gear.js";
import type { Item } from "./domain-types.js";

const actor = { id: "hero", type: "character", data: { feats: ["Savage Attacker"] } };
const blade: Item = {
  id: "sword", actorId: actor.id, campaignId: "table", systemId: "dnd-5e-srd", type: "item", name: "Moonblade",
  createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
  data: { category: "weapon", damage: "1d8", damageType: "slashing", ability: "strength", equipped: true },
};
// An ordinary SDK damage QuickRoll has no damageType, actionType or attackType.
const hit = {
  id: "item-sword-damage", formula: "1d8+4",
  metadata: {
    sourceItemId: "sword", sourceItemType: "item", effectKind: "damage", activation: "on-hit",
    continuation: { family: "item:sword", activation: "on-hit", role: "primary" },
  },
};
function eligible(formula: string, metadata = {}, data = {}) {
  return dndSavageAttackerWeapon(actor, { ...hit, formula, metadata: { ...hit.metadata, ...metadata } },
    [{ ...blade, data: { ...blade.data, ...data } }]);
}

describe("scaling shop discounts", () => {
  const shop = { open: true, dc: 15, discountPercent: 10, bonusPerPoint: 2, maxDiscountPercent: 30, allowSales: true };

  it("uses the full total and caps the bonus, including when the last step is partial", () => {
    expect([14, 15, 16, 18, 20, 24, 25, 28].map(total => dnd5eHaggleDiscount(shop, total)))
      .toEqual([0, 10, 12, 16, 20, 28, 30, 30]);
    expect(dnd5eHaggleDiscount({ ...shop, bonusPerPoint: 7 }, 18)).toBe(30);
    expect(dnd5eHaggleDiscount({ dc: 15, discountPercent: 10 }, 29)).toBe(10);
    expect(dnd5eHaggleDiscount({ ...shop, discountPercent: 0 }, 29)).toBe(0);
    expect(dnd5eHaggleDiscount({ ...shop, dc: undefined }, 29)).toBe(0);
  });

  it("caps a return at the lowest possible price per pack, with copper rounding", () => {
    const entry = { id: "pack", name: "Pack", type: "gear", unitPriceGp: 1.05, data: {} };
    const merchant = { version: 1 as const, name: "Stall", description: "", catalog: [entry], buybackRate: 1, shop };
    expect(dnd5eShopPrice(entry, 30)).toBe(74);
    expect(dnd5eShopBuyback(merchant, entry, 3).totalCopper).toBe(222);
    expect(dnd5eShopBuyback(merchant, { ...entry, sellPriceGp: 5 }, 3).totalCopper).toBe(222);
    expect(dnd5eShopPrice({ ...entry, unitPriceGp: 0.01 }, 50)).toBe(1);
  });
});

describe("Savage Attacker weapon dice", () => {
  it("matches the primary hit and the specific Versatile continuation by source item", () => {
    expect(dndSavageAttackerWeapon(actor, hit, [blade])).toBe(blade);
    const sword = { ...blade, data: { ...blade.data, versatileDamage: "1d10" } };
    const versatile = { id: "item-sword-versatile-damage", formula: "1d10+4", metadata: {
      ...hit.metadata, continuation: { ...hit.metadata.continuation, role: "versatile" },
    } };
    expect(dndSavageAttackerWeapon(actor, versatile, [sword])).toBe(sword);
    expect(dndSavageAttackerWeapon(actor, versatile, [blade])).toBeUndefined();
    expect(dndSavageAttackerWeapon(actor, { ...hit, id: versatile.id }, [sword])).toBeUndefined();
  });

  it("allows only the weapon dice with flat bonuses, including Light, Rage, Monk and critical rolls", () => {
    expect(eligible("2d6+5+2", { feature: "Extra Attack", rageDamageBonus: 2 },
      { damage: "2d6", attackBonus: 1, damageBonus: 1, magicBonus: 1 })).toBeDefined();
    expect(eligible("1d8", { lightExtraAttack: true })).toBeDefined();
    expect(eligible("1d8-1")).toBeDefined();
    expect(eligible("1d10+4", { martialArts: { die: "d10", dexterousAttacks: true } })).toBeDefined();
    expect(eligible("2d8+4", { criticalHit: true })).toBeDefined();
    expect(eligible("4d6+4", { criticalHit: true }, { damage: "2d6" })).toBeDefined();
  });

  it("requires the actual character feat and an owned, available D&D weapon", () => {
    for (const data of [{ features: ["Savage Attacker"] }, { feats: ["Improved Savage Attacker"] }, { feats: ["Skilled"] }])
      expect(dndSavageAttackerWeapon({ ...actor, data }, hit, [blade])).toBeUndefined();
    expect(dndSavageAttackerWeapon({ ...actor, type: "monster" }, hit, [blade])).toBeUndefined();
    for (const change of [{ id: "other" }, { actorId: "other" }, { type: "spell" }, { systemId: "generic-fantasy" }])
      expect(dndSavageAttackerWeapon(actor, hit, [{ ...blade, ...change }])).toBeUndefined();
    for (const change of [{ equipped: false }, { category: "gear" }, { dnd5eInventory: { quantity: 0 } },
      { damageType: "unknown" }, { damage: "1d8+1d4" }, { secondaryDamageFormula: "1d4" }, { extraDamageFormula: "1d6" }])
      expect(eligible(hit.formula, {}, change)).toBeUndefined();
  });

  it("rejects mixed or substituted dice, attacks, spell damage, saves, riders and calculation overrides", () => {
    for (const formula of ["1d8+1d6+4", "1d8-1d8", "-1d8", "0d8", "8", "1d8!", "1d8kh1", "1d8*2", "2d8", "1d12+4"])
      expect(eligible(formula), formula).toBeUndefined();
    for (const metadata of [
      { effectKind: "attack" }, { activation: "follow-up" }, { sourceItemType: "spell" }, { sourceItemId: "other" },
      { continuation: { ...hit.metadata.continuation, family: "item:other" } }, { damageType: "fire" },
      { damageTypes: ["slashing", "fire"] }, { damageTypeOptions: ["fire"] }, { damageBreakdown: { fire: "1d4" } },
      { save: { ability: "constitution" } }, { appliesCondition: "poisoned" }, { monsterRider: {} }, { calculationOverride: {} },
    ]) expect(eligible(hit.formula, metadata)).toBeUndefined();
  });
});
