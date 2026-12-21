import type { Actor, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  dnd5eSrdActionFormula, dnd5eSrdActionRolls, dnd5eSrdClassSpellGrantData, dnd5eSrdCompendiumEntry, dnd5eSrdCurrentSpellGrant,
  dnd5eSrdAdvancementSpells, dnd5eSrdMulticlassTraining, dnd5eSrdSpellcastingClassProfile,
  dnd5eSrdWeaponMasteryEligibleWeaponIds, previewDnd5eSrdRules, type Dnd5eSrdSpellAdvancementPlan
} from "./index.js";

const timestamp = "2026-07-17T00:00:00.000Z";
const multiclassActor: Actor = {
  id: "actor-spell-grants",
  campaignId: "campaign-spell-grants",
  systemId: "dnd-5e-srd",
  type: "character",
  name: "Bard Wizard",
  data: {
    class: "Bard",
    level: 2,
    classes: [{ className: "Bard", level: 1 }, { className: "Wizard", level: 1 }],
    attributes: { strength: 8, dexterity: 12, constitution: 12, intelligence: 10, wisdom: 10, charisma: 18 },
    proficiencyBonus: 2,
    conditions: [],
    spellSlots: { level1: { current: 2, max: 2 } }
  },
  permissions: {},
  createdAt: timestamp,
  updatedAt: timestamp
};

function spell(id: string, grant: ReturnType<typeof dnd5eSrdClassSpellGrantData>): Item {
  return {
    id,
    campaignId: multiclassActor.campaignId,
    actorId: multiclassActor.id,
    systemId: multiclassActor.systemId,
    type: "spell",
    name: "Attributed Bolt",
    data: { level: 1, action: "action", spellAttack: true, damageFormula: "1d8", damageType: "force", ...grant },
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

describe("class spell grant provenance", () => {
  it("publishes complete profiles for every SRD spellcasting class", () => {
    const expected = { Bard: "charisma", Cleric: "wisdom", Druid: "wisdom", Paladin: "charisma", Ranger: "wisdom", Sorcerer: "charisma", Warlock: "charisma", Wizard: "intelligence" };
    for (const [className, ability] of Object.entries(expected)) {
      expect(dnd5eSrdSpellcastingClassProfile(className, 2)).toEqual(expect.objectContaining({ className, classLevel: 2, spellcastingAbility: ability, maxSpellLevel: 1 }));
    }
    expect(dnd5eSrdSpellcastingClassProfile("Wizard", 1)).toEqual(expect.objectContaining({ preparedSpellCapacity: 4, spellbookAdditions: 6 }));
    expect(dnd5eSrdSpellcastingClassProfile("Wizard", 2)).toEqual(expect.objectContaining({ preparedSpellCapacity: 5, spellbookAdditions: 2 }));
  });

  it.each([
    { className: "Druid", bonus: "speak-with-animals", capacity: 4 },
    { className: "Ranger", bonus: "hunters-mark", capacity: 2 }
  ])("adds the first $className feature independently of a Fighter's normal choices", ({ className, bonus, capacity }) => {
    const fighter = { ...multiclassActor, data: {
      class: "Fighter", level: 1, attributes: { strength: 16, dexterity: 14, constitution: 14, intelligence: 8, wisdom: 14, charisma: 8 },
      hp: { current: 12, max: 12 }, hitDice: { current: 1, max: 1, size: "d10" },
      spellcasting: { alwaysPreparedSpells: ["light"] }
    } };
    const choices = dnd5eSrdAdvancementSpells(className, 1).map(({ id }) => id).filter((id) => id !== bonus).slice(0, capacity);
    const preview = (classPreparedSpellChoices: string[]) => previewDnd5eSrdRules({
      actor: fighter, operation: "advancement", className, hitPointMode: "fixed", classPreparedSpellChoices,
      multiclassSkillId: dnd5eSrdMulticlassTraining(fighter, className)?.skillChoices[0],
      ...(className === "Ranger" && { weaponMasteryChoices: dnd5eSrdWeaponMasteryEligibleWeaponIds(className).slice(0, 2) })
    });
    const invalid = preview([bonus, ...choices.slice(1)]);
    expect(invalid.blockers).toContainEqual(expect.objectContaining({ code: "rules.always_prepared_excluded" }));
    expect(invalid.proposedData).toBeUndefined();
    const valid = preview(choices);
    expect(valid.status, JSON.stringify(valid.blockers)).toBe("ready");
    expect(valid.proposedData?.spellcasting).toMatchObject({
      alwaysPreparedSpells: ["light", bonus], preparedSpellsByClass: { [className]: choices }
    });
    expect(fighter.data.spellcasting.alwaysPreparedSpells).toEqual(["light"]);
    const plan = valid.details?.spellAdvancement as Dnd5eSrdSpellAdvancementPlan;
    expect(plan.materializedSpellIds).toEqual([...choices, bonus]);
    const grant = plan.spellGrants.at(-1)!.itemData;
    expect(grant).toMatchObject({
      prepared: true, alwaysPrepared: true, preparationMode: "always-prepared", spellcastingAbility: "wisdom",
      spellSources: [{ kind: "class", className, selection: "always-prepared", selectedAtLevel: 1 }]
    });
    if (className === "Ranger") expect(grant).toMatchObject({ freeCastResource: "favoredEnemy", freeCastResourceLabel: "Favored Enemy" });
    else expect(grant).not.toHaveProperty("freeCastResource");
  });

  it("uses the granting class ability instead of the multiclass actor's primary class", () => {
    const wizard = spell("wizard-spell", dnd5eSrdClassSpellGrantData({ compendiumEntryId: "attributed-bolt", className: "Wizard", selectedAtLevel: 1, prepared: true, inSpellbook: true }));
    const bard = spell("bard-spell", dnd5eSrdClassSpellGrantData({ compendiumEntryId: "attributed-bolt", className: "Bard", selectedAtLevel: 1, prepared: true }));
    expect(dnd5eSrdActionRolls(multiclassActor, [wizard]).find((roll) => roll.id === "spell-wizard-spell-attack")).toEqual(expect.objectContaining({ formula: "1d20+2", metadata: expect.objectContaining({ ability: "intelligence" }) }));
    expect(dnd5eSrdActionRolls(multiclassActor, [bard]).find((roll) => roll.id === "spell-bard-spell-attack")).toEqual(expect.objectContaining({ formula: "1d20+6", metadata: expect.objectContaining({ ability: "charisma" }) }));
  });

  it("keeps separate Bard and Cleric healing modifiers on the sheet and when upcasting", () => {
    const actor = { ...multiclassActor, data: { ...multiclassActor.data, level: 3,
      classes: [{ className: "Bard", level: 2 }, { className: "Cleric", level: 1 }],
      attributes: { charisma: 18, wisdom: 12 }, spellSlots: { level1: { current: 4, max: 4 }, level2: { current: 2, max: 2 } }
    } };
    const healing = dnd5eSrdCompendiumEntry("healing-word")!;
    const items = ["Bard", "Cleric"].map((className) => {
      const grant = dnd5eSrdClassSpellGrantData({ compendiumEntryId: healing.id, className, selectedAtLevel: 1, prepared: true });
      return { ...spell(className, grant), name: healing.name, data: { ...healing.data, ...grant } };
    });
    const rolls = dnd5eSrdActionRolls(actor, items);
    for (const [rollId, expected] of [["spell-Bard-healing", "2d4+4"], ["spell-Cleric-healing", "2d4+1"]] as const) {
      expect(rolls.find((roll) => roll.id === rollId)?.formula).toBe(expected);
      expect(dnd5eSrdActionFormula(actor, items, rollId, { spellSlotLevel: 2 })).toBe(expected + "+2d4");
    }
  });

  it("applies the spell grant to damage and preserves explicit ability references", () => {
    const item = spell("wizard", dnd5eSrdClassSpellGrantData({
      compendiumEntryId: "attributed-bolt", className: "Wizard", selectedAtLevel: 1, prepared: true, inSpellbook: true
    }));
    const source = { ...multiclassActor, data: { ...multiclassActor.data, attributes: { intelligence: 14, charisma: 18, wisdom: 8 } } };
    Object.assign(item.data, { damageFormula: "1d8+@spellcasting", upcastFormula: "1d8", secondaryDamageFormula: "1d4+@attributes.wisdom" });
    expect(dnd5eSrdActionFormula(source, [item], "spell-wizard-damage")).toBe("1d8+2");
    expect(dnd5eSrdActionFormula(source, [item], "spell-wizard-damage", { spellSlotLevel: 2 })).toBe("1d8+2+1d8");
    expect(dnd5eSrdActionFormula(source, [item], "spell-wizard-secondary-damage")).toBe("1d4-1");
  });

  it("keeps a Forest Gnome Druid's always-prepared class spell available on a combined sheet", () => {
    const entry = dnd5eSrdCompendiumEntry("speak-with-animals")!;
    const actor: Actor = { ...multiclassActor, data: { class: "Druid", level: 1, attributes: { wisdom: 16, intelligence: 10 },
      spellcasting: { alwaysPreparedSpells: [entry.id], preparedSpells: ["cure-wounds", "entangle", "faerie-fire", "goodberry"] }
    } };
    // The original guided creator stored both grants on the same item.
    const grant = dnd5eSrdClassSpellGrantData({ className: "Druid", compendiumEntryId: entry.id,
      selectedAtLevel: 1, prepared: true, alwaysPrepared: true });
    const pool = "gnomeSpeakWithAnimals";
    const saved: Item = { ...spell("nature", grant), name: entry.name, data: {
      ...entry.data, ...grant, speciesSpell: true, originSpell: "gnome", gnomeLineage: "forest-gnome",
      spellSources: [...grant.spellSources, { kind: "species", speciesId: "gnome", lineageId: "forest-gnome", selectedAtLevel: 1 }],
      spellcastingAbilities: ["wisdom", "intelligence"], speciesSpellResource: pool, freeCastResource: pool, freeCastResources: [pool]
    } };
    const current = dnd5eSrdCurrentSpellGrant(actor, saved);
    expect(current.data).toMatchObject({ prepared: true, alwaysPrepared: true, spellcastingAbility: "wisdom" });
    expect(current.data.freeCastResource).toBeUndefined();
    expect(dnd5eSrdActionRolls(actor, [saved]).map((roll) => roll.id)).toContain("spell-nature-effect");
    expect(saved.data.speciesSpellResource).toBe(pool);
  });

  it("rejects incomplete or non-SRD class provenance", () => {
    expect(() => dnd5eSrdClassSpellGrantData({ compendiumEntryId: "", className: "Wizard", selectedAtLevel: 1, prepared: true, inSpellbook: true })).toThrow(/compendium entry id/);
    expect(() => dnd5eSrdClassSpellGrantData({ compendiumEntryId: "custom", className: "Artificer", selectedAtLevel: 1, prepared: true })).toThrow(/not a supported SRD spellcasting grant source/);
    expect(() => dnd5eSrdClassSpellGrantData({ compendiumEntryId: "custom", className: "Wizard", selectedAtLevel: 1, prepared: true })).toThrow(/spellbook/);
  });
});
