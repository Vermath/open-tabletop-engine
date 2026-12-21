import type { Actor, DndHomebrewInput, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  applyDnd5eSrdAdvancement, applyDnd5eSrdFeat, dnd5eSrdActionClassificationIssues, dnd5eSrdActionFormula,
  dnd5eSrdQuickRolls, dndHomebrewFeatureRolls, resolveDnd5eSrdAction, buildDndCustomContent, dnd5eSrdActionRolls, dnd5eSrdClassAdvancementProfile,
  dnd5eSrdCharacterOrigins, dnd5eSrdCharacterTemplate, useDnd5eSrdAction,
  dnd5eSrdSavingThrow, dnd5eSrdSkillCheck, dndHomebrewEquipmentData, planDndHomebrew, type DndCustomContentKind,
} from "./index.js";
import { dnd5eSrdCustomAdvancementFeats } from "./dnd-homebrew-feats.js";
import { timestampedFixture } from "./test-fixtures.js";

function entry(kind: DndCustomContentKind, name: string, data: Record<string, unknown>) {
  const draft = buildDndCustomContent({
    id: "campaign-item:" + name.toLowerCase().replaceAll(" ", "-"), kind, name, summary: "Written at the table.",
    sourceName: "River group", sourceVersion: "2", contentVersion: "3", license: { usage: "private_home_game", name: "Private" },
    data: { description: "Description", ...data },
  });
  if (!draft.ok) throw new Error(JSON.stringify(draft.errors));
  return draft.entry;
}

const hero: Actor = timestampedFixture({
  id: "act", campaignId: "camp", systemId: "dnd-5e-srd", type: "character", name: "Ena", data: {}, permissions: {},
});
const create: Extract<DndHomebrewInput["target"], { mode: "create" }> = {
  mode: "create", name: hero.name, classSkills: ["perception", "nature"],
  standardArrayAssignment: { strength: 8, dexterity: 14, constitution: 13, intelligence: 10, wisdom: 15, charisma: 12 },
};
const grant = { mode: "grant" as const, actorId: hero.id };
const keeper = entry("class", "Lockkeeper", {
  hitDie: "d8", primaryAbilities: ["wisdom"], savingThrows: ["wisdom", "dexterity"], skillChoiceCount: 2,
  skillProficiencies: ["Nature", "Perception", "Athletics"], spellcastingProgression: "full",
  features: [{ level: 1, name: "Dawn watch", description: "See in mist" }, { level: 2, name: "Still pools", description: "Read currents" }],
  multiclassPrerequisites: [{ ability: "wisdom", minimum: 13 }],
});
const locks = entry("subclass", "Ninth Lock", {
  parentClass: "Lockkeeper", selectionLevel: 3, features: [{ level: 3, name: "Last gate", description: "Call a flood" }],
});
const folk = entry("species", "Otterfolk", {
  sizeOptions: ["medium", "small"], speed: { walk: 25, swim: 35 },
  languages: ["Common", "Clicks"], traits: [{ name: "Webbed feet", description: "Grip" }],
});
const origin = entry("background", "Boater", {
  skillProficiencies: ["Survival", "Animal Handling"], toolProficiency: "oars", originFeat: "Strong back", startingGp: 5,
  abilityScoreOptions: ["wisdom", "constitution", "dexterity"],
});
const feat = entry("feat", "Strong back", {
  category: "origin", grantedSkill: "athletics", abilityIncrease: "dexterity", benefits: [{ name: "Haul", description: "Pull" }],
});
const weapon = entry("item", "Reed bow", {
  category: "weapon", weaponKind: "ranged", weaponCategory: "simple", costGp: 2, weightLb: 1,
  damageFormula: "1d6", damageType: "piercing", ammunitionType: "arrows",
});
const spell = entry("spell", "River stone", {
  level: 1, classes: ["Lockkeeper"], school: "evocation", castingTime: "1 action", range: "60 ft", duration: "Instantaneous",
  components: { verbal: true }, damageFormula: "2d6", damageType: "cold", saveAbility: "dexterity", saveSuccess: "half",
});

function levelOne() {
  return { ...hero, data: planDndHomebrew(hero, [], { target: create }, [keeper]).data };
}

describe("campaign homebrew rules", () => {
  it("initializes starter pools from the chosen scores without refilling existing characters", () => {
    const choices = dnd5eSrdCharacterOrigins().classSkillChoices;
    expect(choices).toHaveLength(12);
    for (const { templateId, skillIds, count } of choices) {
      const target = { ...create, templateId, classSkills: skillIds.slice(0, count) };
      const data = planDndHomebrew(hero, [], { target, size: "medium" }, [folk]).data;
      const template = dnd5eSrdCharacterTemplate(templateId)!;
      expect(data.spellSlots, templateId).toEqual(template.data.spellSlots);
      if (templateId !== "bard") {
        expect(data.resources, templateId).toEqual(template.data.resources);
        continue;
      }
      expect(data.attributes).toMatchObject({ charisma: 12 });
      expect(data.resources).toEqual({ bardicInspiration: { current: 1, max: 1, recovery: "long" } });
      const spent = useDnd5eSrdAction({ ...hero, data }, [], "feature-bardic-inspiration").data;
      const grantPlan = planDndHomebrew({ ...hero, data: spent }, [], { target: grant }, [weapon]);
      expect(grantPlan.data.resources).toMatchObject({ bardicInspiration: { current: 0, max: 1 } });
      expect(() => useDnd5eSrdAction({ ...hero, data: grantPlan.data }, [], "feature-bardic-inspiration")).toThrow(/insufficient bardic inspiration/i);
    }
  });

  it("uses final Charisma after both origin increases and keeps the minimum one use", () => {
    const target = { ...create, templateId: "bard", classSkills: ["arcana", "history", "performance"] };
    const stage = entry("background", "Troupe", {
      ...origin.data, abilityScoreOptions: ["charisma", "constitution", "dexterity"], originFeat: "Soloist",
    });
    const solo = entry("feat", "Soloist", { ...feat.data, abilityIncrease: "charisma" });
    const scores = create.standardArrayAssignment;
    for (const [from, final, maximum] of [["strength", 10, 1], ["charisma", 14, 2], ["dexterity", 16, 3]] as const) {
      const standardArrayAssignment = { ...scores, [from]: scores.charisma, charisma: scores[from] };
      const { data, preview } = planDndHomebrew(hero, [], { target: { ...target, standardArrayAssignment } }, [stage, solo]);
      expect(data.attributes).toMatchObject({ charisma: final });
      expect(data.resources).toMatchObject({ bardicInspiration: { current: maximum, max: maximum } });
      expect(preview.changes).toContain("Bardic Inspiration · " + maximum + " per Long Rest.");
    }
  });

  it("builds from the chosen class, origin and equipment without template powers or mutating the original", () => {
    const entries = [keeper, locks, folk, origin, feat, weapon, spell];
    const before = structuredClone(entries);
    const plan = planDndHomebrew(hero, [], { target: create, size: "small" }, entries);
    expect(hero.data).toEqual({});
    expect(entries).toEqual(before);
    expect(plan.data).toMatchObject({
      class: "Lockkeeper", classes: [{ className: "Lockkeeper", level: 1 }], species: "Otterfolk",
      size: "small", speed: 25, movement: { swim: 35 }, languages: ["Common", "Clicks"],
      background: "Boater", toolProficiencies: ["oars"], currency: { gp: 5 }, feats: ["Strong back"],
      hp: { current: 10, max: 10 }, hitDice: { size: "d8" }, attributes: { dexterity: 16, wisdom: 16, constitution: 14 },
      spellSlots: { level1: { max: 2, recovery: "long" } }, features: ["Dawn watch"],
      dnd5eCustomClasses: [{ id: keeper.id, provenance: { contentVersion: "3", sourceKind: "user" } }],
    });
    const actor = { ...hero, data: plan.data };
    expect(dnd5eSrdSavingThrow(actor, "wisdom").formula).toBe("1d20+5");
    expect(dnd5eSrdSkillCheck(actor, "athletics").formula).toBe("1d20+1");
    expect(dnd5eSrdSkillCheck(actor, "animal-handling").formula).toBe("1d20+5");
    expect(plan.preview.rolls).toEqual([
      { label: "Reed bow Attack", formula: "1d20+5" },
      { label: "Reed bow Damage", formula: "1d6+3" },
      { label: "River stone Damage", formula: "2d6" },
    ]);
    expect(plan.items[0]?.data).toMatchObject({ ammunition: "arrow", properties: ["ammunition"], damage: "1d6" });
    expect(plan.items[0]?.data.damageFormula).toBeUndefined();
    const items: Item[] = plan.items.map((item, i) => timestampedFixture({ ...item, id: String(i), actorId: actor.id, campaignId: hero.campaignId, systemId: hero.systemId }));
    expect(dnd5eSrdActionRolls(actor, items).at(-1)?.metadata?.save).toEqual({ ability: "dexterity", dc: 13, success: "half" });
    expect(() => planDndHomebrew(actor, items, { target: grant }, [weapon])).toThrow(/already/);
  });

  it("uses the pinned progression even after changes to the library and later additions", () => {
    const option = structuredClone(keeper);
    const first = planDndHomebrew(hero, [], { target: create }, [option]);
    expect(first.preview.warnings.join(" ")).toMatch(/subclass.*level 3/);
    option.data.hitDie = "d12";
    const more = entry("class", "Guide", { ...keeper.data, hitDie: "d6" });
    const second = planDndHomebrew({ ...hero, data: first.data }, [], { target: grant }, [more, locks]);
    const actor = { ...hero, data: second.data };
    expect(dnd5eSrdClassAdvancementProfile(actor, "Guide")?.hitDie).toBe("d6");
    expect(dnd5eSrdClassAdvancementProfile(actor, "Lockkeeper")?.hitDie).toBe("d8");
    actor.data = applyDnd5eSrdAdvancement(actor, "level-up");
    expect(actor.data.features).toEqual(["Dawn watch", "Still pools"]);
    expect(() => applyDnd5eSrdAdvancement(actor, "level-up")).toThrow(/subclass/);
    actor.data = applyDnd5eSrdAdvancement(actor, "level-up", { subclassId: locks.id });
    expect(actor.data.features).toContain("Last gate");
    expect(actor.data.spellSlots).toMatchObject({ level2: { max: 2 } });
    expect(() => planDndHomebrew(actor, [], { target: grant }, [locks])).toThrow(/already has a subclass/);
  });

  it("respects class selection, ability score and duplicate skill constraints", () => {
    expect(() => planDndHomebrew(hero, [], { target: { ...create, classSkills: ["Arcana", "Nature"] } }, [keeper])).toThrow(/skills/);
    const invalid = { ...create, standardArrayAssignment: { ...create.standardArrayAssignment, strength: 10 } };
    expect(() => planDndHomebrew(hero, [], { target: invalid }, [keeper])).toThrow(/standard-array score exactly once/);
    expect(() => planDndHomebrew(hero, [], { target: create }, [{ ...keeper, name: "Wizard" }])).toThrow(/distinct/);
    expect(() => planDndHomebrew(hero, [], { target: create, size: "large" }, [keeper, folk])).toThrow(/size/);
    expect(() => planDndHomebrew(hero, [], { target: create }, [keeper, keeper])).toThrow(/different/);
    const fighter = { ...create, templateId: "fighter", classSkills: ["athletics", "survival"] };
    const fighterData = planDndHomebrew(hero, [], { target: fighter, size: "medium" }, [folk]).data;
    expect(fighterData).toMatchObject({ class: "Fighter", species: "Otterfolk", hitDice: { size: "d10" } });
    expect(fighterData.background).toBeUndefined();
    expect(() => planDndHomebrew({ ...hero, data: fighterData }, [], { target: grant }, [feat])).toThrow(/proficient/);
    expect(() => planDndHomebrew({ ...hero, data: fighterData }, [], { target: grant }, [spell])).toThrow(/available to Lockkeeper/);
    expect(() => planDndHomebrew({ ...hero, data: fighterData }, [], { target: grant }, [locks])).toThrow(/parent/);
  });

  it("checks feat levels and distinguishes a granted benefit from an option for advancement", () => {
    const actor = levelOne();
    const bonus = entry("feat", "Deep breath", { ...feat.data, category: "general", grantedSkill: undefined });
    expect(() => planDndHomebrew(actor, [], { target: grant }, [bonus])).toThrow(/level 4/);
    const future = planDndHomebrew(actor, [], { target: grant, featsForAdvancement: true }, [bonus]);
    expect(future.data.attributes).toEqual(actor.data.attributes);
    expect(future.data.feats).toEqual([]);
    expect(dnd5eSrdCustomAdvancementFeats({ ...hero, data: future.data })).toEqual([expect.objectContaining({
      id: bonus.id, data: { abilityChoices: ["dexterity"], abilityPoints: 1, maximumScore: 20, prerequisite: { minimumLevel: 4 }, repeatable: false },
    })]);
    expect(() => planDndHomebrew({ ...hero, data: future.data }, [], { target: grant, featsForAdvancement: true }, [bonus])).toThrow(/already/);
    const now = planDndHomebrew(actor, [], { target: grant }, [feat]);
    expect(now.data.attributes).toMatchObject({ dexterity: 15 });
    expect(() => planDndHomebrew({ ...hero, data: now.data }, [], { target: grant }, [feat])).toThrow(/already/);
  });

  it("gates buttons by actual class level, subclass selection and learned feat, then charges the normal economy", () => {
    const feature = (level: number, name: string, timing: string) => ({
      level, name, description: "Mark the route", roll: { formula: "1d6", timing, effect: "roll" },
    });
    const source = entry("class", keeper.name, {
      ...keeper.data, features: [feature(1, "Healing sign", "action"), feature(2, "Beacon", "bonus")],
    });
    const path = entry("subclass", locks.name, {
      ...locks.data, features: [{ ...feature(3, "Flood", "action"), roll: { timing: "action", formula: "2d6", effect: "damage", damageType: "cold" } }],
    });
    const alternative = entry("subclass", "Outer bank", {
      ...locks.data, features: [feature(3, "Wrong bank", "bonus")],
    });
    const option = entry("feat", "Moon ferry", {
      category: "general", minimumLevel: 4, benefits: [feature(0, "Slip free", "reaction")],
    });
    const species = entry("species", folk.name, {
      ...folk.data, traits: [{ name: "Diving song", description: "Rouse a tired ally.", roll: { timing: "bonus", formula: "d4+2", effect: "healing" } }],
    });
    const plan = planDndHomebrew(hero, [], { target: create, size: "small", featsForAdvancement: true }, [source, path, alternative, option, species]);
    expect(plan.preview.rolls).toEqual([{ label: "Healing sign", formula: "1d6" }, { label: "Diving song", formula: "1d4+2" }]);
    const actor = { ...hero, data: plan.data };
    const normal = dndHomebrewFeatureRolls(actor)[0]!;
    const combat = timestampedFixture({
      id: "battle", campaignId: actor.campaignId, active: true, turnIndex: 0, round: 1,
      combatants: [{ id: "turn", tokenId: "token", actorId: actor.id, name: actor.name, initiative: 15, defeated: false }],
    });
    const first = resolveDnd5eSrdAction({ actor, roll: normal, combat });
    expect(first.action.kind).toBe("action");
    expect(first.effects).toEqual([]);
    const after = { ...actor, data: first.actorUpdates.find((row) => row.actorId === actor.id)!.after };
    expect(resolveDnd5eSrdAction({ actor: after, roll: normal, combat }).blocked?.code).toBe("action_already_used");
    actor.data = applyDnd5eSrdAdvancement(actor, "level-up");
    expect(dndHomebrewFeatureRolls(actor).map((roll) => roll.label)).toEqual(["Healing sign", "Beacon", "Diving song"]);
    actor.data = applyDnd5eSrdAdvancement(actor, "level-up", { subclassId: path.id });
    expect(dndHomebrewFeatureRolls(actor).map((roll) => roll.label)).toEqual(["Healing sign", "Beacon", "Flood", "Diving song"]);
    actor.data = { ...actor.data, level: 4, classes: [{ className: source.name, level: 4 }] };
    actor.data = applyDnd5eSrdFeat(actor, option.id);
    const actions = dndHomebrewFeatureRolls(actor);
    expect(actions.map((roll) => roll.label)).toEqual(["Healing sign", "Beacon", "Flood", "Diving song", "Slip free"]);
    expect(actions[2]!.metadata).toMatchObject({ effectKind: "damage", damageType: "cold" });
    expect(actions[4]!.metadata.action).toEqual("Reaction");
    expect(() => planDndHomebrew(actor, [], { target: grant }, [option])).toThrow(/already/);
    for (const roll of actions) {
      expect(dnd5eSrdQuickRolls(actor)).toContainEqual(roll);
      expect(dnd5eSrdActionFormula(actor, [], roll.id)).toBe(roll.formula);
      expect(dnd5eSrdActionClassificationIssues(roll)).toEqual([]);
    }
  });

  it("rejects unsupported dice, unsupported timing and untyped damage before storing an action", () => {
    for (const extra of [
      { formula: "1d6+@level" }, { formula: "1d1000000" }, { timing: "free" },
      { effect: "damage" }, { effect: "damage", damageType: "unblockable" },
    ]) {
      const roll = { formula: "1d6", timing: "action", effect: "roll", ...extra };
      expect(() => entry("feat", "No", { category: "origin", benefits: [{ name: "A", description: "B", roll }] })).toThrow(/invalid_roll/);
    }
  });

  it("keeps class-default skills when adding a proficiency to a legacy sheet", () => {
    const data = { ...levelOne().data, class: "Fighter", classes: [{ className: "Fighter", level: 1 }], skillProficiencies: undefined };
    const newSkill = entry("feat", "Swimmer", { ...feat.data, grantedSkill: "nature" });
    const plan = planDndHomebrew({ ...hero, data }, [], { target: grant }, [newSkill]);
    expect(plan.data.skillProficiencies).toEqual(["athletics", "intimidation", "nature"]);
  });

  it("uses spell attack, healing, ammunition and armor conventions for owned copies", () => {
    const actor = levelOne();
    const ray = entry("spell", "Mist ray", { ...spell.data, attackType: "ranged", saveAbility: undefined });
    const sip = entry("item", "Dewdrop", { category: "consumable", costGp: 0, weightLb: 0, healingFormula: "1d4+2", quantity: 3 });
    const armor = entry("item", "Bark", { category: "armor", armorType: "medium", armorClass: 14, costGp: 4, weightLb: 10 });
    expect(dndHomebrewEquipmentData(armor)).toMatchObject({ armorBase: 14, dexCap: 2 });
    const plan = planDndHomebrew(actor, [], { target: grant }, [ray, sip]);
    expect(plan.items[1]?.data).toMatchObject({ consumable: true, quantity: 3 });
    expect(plan.preview.rolls).toEqual([
      { label: "Mist ray Attack", formula: "1d20+4" },
      { label: "Mist ray Damage", formula: "2d6" },
      { label: "Dewdrop Healing", formula: "1d4+2" },
    ]);
  });
});
