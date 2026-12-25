import type { Actor, CompendiumCatalogEntry, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import { buildDndCustomContent, type DndCustomContentKind } from "./dnd-custom-content.js";
import {
  dndCampaignOrigins, dndOriginsWithCampaign, dnd5eSrdActionRolls, dnd5eSrdApplyCharacterOrigins, dnd5eSrdCharacterOrigins, dnd5eSrdCharacterTemplate,
  dnd5eSrdSubclassOptionsForActor, applyDnd5eSrdRest, useDnd5eSrdAction, dnd5eSrdValidateLevelOneCharacterCreation, previewDnd5eSrdCharacterOrigins, type Dnd5eSrdCharacterOriginOptions,
} from "./index.js";

function entry(kind: DndCustomContentKind, id: string, name: string, data: Record<string, unknown>): CompendiumCatalogEntry {
  const built = buildDndCustomContent({
    id: "campaign-item:" + id, kind, name, summary: name + " summary", sourceName: "Tides of the Deep", sourceVersion: "1", contentVersion: "1.0.0",
    license: { name: "Private home game", usage: "private_home_game" }, data,
  });
  if (!built.ok) throw new Error(JSON.stringify(built.errors));
  return built.entry;
}

const tide = { key: "tide", name: "Tide", maximum: [{ level: 1, max: 3 }], recovery: "long" };
const warden = (over: Record<string, unknown> = {}) => entry("class", "itm_Warden1", "Tidewarden", {
  description: "Guards the harbor.", hitDie: "d10", primaryAbilities: ["strength", "charisma"], savingThrows: ["wisdom", "charisma"],
  skillProficiencies: ["athletics", "insight", "medicine"], skillChoiceCount: 2, spellcastingAbility: "charisma", spellcastingProgression: "half",
  startingEquipment: ["Chain Mail", "2 Daggers", "Tide Horn"], startingGp: 9, multiclassPrerequisites: [{ ability: "strength", minimum: 13 }], resources: [tide],
  features: [
    { level: 1, name: "Breaker", description: "Spend 1 Tide to batter a foe.", ability: { timing: "bonus", range: "30 ft", saveAbility: "strength", damageFormula: "2d8", damageType: "cold", resourceCost: { resource: "tide", amount: 1 } } },
    { level: 2, name: "Later", description: "Comes later." },
  ],
  ...over,
});
const species = entry("species", "itm_Selk2", "Selkie", {
  description: "Folk of two shapes.", creatureType: "Fey", sizeOptions: ["small", "medium"], speed: { walk: 30, swim: 40 }, languages: ["Aquan"],
  traits: [{ name: "Sealskin", description: "You resist cold.", passive: { resistance: ["cold"] } }],
});
const background = entry("background", "itm_Pilot3", "Harbor Pilot", {
  description: "You guide ships.", abilityScoreOptions: ["strength", "constitution", "charisma"], skillProficiencies: ["perception", "survival"],
  originFeat: "Steady Hands", toolProficiency: "Navigator's Tools", startingEquipment: ["Rope"], startingGp: 5,
});
const feat = entry("feat", "itm_Hands4", "Steady Hands", { description: "You never drop a line.", category: "origin", prerequisites: [], repeatable: false, benefits: [{ name: "Sure grip", description: "You never drop a line." }], grantedSkill: "acrobatics" });
const spell = (id: string, name: string, level: number, classes: string[]) => entry("spell", id, name, {
  level, school: "evocation", castingTime: "action", range: "60 ft", duration: "Instantaneous", description: "Cold water.", classes,
  components: { verbal: true, somatic: true }, ritual: false, concentration: false, saveAbility: "dexterity", damageFormula: "2d6", damageType: "cold",
});
const surge = spell("itm_Surge5", "Surge", 1, ["Tidewarden", "Wizard"]);
const spray = spell("itm_Spray6", "Spray", 0, ["Wizard"]);
const deep = spell("itm_Deep7", "Deep Cold", 2, ["Wizard"]);
const path = entry("subclass", "itm_Path8", "Oath of Foam", { description: "Foam.", parentClass: "Tidewarden", selectionLevel: 3, features: [{ level: 3, name: "Foam", description: "Foam." }] });

const campaign = dndCampaignOrigins([warden(), species, background, feat, surge, spray, deep, path]);
const choices: Dnd5eSrdCharacterOriginOptions = {
  backgroundId: background.id, speciesId: species.id, abilityScoreMethod: "standard-array",
  standardArrayAssignment: { strength: 15, constitution: 14, charisma: 13, dexterity: 12, wisdom: 10, intelligence: 8 },
  abilityScoreIncreases: { strength: 2, charisma: 1 }, classSkillProficiencies: ["athletics", "insight"], originLanguageChoices: ["elvish", "dwarvish"], classLanguageChoices: [],
  classEquipmentPackageId: "book", backgroundEquipmentPackageId: "book", weaponMasteryChoices: [], classCantripChoices: [], classPreparedSpellChoices: [surge.id],
};
const hero = (data: Record<string, unknown>): Actor => ({ id: "act_1", campaignId: "camp_1", systemId: "dnd-5e-srd", type: "character", name: "Una", data, permissions: {}, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" });
const owned = (actor: Actor, granted: Array<Pick<Item, "name" | "type" | "data">>): Item[] =>
  granted.map((item, index) => ({ ...item, id: "itm_" + index, actorId: actor.id, campaignId: actor.campaignId, systemId: actor.systemId, createdAt: actor.createdAt, updatedAt: actor.updatedAt }));

describe("campaign classes, species and backgrounds in the guided creator", () => {
  it("builds a level-one character entirely from campaign entries", () => {
    const template = campaign.templates[0]!;
    expect(dnd5eSrdValidateLevelOneCharacterCreation(template, choices, campaign).issues).toEqual([]);
    const { data, items, granted } = dnd5eSrdApplyCharacterOrigins(template, choices, campaign);
    expect(data).toMatchObject({
      class: "Tidewarden", species: "Selkie", background: "Harbor Pilot", creatureType: "Fey", speed: 30, movement: { walk: 30, swim: 40 },
      attributes: { strength: 17, constitution: 14, charisma: 14 }, hp: { current: 12, max: 12 }, hitDice: { size: "d10" }, saveProficiencies: ["wisdom", "charisma"],
      feats: ["Steady Hands"], toolProficiencies: ["Navigator's Tools"], currency: { gp: 14 }, resources: { tide: { current: 3, max: 3 } },
      spellSlots: { level1: { current: 2, max: 2 } }, features: ["Breaker"],
    });
    expect(data.skillProficiencies).toEqual(expect.arrayContaining(["athletics", "insight", "perception", "survival", "acrobatics"]));
    expect(data.languages).toEqual(expect.arrayContaining(["common", "elvish", "dwarvish", "aquan"]));
    expect(items.map((item) => [item.entryId, item.quantity ?? 1])).toEqual(expect.arrayContaining([["chain-mail", 1], ["dagger", 2]]));
    expect(granted.map((item) => item.name)).toEqual(["Breaker", "Surge"]);

    const actor = hero(data), rolls = dnd5eSrdActionRolls(actor, owned(actor, granted));
    expect(rolls.map((roll) => roll.label).join()).toMatch(/Breaker.*Surge/s);
    expect(dnd5eSrdSubclassOptionsForActor(actor, "Tidewarden").map((option) => option.name)).toEqual(["Oath of Foam"]);
  });

  it("starts a Pact Magic class with a slot it can spend and get back on a short rest", () => {
    const pact = dndCampaignOrigins([warden({ spellcastingProgression: "pact" }), species, background, feat, surge]);
    const { data, granted } = dnd5eSrdApplyCharacterOrigins(pact.templates[0]!, choices, pact);
    expect(data.spellSlots).toEqual({ level1: { current: 1, max: 1, recovery: "short" } });
    const actor = hero(data), items = owned(actor, granted), cast = "spell-" + items.find((item) => item.name === "Surge")!.id + "-damage";
    const spent = { ...actor, data: useDnd5eSrdAction(actor, items, cast).data };
    expect(spent.data.spellSlots).toMatchObject({ level1: { current: 0 } });
    expect(() => useDnd5eSrdAction(spent, items, cast)).toThrow(/slot/i);
    for (const rest of ["short", "long"] as const) expect(applyDnd5eSrdRest(spent, rest).data.spellSlots).toMatchObject({ level1: { current: 1, max: 1 } });
  });

  it("shows the same numbers in the preview", () => {
    const preview = previewDnd5eSrdCharacterOrigins(campaign.templates[0]!, choices, campaign);
    expect(preview.issues).toEqual([]);
    expect(preview.derived).toMatchObject({ hitPoints: { max: 12 }, savingThrows: { wisdom: 2, charisma: 4 } });
    expect(preview.proposedGrants?.map((item) => item.name)).toEqual(["Breaker", "Surge"]);
  });

  it("adds new spells to the built-in classes they name", () => {
    const origins = dndOriginsWithCampaign(campaign), srd = dnd5eSrdCharacterOrigins();
    const wizard = (rows: typeof origins) => rows.classSpellChoices.find((row) => row.templateId === "wizard")!;
    expect(wizard(origins)).toMatchObject({ cantripIds: expect.arrayContaining([spray.id]), levelOneSpellIds: expect.arrayContaining([surge.id]) });
    expect(wizard(srd).levelOneSpellIds).not.toContain(surge.id);
    expect(origins.spellOptions.map((row) => row.id)).not.toContain(deep.id);

    const base = wizard(srd), template = dnd5eSrdCharacterTemplate("wizard")!;
    const book = [surge.id, ...base.levelOneSpellIds.slice(0, 5)];
    const build = dnd5eSrdApplyCharacterOrigins(template, { classCantripChoices: [spray.id, ...base.cantripIds.slice(0, 2)], wizardSpellbookChoices: book, classPreparedSpellChoices: book.slice(1, 5), backgroundId: "soldier", speciesId: "orc" }, campaign);
    expect(build.items.some((item) => item.entryId.startsWith("campaign-item:"))).toBe(false);
    const rows = Object.fromEntries(build.granted.map((item) => [item.name, item.data]));
    expect(rows.Spray).toMatchObject({ classSpell: true, prepared: true, cantrip: true, spellcastingAbility: "intelligence", damageFormula: "2d6" });
    // In the book but not prepared today, like any other Wizard spell.
    expect(rows.Surge).toMatchObject({ classSpell: true, inSpellbook: true, prepared: false, preparedForClass: "Wizard" });
    expect(rows.Surge).not.toHaveProperty("alwaysPrepared");
  });

  it("checks campaign choices as strictly as built-in ones", () => {
    const issues = (options: Dnd5eSrdCharacterOriginOptions, from = campaign) =>
      dnd5eSrdValidateLevelOneCharacterCreation(campaign.templates[0]!, { ...choices, ...options }, from).issues.map((issue) => issue.field);
    expect(issues({ classPreparedSpellChoices: [spray.id] })).toEqual(["classPreparedSpellChoices"]);
    expect(issues({ classSkillProficiencies: ["athletics", "stealth"] })).toEqual(["classSkillProficiencies"]);
    expect(issues({ speciesId: "campaign-item:missing" })).toEqual(["speciesId"]);
    // The same request without the campaign's entries offers nothing.
    expect(dnd5eSrdValidateLevelOneCharacterCreation(campaign.templates[0]!, choices).ok).toBe(false);
  });

  it("leaves out what it can't build or would replace", () => {
    const broken = { ...warden(), id: "campaign-item:broken", name: "Broken", data: { ...warden().data, hitDie: "d20" } };
    const early = { ...warden({ subclassSelectionLevel: 1 }), id: "campaign-item:early", name: "Early" };
    const fighter = { ...warden(), id: "campaign-item:fighter", name: "Fighter" };
    const orc = { ...species, id: "campaign-item:orc", name: "Orc" };
    const offered = dndCampaignOrigins([broken, early, fighter, orc]);
    expect([...offered.templates, ...offered.species]).toEqual([]);
  });

  it("says where each option is from and what it does", () => {
    expect(campaign.guides[warden().id]).toEqual({ from: "Tides of the Deep", text: { Breaker: "Spend 1 Tide to batter a foe." } });
    expect(campaign.guides[background.id]!.text).toEqual({ "Steady Hands": "You never drop a line." });
    expect(campaign.classStartingEquipment[0]!.packages).toMatchObject([{ gp: 9, label: "Chain Mail, 2 Daggers, 9 GP, add yourself: Tide Horn" }]);
  });
});
