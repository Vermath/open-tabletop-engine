import { describe, expect, it } from "vitest";
import { dnd5eSrdAdvancementSpells, dnd5eSrdCompendium, dnd5eSrdCompendiumEntry, dnd5eSrdCompendiumProvenance } from "./index.js";

describe("built-in SRD catalog lookup", () => {
  it("returns independent attribution for a single bundled source", () => {
    const source = dnd5eSrdCompendium()[0]!.provenance;
    const editable = dnd5eSrdCompendiumProvenance();
    expect(editable).toStrictEqual(source);
    editable.license.name = "Campaign license";
    editable.contentVersion = "campaign";
    expect(dnd5eSrdCompendiumProvenance()).toStrictEqual(source);
  });

  it("preserves first-match behavior, including undefined fields and nested records", () => {
    const catalog = dnd5eSrdCompendium();
    for (const id of new Set(catalog.map((item) => item.id))) {
      expect(dnd5eSrdCompendiumEntry(id)).toStrictEqual(catalog.find((entry) => entry.id === id));
    }
    expect(dnd5eSrdCompendiumEntry("campaign-item:homebrew")).toBeUndefined();
    expect(dnd5eSrdCompendiumEntry("constructor")).toBeUndefined();
  });

  it("isolates mutations to data, arrays, provenance and complete catalogs", () => {
    const original = dnd5eSrdCompendiumEntry("fire-bolt")!;
    const copy = dnd5eSrdCompendiumEntry("fire-bolt")!;
    copy.name = "Local name";
    copy.provenance.license.name = "Local license";
    (copy.data.classes as string[]).push("Local class");
    copy.data.damageFormula = "Local formula";
    const all = dnd5eSrdCompendium();
    const whole = all.find((entry) => entry.id === "fire-bolt")!;
    expect(whole).toStrictEqual(original);
    whole.data.local = true;
    whole.provenance.sourceName = "Local source";
    all.pop();
    expect(dnd5eSrdCompendiumEntry("fire-bolt")).toStrictEqual(original);
    expect(dnd5eSrdCompendium().find((entry) => entry.id === "fire-bolt")).toStrictEqual(original);
  });

  it("returns the same sorted choices as scanning the full catalog for each spellcasting class", () => {
    const catalog = dnd5eSrdCompendium();
    expect(new Set(catalog.map((entry) => entry.id)).size).toBe(catalog.length);
    for (const name of ["Bard", "Cleric", "Druid", "Paladin", "Ranger", "Sorcerer", "Warlock", "Wizard"]) {
      const spells = catalog.flatMap((entry) => {
        if (entry.type !== "spell") return [];
        const { level, classes, ritual, school } = entry.data;
        if (typeof level !== "number" || !Number.isInteger(level) || level < 1 || !Array.isArray(classes)) return [];
        if (!classes.some((value) => typeof value === "string" && value.toLowerCase() === name.toLowerCase())) return [];
        return [{
          id: entry.id, name: entry.name, level, classes, ritual: ritual === true,
          ...(typeof school === "string" ? { school } : {}), source: entry.provenance.sourceName
        }];
      }).sort((left, right) => left.level - right.level || left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
      expect(spells.length, name).toBeGreaterThan(0);
      for (const cap of [0, 1, 3, 5, 9]) {
        expect(dnd5eSrdAdvancementSpells(name, cap), name).toStrictEqual(spells.filter((spell) => spell.level <= cap));
      }
    }
  });

  it("isolates class lists, names and order across callers", () => {
    const before = dnd5eSrdAdvancementSpells("wizard", 2);
    const editable = dnd5eSrdAdvancementSpells("WIZARD", 2);
    editable[0]!.name = "Homebrew";
    editable[0]!.classes.push("Fighter");
    editable.reverse();
    expect(dnd5eSrdAdvancementSpells("Wizard", 2)).toStrictEqual(before);
    expect(dnd5eSrdAdvancementSpells("Fighter", 9)).toEqual([]);
  });
});
