import type { Actor } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import {
  applyDnd5eSrdMulticlassLevel, dnd5eSrdCharacterProgression, dnd5eSrdMulticlassTraining, dnd5eSrdWeaponMasteryEligibleWeaponIds,
  previewDnd5eSrdRules,
} from "../../../packages/system-sdk/src/index.js";
import { currentBuild, forecast, isAdvancementPlan, remainingPlan, sameBuild } from "./advancement-plan.js";
import { missingTraining, trainingSummary } from "./advancement-training.js";

const attributes = { strength: 16, dexterity: 14, constitution: 14, intelligence: 12, wisdom: 18, charisma: 15 };
function hero(classes: Record<string, number>, extra: Actor["data"] = {}): Actor {
  const level = Object.values(classes).reduce((sum, level) => sum + level, 0);
  return {
    id: "test", name: "Pascale", type: "character", campaignId: "table", systemId: "dnd-5e-srd",
    createdAt: "2026-07-18", updatedAt: "2026-07-19", permissions: {},
    data: {
      class: Object.keys(classes)[0], classes: Object.entries(classes).map(([className, level]) => ({ className, level })),
      level, attributes, hitDice: { current: level, max: level, size: "d10" },
      hp: { current: 8, max: 23 }, ...extra,
    }
  };
}
function start(actor: Actor) {
  const model = dnd5eSrdCharacterProgression(actor);
  const plan = currentBuild(model)!;
  const id = (name: string) => model.classes.find((profile) => profile.name === name)!.id;
  return { model, plan, id };
}

describe("personal level plans", () => {
  it("counts the incoming Rogue proficiency for Expertise, persists only choices and catches a changed entry skill", () => {
    const { model, plan, id } = start(hero({ Monk: 1 }, { skillProficiencies: ["stealth", "acrobatics"] }));
    const rogue = id("Rogue");
    plan.steps[2] = { classId: rogue, multiclassSkillId: "perception", skillExpertiseChoices: ["perception", "stealth"] };
    plan.steps[3] = { classId: id("Bard"), multiclassSkillId: "history" };
    const loaded = JSON.parse(JSON.stringify(plan));
    expect(isAdvancementPlan(loaded)).toBe(true);
    const [entry, bard, bard2] = forecast(model, loaded);
    expect(entry).toMatchObject({ problems: [], entrySkill: "perception", skillGrant: { title: "Expertise", count: 2 } });
    expect(entry?.skillGrant?.options).toContain("perception");
    expect(bard?.entryTraining?.skillChoices).not.toContain("perception");
    expect(bard2?.skillGrant?.options).toEqual(["acrobatics", "history"]);
    expect(model.skillPool?.proficient).toEqual(["acrobatics", "stealth"]);
    plan.steps[2].multiclassSkillId = "insight";
    expect(forecast(model, plan)[0]?.problems).toContainEqual(expect.stringContaining("without Expertise"));
    for (const skillExpertiseChoices of [["stealth", "stealth"], ["stealth", "perception", "arcana"], ["a name"], [{ name: "stealth" }]]) {
      expect(isAdvancementPlan({ ...plan, steps: { 2: { classId: rogue, skillExpertiseChoices } } })).toBe(false);
    }
  });

  it("allows future Scholar expertise in a Lore proficiency and removes it when that earlier plan changes", () => {
    const { model, plan, id } = start(hero({ Bard: 2 }, {
      skillProficiencies: ["persuasion", "performance"], skillExpertise: ["persuasion", "performance"],
    }));
    const lore = { classId: id("Bard"), subclassId: "college-of-lore", bonusSkillChoices: ["arcana", "nature", "stealth"] };
    plan.steps[3] = lore;
    plan.steps[4] = { classId: id("Wizard") };
    plan.steps[5] = { classId: id("Wizard"), skillExpertiseChoices: ["arcana"] };
    expect(isAdvancementPlan(plan)).toBe(true);
    const [third, , fifth] = forecast(model, plan);
    expect(third?.skillGrant?.options).not.toContain("persuasion");
    expect(fifth).toMatchObject({ problems: [], skillGrant: { count: 1, options: ["arcana", "nature"] } });
    lore.bonusSkillChoices[0] = "perception";
    expect(forecast(model, plan)[2]?.problems).toContainEqual(expect.stringContaining("without Expertise"));
    lore.bonusSkillChoices.pop();
    expect(forecast(model, plan)[0]?.problems).toContainEqual(expect.stringContaining("3 distinct skills"));
    plan.steps[3].subclassId = "campaign-item:other";
    expect(forecast(model, plan)[0]?.skillGrant).toBeUndefined();
  });

  it("carries unlearned Fighting Styles forward and flags stale choices when the earlier plan changes", () => {
    const { model, plan, id } = start(hero({ Fighter: 6, Ranger: 1 }, {
      subclasses: { Fighter: "champion" }, levelOneChoices: { fightingStyle: { id: "defense" } },
    }));
    plan.steps[8] = { classId: id("Fighter"), fightingStyle: "archery" };
    plan.steps[9] = { classId: id("Ranger"), fightingStyle: "two-weapon-fighting" };
    expect(isAdvancementPlan(plan)).toBe(true);
    const [eighth, ninth] = forecast(model, plan);
    expect(eighth!.problems).toEqual([]);
    expect(eighth!.gained).toContain("Fighting Style: Archery");
    expect(eighth!.styleChoices?.map(({ id }) => id)).not.toContain("defense");
    expect(ninth!.styleChoices?.map(({ id }) => id)).toEqual(["great-weapon-fighting", "two-weapon-fighting"]);
    expect(ninth!.gained).toContain("Fighting Style: Two-Weapon Fighting");
    plan.steps[8].fightingStyle = "two-weapon-fighting";
    expect(forecast(model, plan)[1]!.problems).toEqual([expect.stringMatching(/already learned/)]);
    plan.steps[9].fightingStyle = "unreviewed";
    expect(isAdvancementPlan(plan)).toBe(false);
    expect(model.learnedFightingStyles).toEqual(["defense"]);
  });

  it("projects the reviewed fixed HP result, then uses the planned score to qualify for a new class", () => {
    const actor = hero({ Fighter: 3 }, { subclasses: { Fighter: "champion" } });
    const { model, plan, id } = start(actor);
    const feat = { featId: "ability-score-improvement", abilityChoices: { intelligence: 2 } };
    plan.steps[4] = { classId: id("Fighter"), ...feat };
    plan.steps[5] = { classId: id("Wizard") };
    const [fourth, fifth, sixth, seventh] = forecast(model, plan);
    const reviewed = previewDnd5eSrdRules({ actor, operation: "advancement", hitPointMode: "fixed", ...feat,
      weaponMasteryChoices: dnd5eSrdWeaponMasteryEligibleWeaponIds("Fighter").slice(0, 4) });
    expect(reviewed.proposedData, JSON.stringify(reviewed.blockers)).toMatchObject({
      attributes: fourth!.scores, hp: { max: fourth!.hp }, proficiencyBonus: fourth!.proficiencyBonus,
    });
    expect(fifth).toMatchObject({
      level: 5, xp: 6500, classLevel: 1, proficiencyBonus: 3, hpGain: 6, slots: [2], problems: [],
      casters: [{ name: "Wizard", attack: 5, dc: 13, maximumLevel: 1, capacity: 4, bookAdditions: 6 }],
    });
    expect(sixth).toMatchObject({ classLevel: 2, slots: [3], problems: [], casters: [{ bookAdditions: 2 }] });
    expect(seventh).toMatchObject({ needsSubclass: true, firstIncomplete: 7 });
    expect(model.attributes.intelligence).toBe(12);
    plan.steps[4].abilityChoices = { constitution: 2 };
    const updated = forecast(model, plan);
    expect(updated[0]).toMatchObject({ hpGain: 12, hp: 35 });
    expect(updated[1]?.problems).toContain("Wizard needs Intelligence 13 (now 12).");
    expect(updated.at(-1)).toMatchObject({ firstIncomplete: 5, level: 20 });
  });

  it("enforces existing and entering requirements only on entry and isolates each caster's DC, book and Pact Magic", () => {
    const { model, plan, id } = start(hero({ Wizard: 1, Ranger: 1 }));
    plan.steps[3] = { classId: id("Ranger") };
    plan.steps[4] = { classId: id("Warlock") };
    expect(forecast(model, plan)[0]?.problems).toEqual([]);
    expect(forecast(model, plan)[1]?.problems).toContain("Wizard needs Intelligence 13 (now 12).");
    model.attributes.intelligence = 14;
    const row = forecast(model, plan)[2]!;
    expect(row).toMatchObject({ level: 5, classLevel: 2, slots: [3], problems: [], casters: [
      { name: "Wizard", dc: 13, maximumLevel: 1, bookAdditions: 6 },
      { name: "Ranger", dc: 15, maximumLevel: 1 },
      { name: "Warlock", dc: 13, pact: { level: 1, slots: 2 } },
    ] });
  });

  it("tracks subclass HP and late ASIs, and never stacks Extra Attack across classes", () => {
    const actor = hero({ Sorcerer: 2 }, { origin: { speciesId: "dwarf" } });
    const { model, plan, id } = start(actor);
    plan.steps[3] = { classId: id("Sorcerer"), subclassId: "draconic-sorcery" };
    plan.steps[4] = { classId: id("Sorcerer"), featId: "ability-score-improvement", abilityChoices: { constitution: 2 } };
    const [third, fourth] = forecast(model, plan);
    const after = applyDnd5eSrdMulticlassLevel(actor, "Sorcerer", { subclassId: "draconic-sorcery" });
    expect(after.hp).toMatchObject({ max: third!.hp });
    expect(third).toMatchObject({ hpGain: 10, problems: [] });
    expect(fourth).toMatchObject({ hpGain: 12, problems: [] });
    const build = start(hero({ Fighter: 5, Barbarian: 5 }, { subclasses: { Fighter: "champion", Barbarian: "path-of-the-berserker" } }));
    const levels = forecast(build.model, build.plan);
    expect(levels[0]).toMatchObject({ attacks: 2, level: 11 });
    expect(levels[5]).toMatchObject({ attacks: 3, classLevel: 11, level: 16 });
  });

  it("uses bounded decisions only, guards against stale builds and preserves the continuing class when keeping later choices", () => {
    const actor = hero({ Fighter: 2 });
    const { model, plan, id } = start(actor);
    plan.steps[3] = { classId: id("Bard") };
    plan.steps[5] = { classId: id("Fighter"), subclassId: "champion" };
    expect(isAdvancementPlan(plan)).toBe(true);
    expect(isAdvancementPlan({ ...plan, attributes })).toBe(false);
    for (const invalid of [{ 2: plan.steps[3] }, { 21: plan.steps[3] }, { 9: { ...plan.steps[3], name: actor.name } },
      { 9: { ...plan.steps[3], abilityChoices: { strength: 10 } } }]) {
      expect(isAdvancementPlan({ ...plan, steps: invalid })).toBe(false);
    }
    expect(sameBuild(plan, currentBuild({ ...model, hitPointMaximum: 29, actorUpdatedAt: "newer" })!)).toBe(true);
    const current = start(hero({ Fighter: 2, Bard: 1 })).plan;
    expect(sameBuild(plan, current)).toBe(false);
    expect(remainingPlan(current, plan).steps).toEqual({ 4: { classId: id("Bard") }, 5: plan.steps[5] });
    expect(remainingPlan(start(hero({ Fighter: 20 })).plan, plan).steps).toEqual({});
  });

  it("requires the new skill and instrument from offered choices only", () => {
    const training = dnd5eSrdMulticlassTraining(hero({ Fighter: 1 }, { toolProficiencies: ["flute"] }), "Bard")!;
    expect(trainingSummary(training)).toEqual(["Light armor"]);
    const skill = { multiclassSkillId: training.skillChoices[0] };
    expect(missingTraining(training, {})).toContain("skill");
    expect(missingTraining(training, { ...skill, multiclassToolId: "flute" })).toContain("instrument");
    expect(missingTraining(training, { ...skill, multiclassToolId: training.toolChoices[0] })).toBeUndefined();
  });
});
