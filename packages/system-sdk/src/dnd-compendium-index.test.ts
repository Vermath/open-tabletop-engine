import { describe, expect, it } from "vitest";
import { dnd5eSrdCompendium, dnd5eSrdCompendiumEntry } from "./index.js";

describe("built-in SRD catalog lookup", () => {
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
});
