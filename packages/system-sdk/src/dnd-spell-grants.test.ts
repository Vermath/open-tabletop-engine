import type { Actor, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  dnd5eSrdActionFormula, dnd5eSrdActionRolls, dnd5eSrdClassSpellGrantData, dnd5eSrdCompendiumEntry, dnd5eSrdCurrentSpellGrant,
  dnd5eSrdAdvancementSpells, dnd5eSrdMulticlassTraining, dnd5eSrdSpellcastingClassProfile,
  dnd5eSrdWeaponMasteryEligibleWeaponIds, previewDnd5eSrdRules, useDnd5eSrdAction, type Dnd5eSrdSpellAdvancementPlan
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

  it("applies Disciple of Life to paid Healing Word casts but not a free Magic Initiate use", () => {
    const actor: Actor = { ...multiclassActor, data: {
      class: "Cleric", level: 3, subclass: "life-domain", attributes: { wisdom: 16, charisma: 14 },
      spellSlots: { level1: { current: 4, max: 4 }, level2: { current: 2, max: 2 } },
      resources: { backgroundMagicInitiate: { current: 1, max: 1, recovery: "long" } }
    } };
    const healing = dnd5eSrdCompendiumEntry("healing-word")!;
    const grant = dnd5eSrdClassSpellGrantData({ compendiumEntryId: healing.id, className: "Cleric", selectedAtLevel: 1, prepared: true });
    const cleric = { ...spell("cleric", grant), name: healing.name, data: { ...healing.data, ...grant } };
    const initiate = { ...cleric, id: "initiate", data: {
      ...healing.data, compendiumId: healing.id, prepared: true, alwaysPrepared: true, originFeatSpell: true,
      spellcastingAbility: "charisma", freeCastResource: "backgroundMagicInitiate"
    } };
    const items = [cleric, initiate];
    const id = "spell-initiate-healing";
    const free = { useFreeResource: true };
    expect(dnd5eSrdActionRolls(actor, items).find((roll) => roll.id === id)?.formula).toBe("2d4+2+3");
    expect(dnd5eSrdActionFormula(actor, items, id, free)).toBe("2d4+2");
    const use = useDnd5eSrdAction(actor, items, id, free);
    expect(use.consumed).toMatchObject([{ type: "resource", key: "backgroundMagicInitiate", remaining: 0 }]);
    expect(use.data.spellSlots).toEqual(actor.data.spellSlots);
    const spent = { ...actor, data: use.data };
    expect(dnd5eSrdActionFormula(spent, items, id, { spellSlotLevel: 1 })).toBe("2d4+2+3");
    expect(dnd5eSrdActionFormula(spent, items, id, { spellSlotLevel: 2 })).toBe("2d4+2+2d4+4");
    expect(useDnd5eSrdAction(spent, items, id, { spellSlotLevel: 2 }).consumed).toMatchObject([{ type: "spellSlot", key: "level2", remaining: 1 }]);
    expect(dnd5eSrdActionFormula(spent, items, "spell-cleric-healing", { spellSlotLevel: 2 })).toBe("2d4+3+2d4+4");
    const pact = { ...actor, data: { ...actor.data, level: 6,
      classes: [{ className: "Cleric", level: 3 }, { className: "Warlock", level: 3 }],
      pactSlots: { level2: { current: 2, max: 2 } }
    } };
    expect(dnd5eSrdActionFormula(pact, items, id, { usePactSlot: true })).toBe("2d4+2+2d4+4");
    expect(useDnd5eSrdAction(pact, items, id, { usePactSlot: true }).consumed).toMatchObject([{ type: "pactSlot", key: "level2", remaining: 1 }]);
    expect(dnd5eSrdActionFormula(pact, items, id, free)).toBe("2d4+2");
  });

  it("keeps Disciple of Life off at-will casts, rituals, gear and temporary Hit Points", () => {
    const actor: Actor = { ...multiclassActor, data: { class: "Cleric", level: 3, subclass: "life-domain", attributes: { wisdom: 16 } } };
    const healing = dnd5eSrdCompendiumEntry("healing-word")!;
    const grant = dnd5eSrdClassSpellGrantData({ compendiumEntryId: healing.id, className: "Cleric", selectedAtLevel: 1, prepared: true });
    const base = { ...spell("custom", grant), name: healing.name, data: { ...healing.data, ...grant } };
    const ritual = { ...base, data: { ...base.data, ritual: true } };
    expect(dnd5eSrdActionFormula(actor, [ritual], "spell-custom-healing", { ritualCast: true })).toBe("2d4+3");
    const atWill = { ...base, data: { ...base.data, atWill: true } };
    const gear = { ...base, id: "gear", type: "item", data: { healingFormula: "2d6", level: 1 } };
    const temp = { ...base, id: "temp", data: dnd5eSrdCompendiumEntry("false-life")!.data };
    const items = [atWill, gear, temp];
    const rolls = dnd5eSrdActionRolls(actor, items);
    for (const [id, expected] of [["spell-custom-healing", "2d4+3"], ["item-gear-healing", "2d6"], ["spell-temp-healing", "2d4+4"]] as const) {
      expect(rolls.find((roll) => roll.id === id)?.formula).toBe(expected);
      expect(dnd5eSrdActionFormula(actor, items, id)).toBe(expected);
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
