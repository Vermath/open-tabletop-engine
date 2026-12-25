import { type Actor, createTimestamped } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { type EncounterDesignBrief, encounterDesignProviderPrompt, gentlerMonsters, localEncounterDesign, parseStructuredEncounterDesign } from "./encounter-design.js";

// Dexterity stands in for armor: 16 without any items.
const hero = (name: string, hp: number, level = 1) => createTimestamped("act", {
  campaignId: "camp", systemId: "dnd-5e-srd", type: "character", name, permissions: {}, data: { level, attributes: { dexterity: 22 }, hp: { current: hp, max: hp } },
}) as Actor;
const four = [hero("Fighter", 12), hero("Cleric", 10), hero("Rogue", 10), hero("Wizard", 9)];
const brief = (over: Partial<EncounterDesignBrief> = {}): EncounterDesignBrief =>
  ({ prompt: "Trouble on the bridge", difficulty: "standard", systemId: "dnd-5e-srd", party: four, ...over });
const line = (input: EncounterDesignBrief, id: string) => encounterDesignProviderPrompt(input).split("\n").find((row) => row.startsWith(`${id}|`));
const offers = (input: EncounterDesignBrief, id: string) => line(input, id) !== undefined;
const most = (input: EncounterDesignBrief, id: string) => Number(line(input, id)?.split("|")[4]);
const answer = (monsters: Record<string, number>) => JSON.stringify({ name: "Ambush", monsters: Object.entries(monsters).map(([id, count]) => ({ id, count })) });
const drafted = (monsters: Record<string, number>, input = brief()) =>
  Object.fromEntries(parseStructuredEncounterDesign(answer(monsters), input).monsters.map((row) => [row.id, row.count]));

describe("monsters for a drafted fight", () => {
  it("leaves out what is too much for the party even alone", () => {
    // Longbow for 13 on average, a bite for 14, and far more hit points than four beginners can chew through.
    for (const id of ["hobgoblin-warrior", "giant-spider", "ogre"]) expect(offers(brief(), id)).toBe(false);
    for (const id of ["goblin-warrior", "giant-crab", "wolf"]) expect(offers(brief(), id)).toBe(true);
    expect(offers(brief({ party: four.map((actor) => hero(actor.name, 28, 3)) }), "hobgoblin-warrior")).toBe(true);
    expect(offers(brief({ difficulty: "deadly" }), "ogre")).toBe(true);
  });

  it("offers as many as this party can take, not as many as the budget buys", () => {
    const alone = brief({ party: [hero("Fighter", 12)] });
    // 75 points buy three crabs. Even one costs a lone beginner too much for a standard fight.
    expect(offers(alone, "giant-crab")).toBe(false);
    expect(offers(brief({ ...alone, difficulty: "hard", party: [hero("Fighter", 14)] }), "giant-crab")).toBe(true);
    const picked = localEncounterDesign(alone).monsters;
    expect(picked).toHaveLength(1);
    expect(gentlerMonsters(alone, picked)).toBeUndefined();
    expect(most(brief(), "giant-crab")).toBeGreaterThan(2);
    expect(most(brief({ difficulty: "easy" }), "giant-crab")).toBeLessThan(most(brief({ difficulty: "hard" }), "giant-crab"));
  });

  it("takes monsters away until the party can win", () => {
    const crabs = most(brief(), "giant-crab");
    expect(drafted({ "giant-crab": crabs })).toEqual({ "giant-crab": crabs });
    expect(drafted({ "giant-crab": 12 })).toEqual({ "giant-crab": crabs });
    // Fewer of each before fewer kinds.
    const mixed = drafted({ "giant-crab": 6, "giant-rat": 6 });
    expect(Object.keys(mixed)).toEqual(["giant-crab", "giant-rat"]);
    expect(mixed["giant-crab"]! + mixed["giant-rat"]!).toBeLessThan(8);
    expect(drafted({ "giant-crab": 12 }, brief({ difficulty: "deadly" }))).toEqual({ "giant-crab": 12 });
    expect(drafted({ "giant-crab": 12 }, brief({ party: [] }))).toEqual({ "giant-crab": 12 });
  });

  it("leaves the GM's own numbers alone", () => {
    expect(drafted({ "giant-crab": 9 }, brief({ prompt: "Nine angry crabs climb the pier" }))).toEqual({ "giant-crab": 9 });
    expect(drafted({ "giant-crab": 12 }, brief({ prompt: "A party of 4 meets crabs at level 1" }))).toEqual({ "giant-crab": most(brief(), "giant-crab") });
    expect(localEncounterDesign(brief({ prompt: "7 giant crabs" })).monsters).toEqual([{ id: "giant-crab", count: 7 }]);
  });

  it("understands how people ask for monsters", () => {
    const frail = [...four.slice(1), hero("Sorcerer", 8)];
    expect(offers(brief({ party: frail }), "dire-wolf")).toBe(false);
    expect(offers(brief({ party: frail, prompt: "Dire wolves ambush the party" }), "dire-wolf")).toBe(true);
    // Every hobgoblin is too much, so asking for them brings the plainest.
    const hobgoblins = brief({ prompt: "Hobgoblins hold the bridge" });
    expect(offers(hobgoblins, "hobgoblin-warrior")).toBe(true);
    expect(offers(hobgoblins, "hobgoblin-captain")).toBe(false);
    // There are gentler spiders than the giant one.
    expect(offers(brief({ prompt: "Spiders in the cellar" }), "giant-spider")).toBe(false);
  });

  it("doesn't take one it never offered, and keeps the rest of the answer", () => {
    expect(drafted({ "hobgoblin-warrior": 2, "goblin-warrior": 2 })).toEqual({ "goblin-warrior": 2 });
    const fallback = Object.keys(drafted({ "hobgoblin-warrior": 2 }));
    expect(fallback.length).toBeGreaterThan(0);
    expect(fallback).not.toContain("hobgoblin-warrior");
    expect(drafted({ "hobgoblin-warrior": 1 }, brief({ prompt: "A hobgoblin warrior blocks the road" }))).toEqual({ "hobgoblin-warrior": 1 });
    const both = brief({ prompt: "A hobgoblin warrior leads a goblin warrior" });
    expect(drafted({ "hobgoblin-warrior": 2, "goblin-warrior": 3, "giant-rat": 4 }, both)).toEqual({ "hobgoblin-warrior": 1, "goblin-warrior": 1 });
  });

  it("holds without an AI provider too", () => {
    const picked = localEncounterDesign(brief({ prompt: "Soldiers wait in ambush" })).monsters;
    expect(picked.length).toBeGreaterThan(0);
    expect(gentlerMonsters(brief(), picked)).toBeUndefined();
  });

  it("suggests a gentler fight only when one is needed", () => {
    const crabs = most(brief(), "giant-crab");
    expect(gentlerMonsters(brief(), [{ id: "giant-crab", count: crabs }])).toBeUndefined();
    expect(gentlerMonsters(brief(), [{ id: "giant-crab", count: 10 }])).toEqual([{ id: "giant-crab", count: crabs }]);
    const instead = gentlerMonsters(brief(), [{ id: "ogre", count: 1 }])!;
    expect(instead.map((row) => row.id)).not.toContain("ogre");
    expect(gentlerMonsters(brief(), instead)).toBeUndefined();
    // The agent's own story names the monster, and it still gets something it can draft.
    const story = brief({ prompt: "Ambush. A hobgoblin warrior attacks." });
    const swapped = gentlerMonsters(story, [{ id: "hobgoblin-warrior", count: 1 }])!;
    expect(swapped.length).toBeGreaterThan(0);
    expect(gentlerMonsters(story, swapped)).toBeUndefined();
    expect(gentlerMonsters(brief({ difficulty: "deadly" }), [{ id: "ogre", count: 3 }])).toBeUndefined();
  });
});
