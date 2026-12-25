import { describe, expect, it } from "vitest";
import { buildDndCustomContent, dndCampaignOrigins, dndOriginsWithCampaign, dnd5eSrdCharacterOrigins, dnd5eSrdCharacterTemplates, type DndCustomContentKind,
  dnd5eSrdValidateLevelOneCharacterCreation, previewDnd5eSrdCharacterOrigins
} from "../../../packages/system-sdk/src/index.js";
import { characterPreviewInput, storedCharacterCreatorDraft, validateCharacterCreatorInput } from "./character-creator-dialog.js";
import { defaultDndCustomContentDraft } from "./dnd-custom-content-draft.js";
import { classSuggestions, suggestCharacter, suggestCharacterName } from "./character-recommendations.js";

const templates = dnd5eSrdCharacterTemplates();
const origins = dnd5eSrdCharacterOrigins();
const identity = { name: "Birch", ownerUserId: "chosen-owner" };

describe("catalog-backed level-one suggestions", () => {
  it("offers a playable build with starting gear and rolls for every class", () => {
    expect(templates.length).toBe(12);
    expect(Object.keys(classSuggestions).sort()).toEqual(templates.map(({ id }) => id).sort());
    for (const template of templates) {
      const input = suggestCharacter(template.id, origins, { ...identity, name: "" })!;
      expect(input.name.trim()).not.toBe("");
      expect(suggestCharacterName(input.name)).not.toBe(input.name);
      expect(input.ownerUserId).toBe(identity.ownerUserId);
      expect(validateCharacterCreatorInput({ template, origins, value: input }), template.id).toEqual([]);
      expect(storedCharacterCreatorDraft(JSON.parse(JSON.stringify({ input, templateId: template.id, stepIndex: 3 })))).toBeDefined();
      const choices = characterPreviewInput(template, input)!;
      expect(choices).not.toHaveProperty("name");
      expect(choices).not.toHaveProperty("ownerUserId");
      const preview = previewDnd5eSrdCharacterOrigins(template, choices);
      expect(preview.issues, template.id).toEqual([]);
      expect(preview.derived?.details.actions.length, template.id).toBeGreaterThan(0);
      expect(preview.derived?.details.equipment.length, template.id).toBeGreaterThan(0);
      expect(preview.derived?.hitPoints.max, template.id).toBeGreaterThan(0);
    }
  });

  it.each(templates)("completes every combination of species and background for the $id without replacing those choices", (template) => {
    for (const { id: speciesId } of origins.species) for (const { id: backgroundId } of origins.backgrounds) {
      const selected = { ...identity, speciesId, backgroundId };
      const value = suggestCharacter(template.id, origins, identity, selected)!;
      const label = [template.id, speciesId, backgroundId].join(" · ");
      expect(value, label).toMatchObject(selected);
      expect(validateCharacterCreatorInput({ template, origins, value }), label).toEqual([]);
      expect(dnd5eSrdValidateLevelOneCharacterCreation(template, value).issues, label).toEqual([]);
    }
  });

  it("completes campaign classes, species and backgrounds and puts their main ability first", () => {
    const entry = (kind: DndCustomContentKind, name: string, data: Record<string, unknown>) => {
      const built = buildDndCustomContent({
        id: "campaign-item:itm_" + name, kind, name, summary: name + " from the book.", sourceName: "Book of Tides", sourceVersion: "1", contentVersion: "1",
        license: { name: "Private", usage: "private_home_game" }, data: { ...defaultDndCustomContentDraft(kind).data, description: "Text", ...data }
      });
      if (!built.ok) throw new Error(JSON.stringify(built.errors));
      return built.entry;
    };
    const campaign = dndCampaignOrigins([
      entry("class", "Tidewarden", { primaryAbilities: ["charisma"], savingThrows: ["wisdom", "charisma"], spellcastingProgression: "full", skillProficiencies: ["athletics", "insight", "medicine", "nature"] }),
      entry("species", "Selkie", { traits: [{ name: "Sealskin", description: "Swim." }] }),
      entry("background", "Pilot", { abilityScoreOptions: ["strength", "wisdom", "charisma"], skillProficiencies: ["perception", "survival"], originFeat: "Alert" }),
      entry("spell", "Surge", { level: 1, classes: ["Tidewarden", "Bard"], school: "evocation", damageFormula: "1d6", damageType: "cold" })
    ]);
    const table = { ...dndOriginsWithCampaign(campaign), campaignTemplates: campaign.templates, campaignGuides: campaign.guides };
    const [tidewarden] = campaign.templates;
    const speciesId = campaign.species[0]!.id, backgroundId = campaign.backgrounds[0]!.id;
    for (const [template, current] of [[tidewarden!, undefined], [tidewarden!, { ...identity, speciesId, backgroundId }], [templates.find(({ id }) => id === "bard")!, { ...identity, speciesId, backgroundId }]] as const) {
      const value = suggestCharacter(template.id, table, identity, current)!;
      expect(validateCharacterCreatorInput({ template, origins: table, value })).toEqual([]);
      expect(value.standardArrayAssignment?.charisma).toBe(15);
      expect(previewDnd5eSrdCharacterOrigins(template, characterPreviewInput(template, value)!, campaign).issues).toEqual([]);
    }
    expect(suggestCharacter(tidewarden!.id, table, identity)).toMatchObject({ backgroundId: "acolyte", classPreparedSpellChoices: ["campaign-item:itm_Surge"] });
    // Without the campaign's lists there is nothing to suggest.
    expect(suggestCharacter(tidewarden!.id, origins, identity)).toBeUndefined();
  });

  it.each([
    ["ranger", "longbow", "scimitar"],
    ["rogue", "shortbow", "dagger"]
  ])("trains the ready bow and keeps a Nick weapon in the %s quick build", (id, bow, melee) => {
    const template = templates.find((row) => row.id === id)!;
    const input = suggestCharacter(id, origins, identity)!;
    expect(input.weaponMasteryChoices).toEqual([bow, melee]);
    const preview = previewDnd5eSrdCharacterOrigins(template, characterPreviewInput(template, input)!);
    expect(preview.proposedItems).toContainEqual(expect.objectContaining({
      entryId: bow, data: expect.objectContaining({ equipped: true })
    }));

    const suggest = (weaponMasteryChoices: string[]) =>
      suggestCharacter(id, origins, identity, { ...identity, weaponMasteryChoices })?.weaponMasteryChoices;
    expect(suggest(["shortsword"])).toEqual(["shortsword", bow]);
    expect(suggest(["shortsword", melee])).toEqual(["shortsword", melee]);
    const coins = { ...identity, classEquipmentPackageId: "gold" };
    const fallback = origins.classWeaponMasteryChoices.find((row) => row.templateId === id)!;
    expect(suggestCharacter(id, origins, identity, coins)?.weaponMasteryChoices).toEqual(fallback.weaponIds.slice(0, fallback.count));
  });

  it("keeps the Fighter's alternative kit in grant order even with a longbow", () => {
    const kit = { ...identity, classEquipmentPackageId: "equipment-b" };
    expect(suggestCharacter("fighter", origins, identity, kit)?.weaponMasteryChoices).toEqual(["scimitar", "shortsword", "longbow"]);
  });

  it("keeps manual scores, user spell picks and prepared spells in the same book", () => {
    const scores = { strength: 8, dexterity: 16, constitution: 13, intelligence: 17, wisdom: 11, charisma: 9 };
    const manual = { ...identity, speciesId: "human", backgroundId: "sage", abilityScoreMethod: "manual", abilityScores: scores } as const;
    const current = { ...manual, classPreparedSpellChoices: ["alarm"], backgroundMagicInitiateSpell: "shield" };
    const value = suggestCharacter("wizard", origins, identity, current)!;
    expect(value).toMatchObject(manual);
    expect(value.backgroundMagicInitiateSpell).toBe("shield");
    expect(value.wizardSpellbookChoices).toContain("alarm");
    expect(value.wizardSpellbookChoices).not.toContain("shield");
    expect(value.classPreparedSpellChoices).toContain("alarm");
    expect(dnd5eSrdValidateLevelOneCharacterCreation(templates.find((row) => row.id === "wizard")!, value).issues).toEqual([]);
  });

  it("never invents a class, species or missing kit", () => {
    expect(suggestCharacter("other", origins, identity)).toBeUndefined();
    expect(suggestCharacter("monk", { ...origins, species: [] }, identity)).toBeUndefined();
    expect(suggestCharacter("fighter", { ...origins, classStartingEquipment: [] }, identity)).toBeUndefined();
  });

  it("names conflicting Skilled grants, offers real alternatives and can replace them", () => {
    const template = templates.find((row) => row.id === "rogue")!;
    const value = suggestCharacter("rogue", origins, identity, { ...identity, speciesId: "human" })!;
    value.skilledProficiencyChoices = ["stealth", "thieves-tools", "survival"];
    const issues = validateCharacterCreatorInput({ template, origins, value });
    expect(issues).toContainEqual({ step: "Skills", message: expect.stringMatching(/grants Stealth.*try/) });
    expect(issues).toContainEqual({ step: "Skills", message: expect.stringMatching(/grants Thieves.*try/) });
    const corrected = suggestCharacter("rogue", origins, identity, value)!;
    expect(dnd5eSrdValidateLevelOneCharacterCreation(template, corrected).issues).toEqual([]);
    expect(corrected.skilledProficiencyChoices).not.toContain("stealth");
    expect(corrected.skilledProficiencyChoices).not.toContain("thieves-tools");
  });

  it("suggests an unclaimed spell from the same source and level for duplicate grants", () => {
    const template = templates.find((row) => row.id === "wizard")!;
    const value = suggestCharacter("wizard", origins, identity)!;
    value.backgroundMagicInitiateSpell = "shield";
    const issues = validateCharacterCreatorInput({ template, origins, value });
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toMatch(/Wizard already grants Shield.*Background Magic Initiate/);
    const alternative = origins.spellOptions.find((row) => issues[0]!.message.endsWith("like " + row.name + "."));
    expect(alternative).toMatchObject({ level: 1, classes: expect.arrayContaining(["wizard"]) });
    expect(value.wizardSpellbookChoices).not.toContain(alternative!.id);
    const corrected = suggestCharacter("wizard", origins, identity, value)!;
    expect(dnd5eSrdValidateLevelOneCharacterCreation(template, corrected).issues).toEqual([]);
    expect(corrected.backgroundMagicInitiateSpell).not.toBe("shield");
  });
});
