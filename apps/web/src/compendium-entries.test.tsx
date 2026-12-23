import type { CompendiumCatalogEntry } from "@open-tabletop/core";
import { dnd5eSrdCompendium, dnd5eSrdEncounterThreat, dnd5eSrdMonsterCatalog } from "../../../packages/system-sdk/src/index.js";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { compendiumEntryLine, compendiumFacets, compendiumFacts, compendiumShelves, compendiumSummary, findCompendiumEntries, challengeValue } from "./compendium-entries.js";
import { CompendiumEntryCard } from "./compendium-entry-card.js";
import { StatBlock } from "./stat-block.js";

const entries = [...dnd5eSrdCompendium(), ...dnd5eSrdMonsterCatalog()] as CompendiumCatalogEntry[];
const blocks = new Map(["aboleth", "owlbear", "goblin-warrior"].flatMap((id) => {
  const threat = dnd5eSrdEncounterThreat(id);
  return threat ? [[`srd-monster:${id}`, threat.data as unknown as Record<string, unknown>] as const] : [];
}));
const byId = (id: string) => entries.find((entry) => entry.id === id)!;
const card = (entry: CompendiumCatalogEntry) => renderToStaticMarkup(
  <CompendiumEntryCard entry={entry} blocks={blocks} anchorId="card" cardRef={{ current: null }} actors={[]} state="none" pending={false}
    onActor={vi.fn()} onAdd={vi.fn()} onBuy={vi.fn()} />);

describe("the compendium shelves", () => {
  it("separates magic items from gear and puts what a table looks up most first", () => {
    expect(compendiumShelves(entries).map(({ shelf }) => shelf)).toEqual(["monster", "spell", "magic", "item", "condition"]);
  });

  it("tells two results apart in one line", () => {
    expect(compendiumEntryLine(byId("srd-monster:owlbear"), blocks)).toBe("CR 3 · Large monstrosity");
    expect(compendiumEntryLine(byId("fireball"), blocks)).toBe("Level 3 · evocation");
    expect(compendiumEntryLine(byId("longsword"), blocks)).toBe("Weapon · 1d8 slashing · 15 gp");
    expect(compendiumEntryLine(byId("flame-tongue"), blocks)).toBe("Weapon · rare");
  });

  it("finds names before passing mentions, and filters by what the shelf holds", () => {
    const find = (query: Partial<Parameters<typeof findCompendiumEntries>[1]>) => findCompendiumEntries(entries, { search: "", shelf: "", chosen: {}, ...query }, blocks);
    expect(find({ search: "Fire" })[0]!.name).toMatch(/^Fire/);
    expect(find({ shelf: "spell", chosen: { level: "0", class: "wizard" } }).every(({ data }) => data.level === 0 && (data.classes as string[]).includes("wizard"))).toBe(true);
    const ranked = find({ shelf: "monster", byRank: true }).map(({ data }) => challengeValue(data.challengeRating));
    expect(ranked).toEqual([...ranked].sort((left, right) => left - right));
    expect(find({ search: "no such thing" })).toEqual([]);
  });

  it("sorts challenge ratings as numbers", () => {
    const challenge = compendiumFacets("monster", entries, blocks).find(({ key }) => key === "challenge")!;
    expect(challenge.options.slice(0, 5).map(({ value }) => value)).toEqual(["0", "1/8", "1/4", "1/2", "1"]);
  });
});

describe("a compendium page", () => {
  it("never prints filler or engine words where a description should be", () => {
    for (const entry of entries) {
      expect(compendiumSummary(entry) ?? "", entry.id).not.toMatch(/metadata|proficiency, inventory/);
      for (const { label, value } of compendiumFacts(entry)) expect(`${label} ${value ?? ""}`, entry.id).not.toMatch(/\[object|undefined|@attributes/);
    }
    expect(compendiumFacts(byId("flame-tongue"))).toContainEqual({ label: "Extra damage", value: "2d6 fire" });
    expect(compendiumFacts(byId("bag-of-holding"))).toContainEqual({ label: "Capacity", value: "500 lb" });
  });

  it("lays a spell and an item out in rows, and always credits the source", () => {
    const fireball = card(byId("fireball"));
    expect(fireball).toContain("20-foot-radius sphere");
    expect(fireball).toContain("Dexterity (half on a success)");
    expect(fireball).toContain("creativecommons.org/licenses/by/4.0");
    const plate = card(byId("plate-armor"));
    expect(plate).toContain("Strength needed");
    expect(plate).toContain("1,500 gp");
  });

  it("prints a stat block a DM can run from", () => {
    const html = renderToStaticMarkup(<StatBlock block={blocks.get("srd-monster:aboleth")!} />);
    expect(html).toContain("Armor class");
    expect(html).toContain("Eldritch Restoration");
    expect(html).toContain("+9 to hit · reach 15 ft. · 2d6+5 bludgeoning");
    expect(html).toContain("DC 16 Intelligence save");
    expect(html).toContain("Lash, Psychic Drain");
    expect(html).not.toContain("Use this effect roll");
  });
});

describe("entries written for one campaign", () => {
  const written = (type: CompendiumCatalogEntry["type"], data: Record<string, unknown>) =>
    card({ ...byId("fireball"), id: "custom", type, name: "Custom", summary: "Short", data: { ...data, builderSchemaVersion: "1.0.0" } });

  it("keeps the rules text of a monster's traits, actions and reactions", () => {
    const html = written("monster", {
      abilities: { strength: 14 }, armorClass: 13, hitPoints: 20,
      traits: [{ name: "Ash Sense", description: "It smells smoke through walls." }],
      actions: [{ name: "Cinder Claw", description: "The target also catches fire.", attackBonus: 5, damageFormula: "1d8+3" }],
      reactions: [{ name: "Flare", description: "It blinds one attacker." }],
      legendaryActions: [{ name: "Smoulder", description: "It moves half its speed." }],
    });
    for (const text of ["It smells smoke through walls.", "The target also catches fire.", "It blinds one attacker.", "It moves half its speed."]) expect(html).toContain(text);
  });

  it("shows a spell's full text, components and higher levels", () => {
    const html = written("spell", { level: 1, castingTime: "1 minute", description: "Ash gathers into a door.", higherLevels: "The door is larger.",
      components: { verbal: true, somatic: false, material: "a burnt key" }, saveAbility: "dexterity", manualAdjudication: "Where it opens." });
    for (const text of ["1 minute", "Ash gathers into a door.", "The door is larger.", "V, M (a burnt key)", "Dexterity", "Where it opens."]) expect(html).toContain(text);
  });

  it("shows what a feature-based entry grants, and at which level", () => {
    const html = written("item", { description: "A lantern that remembers.", features: [{ level: 3, name: "Recall", description: "It replays one voice." }] });
    for (const text of ["A lantern that remembers.", "Level 3: Recall", "It replays one voice."]) expect(html).toContain(text);
  });
});
