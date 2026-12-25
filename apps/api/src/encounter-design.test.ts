import { type Actor, createTimestamped, type Item } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { createTemplateItems } from "./character-portability.js";
import { type EncounterDesignBrief, encounterDesignProviderPrompt, localEncounterDesign, parseStructuredEncounterDesign, rehearseEncounter } from "./encounter-design.js";
import { characterTemplatesForSystem } from "./system-catalog.js";

/** Ready-made level 1 characters with their real weapons, spells and armor. */
const templates = characterTemplatesForSystem("dnd-5e-srd");
function sheet(id: string, data: Record<string, unknown> = {}): { actor: Actor; items: Item[] } {
  const template = templates.find((row) => row.id === id)!;
  const actor = createTimestamped("act", { campaignId: "camp", systemId: "dnd-5e-srd", type: "character", name: id, permissions: {}, data: { ...template.data, ...data } }) satisfies Actor as Actor;
  return { actor, items: createTemplateItems("camp", actor, template) };
}
const heroes = (...ids: string[]) => { const sheets = ids.map((id) => sheet(id)); return { party: sheets.map((row) => row.actor), items: sheets.flatMap((row) => row.items) }; };
const four = heroes("fighter", "paladin", "rogue", "wizard");
const brief = (over: Partial<EncounterDesignBrief> = {}): EncounterDesignBrief =>
  ({ prompt: "Trouble on the bridge", difficulty: "standard", systemId: "dnd-5e-srd", ...four, ...over });
const line = (input: EncounterDesignBrief, id: string) => encounterDesignProviderPrompt(input).split("\n").find((row) => row.startsWith(`${id}|`));
const offers = (input: EncounterDesignBrief, id: string) => line(input, id) !== undefined;
const most = (input: EncounterDesignBrief, id: string) => Number(line(input, id)?.split("|")[4]);
const answer = (monsters: Record<string, number>) => JSON.stringify({ name: "Ambush", monsters: Object.entries(monsters).map(([id, count]) => ({ id, count })) });
const drafted = (monsters: Record<string, number>, input = brief()) =>
  Object.fromEntries(parseStructuredEncounterDesign(answer(monsters), input).monsters.map((row) => [row.id, row.count]));

const verdict = (monsters: Record<string, number>, input = brief()) =>
  rehearseEncounter(input, Object.entries(monsters).map(([id, count]) => ({ id, count })));
const size = (monsters: Record<string, number>) => Object.values(monsters).reduce((total, count) => total + count, 0);

describe("monsters a draft is offered", () => {
  it("leaves out what is too much for the party even alone", () => {
    // A longbow for 13 on average, a bite for 14, and far more hit points than four beginners can chew through.
    for (const id of ["hobgoblin-warrior", "giant-spider", "ogre"]) expect(offers(brief(), id)).toBe(false);
    for (const id of ["goblin-warrior", "giant-crab", "wolf"]) expect(offers(brief(), id)).toBe(true);
    expect(offers(brief({ difficulty: "deadly" }), "ogre")).toBe(true);
    // 75 points buy three crabs, and even one costs a lone beginner too much.
    expect(offers(brief(heroes("fighter")), "giant-crab")).toBe(false);
  });

  it("names a number that goes with the party and the difficulty", () => {
    expect(most(brief(), "giant-crab")).toBeGreaterThan(1);
    expect(most(brief({ difficulty: "easy" }), "giant-crab")).toBeLessThan(most(brief({ difficulty: "hard" }), "giant-crab"));
  });

  it("understands how people ask for monsters", () => {
    expect(offers(brief({ prompt: "Dire wolves ambush the party" }), "dire-wolf")).toBe(true);
    // Every hobgoblin is too much, so asking for them brings the plainest.
    const hobgoblins = brief({ prompt: "Hobgoblins hold the bridge" });
    expect(offers(hobgoblins, "hobgoblin-warrior")).toBe(true);
    expect(offers(hobgoblins, "hobgoblin-captain")).toBe(false);
    // There are gentler spiders than the giant one.
    expect(offers(brief({ prompt: "Spiders in the cellar" }), "giant-spider")).toBe(false);
  });
});

describe("a draft played against the party", () => {
  it("loses monsters until the party does well, and says what it was", () => {
    const design = parseStructuredEncounterDesign(answer({ "goblin-warrior": 9 }), brief());
    const [goblins] = design.monsters;
    expect(goblins).toMatchObject({ id: "goblin-warrior" });
    expect(goblins!.count).toBeLessThan(5);
    expect(design.monstersBefore).toEqual([{ id: "goblin-warrior", count: 9 }]);
    expect(design.rehearsal).toMatchObject({ verdict: "fair", simulation: { winRate: expect.any(Number) } });
    expect(design.rehearsal!.simulation.winRate).toBeGreaterThanOrEqual(0.95);
    // Fewer of each before fewer kinds.
    const mixed = drafted({ "goblin-warrior": 5, "giant-rat": 5 });
    expect(Object.keys(mixed)).toEqual(["goblin-warrior", "giant-rat"]);
    expect(size(mixed)).toBeLessThan(10);
  });

  it("gains some when they would be a pushover, but a lone creature stays alone", () => {
    const rats = drafted({ "giant-rat": 2 });
    expect(rats["giant-rat"]).toBeGreaterThan(2);
    expect(verdict(rats)!.verdict).not.toBe("too_hard");
    expect(drafted({ "giant-rat": 1 })).toEqual({ "giant-rat": 1 });
  });

  it("is kept as it is when it was fair already, deadly on purpose, or has no party", () => {
    const fair = drafted({ "goblin-warrior": 9 });
    const again = parseStructuredEncounterDesign(answer(fair), brief());
    expect(again.monsters).toEqual([{ id: "goblin-warrior", count: fair["goblin-warrior"] }]);
    expect(again.monstersBefore).toBeUndefined();
    const deadly = parseStructuredEncounterDesign(answer({ "goblin-warrior": 9 }), brief({ difficulty: "deadly" }));
    expect(deadly.monsters).toEqual([{ id: "goblin-warrior", count: 9 }]);
    expect(deadly.rehearsal!.simulation.winRate).toBeLessThan(0.5);
    const nobody = parseStructuredEncounterDesign(answer({ "goblin-warrior": 9 }), brief({ party: [], items: [] }));
    expect(nobody.monsters).toEqual([{ id: "goblin-warrior", count: 9 }]);
    expect(nobody.rehearsal).toBeUndefined();
  });

  it("leaves the GM's own monsters and numbers alone", () => {
    expect(drafted({ "giant-crab": 9 }, brief({ prompt: "Nine angry crabs climb the pier" }))).toEqual({ "giant-crab": 9 });
    expect(drafted({ "giant-rat": 2 }, brief({ prompt: "Two giant rats in the larder" }))).toEqual({ "giant-rat": 2 });
    expect(drafted({ "giant-crab": 12 }, brief({ prompt: "A party of 4 meets crabs at level 1" }))["giant-crab"]).toBeLessThan(5);
    expect(localEncounterDesign(brief({ prompt: "7 giant crabs" })).monsters).toEqual([{ id: "giant-crab", count: 7 }]);
    expect(drafted({ "hobgoblin-warrior": 1 }, brief({ prompt: "A hobgoblin warrior blocks the road" }))).toEqual({ "hobgoblin-warrior": 1 });
    const separate = drafted({ "giant-crab": 8, "giant-rat": 3 }, brief({ prompt: "Two giant crabs and three giant rats" }));
    expect(separate).toEqual({ "giant-crab": 2, "giant-rat": 3 });
    const both = drafted({ "hobgoblin-warrior": 3, "goblin-warrior": 3, "giant-rat": 4 }, brief({ prompt: "A hobgoblin warrior leads a goblin warrior" }));
    expect(both).toMatchObject({ "hobgoblin-warrior": 1, "goblin-warrior": 1 });
  });

  it("doesn't take a monster it never offered", () => {
    expect(Object.keys(drafted({ "hobgoblin-warrior": 2, "goblin-warrior": 2 }))).toEqual(["goblin-warrior"]);
    const instead = drafted({ "hobgoblin-warrior": 2 });
    expect(size(instead)).toBeGreaterThan(0);
    expect(instead).not.toHaveProperty("hobgoblin-warrior");
  });

  it("offers an agent something it can use when a line-up goes badly", () => {
    expect(verdict({ "goblin-warrior": 9 })).toMatchObject({ verdict: "too_hard", fairMonsters: [{ id: "goblin-warrior" }] });
    // The agent's own story names the monster, and it still gets something else.
    const story = brief({ prompt: "Ambush. An ogre attacks.", difficulty: "easy" });
    const instead = verdict({ ogre: 1 }, story)!.fairMonsters!;
    expect(instead.map((row) => row.id)).not.toContain("ogre");
    expect(rehearseEncounter(story, instead)!.verdict).not.toBe("too_hard");
    expect(verdict({ ogre: 3 }, brief({ difficulty: "deadly" }))).toMatchObject({ verdict: "fair" });
    // Numbers in the agent's story don't make the replacement unfair again.
    expect(verdict({ "hobgoblin-warrior": 4 }, brief({ prompt: "A hobgoblin warrior commands nine giant crabs" }))!.fairMonsters).toBeDefined();
  });

  it("copes with characters from another rules system", () => {
    const visitor = createTimestamped("act", { campaignId: "camp", systemId: "somebody-elses-rules", type: "character", name: "Visitor", permissions: {}, data: { hp: 7 } }) satisfies Actor as Actor;
    const mixed = parseStructuredEncounterDesign(answer({ "goblin-warrior": 9 }), brief({ party: [...four.party, visitor] }));
    expect(mixed.rehearsal!.simulation.characters.map((row) => row.name)).not.toContain("Visitor");
    const alone = parseStructuredEncounterDesign(answer({ "goblin-warrior": 9 }), brief({ party: [visitor] }));
    expect(alone.monsters).toEqual([{ id: "goblin-warrior", count: 9 }]);
    expect(alone.rehearsal).toBeUndefined();
  });
});
