import type { Actor, CalculationFieldExplanation, CompendiumCatalogEntry, CompendiumProvenance } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";

import { dnd5eCustomMonsterActorData, dnd5eMonsterContentDataFromStatBlock } from "./dnd-monster-variants.js";
import {
  dnd5eSrdCalculationExplanation,
  dnd5eSrdInitiativeRoll,
  dnd5eSrdMonsterActorData,
  dnd5eSrdMonsterCatalog,
  dnd5eSrdSavingThrow,
  dnd5eSrdSkillCheck
} from "./index.js";

const timestamp = "2026-07-15T00:00:00.000Z";
const provenance: CompendiumProvenance = {
  sourceKind: "user",
  sourceName: "T22 test bestiary",
  sourceVersion: "1",
  contentVersion: "1.0.0",
  systemId: "dnd-5e-srd",
  systemVersion: "5.2.1",
  rulesVersion: "Custom 1",
  license: { name: "Private home game", usage: "private_home_game" }
};

function monster(data: Record<string, unknown>, name = "Exact Monster"): Actor {
  return {
    id: `act_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
    campaignId: "camp_monster_core_rolls",
    systemId: "dnd-5e-srd",
    ownerUserId: "usr_gm",
    type: "monster",
    name,
    data,
    permissions: {},
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

function customEntry(data: Record<string, unknown>): CompendiumCatalogEntry {
  return {
    id: "custom-exact-monster",
    type: "monster",
    name: "Custom Exact Monster",
    summary: "A monster used to prove exact core roll preservation.",
    provenance,
    data: {
      customContentKind: "monster",
      size: "medium",
      creatureType: "Aberration",
      armorClass: 12,
      hitPoints: 20,
      hitDice: "4d8+2",
      challengeRating: "2",
      xp: 450,
      proficiencyBonus: 2,
      speed: { walk: 30 },
      abilities: { strength: 10, dexterity: 14, constitution: 12, intelligence: 8, wisdom: 10, charisma: 10 },
      savingThrows: {},
      skills: {},
      ...data
    }
  };
}

function field(actor: Actor, id: string): CalculationFieldExplanation {
  return dnd5eSrdCalculationExplanation(actor).fields.find((entry) => entry.id === id)!;
}

describe("D&D exact monster core rolls", () => {
  it("uses bundled Aboleth initiative, save, and expertise-like skill bonuses verbatim", () => {
    const data = dnd5eSrdMonsterActorData("aboleth")!;
    const actor = monster(data, "Aboleth");

    expect(dnd5eSrdInitiativeRoll(actor)).toMatchObject({ formula: "1d20+7", metadata: { statBlockBonus: 7, bonusSource: "monsterStatBlock" } });
    expect(dnd5eSrdSavingThrow(actor, "dexterity")).toMatchObject({ formula: "1d20+3", metadata: { statBlockBonus: 3 } });
    expect(dnd5eSrdSkillCheck(actor, "history")).toMatchObject({ formula: "1d20+12", metadata: { statBlockBonus: 12 } });
    expect(dnd5eSrdSkillCheck(actor, "perception").formula).toBe("1d20+10");

    expect(field(actor, "initiative").terms).toContainEqual(expect.objectContaining({ label: "Monster stat-block initiative bonus", signedValue: 7, source: expect.objectContaining({ name: "Aboleth stat block", version: "SRD 5.2.1" }) }));
    expect(field(actor, "saving-throw.dexterity").terms).toContainEqual(expect.objectContaining({ label: "Dexterity stat-block save bonus", signedValue: 3 }));
    expect(field(actor, "skill.history").terms).toContainEqual(expect.objectContaining({ label: "History stat-block skill bonus", signedValue: 12 }));
    expect(field(actor, "passive-perception").result).toBe(20);
  });

  it("preserves explicit negative and zero custom bonuses through both conversion directions", () => {
    const builderData = dnd5eMonsterContentDataFromStatBlock({
      size: "Medium",
      creatureType: "Aberration",
      armorClass: 12,
      initiative: 0,
      hitPoints: 20,
      hitDice: "4d8+2",
      challengeRating: "2",
      xp: 450,
      proficiencyBonus: 2,
      speed: "30 ft.",
      abilities: { strength: 10, dexterity: 14, constitution: 12, intelligence: 8, wisdom: 10, charisma: 10 },
      saves: { dexterity: -2 },
      skills: { history: 9, stealth: 0 }
    });
    expect(builderData).toMatchObject({ initiative: 0, savingThrows: { dexterity: -2 }, skills: { history: 9, stealth: 0 } });

    const data = dnd5eCustomMonsterActorData(customEntry(builderData))!;
    expect(data).toMatchObject({ monster: { statBlock: { source: "Custom 1", initiative: 0, saves: { dexterity: -2 }, skills: { history: 9, stealth: 0 } } } });
    const actor = monster(data, "Custom Exact Monster");
    expect(dnd5eSrdInitiativeRoll(actor).formula).toBe("1d20+0");
    expect(dnd5eSrdSavingThrow(actor, "dexterity").formula).toBe("1d20-2");
    expect(dnd5eSrdSkillCheck(actor, "history").formula).toBe("1d20+9");
    expect(dnd5eSrdSkillCheck(actor, "stealth")).toMatchObject({ formula: "1d20+0", metadata: { statBlockBonus: 0 } });
  });

  it("falls back per missing or malformed exact field without discarding other valid exact values", () => {
    const data = dnd5eCustomMonsterActorData(customEntry({
      initiative: "not-a-number",
      savingThrows: { dexterity: "bad", constitution: -1 },
      skills: { history: "bad", perception: 5 }
    }))!;
    const statBlock = (data.monster as { statBlock: Record<string, unknown> }).statBlock;
    expect(statBlock).not.toHaveProperty("initiative");
    expect(statBlock).toMatchObject({ saves: { constitution: -1 }, skills: { perception: 5 } });

    const actor = monster({
      ...data,
      saveProficiencies: ["dexterity"],
      skillProficiencies: ["history"]
    }, "Partial Custom Monster");
    expect(dnd5eSrdInitiativeRoll(actor).formula).toBe("1d20+2");
    expect(dnd5eSrdSavingThrow(actor, "dexterity").formula).toBe("1d20+4");
    expect(dnd5eSrdSavingThrow(actor, "constitution").formula).toBe("1d20-1");
    expect(dnd5eSrdSkillCheck(actor, "history").formula).toBe("1d20+1");
    expect(dnd5eSrdSkillCheck(actor, "perception").formula).toBe("1d20+5");
  });
});

// Initiative modifiers extracted independently from the System Reference Document 5.2.1,
// pp. 250–364, Wizards of the Coast LLC, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).
// https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf
// Grouped by the signed modifier. The legacy Goblin Minion ID selects Goblin Warrior.
const initiativeByBonus: [number, string[]][] = [
  [-5, ["shrieker-fungus", "violet-fungus"]],
  [-4, ["gelatinous-cube"]],
  [-3, ["black-pudding", "lemure"]],
  [-2, ["awakened-tree", "gray-ooze", "hippopotamus", "ochre-jelly", "ogre-zombie", "zombie"]],
  [-1, [
    "awakened-shrub", "basilisk", "camel", "earth-elemental", "elephant", "ettin", "flesh-golem",
    "giant-crocodile", "gibbering-mouther", "mummy", "ogre", "rhinoceros", "shambling-mound",
    "shield-guardian", "triceratops",
  ]],
  [0, [
    "ankheg", "ankylosaurus", "badger", "boar", "bulette", "chimera", "chuul", "commoner", "crab",
    "crocodile", "draft-horse", "dretch", "elk", "giant-badger", "giant-boar", "giant-fire-beetle",
    "giant-vulture", "goat", "gorgon", "knight", "lizard", "minotaur-of-baphomet", "mule", "oni", "otyugh",
    "pony", "priest", "rat", "sahuagin-warrior", "scorpion", "steam-mephit", "swarm-of-rats", "vulture",
    "wyvern", "xorn",
  ]],
  [1, [
    "allosaurus", "axe-beak", "azer-sentinel", "bandit", "berserker", "black-bear", "brown-bear",
    "cockatrice", "cultist", "druid", "dryad", "efreeti", "frog", "ghost", "giant-crab", "giant-frog",
    "giant-goat", "giant-lizard", "giant-octopus", "giant-scorpion", "giant-seahorse", "giant-toad",
    "gnoll-warrior", "green-hag", "grimlock", "guard", "harpy", "hell-hound", "hippogriff", "hyena",
    "ice-mephit", "lamia", "magma-mephit", "merfolk-skirmisher", "noble", "owl", "owlbear", "riding-horse",
    "rust-monster", "sea-hag", "seahorse", "swarm-of-insects", "tough", "troll", "warhorse", "winter-wolf",
    "worg",
  ]],
  [2, [
    "animated-armor", "ape", "baboon", "bat", "bearded-devil", "blood-hawk", "blue-dragon-wyrmling",
    "brass-dragon-wyrmling", "bronze-dragon-wyrmling", "bugbear-stalker", "bugbear-warrior", "cat",
    "centaur-trooper", "constrictor-snake", "cultist-fanatic", "death-dog", "dire-wolf", "djinni", "eagle",
    "ettercap", "flying-snake", "frost-giant", "gargoyle", "ghoul", "giant-centipede",
    "giant-constrictor-snake", "giant-hyena", "giant-owl", "giant-wasp", "goblin-boss", "goblin-minion",
    "goblin-warrior", "grick", "griffon", "hill-giant", "homunculus", "hunter-shark", "jackal",
    "killer-whale", "kobold-warrior", "lion", "mage", "mammoth", "mastiff", "merrow", "nightmare", "octopus",
    "pegasus", "plesiosaurus", "polar-bear", "pseudodragon", "pteranodon", "raven", "red-dragon-wyrmling",
    "reef-shark", "salamander", "scout", "shadow", "silver-dragon-wyrmling", "specter", "spider",
    "swarm-of-bats", "swarm-of-crawling-claws", "swarm-of-ravens", "tough-boss", "venomous-snake", "vrock",
    "water-elemental", "wereboar", "weretiger", "white-dragon-wyrmling", "wolf",
  ]],
  [3, [
    "archelon", "bandit-captain", "barbed-devil", "behir", "blink-dog", "clay-golem",
    "copper-dragon-wyrmling", "darkmantle", "deer", "fire-elemental", "fire-giant", "ghast", "giant-bat",
    "giant-eagle", "giant-rat", "giant-shark", "giant-spider", "giant-weasel", "giant-wolf-spider",
    "green-dragon-wyrmling", "hawk", "hobgoblin-warrior", "imp", "incubus", "manticore", "mimic", "panther",
    "phase-spider", "piranha", "purple-worm", "quasit", "saber-toothed-tiger", "satyr", "skeleton",
    "sphinx-of-wonder", "stone-golem", "succubus", "swarm-of-piranhas", "tiger", "tyrannosaurus-rex",
    "vampire-spawn", "warrior-veteran", "weasel", "werebear", "wererat", "wraith", "young-brass-dragon",
    "young-bronze-dragon", "young-white-dragon",
  ]],
  [4, [
    "black-dragon-wyrmling", "cloud-giant", "deva", "doppelganger", "drider", "flying-sword",
    "giant-venomous-snake", "gold-dragon-wyrmling", "guard-captain", "guardian-naga", "hobgoblin-captain",
    "hydra", "rug-of-smothering", "sprite", "spy", "swarm-of-venomous-snakes", "werewolf", "wight",
    "young-blue-dragon", "young-copper-dragon", "young-green-dragon", "young-red-dragon",
    "young-silver-dragon",
  ]],
  [5, [
    "air-elemental", "chain-devil", "cloaker", "couatl", "giant-ape", "gladiator", "half-dragon",
    "nalfeshnee", "night-hag", "pirate", "remorhaz", "roper", "stone-giant", "young-black-dragon",
  ]],
  [6, ["dragon-turtle", "giant-elk", "glabrezu", "hezrou", "medusa", "young-gold-dragon"]],
  [7, [
    "aboleth", "bone-devil", "erinyes", "horned-devil", "ice-devil", "invisible-stalker", "pirate-captain",
    "storm-giant",
  ]],
  [8, ["roc"]],
  [9, ["iron-golem", "will-o-wisp"]],
  [10, [
    "adult-blue-dragon", "adult-brass-dragon", "adult-bronze-dragon", "adult-silver-dragon",
    "adult-white-dragon", "assassin", "mummy-lord", "planetar", "sphinx-of-lore",
  ]],
  [11, ["adult-copper-dragon", "adult-green-dragon"]],
  [12, [
    "adult-black-dragon", "adult-red-dragon", "ancient-brass-dragon", "ancient-white-dragon",
    "sphinx-of-valor",
  ]],
  [14, [
    "adult-gold-dragon", "ancient-blue-dragon", "ancient-bronze-dragon", "ancient-red-dragon",
    "ancient-silver-dragon", "balor", "kraken", "vampire",
  ]],
  [15, ["ancient-copper-dragon", "ancient-green-dragon"]],
  [16, ["ancient-black-dragon", "ancient-gold-dragon"]],
  [17, ["lich"]],
  [20, ["solar"]],
];

it("uses each published initiative modifier for newly placed SRD monsters", () => {
  const ids = initiativeByBonus.flatMap(([, threats]) => threats);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.map(id => "srd-monster:" + id).sort()).toEqual(dnd5eSrdMonsterCatalog().map(entry => entry.id).sort());
  for (const [bonus, threats] of initiativeByBonus) {
    for (const id of threats) {
      const actor = monster(dnd5eSrdMonsterActorData(id)!, id);
      expect(actor.data.initiative, id).toBe(bonus);
      expect(dnd5eSrdInitiativeRoll(actor).formula, id).toBe("1d20" + (bonus >= 0 ? "+" : "") + bonus);
    }
  }
});
