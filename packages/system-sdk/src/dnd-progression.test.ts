import type { Actor } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";

import {
  applyDnd5eSrdAdvancement,
  applyDnd5eSrdMulticlassLevel,
  applyDnd5eSrdRest,
  dnd5eSrdAdvancementOptions,
  dnd5eSrdAdvancementCantrips,
  dnd5eSrdCantripProgression,
  dnd5eSrdAdvancementSpells,
  dnd5eSrdCanMulticlassInto,
  dnd5eSrdCharacterProgression,
  dnd5eSrdMulticlassTraining,
  dnd5eSrdQuickRolls,
  dnd5eSrdSkillCheck,
  dnd5eSrdWeaponMasteryEligibleWeaponIds,
  previewDnd5eSrdRules,
  useDnd5eSrdAction,
} from "./index.js";

const time = "2026-08-02T00:00:00.000Z";
const attributes = { strength: 16, dexterity: 14, constitution: 14, intelligence: 13, wisdom: 18, charisma: 15 };

function character(levels: Record<string, number>, extra: Actor["data"] = {}): Actor {
  const classes = Object.entries(levels).map(([className, level]) => ({ className, level }));
  const level = classes.reduce((sum, entry) => sum + entry.level, 0);
  return {
    id: "hero", campaignId: "game", systemId: "dnd-5e-srd", type: "character", name: "Kit",
    data: {
      class: classes[0]!.className, classes, level, attributes, hp: { current: 18, max: 20, source: "story" },
      hitDice: { current: level, max: level, size: "d10" }, conditions: [], ...extra,
    },
    createdAt: time, updatedAt: time, permissions: {},
  };
}

describe("character progression from the reviewed class rules", () => {
  it("matches the advancement tables for every class from level 2 to 20 without merging class and character levels", () => {
    const model = dnd5eSrdCharacterProgression(character({ Fighter: 1 }));
    expect(model.classes).toHaveLength(12);
    expect(model.levels.at(-1)).toMatchObject({ xp: 355000, proficiencyBonus: 6 });
    for (const profile of model.classes) {
      let actor = character({ [profile.name]: 1 });
      for (let level = 2; level <= 20; level++) {
        const expected = profile.levels[level - 1]!;
        const subclassId = level === profile.subclassSelectionLevel ? profile.subclasses[0]!.id : undefined;
        const data = applyDnd5eSrdAdvancement(actor, "level-up", { subclassId });
        expect(data.level).toBe(level);
        expect(data.proficiencyBonus).toBe(model.levels[level - 1]!.proficiencyBonus);
        expect(data.features).toEqual(expect.arrayContaining(expected.features));
        if (expected.attacks) expect(data.combat).toMatchObject({ attacksPerAction: expected.attacks });
        if (expected.casterLevel) {
          const maxima = model.spellSlots[expected.casterLevel - 1]!;
          expect(Object.values(data.spellSlots as Record<string, { max: number }>).map((pool) => pool.max)).toEqual(maxima);
        }
        if (expected.pact) expect(data.spellSlots).toMatchObject({ [`level${expected.pact.level}`]: { max: expected.pact.slots, recovery: "short" } });
        actor = { ...actor, data };
      }
      expect(dnd5eSrdAdvancementOptions(actor)).toHaveLength(0);
      expect(dnd5eSrdCanMulticlassInto(actor, profile.name).eligible).toBe(false);
    }
  });

  it("checks every existing and new class prerequisite only on entry and advances the canonical class once", () => {
    const actor = character({ fighter: 2, Wizard: 1 }, { attributes: { ...attributes, strength: 8, intelligence: 10 } });
    expect(dnd5eSrdCanMulticlassInto(actor, "Monk").reasons).toEqual(["Current class Wizard requires Intelligence 13"]);
    expect(dnd5eSrdCanMulticlassInto(actor, "Paladin").reasons).toEqual([
      "Current class Wizard requires Intelligence 13", "Paladin requires Strength 13 and Charisma 13",
    ]);
    expect(dnd5eSrdCanMulticlassInto(actor, "Wizard").eligible).toBe(true);
    expect(applyDnd5eSrdMulticlassLevel(actor, "wizard").classes).toEqual([{ className: "Fighter", level: 2 }, { className: "Wizard", level: 2 }]);
    const blocked = previewDnd5eSrdRules({ actor, operation: "advancement", className: "Paladin", hitPointMode: "fixed" });
    expect(blocked.blockers).toEqual([expect.objectContaining({ path: "/className", code: "rules.class_ineligible" })]);
    expect(blocked.proposedData).toBeUndefined();
  });

  it("preserves HP damage and spent Hit Dice on a rolled Dwarf level, and applies draconic resilience once", () => {
    const actor = character({ Fighter: 2, Sorcerer: 2 }, {
      origin: { speciesId: "dwarf" },
      proficiencyBonus: 2,
      hitDice: { current: 1, max: 4, size: "d10" },
      hitDicePools: [{ className: "fighter", current: 1, max: 2, size: "d10" }, { className: "Sorcerer", current: 0, max: 2, size: "d6" }],
    });
    const data = applyDnd5eSrdMulticlassLevel(actor, "Sorcerer", { hitPointRoll: 4, subclassId: "draconic-sorcery" });
    expect(data.hp).toEqual({ current: 28, max: 30, source: "story" });
    expect(data.hitDicePools).toEqual([{ className: "Fighter", current: 1, max: 2, size: "d10" }, { className: "Sorcerer", current: 1, max: 3, size: "d6" }]);
    expect(data.resources).toMatchObject({ sorceryPoints: { max: 3 }, stonecunning: { max: 3 }, secondWind: { max: 2 } });
    const next = applyDnd5eSrdAdvancement({ ...actor, data }, "level-up");
    expect(next.hp).toEqual({ current: 36, max: 38, source: "story" });
    expect(next.resources).toMatchObject({ sorceryPoints: { max: 4 }, secondWind: { max: 2 } });
  });

  it.each(["Paladin", "Ranger"])("grants one %s style at class level 2 even with previous levels in another class", (name) => {
    const actor = character({ Cleric: 2, [name]: 1 });
    const options = { fightingStyle: "great-weapon-fighting" };
    const data = applyDnd5eSrdMulticlassLevel(actor, name, options);
    expect(data.level).toBe(4);
    expect(data.feats).toContain("fighting-style-great-weapon-fighting");
    expect(data.features).toContain("Fighting Style: Great Weapon Fighting");
    expect(dnd5eSrdCharacterProgression({ ...actor, data }).learnedFightingStyles).toEqual(["great-weapon-fighting"]);
    expect(applyDnd5eSrdMulticlassLevel(actor, name).feats).toBeUndefined();
    expect(() => applyDnd5eSrdMulticlassLevel(actor, name, { fightingStyle: "unknown" })).toThrow(/Fighting Style/);
  });

  it("offers one style on entry to Fighter and disallows a repeated or out-of-level choice", () => {
    const actor = character({ Ranger: 2 }, { features: ["Fighting Style: Archery"] });
    const add = (fightingStyle: string) => applyDnd5eSrdMulticlassLevel(actor, "Fighter", { fightingStyle });
    expect(() => add("archery")).toThrow(/unlearned Fighting Style/);
    const data = add("two-weapon-fighting");
    expect(data.feats).toContain("fighting-style-two-weapon-fighting");
    const advanced = { ...actor, data };
    expect(dnd5eSrdCharacterProgression(advanced).learnedFightingStyles).toEqual(["archery", "two-weapon-fighting"]);
    expect(() => applyDnd5eSrdMulticlassLevel(advanced, "Fighter", { fightingStyle: "defense" })).toThrow(/Fighting Style/);
  });

  it("applies the class capstone and the Constitution modifier to all twenty levels", () => {
    const data = applyDnd5eSrdAdvancement(character({ Barbarian: 19 }, {
      subclass: "Path of the Berserker", attributes: { ...attributes, strength: 23, constitution: 20 },
    }), "level-up");
    expect(data.attributes).toMatchObject({ strength: 25, constitution: 24 });
    expect(data.hp).toMatchObject({ current: 18 + 7 + 5 + 40, max: 20 + 7 + 5 + 40 });
    const split = applyDnd5eSrdMulticlassLevel(character({ Barbarian: 18, Fighter: 1 }, { subclass: "Path of the Berserker" }), "Barbarian");
    expect(split.attributes).toEqual(attributes);
  });

  it("offers a class-level feat in a secondary class and uses total level for eligibility and retroactive HP", () => {
    const actor = character({ Fighter: 15, Bard: 3 }, {
      subclasses: { Fighter: "champion", Bard: "college-of-lore" },
      resources: { bardicInspiration: { current: 1, max: 2 } },
    });
    const base = { actor, operation: "advancement", className: "Bard", hitPointMode: "fixed",
      classPreparedSpellChoices: dnd5eSrdAdvancementSpells("Bard", 2).slice(0, 7).map((spell) => spell.id) } as const;
    const next = previewDnd5eSrdRules({ ...base, featId: "ability-score-improvement", abilityChoices: { constitution: 2 } });
    expect(next.status, JSON.stringify(next.blockers)).toBe("ready");
    expect(next.proposedData).toMatchObject({ level: 19, hp: { max: 20 + 5 + 2 + 19 }, proficiencyBonus: 6 });
    const recall = previewDnd5eSrdRules({ ...base, featId: "boon-of-spell-recall", abilityChoices: { charisma: 1 } });
    expect(recall.status, JSON.stringify(recall.blockers)).toBe("ready");
    expect(recall.proposedData?.resources).toMatchObject({ bardicInspiration: { max: 3, current: 1 } });
    expect(previewDnd5eSrdRules({ ...base, featId: "boon-of-spell-recall", abilityChoices: { strength: 1 } }).status).toBe("blocked");
    expect(dnd5eSrdCharacterProgression(actor).feats).toContainEqual(expect.objectContaining({ id: "boon-of-fortitude", source: "Table option" }));
  });

  it("allows immediate Expertise in the skill learned on Rogue entry and rejects forged training", () => {
    const actor = character({ Fighter: 1 }, { skillProficiencies: ["perception", "athletics", "table-lore"], skillExpertise: ["Athletics"] });
    const base = { actor, operation: "advancement", hitPointMode: "fixed", className: "Rogue", multiclassSkillId: "stealth",
      weaponMasteryChoices: dnd5eSrdWeaponMasteryEligibleWeaponIds("Rogue").slice(0, 2) } as const;
    const review = previewDnd5eSrdRules({ ...base, skillExpertiseChoices: ["perception", "stealth"] });
    expect(review.status, JSON.stringify(review.blockers)).toBe("ready");
    expect(review.proposedData).toMatchObject({
      skillProficiencies: ["perception", "athletics", "table-lore", "stealth"],
      skillExpertise: ["Athletics", "perception", "stealth"],
    });
    expect(dnd5eSrdSkillCheck({ ...actor, data: review.proposedData! }, "stealth").formula).toBe("1d20+6");
    for (const invalid of [["stealth"], ["stealth", "stealth"], ["stealth", "arcana"], ["athletics", "stealth"], ["stealth", "table-lore"]]) {
      const denied = previewDnd5eSrdRules({ ...base, skillExpertiseChoices: invalid });
      expect(denied.blockers).toContainEqual(expect.objectContaining({ path: "/skillExpertiseChoices" }));
      expect(denied.proposedData).toBeUndefined();
    }
    expect(actor.data.skillExpertise).toEqual(["Athletics"]);
    expect(previewDnd5eSrdRules(base).status).toBe("ready");
  });

  it.each([
    { name: "Bard", level: 9, subclass: "college-of-lore", count: 2 },
    { name: "Rogue", level: 6, subclass: "thief", count: 2 },
    { name: "Ranger", level: 2, count: 1 },
    { name: "Ranger", level: 9, subclass: "hunter", count: 2 },
    { name: "Wizard", level: 2, count: 1 },
  ])("gains $count new Expertise choices at $name $level, independently of total level", ({ name, level, subclass, count }) => {
    const actor = character({ Fighter: 2, [name]: level - 1 }, {
      subclasses: { [name]: subclass }, skillProficiencies: ["history", "arcana", "stealth", "insight"], skillExpertise: ["history"],
    });
    const skills = ["arcana", "insight"].slice(0, count);
    const train = (ids: string[]) => applyDnd5eSrdMulticlassLevel(actor, name, { skillExpertiseChoices: ids });
    const next = train(skills);
    expect(next.skillExpertise).toEqual(["history", ...skills]);
    expect(() => train(["history", "insight"].slice(0, count))).toThrow(/proficient skills/);
    expect(() => train(["arcana", "insight", "stealth"].slice(0, count + 1))).toThrow(/distinct/);
    if (name === "Wizard") expect(() => train(["stealth"])).toThrow(/proficient skills/);
    expect(() => applyDnd5eSrdMulticlassLevel({ ...actor, data: next }, name, {
      skillExpertiseChoices: ["stealth"], ...(level === 2 && { subclassId: name === "Wizard" ? "evoker" : "hunter" }),
    })).toThrow(/does not grant/);
  });

  it("retains a legacy Bard’s implicit skills when adding Lore training", () => {
    const actor = character({ Bard: 2 });
    const learn = (bonusSkillChoices: string[]) => applyDnd5eSrdAdvancement(actor, "level-up", { subclassId: "college-of-lore", bonusSkillChoices });
    const data = learn(["arcana", "survival", "stealth"]);
    expect(data.skillProficiencies).toEqual(["performance", "persuasion", "perception", "arcana", "survival", "stealth"]);
    expect(() => learn(["arcana", "survival", "performance"])).toThrow(/do not have/);
    expect(() => learn(["arcana", "survival", "arcana"])).toThrow(/distinct/);
    expect(() => learn(["arcana", "survival"])).toThrow(/distinct/);
    expect(() => applyDnd5eSrdAdvancement(character({ Fighter: 2 }), "level-up", {
      subclassId: "champion", bonusSkillChoices: ["arcana", "survival", "stealth"],
    })).toThrow(/does not grant/);
  });

  it("requires new skill and instrument choices when entering Bard, not new starting gear or saving throws", () => {
    const actor = character({ Fighter: 1 }, { skillProficiencies: ["athletics"], toolProficiencies: ["flute"] });
    const training = dnd5eSrdMulticlassTraining(actor, "Bard")!;
    expect(training.skillChoices).not.toContain("athletics");
    expect(training.toolChoices).not.toContain("flute");
    const base = { operation: "advancement", actor, className: "Bard", hitPointMode: "fixed",
      classPreparedSpellChoices: dnd5eSrdAdvancementSpells("Bard", 1).slice(0, 4).map((spell) => spell.id) } as const;
    expect(previewDnd5eSrdRules(base).blockers.map((issue) => issue.path)).toEqual(["/multiclassSkillId", "/multiclassToolId"]);
    expect(previewDnd5eSrdRules({ ...base, multiclassSkillId: "athletics", multiclassToolId: "flute" }).status).toBe("blocked");
    const reviewed = previewDnd5eSrdRules({ ...base, multiclassSkillId: training.skillChoices[0], multiclassToolId: training.toolChoices[0] });
    expect(reviewed.status, JSON.stringify(reviewed.blockers)).toBe("ready");
    expect(reviewed.proposedData).toMatchObject({
      skillProficiencies: ["athletics", training.skillChoices[0]],
      toolProficiencies: ["flute", training.toolChoices[0]],
      saveProficiencies: ["strength", "constitution"],
    });
    const advanced = { ...actor, data: reviewed.proposedData! };
    expect(dnd5eSrdMulticlassTraining(advanced, "Bard")).toBeUndefined();
    expect(applyDnd5eSrdMulticlassLevel(advanced, "Bard").saveProficiencies).toEqual(["strength", "constitution"]);
  });

  it("grants cantrips only on the six class tables and never from a character-level increase", () => {
    const actor = character({ Fighter: 3 }, { subclasses: { Fighter: "champion" } });
    const baseCounts = new Map([["Bard", 2], ["Cleric", 3], ["Druid", 2], ["Sorcerer", 4], ["Warlock", 2], ["Wizard", 3]]);
    for (const { name } of dnd5eSrdCharacterProgression(actor).classes) {
      const base = baseCounts.get(name);
      for (let level = 1; level <= 20; level++) {
        const expected = !base ? 0 : level === 1 ? base : [4, 10].includes(level) ? 1 : 0;
        expect(dnd5eSrdCantripProgression(name, level).additions, name + " " + level).toBe(expected);
      }
    }
    const cantrips = dnd5eSrdAdvancementCantrips(actor, "Wizard", 1)!.options.map((entry) => entry.id);
    const book = dnd5eSrdAdvancementSpells("Wizard", 1).slice(0, 6).map((spell) => spell.id);
    const request = { actor, operation: "advancement", className: "Wizard", hitPointMode: "fixed",
      wizardSpellbookAdditions: book, classPreparedSpellChoices: book.slice(0, 4) } as const;
    for (const invalid of [cantrips.slice(0, 1), [...cantrips.slice(0, 2), cantrips[0]!], [...cantrips.slice(0, 2), book[1]!]]) {
      const result = previewDnd5eSrdRules({ ...request, classCantripChoices: invalid });
      expect(result.blockers).toContainEqual(expect.objectContaining({ path: "/classCantripChoices" }));
    }
    const choices = cantrips.slice(0, 3);
    const reviewed = previewDnd5eSrdRules({ ...request, classCantripChoices: choices });
    expect(reviewed.proposedData, JSON.stringify(reviewed.blockers)).toMatchObject({
      spellcasting: { spellbookSpells: book, cantripsByClass: { Wizard: choices } },
    });
    const wizard = { ...actor, data: reviewed.proposedData! };
    expect(dnd5eSrdAdvancementCantrips(wizard, "Wizard", 2)).toBeUndefined();
    const later = dnd5eSrdAdvancementCantrips(wizard, "Wizard", 4, [cantrips[3]!])!;
    expect(later.additions).toBe(1);
    expect(later.options.map(({ id }) => id)).toEqual(cantrips.slice(4));
  });

  it("grants Fighter armor and weapon training without Heavy armor or a second set of saving throws", () => {
    const actor = character({ Wizard: 1 });
    const result = previewDnd5eSrdRules({ actor, operation: "advancement", className: "Fighter", hitPointMode: "fixed",
      weaponMasteryChoices: dnd5eSrdWeaponMasteryEligibleWeaponIds("Fighter").slice(0, 3) });
    expect(result.proposedData).toMatchObject({
      armorTraining: ["light", "medium", "shields"], weaponProficiencies: ["martial"],
      saveProficiencies: ["intelligence", "wisdom"],
    });
  });

  it("uses separate Cleric and Paladin channels and restores only one use each per Short Rest", () => {
    const actor = character({ Paladin: 3, Cleric: 1 }, {
      subclasses: { Paladin: "oath-of-devotion" }, resources: { channelDivinity: { current: 1, max: 2 } },
    });
    const advanced = applyDnd5eSrdMulticlassLevel(actor, "Cleric");
    expect(advanced.resources).toMatchObject({ channelDivinity: { current: 2 }, paladinChannelDivinity: { current: 1 } });
    const sacredWeapon = useDnd5eSrdAction({ ...actor, data: advanced }, [], "feature-devotion-sacred-weapon");
    expect(sacredWeapon.consumed[0]).toMatchObject({ key: "paladinChannelDivinity", remaining: 0 });
    const spark = useDnd5eSrdAction({ ...actor, data: sacredWeapon.data }, [], "feature-divine-spark-healing");
    expect(spark.consumed[0]).toMatchObject({ key: "channelDivinity", remaining: 1 });
    const rolls = dnd5eSrdQuickRolls({ ...actor, data: advanced }, []);
    expect(rolls.find((roll) => roll.id === "feature-divine-spark-damage")?.metadata?.save).toMatchObject({ dc: 15 });
    const rest = applyDnd5eSrdRest({ ...actor, data: spark.data }, "short");
    expect(rest.data.resources).toMatchObject({ channelDivinity: { current: 2 }, paladinChannelDivinity: { current: 1 } });
  });

  it("moves single Warlock slots to Pact Magic and restores only the Warlock's pool when multiclassed", () => {
    const actor = character({ Warlock: 2 }, { spellSlots: { level1: { current: 0, max: 2, recovery: "short" } } });
    const advanced = applyDnd5eSrdMulticlassLevel(actor, "Wizard");
    expect(advanced).toMatchObject({ pactSlots: { level1: { current: 0, max: 2 } }, spellSlots: { level1: { max: 2, current: 2 } } });
    const next = applyDnd5eSrdMulticlassLevel({ ...actor, data: advanced }, "Warlock", { subclassId: "fiend-patron" });
    expect(next.pactSlots).toEqual({ level2: { current: 0, max: 2, recovery: "short" } });
    const cunning = useDnd5eSrdAction({ ...actor, data: next }, [], "feature-magical-cunning");
    expect(cunning.data).toMatchObject({ pactSlots: { level2: { current: 1 } }, spellSlots: { level1: { current: 2 } } });
    expect(cunning.data.spellSlots).not.toHaveProperty("level2");
  });

  it("keeps odd half-caster contributions distinct and enforces Sorcerer level for Font of Magic", () => {
    const actor = character({ Ranger: 5, Paladin: 3, Sorcerer: 2 }, {
      subclasses: { Paladin: "oath-of-devotion", Ranger: "hunter" },
      spellSlots: { level1: { current: 0, max: 4 }, level2: { current: 0, max: 3 } },
      resources: { sorceryPoints: { current: 2, max: 2 } },
    });
    const slots = applyDnd5eSrdMulticlassLevel(actor, "Paladin").spellSlots;
    expect(slots).toMatchObject({ level1: { current: 0 }, level2: { current: 0 }, level4: { max: 1 } });
    expect(slots).not.toHaveProperty("level5");
    expect(() => useDnd5eSrdAction(actor, [], "feature-create-spell-slot", { spellSlotLevel: 2 })).toThrow(/requires Sorcerer level 3/);
    const result = useDnd5eSrdAction(actor, [], "feature-create-spell-slot", { spellSlotLevel: 1 });
    expect(result.data.spellSlots).toMatchObject({ level1: { current: 1 } });
    expect(result.data.spellSlots).not.toHaveProperty("level5");
  });
});
