import type { Actor, Combat, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  advanceDnd5eSrdEffectLifecycle, applyDnd5eSrdRest, dnd5eSrdActionFormula, dnd5eSrdActionRolls, dnd5eSrdArmorClass, dnd5eSrdCompendiumEntry, dnd5eSrdSavingThrow,
  dnd5eSrdUnarmedOpportunity, dnd5eSrdSkillCheck, dnd5eSrdSpeed, endDnd5eSrdConcentration, endDnd5eSrdPotionEffects, resolveDnd5eSrdAction,
} from "./index.js";

const at = "2026-07-01T12:00:00.000Z";
const base = { campaignId: "camp", systemId: "dnd-5e-srd", createdAt: at, updatedAt: at };

function actor(id: string, data: Record<string, unknown> = {}): Actor {
  return {
    ...base, id, name: id, type: "character", ownerUserId: "user", permissions: {},
    data: {
      class: "Cleric", level: 9, speed: 30, hp: { current: 20, max: 40 }, proficiencyBonus: 4,
      attributes: { strength: 10, dexterity: 14, constitution: 10, intelligence: 10, wisdom: 16, charisma: 10 },
      spellSlots: Object.fromEntries([1, 2, 3, 4, 5].map((level) => [`level${level}`, { current: 4, max: 4 }])), ...data,
    },
  } as Actor;
}

function spell(id: string, owner = "caster"): Item {
  const entry = dnd5eSrdCompendiumEntry(id)!;
  return { ...base, id: `spell_${id}`, actorId: owner, type: "spell", name: entry.name, data: { ...entry.data, compendiumId: id, prepared: true } } as Item;
}

const mace = { ...base, id: "mace", actorId: "ally", type: "item", name: "Mace", data: { category: "weapon", weaponCategory: "simple", weaponKind: "melee", damage: "1d6", damageType: "bludgeoning", ability: "strength", equipped: true } } as Item;

function cast(id: string, input: { target?: Actor; caster?: Actor; effectChoice?: string; save?: "success" | "failure"; total?: number; slot?: number; combat?: Combat } = {}) {
  const caster = input.caster ?? actor("caster");
  const target = input.target ?? actor("ally");
  const item = spell(id);
  const roll = dnd5eSrdActionRolls(caster, [item]).find((entry) => entry.id.endsWith("-effect") || entry.id.endsWith("-healing"))!;
  const result = resolveDnd5eSrdAction({
    actor: caster, items: [item], roll, now: at, ...(input.combat ? { combat: input.combat } : {}),
    targets: [{ actor: target, items: [], ...(input.save ? { saveOutcome: input.save } : {}), ...(input.total !== undefined ? { rollTotal: input.total } : {}) }],
    options: { applyEffect: true, commit: true, spellSlotLevel: input.slot, ...(input.effectChoice ? { effectChoice: input.effectChoice } : {}) },
  });
  const after = (who: Actor) => ({ ...who, data: result.actorUpdates.find((row) => row.actorId === who.id)?.after ?? who.data }) as Actor;
  return { result, roll, caster: after(caster), target: after(target) };
}

const attack = (who: Actor) => dnd5eSrdActionRolls(who, [mace]).find((entry) => entry.id === "item-mace-attack")!;

describe("spells that change later rolls", () => {
  it("adds Bless to attacks and saves until concentration ends", () => {
    const blessed = cast("bless");
    expect(blessed.result.manualResolutionRequired).toBeUndefined();
    expect(attack(blessed.target).formula).toBe(`${attack(actor("ally")).formula}+1d4`);
    expect(dnd5eSrdUnarmedOpportunity(blessed.target, []).attack.formula).toMatch(/\+1d4$/);
    expect(dnd5eSrdSavingThrow(blessed.target, "wisdom").formula).toMatch(/\+1d4$/);
    expect(dnd5eSrdSkillCheck(blessed.target, "perception").formula).not.toContain("1d4");

    const ended = endDnd5eSrdConcentration([blessed.caster, blessed.target], "caster");
    const clear = { ...blessed.target, data: ended.actorUpdates.find((row) => row.actorId === "ally")!.after } as Actor;
    expect(dnd5eSrdSavingThrow(clear, "wisdom").formula).not.toContain("1d4");
  });

  it("applies Bane only after a failed save", () => {
    expect(dnd5eSrdSavingThrow(cast("bane", { save: "success" }).target, "wisdom").formula).not.toContain("1d4");
    expect(dnd5eSrdSavingThrow(cast("bane", { save: "failure" }).target, "wisdom").formula).toMatch(/-1d4$/);
    expect(dnd5eSrdUnarmedOpportunity(cast("bane", { save: "failure" }).target, []).attack.formula).toMatch(/-1d4$/);
    expect(dnd5eSrdUnarmedOpportunity(cast("bane", { save: "success" }).target, []).attack.formula).not.toContain("1d4");
  });

  it("maximizes real spell healing but leaves potions and temporary hit points rolled", () => {
    const cleric = actor("caster", { level: 17, features: ["Supreme Healing"] });
    const cure = spell("cure-wounds");
    const potion = { ...spell("potion-of-healing"), type: "item" as const };
    const protection = { ...cure, data: { ...cure.data, healing: "temporaryHitPoints" } };
    const formula = (item: Item) => dnd5eSrdActionFormula(cleric, [item], `${item.type}-${item.id}-healing`)!;
    expect(formula(cure)).toMatch(/^16\+/);
    expect(formula(potion)).toBe("2d4+2");
    expect(formula(protection)).toMatch(/^2d8/);
  });

  it("uses only simple melee and light martial melee weapons for Martial Arts", () => {
    const monk = actor("ally", { class: "Monk" });
    for (const [id, allowed] of [
      ["greatclub", true], ["spear", true], ["scimitar", true], ["longsword", false],
      ["hand-crossbow", false], ["dart", false], ["trident", false],
    ] as const) {
      const weapon = { ...mace, id, data: { ...dnd5eSrdCompendiumEntry(id)!.data, equipped: true } };
      const damage = dnd5eSrdActionRolls(monk, [weapon]).find((roll) => roll.id === `item-${id}-damage`)!;
      expect(Boolean(damage.metadata?.martialArts), id).toBe(allowed);
      expect(dnd5eSrdUnarmedOpportunity(monk, [weapon]).attack.metadata?.ability, id).toBe(allowed ? "dexterity" : "strength");
    }
  });

  it("asks which skill Guidance helps", () => {
    const open = cast("guidance");
    expect(open.result.pendingChoice?.options).toContain("Stealth");
    expect(dnd5eSrdSkillCheck(open.target, "stealth").formula).not.toContain("1d4");
    const guided = cast("guidance", { effectChoice: "Stealth" });
    expect(dnd5eSrdSkillCheck(guided.target, "stealth").formula).toMatch(/\+1d4$/);
    expect(dnd5eSrdSkillCheck(guided.target, "arcana").formula).not.toContain("1d4");
  });

  it("changes Armor Class and speed without editing the sheet", () => {
    const plain = actor("ally");
    expect(dnd5eSrdArmorClass(plain).value).toBe(12);
    expect(dnd5eSrdArmorClass(cast("mage-armor").target).value).toBe(15);
    expect(dnd5eSrdArmorClass(cast("shield-of-faith").target).value).toBe(14);
    expect(dnd5eSrdArmorClass(cast("barkskin").target).value).toBe(17);
    const hasted = cast("haste").target;
    expect(dnd5eSrdArmorClass(hasted).value).toBe(14);
    expect(dnd5eSrdSpeed(hasted).value).toBe(60);
    expect(dnd5eSrdSavingThrow(hasted, "dexterity").formula).toMatch(/^2d20kh1/);
    expect(dnd5eSrdSpeed(cast("longstrider").target).value).toBe(40);
    const slowed = cast("slow", { save: "failure" }).target;
    expect([dnd5eSrdArmorClass(slowed).value, dnd5eSrdSpeed(slowed).value]).toEqual([10, 15]);
    // Mage Armor needs an unarmored target.
    const mail = { ...mace, id: "mail", name: "Chain Mail", data: { armorBase: 16, dexBonus: false, armorType: "heavy", equipped: true } } as Item;
    expect(dnd5eSrdArmorClass(cast("mage-armor").target, [mail]).value).toBe(16);
  });

  it("does not add a second casting of the same spell", () => {
    const twice = cast("shield-of-faith", { target: cast("shield-of-faith").target }).target;
    expect(dnd5eSrdArmorClass(twice).value).toBe(14);
  });

  it("gives attackers disadvantage against a blurred target", () => {
    const blurred = cast("blur").target;
    const result = resolveDnd5eSrdAction({ actor: { ...actor("ally"), id: "foe" }, items: [{ ...mace, actorId: "foe" }], roll: attack(actor("ally")), now: at, targets: [{ actor: blurred }], options: { commit: false } });
    expect(result.rolls[0]).toMatchObject({ d20Mode: "disadvantage", disadvantageSources: ["ally: Blur"] });
  });

  it("raises and later returns the Hit Points from Aid", () => {
    const aided = cast("aid", { total: 5 }).target;
    expect(aided.data.hp).toEqual({ current: 25, max: 45 });
    expect(cast("aid", { total: 10, target: aided, slot: 3 }).target.data.hp).toEqual({ current: 35, max: 50 });
    expect(applyDnd5eSrdRest(aided, "long").data.hp).toEqual({ current: 40, max: 40 });
    const [row] = (aided.data.rulesEngine as { activeEffects: Array<{ id: string }> }).activeEffects;
    const ended = endDnd5eSrdPotionEffects(aided.data, { id: row!.id });
    expect([ended.ended, ended.data.hp]).toEqual([["Aid"], { current: 25, max: 40 }]);
  });

  it("keeps a Life Domain Cleric's healing bonus out of Aid's maximum", () => {
    const caster = actor("caster", { subclass: "Life Domain", features: ["Disciple of Life"] });
    const formula = (slot: number) => dnd5eSrdActionFormula(caster, [spell("aid")], "spell-spell_aid-healing", { spellSlotLevel: slot });
    expect([formula(2), formula(3)]).toEqual(["5+4", "5+5+5"]);
    expect(cast("aid", { caster, total: 9, slot: 2 }).target.data.hp).toEqual({ current: 29, max: 45 });
    expect(cast("aid", { caster, total: 15, slot: 3 }).target.data.hp).toEqual({ current: 35, max: 50 });
  });

  it("ends the chosen condition with Lesser Restoration and stabilizes with Spare the Dying", () => {
    const ill = actor("ally", { conditions: [{ id: "poisoned" }, { id: "blinded" }] });
    expect(cast("lesser-restoration", { target: ill, effectChoice: "Poisoned" }).target.data.conditions).toEqual([{ id: "blinded" }]);
    expect(cast("protection-from-poison", { target: ill }).target.data.conditions).toEqual([{ id: "blinded" }]);
    const dying = actor("ally", { hp: { current: 0, max: 40 }, lifeState: "dying", conditions: [{ id: "unconscious" }], deathSaves: { successes: 1, failures: 2 } });
    expect(cast("spare-the-dying", { target: dying }).target.data).toMatchObject({ lifeState: "stable", deathSaves: { successes: 0, failures: 0 } });
  });

  it("expires a timed boost on its round", () => {
    const combat = { ...base, id: "fight", active: true, round: 1, turnIndex: 0, combatants: ["caster", "ally"].map((id) => ({ id, tokenId: id, actorId: id, name: id, initiative: 1, defeated: false })) } as Combat;
    const boosted = cast("longstrider", { combat }).target;
    const later = advanceDnd5eSrdEffectLifecycle([boosted], { ...combat, round: 601 }, { phase: "start_round" });
    expect(later.actorUpdates[0]?.after.rulesEngine).toMatchObject({ activeEffects: [] });
  });

  it("ignores numbers written into a stored effect", () => {
    const forged = actor("ally", { rulesEngine: { activeEffects: [{ id: "x", kind: "spellBoost", boostSpellId: "shield-of-faith", armorClass: 50, boost: { armorClass: 50 } }] } });
    expect(dnd5eSrdArmorClass(forged).value).toBe(14);
  });

  it("leaves scene descriptions such as Heavily Obscured to the table", () => {
    const fog = cast("fog-cloud");
    expect(fog.target.data.conditions ?? []).toEqual([]);
    expect(fog.result.manualResolutionRequired).toBeDefined();
  });
});
