import { type Actor, createTimestamped, type Item } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { createTemplateItems } from "./character-portability.js";
import { fightSimulator } from "./fight-simulation.js";
import { characterTemplatesForSystem, systemSheet } from "./system-catalog.js";

const templates = characterTemplatesForSystem("dnd-5e-srd");
function hero(id: string, data: Record<string, unknown> = {}, spells?: string[]): { actor: Actor; items: Item[] } {
  const template = templates.find((row) => row.id === id)!;
  const actor = createTimestamped("act", { campaignId: "camp", systemId: "dnd-5e-srd", type: "character", name: id, permissions: {}, data: { ...template.data, ...data } }) satisfies Actor as Actor;
  return { actor, items: createTemplateItems("camp", actor, spells ? { systemId: template.systemId, items: spells.map((entryId) => ({ entryId })) } : template) };
}
const play = (heroes: Array<ReturnType<typeof hero>>, monsters: Record<string, number>, fights?: number) =>
  fightSimulator(heroes.map((row) => row.actor), heroes.flatMap((row) => row.items))(Object.entries(monsters).map(([id, count]) => ({ id, count })), fights)!;

/** Two heroes made alike still have their own ids. */
const outcome = ({ characters: _, ...rest }: ReturnType<typeof play>) => rest;

describe("simulated fights", () => {
  const four = ["fighter", "paladin", "rogue", "wizard"].map((id) => hero(id));

  it("gives the same answer twice and leaves the party alone", () => {
    const before = structuredClone(four);
    expect(play(four, { "goblin-warrior": 3 })).toEqual(play(four, { "goblin-warrior": 3 }));
    expect(four).toEqual(before);
  });

  it("goes worse the more monsters there are, and better the more heroes", () => {
    const wins = [1, 3, 5, 8].map((count) => play(four, { "goblin-warrior": count }).winRate);
    expect(wins[0]).toBeGreaterThan(0.98);
    expect(wins).toEqual([...wins].sort((left, right) => right - left));
    expect(wins[3]).toBeLessThan(0.2);
    expect(play([four[0]!], { "goblin-warrior": 3 }).winRate).toBeLessThan(play(four, { "goblin-warrior": 3 }).winRate);
  });

  it("knows a lone beginner may well lose to one giant crab", () => {
    const { winRate, averageDown, characters } = play([hero("fighter")], { "giant-crab": 1 });
    expect(winRate).toBeGreaterThan(0.6);
    expect(winRate).toBeLessThan(0.9);
    expect(averageDown).toBeCloseTo(1 - winRate);
    expect(characters).toEqual([expect.objectContaining({ name: "fighter", fellRate: averageDown })]);
  });

  it("uses armor, spell slots, area spells, extra attacks and healing", () => {
    const foes = { "goblin-warrior": 4 };
    const better = (one: ReturnType<typeof hero>, other: ReturnType<typeof hero>, against: Record<string, number> = foes) =>
      expect(play([one, four[1]!], against).healthLeft).toBeGreaterThan(play([other, four[1]!], against).healthLeft + 0.03);
    const tough = { hp: { current: 40, max: 40 } };
    const slots = { spellSlots: { level3: { current: 2, max: 2 } } };
    better(hero("wizard", { ...tough, ...slots }, ["fire-bolt", "fireball"]), hero("wizard", { ...tough, spellSlots: {} }, ["fire-bolt", "fireball"]));
    better(hero("fighter", { ...tough, level: 5 }), hero("fighter", tough), { ogre: 1 });
    better(hero("fighter", { ...tough, attributes: { strength: 16, dexterity: 20 } }), hero("fighter", { ...tough, attributes: { strength: 16, dexterity: 8 } }));
    better(hero("cleric", { ...tough, spellSlots: { level1: { current: 4, max: 4 } } }), hero("cleric", { ...tough, spellSlots: {} }), { ogre: 1 });
  });

  it("aims a spell without an area at one creature, however far it reaches", () => {
    const caster = (spell: string) => play([hero("wizard", { hp: { current: 80, max: 80 }, spellSlots: { level6: { current: 4, max: 4 } } }, ["fire-bolt", spell])], { "goblin-warrior": 6 }).averageRounds;
    // Disintegrate hits far harder, yet Freezing Sphere clears a crowd sooner.
    expect(caster("freezing-sphere")).toBeLessThan(caster("disintegrate") - 1);
    expect(caster("sunbeam")).toBeLessThan(caster("disintegrate") - 1);
  });

  it("casts from a multiclass Warlock's Pact Magic too", () => {
    const wizard = (data: Record<string, unknown>) => outcome(play([hero("wizard", { hp: { current: 40, max: 40 }, spellSlots: {}, ...data }, ["fire-bolt", "shatter"])], { "goblin-warrior": 4 }));
    expect(wizard({ pactSlots: { level2: { current: 2, max: 2 } } })).toEqual(wizard({ spellSlots: { level2: { current: 2, max: 2 } } }));
    expect(wizard({ pactSlots: { level2: { current: 2, max: 2 } } }).winRate).toBeGreaterThan(wizard({}).winRate + 0.1);
  });

  it("gets more out of a spell cast from a bigger slot", () => {
    const caster = (spell: string, slot: string) => play([hero("wizard", { hp: { current: 200, max: 200 }, spellSlots: { [slot]: { current: 3, max: 3 } } }, ["fire-bolt", spell])], { ogre: 1 }).averageRounds;
    expect(caster("magic-missile", "level5")).toBeLessThan(caster("magic-missile", "level1") - 0.5);
    expect(caster("scorching-ray", "level5")).toBeLessThan(caster("scorching-ray", "level2") - 0.3);
  });

  it("keeps Sneak Attack to the weapons that allow it", () => {
    const rogue = (items: string[]) => play([hero("rogue", { level: 9, hp: { current: 300, max: 300 } }, items)], { ogre: 1 }).averageRounds;
    expect(rogue(["dagger"])).toBeLessThan(5);
    expect(rogue(["dagger", "fire-bolt"])).toBeCloseTo(rogue(["dagger"]), 0);
    expect(rogue(["fire-bolt"])).toBeGreaterThan(6);
  });

  it("weighs each type of damage in one bite against its own defense", () => {
    const bitten = (data: Record<string, unknown>) => play([hero("fighter", { hp: { current: 500, max: 500 }, ...data })], { "giant-scorpion": 1 }).healthLeft;
    const [plain, proof] = [bitten({}), bitten({ damageImmunities: ["poison"] })];
    expect(1 - proof).toBeLessThan((1 - plain) * 0.75);
    expect(1 - proof).toBeGreaterThan((1 - plain) * 0.25);
  });

  it("forgets what the last fight left behind", () => {
    const outcomeOf = (data: Record<string, unknown>) => {
      const made = hero("fighter");
      return outcome(play([{ ...made, actor: { ...made.actor, data: { ...made.actor.data, ...data } } }], { "giant-crab": 1 }));
    };
    const shield = { reactions: { old: { actorId: "", rollId: "spell-x-effect", shield: true } } };
    const made = hero("fighter");
    shield.reactions.old.actorId = made.actor.id;
    const shielded = { ...made, actor: { ...made.actor, data: { ...made.actor.data, rulesEngine: shield } } };
    expect(systemSheet(shielded.actor, shielded.items).data.armorClass).toBe(Number(systemSheet(made.actor, made.items).data.armorClass) + 5);
    expect(outcome(play([shielded], { "giant-crab": 1 }))).toEqual(outcome(play([made], { "giant-crab": 1 })));
    expect(outcomeOf({ conditions: [{ id: "poisoned", name: "Poisoned" }] })).toEqual(outcomeOf({}));
  });

  it("casts a feat's own spell without a slot, as often as it lasts", () => {
    const caster = (spell: string, uses?: number) => {
      const made = hero("wizard", { hp: { current: 60, max: 60 }, spellSlots: {}, ...(uses ? { resources: { magicInitiate: { current: uses, max: uses } } } : {}) }, ["fire-bolt", spell]);
      return { ...made, items: made.items.map((item) => ({ ...item, data: { ...item.data, freeCastResource: "magicInitiate" } })) };
    };
    const rounds = (uses?: number) => play([caster("burning-hands", uses)], { "goblin-warrior": 3 }).averageRounds;
    expect(rounds(3)).toBeLessThan(rounds(1));
    expect(rounds(1)).toBeLessThan(rounds());
    const saved = (uses?: number) => play([caster("cure-wounds", uses), four[0]!], { ogre: 1 }).winRate;
    expect(saved(1)).toBeGreaterThan(saved());
  });

  it("helps as many friends as a healing spell can", () => {
    const party = (...spells: string[]) => play([hero("cleric", { hp: { current: 150, max: 150 }, spellSlots: { level5: { current: 3, max: 3 } } }, spells), ...four], { "ogre": 3 });
    expect(party("mass-healing-word").averageDown).toBeLessThan(party("healing-word").averageDown - 0.1);
    expect(party("mass-cure-wounds").winRate).toBeGreaterThan(party("cure-wounds").winRate);
    const last = (...spells: string[]) => play([hero("cleric", { hp: { current: 150, max: 150 }, spellSlots: { level9: { current: 1, max: 1 } } }, spells), ...four], { "ogre": 3 }).healthLeft;
    expect(last("mass-heal")).toBeGreaterThan(last("power-word-heal"));
    expect(last("power-word-heal")).toBeGreaterThan(last());
  });

  it("arcs Chain Lightning to several enemies", () => {
    const caster = (spell: string) => play([hero("wizard", { hp: { current: 150, max: 150 }, spellSlots: { level6: { current: 1, max: 1 } } }, ["fire-bolt", spell])], { "goblin-warrior": 4 }).averageRounds;
    expect(caster("chain-lightning")).toBeLessThan(caster("disintegrate") - 2);
  });

  it("deals both halves of a Meteor Swarm at once", () => {
    const { averageRounds } = play([hero("wizard", { hp: { current: 200, max: 200 }, spellSlots: { level9: { current: 1, max: 1 } } }, ["fire-bolt", "meteor-swarm"])], { "stone-giant": 1 });
    // Stone giants have 126 hit points. One roll of 70 would leave over a dozen rounds of Fire Bolt.
    expect(averageRounds).toBeLessThan(6);
  });

  it("counts a monster's uses a day instead of rolling for them", () => {
    const { healthLeft, averageRounds } = play([hero("fighter", { hp: { current: 5000, max: 5000 } })], { "sphinx-of-valor": 1 });
    // Three Roars of 36 each, and two claws of 20 a round. Roars that came back on a d6 would add about 20 a round.
    expect((1 - healthLeft) * 5000).toBeLessThan(3 * 36 + averageRounds * 45);
  });

  it("gets nobody back up with temporary hit points", () => {
    const party = (...spells: string[]) => outcome(play([hero("wizard", { spellSlots: { level1: { current: 4, max: 4 } } }, ["fire-bolt", ...spells]), four[0]!], { ogre: 1 }));
    expect(party("false-life")).toEqual(party());
    expect(party("healing-word")).not.toEqual(party());
  });

  it("minds what a monster shrugs off", () => {
    const caster = (spell: string) => hero("wizard", { hp: { current: 60, max: 60 } }, [spell]);
    // Skeletons don't mind poison. Fire hurts them as it should.
    expect(play([caster("poison-spray")], { skeleton: 1 }).averageRounds).toBeGreaterThan(play([caster("fire-bolt")], { skeleton: 1 }).averageRounds * 2);
  });

  it("keeps to the attacks a monster's Multiattack allows", () => {
    const health = 2000;
    const { healthLeft, averageRounds } = play([hero("fighter", { hp: { current: health, max: health } })], { "giant-scorpion": 1 });
    const perRound = (1 - healthLeft) * health / averageRounds;
    // Two claws and a sting do 32 when everything lands. Three stings would do 56.
    expect(perRound).toBeGreaterThan(10);
    expect(perRound).toBeLessThan(32);
  });

  it("lends a typical weapon to a sheet that has none yet", () => {
    const blank = { ...hero("fighter"), items: [] };
    const { winRate, withoutAttacks } = play([blank], { "goblin-warrior": 1 });
    expect(withoutAttacks).toBe(1);
    expect(winRate).toBeGreaterThan(0.4);
    expect(play(four, { "goblin-warrior": 1 }).withoutAttacks).toBe(0);
  });

  it("has nothing to say without heroes or monsters it knows", () => {
    expect(play([], { ogre: 1 })).toBeUndefined();
    expect(play(four, { nobody: 1 })).toBeUndefined();
  });
});
