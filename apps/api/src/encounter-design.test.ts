import { type Actor, createTimestamped } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { type EncounterDesignBrief, encounterDesignProviderPrompt, localEncounterDesign, parseStructuredEncounterDesign } from "./encounter-design.js";

const hero = (name: string, hp: number, level = 1) => createTimestamped("act", {
  campaignId: "camp", systemId: "dnd-5e-srd", type: "character", name, permissions: {}, data: { level, hp: { current: hp, max: hp } },
}) as Actor;
const brief = (over: Partial<EncounterDesignBrief> = {}): EncounterDesignBrief =>
  ({ prompt: "Trouble on the bridge", difficulty: "standard", systemId: "dnd-5e-srd", party: [hero("Fighter", 12), hero("Cleric", 12)], ...over });
const offers = (input: EncounterDesignBrief, id: string) => encounterDesignProviderPrompt(input).includes(`\n${id}|`);

describe("monsters for a drafted fight", () => {
  it("leaves out what would drop a level 1 character with one ordinary hit", () => {
    // Longbow for 13 on average, and a bite for 14.
    expect(offers(brief(), "hobgoblin-warrior")).toBe(false);
    expect(offers(brief(), "giant-spider")).toBe(false);
    expect(offers(brief(), "goblin-warrior")).toBe(true);
    expect(offers(brief(), "giant-crab")).toBe(true);
  });

  it("goes by the weakest character", () => {
    expect(offers(brief(), "tiger")).toBe(true);
    expect(offers(brief({ party: [hero("Fighter", 12), hero("Wizard", 7)] }), "tiger")).toBe(false);
  });

  it("offers everything to tougher parties, for harder fights, and when the GM names it", () => {
    expect(offers(brief({ party: [hero("Fighter", 28, 3)] }), "hobgoblin-warrior")).toBe(true);
    expect(offers(brief({ difficulty: "hard" }), "hobgoblin-warrior")).toBe(true);
    expect(offers(brief({ difficulty: "deadly" }), "giant-spider")).toBe(true);
    expect(offers(brief({ prompt: "Giant spiders drop from the ceiling" }), "giant-spider")).toBe(true);
    expect(offers(brief({ prompt: "Giant spiders drop from the ceiling" }), "hobgoblin-warrior")).toBe(false);
  });

  it("understands how people ask for monsters", () => {
    const frail = [hero("Wizard", 8), hero("Rogue", 9), hero("Bard", 9)];
    expect(offers(brief({ party: frail }), "dire-wolf")).toBe(false);
    expect(offers(brief({ party: frail, prompt: "Dire wolves ambush the party" }), "dire-wolf")).toBe(true);
    expect(localEncounterDesign(brief({ party: frail, prompt: "Dire wolves ambush the party" })).monsters[0]!.id).toBe("dire-wolf");
    // Every hobgoblin hits this hard, so asking for them brings the plainest.
    const hobgoblins = brief({ prompt: "Hobgoblins hold the bridge" });
    expect(offers(hobgoblins, "hobgoblin-warrior")).toBe(true);
    expect(offers(hobgoblins, "hobgoblin-captain")).toBe(false);
    // There are gentler spiders than the giant one.
    expect(offers(brief({ prompt: "Spiders in the cellar" }), "giant-spider")).toBe(false);
  });

  it("doesn't take one it never offered, and keeps the rest of the answer", () => {
    const answer = (...ids: string[]) => JSON.stringify({ name: "Ambush", monsters: ids.map((id) => ({ id, count: 2 })) });
    expect(parseStructuredEncounterDesign(answer("hobgoblin-warrior", "goblin-warrior"), brief()).monsters).toEqual([{ id: "goblin-warrior", count: 2 }]);
    const fallback = parseStructuredEncounterDesign(answer("hobgoblin-warrior"), brief()).monsters;
    expect(fallback.length).toBeGreaterThan(0);
    expect(fallback.map((row) => row.id)).not.toContain("hobgoblin-warrior");
    expect(parseStructuredEncounterDesign(answer("hobgoblin-warrior"), brief({ prompt: "A hobgoblin warrior blocks the road" })).monsters).toEqual([{ id: "hobgoblin-warrior", count: 2 }]);
  });

  it("holds without an AI provider too", () => {
    const picked = localEncounterDesign(brief({ prompt: "Soldiers wait in ambush" })).monsters;
    expect(picked.length).toBeGreaterThan(0);
    expect(picked.map((row) => row.id)).not.toContain("hobgoblin-warrior");
  });
});
