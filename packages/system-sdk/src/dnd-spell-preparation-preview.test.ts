import type { Actor, Item } from "@open-tabletop/api-contracts";
import { dndSpellBoost, dndSpellBoostChoices } from "@open-tabletop/api-contracts/dnd-spell-effects";
import { describe, expect, it } from "vitest";
import { previewDnd5eSrdSpellPreparation } from "./dnd-spell-preparation.js";
import {
  dnd5eSrdAdvancementSpells, dnd5eSrdApplyCharacterOrigins, dnd5eSrdCharacterTemplate, dnd5eSrdCompendiumEntry,
  dnd5eSrdSheet, genericFantasyCompendiumEntry, useDnd5eSrdAction,
} from "./index.js";

const timestamp = "2026-07-13T00:00:00.000Z";

function wizard(data: Record<string, unknown> = {}): Actor {
  return {
    id: "act_wizard",
    campaignId: "camp_spells",
    systemId: "dnd-5e-srd",
    ownerUserId: "usr_player",
    type: "character",
    name: "Mira",
    data: {
      level: 1,
      spellcasting: {
        className: "Wizard",
        preparedSpellCapacity: 4,
        preparedSpellCapacityLevel: 1,
        spellbookSpells: ["alarm", "burning-hands", "charm-person", "detect-magic", "feather-fall"],
        changeTiming: "long-rest"
      },
      ...data
    },
    permissions: {},
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

function classSpell(
  id: string,
  name: string,
  data: Record<string, unknown> = {}
): Item {
  return {
    id,
    campaignId: "camp_spells",
    systemId: "dnd-5e-srd",
    actorId: "act_wizard",
    type: "spell",
    name,
    data: {
      level: 1,
      compendiumId: id.replace("itm_", ""),
      classSpell: true,
      inSpellbook: true,
      prepared: false,
      spellSources: [{ kind: "class", className: "Wizard", selection: "spellbook", selectedAtLevel: 1 }],
      ...data
    },
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

describe("rules-aware D&D spell-preparation preview", () => {
  it("resolves legacy Generic Fantasy actions on old sheets without changing custom provenance", () => {
    const actor = wizard();
    const legacy = ["field-prayer", "guardian-rally"].map(id => {
      const entry = genericFantasyCompendiumEntry(id)!;
      expect(dnd5eSrdCompendiumEntry(id)).toEqual(entry);
      return { ...classSpell("itm_" + id, entry.name), type: entry.type, data: {
        ...entry.data, compendiumId: id, source: "SRD 5.2.1", compendiumProvenance: { sourceKind: "srd" },
      } };
    });
    const custom = { ...legacy[0]!, id: "custom", data: { ...legacy[0]!.data, compendiumProvenance: { sourceKind: "user" } } };
    const sheet = dnd5eSrdSheet(actor, [...legacy, custom]);
    for (const item of [...sheet.inventory, ...sheet.spells]) {
      if (item.id === custom.id) expect(item.data).toEqual(custom.data);
      else expect(item.data).toMatchObject({ source: "Generic Fantasy", compendiumProvenance: { sourceKind: "bundled", sourceName: "Generic Fantasy" } });
    }
    expect(legacy.every(item => item.data.source === "SRD 5.2.1")).toBe(true);
  });

  it("keeps ordinary class choices separate from the Chthonic Ray of Enfeeblement grant", () => {
    const offers = (name: string) => dnd5eSrdAdvancementSpells(name, 2).some(spell => spell.id === "ray-of-enfeeblement");
    expect(offers("Sorcerer")).toBe(false);
    expect(offers("Warlock")).toBe(true);
    expect(offers("Wizard")).toBe(true);
    const template = dnd5eSrdApplyCharacterOrigins(dnd5eSrdCharacterTemplate("sorcerer")!, {
      speciesId: "tiefling", tieflingLegacy: "chthonic", speciesSpellcastingAbility: "charisma",
    });
    expect(template.items.find(item => item.entryId === "ray-of-enfeeblement")?.data).toMatchObject({
      minimumCharacterLevel: 5, speciesSpellResource: "tieflingLegacyLevel5", speciesSpell: true,
    });
  });

  it("shows the planner's actual class limits, timing and base checks on private sheets", () => {
    const actor = wizard({
      class: "Wizard", level: 6,
      classes: [{ className: "Wizard", level: 3 }, { className: "Ranger", level: 1 }, { className: "Bard", level: 2 }],
      attributes: { intelligence: 18, wisdom: 14, charisma: 12 },
      spellcasting: { preparedSpellCapacityByClass: { Ranger: { classLevel: 1, limit: 3 } } }
    });
    const classes = dnd5eSrdSheet(actor).spellClasses;
    expect(classes).toMatchObject([
      { className: "Bard", timing: "class-level", replacements: 1, maxSpellLevel: 1, canChooseClassSpells: false, ability: "charisma", saveDc: 12, attackBonus: 4 },
      { className: "Ranger", timing: "long-rest", replacements: 1, maxSpellLevel: 1, canChooseClassSpells: true, ability: "wisdom", saveDc: 13, capacity: 3 },
      { className: "Wizard", timing: "long-rest", replacements: "any", maxSpellLevel: 2, canChooseClassSpells: false, ability: "intelligence", saveDc: 15 }
    ]);
    const plan = previewDnd5eSrdSpellPreparation(actor, [], { selectedSpellIds: [], timing: "long-rest" });
    expect(plan.capacity?.classes).toEqual(classes!.map((entry) => ({ className: entry.className, limit: entry.capacity, selected: 0 })));
    expect(dnd5eSrdSheet({ ...actor, type: "npc" }).spellClasses).toBeUndefined();
    expect(dnd5eSrdSheet(wizard({ spellcasting: { className: "Cleric" } })).spellClasses?.[0]?.canChooseClassSpells).toBe(false);
  });

  it("rejects lower slots, upcast at-will spells and resource substitutions before spending", () => {
    const actor = wizard({ class: "Wizard", level: 3, spellSlots: { level1: { current: 4, max: 4 }, level2: { current: 2, max: 2 } } });
    const spell = classSpell("acid-arrow", "Acid Arrow", { prepared: true, level: 2, damageFormula: "4d4" });
    const options = { spellSlotLevel: 1 };
    expect(() => useDnd5eSrdAction(actor, [spell], "spell-acid-arrow-damage", options)).toThrow(/at or above/);
    expect(() => useDnd5eSrdAction(actor, [spell], "spell-acid-arrow-damage", { useFreeResource: true })).toThrow(/free cast/);
    spell.data.atWill = true;
    expect(() => useDnd5eSrdAction(actor, [spell], "spell-acid-arrow-damage", { spellSlotLevel: 3 })).toThrow(/at-will/);
    expect(actor.data.spellSlots).toMatchObject({ level1: { current: 4 }, level2: { current: 2 } });
  });

  it("resolves legacy Enlarge/Reduce references without double-counting one Wizard's spell", () => {
    const actor = wizard({ level: 5, class: "Wizard", spellcasting: {
      className: "Wizard", spellbookSpells: ["enlarge-reduce"], preparedSpellCapacity: 6, preparedSpellCapacityLevel: 5,
    } });
    const spells = ["enlarge-reduce", "enlargereduce"].map(id =>
      classSpell("itm_" + id, "Enlarge/Reduce", { level: 2 }));
    const species = classSpell("innate", "Enlarge/Reduce", {
      compendiumId: "enlarge-reduce", classSpell: false, inSpellbook: false, level: 2,
      alwaysPrepared: true, prepared: true, speciesSpell: true, spellcastingAbility: "charisma",
    });
    const preview = (selectedSpellIds: string[]) => previewDnd5eSrdSpellPreparation(actor, [...spells, species], {
      selectedSpellIds, timing: "long-rest",
    });
    expect(dnd5eSrdCompendiumEntry("enlarge-reduce")).toEqual(dnd5eSrdCompendiumEntry("enlargereduce"));
    expect(dnd5eSrdAdvancementSpells("Wizard", 2).filter(row => row.name === "Enlarge/Reduce")).toHaveLength(1);
    expect(dndSpellBoostChoices("enlarge-reduce")).toEqual(["Enlarge", "Reduce"]);
    expect(dndSpellBoost("enlarge-reduce", "Reduce")).toEqual(dndSpellBoost("enlargereduce", "Reduce"));
    for (const spell of spells) {
      expect(preview([spell.id])).toMatchObject({
        status: "ready", capacity: { selected: 1, alwaysPrepared: 1 }, alwaysPreparedSpellIds: [species.id],
      });
    }
    expect(preview(spells.map(spell => spell.id))).toMatchObject({
      status: "blocked", capacity: { selected: 1, alwaysPrepared: 1 },
      blockers: [{ code: "duplicate_selection", message: expect.stringMatching(/Enlarge\/Reduce.*already selected for Wizard/) }],
    });
  });

  it("returns exact prepare and unprepare changes without mutating stored input", () => {
    const actor = wizard();
    const alarm = classSpell("itm_alarm", "Alarm", { prepared: true });
    const burningHands = classSpell("itm_burning-hands", "Burning Hands");
    const before = structuredClone([actor, alarm, burningHands]);

    const plan = previewDnd5eSrdSpellPreparation(actor, [alarm, burningHands], {
      selectedSpellIds: [burningHands.id],
      timing: "long-rest"
    });

    expect(plan).toEqual(expect.objectContaining({
      status: "ready",
      requiredTiming: "long-rest",
      capacity: expect.objectContaining({ limit: 4, selected: 1, source: "stored" }),
      selectedSpellIds: [burningHands.id]
    }));
    expect(plan.changes).toEqual([
      expect.objectContaining({ itemId: alarm.id, fromPrepared: true, toPrepared: false }),
      expect.objectContaining({ itemId: burningHands.id, fromPrepared: false, toPrepared: true })
    ]);
    expect([actor, alarm, burningHands]).toEqual(before);
  });

  it("enforces always-prepared exclusion, capacity, timing, and Wizard spellbook membership", () => {
    const spells = [
      classSpell("itm_alarm", "Alarm"),
      classSpell("itm_burning-hands", "Burning Hands"),
      classSpell("itm_charm-person", "Charm Person"),
      classSpell("itm_detect-magic", "Detect Magic"),
      classSpell("itm_feather-fall", "Feather Fall"),
      classSpell("itm_not-in-book", "Not In Book"),
      classSpell("itm_magic-missile", "Magic Missile", { alwaysPrepared: true, prepared: true })
    ];

    const plan = previewDnd5eSrdSpellPreparation(wizard(), spells, {
      selectedSpellIds: spells.map((spell) => spell.id),
      timing: "class-level"
    });

    expect(plan.status).toBe("blocked");
    expect(plan.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "timing_mismatch" }),
      expect.objectContaining({ code: "capacity_exceeded" }),
      expect.objectContaining({ code: "wizard_spellbook_unverified", itemId: "itm_not-in-book" }),
      expect.objectContaining({ code: "always_prepared_excluded", itemId: "itm_magic-missile" })
    ]));
    expect(plan.capacity).toEqual(expect.objectContaining({ selected: 5, alwaysPrepared: 1 }));
  });

  it("supports proven later-level acquisition while retaining the manual boundary for legacy or unvalidated homebrew spells", () => {
    const laterLevel = classSpell("itm_fly", "Fly", {
      level: 3,
      compendiumId: "fly",
      spellSources: [{ kind: "class", className: "Wizard", selection: "spellbook", selectedAtLevel: 5 }]
    });
    const legacy = classSpell("itm_homebrew", "Homebrew Bolt", {
      compendiumId: undefined,
      classSpell: undefined,
      spellSources: undefined
    });
    const actor = wizard({
      level: 5,
      spellcasting: {
        className: "Wizard",
        preparedSpellCapacity: 8,
        preparedSpellCapacityLevel: 5,
        spellbookSpells: ["fly"],
        changeTiming: "long-rest"
      }
    });

    const plan = previewDnd5eSrdSpellPreparation(actor, [laterLevel, legacy], {
      selectedSpellIds: [laterLevel.id, legacy.id],
      timing: "long-rest"
    });

    expect(plan.status).toBe("blocked");
    expect(plan.blockers).toEqual([
      expect.objectContaining({ code: "class_spell_unverified", itemId: legacy.id })
    ]);
    expect(plan.eligibleSpellIds).toContain(laterLevel.id);
    expect(plan.changes).toContainEqual(expect.objectContaining({ itemId: laterLevel.id, toPrepared: true }));
  });

  it("uses the fixed class progression when a current stored capacity is absent", () => {
    const actor = wizard({
      spellcasting: {
        className: "Wizard",
        spellbookSpells: ["alarm"],
        changeTiming: "long-rest"
      }
    });
    const alarm = classSpell("itm_alarm", "Alarm");

    expect(previewDnd5eSrdSpellPreparation(actor, [alarm], {
      selectedSpellIds: [alarm.id],
      timing: "long-rest"
    }).capacity).toEqual(expect.objectContaining({ limit: 4, source: "level-one-class" }));

    const later = { ...actor, data: { ...actor.data, level: 2 } };
    const laterPlan = previewDnd5eSrdSpellPreparation(later, [alarm], {
      selectedSpellIds: [alarm.id],
      timing: "long-rest"
    });
    expect(laterPlan.blockers).toEqual([]);
    expect(laterPlan.capacity).toEqual(expect.objectContaining({ limit: 5, source: "class-progression" }));
  });

  it("blocks around an existing prepared legacy spell instead of desynchronizing it", () => {
    const legacyPrepared = classSpell("itm_legacy", "Legacy Spell", {
      prepared: true,
      compendiumId: undefined,
      classSpell: undefined,
      spellSources: undefined,
    });

    const plan = previewDnd5eSrdSpellPreparation(wizard(), [legacyPrepared], {
      selectedSpellIds: [],
      timing: "long-rest",
    });

    expect(plan.status).toBe("blocked");
    expect(plan.blockers).toContainEqual(expect.objectContaining({
      code: "class_spell_unverified",
      itemId: legacyPrepared.id,
    }));
    expect(plan.changes).toEqual([]);
  });
});
