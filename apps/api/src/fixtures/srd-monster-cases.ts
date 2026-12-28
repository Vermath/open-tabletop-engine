import { expect } from "vitest";

type ExpectedQuickRoll = [id: string, label: string, formula: string, metadata?: Record<string, unknown>];

export interface SrdMonsterCase {
  threatId: string;
  name: string;
  stats?: {
    hp: { current: number; max: number };
    armorClass: number;
    challengeRating: string;
    xp: number;
    skillProficiencies?: string[];
  };
  creatureType?: string;
  traits?: string[];
  rolls: ExpectedQuickRoll[];
}

// Keep expected values independent of the production catalog. Object and
// string matchers inside roll metadata preserve partial checks on nested data.
export const srdMonsterCases: readonly SrdMonsterCase[] = [
  {
    threatId: "aboleth", name: "SRD Aboleth",
    stats: { hp: { current: 150, max: 150 }, armorClass: 17, challengeRating: "10", xp: 5900 },
    rolls: [
      ["monster-tentacle-attack", "Tentacle Attack", "1d20+9"],
      ["monster-tentacle-damage", "Tentacle Damage", "2d6+5", { condition: "Grappled" }],
      ["monster-dominate-mind-effect", "Dominate Mind Effect", "0", { condition: "Charmed" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "assassin", name: "SRD Assassin",
    stats: { hp: { current: 97, max: 97 }, armorClass: 16, challengeRating: "8", xp: 3900 },
    rolls: [
      ["monster-shortsword-attack", "Shortsword Attack", "1d20+7"],
      ["monster-shortsword-damage", "Shortsword Damage", "1d6+4+5d6", { condition: "Poisoned" }],
      ["monster-cunning-action-effect", "Cunning Action Effect", "0", { action: "bonusAction" }],
    ]
  },
  {
    threatId: "awakened-shrub", name: "SRD Awakened Shrub",
    stats: { hp: { current: 10, max: 10 }, armorClass: 9, challengeRating: "0", xp: 10 },
    rolls: [
      ["monster-rake-attack", "Rake Attack", "1d20+1"],
      ["monster-rake-damage", "Rake Damage", "1", { activation: "on-hit" }],
    ]
  },
  {
    threatId: "awakened-tree", name: "SRD Awakened Tree",
    stats: { hp: { current: 59, max: 59 }, armorClass: 13, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-slam-attack", "Slam Attack", "1d20+6"],
      ["monster-slam-damage", "Slam Damage", "3d6+4", { activation: "on-hit" }],
    ]
  },
  {
    threatId: "axe-beak", name: "SRD Axe Beak",
    stats: { hp: { current: 19, max: 19 }, armorClass: 11, challengeRating: "1/4", xp: 50 },
    rolls: [
      ["monster-beak-attack", "Beak Attack", "1d20+4"],
      ["monster-beak-damage", "Beak Damage", "1d8+2", { activation: "on-hit" }],
    ]
  },
  {
    threatId: "azer-sentinel", name: "SRD Azer Sentinel",
    stats: { hp: { current: 39, max: 39 }, armorClass: 17, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-burning-hammer-attack", "Burning Hammer Attack", "1d20+5"],
      ["monster-burning-hammer-damage", "Burning Hammer Damage", "1d10+3+1d6", { activation: "on-hit" }],
    ]
  },
  {
    threatId: "behir", name: "SRD Behir",
    stats: { hp: { current: 168, max: 168 }, armorClass: 17, challengeRating: "11", xp: 7200, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "2d12+6+2d10"],
      ["monster-constrict-damage", "Constrict Damage", "5d8+6"],
      ["monster-lightning-breath-damage", "Lightning Breath Damage", "12d10"],
      ["monster-swallow-damage", "Swallow Damage", "6d6"],
    ]
  },
  {
    threatId: "allosaurus", name: "SRD Allosaurus",
    stats: { hp: { current: 51, max: 51 }, armorClass: 13, challengeRating: "2", xp: 450, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "2d10+4"],
      ["monster-claws-damage", "Claws Damage", "1d8+4", { condition: "Prone" }],
    ]
  },
  {
    threatId: "ankylosaurus", name: "SRD Ankylosaurus",
    stats: { hp: { current: 68, max: 68 }, armorClass: 15, challengeRating: "3", xp: 700 },
    rolls: [
      ["monster-tail-attack", "Tail Attack", "1d20+6"],
      ["monster-tail-damage", "Tail Damage", "1d10+4", { condition: "Prone" }],
    ]
  },
  {
    threatId: "ape", name: "SRD Ape",
    stats: { hp: { current: 19, max: 19 }, armorClass: 12, challengeRating: "1/2", xp: 100, skillProficiencies: ["athletics", "perception"] },
    rolls: [
      ["monster-fist-attack", "Fist Attack", "1d20+5"],
      ["monster-fist-damage", "Fist Damage", "1d4+3"],
      ["monster-rock-damage", "Rock Damage", "2d6+3", { recharge: "6" }],
    ]
  },
  {
    threatId: "archelon", name: "SRD Archelon",
    stats: { hp: { current: 90, max: 90 }, armorClass: 17, challengeRating: "4", xp: 1100, skillProficiencies: ["stealth"] },
    traits: ["Amphibious"],
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+6"],
      ["monster-bite-damage", "Bite Damage", "3d6+4"],
    ]
  },
  {
    threatId: "baboon", name: "SRD Baboon",
    stats: { hp: { current: 3, max: 3 }, armorClass: 12, challengeRating: "0", xp: 10 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+1"],
      ["monster-bite-damage", "Bite Damage", "1d4-1"],
    ]
  },
  {
    threatId: "badger", name: "SRD Badger",
    stats: { hp: { current: 5, max: 5 }, armorClass: 11, challengeRating: "0", xp: 10, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+2"],
      ["monster-bite-damage", "Bite Damage", "1"],
    ]
  },
  {
    threatId: "berserker", name: "SRD Berserker",
    stats: { hp: { current: 67, max: 67 }, armorClass: 13, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-greataxe-attack", "Greataxe Attack", "1d20+5"],
      ["monster-greataxe-damage", "Greataxe Damage", "1d12+3"],
    ]
  },
  {
    threatId: "bat", name: "SRD Bat",
    stats: { hp: { current: 1, max: 1 }, armorClass: 12, challengeRating: "0", xp: 10 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+4"],
      ["monster-bite-damage", "Bite Damage", "1"],
    ]
  },
  {
    threatId: "blood-hawk", name: "SRD Blood Hawk",
    stats: { hp: { current: 7, max: 7 }, armorClass: 12, challengeRating: "1/8", xp: 25, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-beak-attack", "Beak Attack", "1d20+4"],
      ["monster-beak-damage", "Beak Damage", "1d4+2", { summary: expect.stringContaining("Bloodied") }],
    ]
  },
  {
    threatId: "black-pudding", name: "SRD Black Pudding",
    stats: { hp: { current: 68, max: 68 }, armorClass: 7, challengeRating: "4", xp: 1100 },
    rolls: [
      ["monster-dissolving-pseudopod-damage", "Dissolving Pseudopod Damage", "4d6+3"],
      ["monster-split-effect", "Split Effect", "0"],
    ]
  },
  {
    threatId: "blink-dog", name: "SRD Blink Dog",
    stats: { hp: { current: 22, max: 22 }, armorClass: 13, challengeRating: "1/4", xp: 50, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+5"],
      ["monster-teleport-effect", "Teleport Effect", "0"],
    ]
  },
  {
    threatId: "boar", name: "SRD Boar",
    stats: { hp: { current: 13, max: 13 }, armorClass: 11, challengeRating: "1/4", xp: 50 },
    rolls: [
      ["monster-gore-attack", "Gore Attack", "1d20+3"],
      ["monster-gore-damage", "Gore Damage", "1d6+1", { condition: "Prone" }],
    ]
  },
  {
    threatId: "bugbear-stalker", name: "SRD Bugbear Stalker",
    stats: { hp: { current: 65, max: 65 }, armorClass: 15, challengeRating: "3", xp: 700, skillProficiencies: ["stealth", "survival"] },
    rolls: [
      ["monster-javelin-attack", "Javelin Attack", "1d20+5"],
      ["monster-morningstar-damage", "Morningstar Damage", "2d8+3"],
      ["monster-quick-grapple-effect", "Quick Grapple Effect", "0"],
    ]
  },
  {
    threatId: "bugbear-warrior", name: "SRD Bugbear Warrior",
    stats: { hp: { current: 33, max: 33 }, armorClass: 14, challengeRating: "1", xp: 200, skillProficiencies: ["stealth", "survival"] },
    rolls: [
      ["monster-grab-damage", "Grab Damage", "2d6+2"],
      ["monster-light-hammer-damage", "Light Hammer Damage", "3d4+2"],
    ]
  },
  {
    threatId: "bulette", name: "SRD Bulette",
    stats: { hp: { current: 94, max: 94 }, armorClass: 17, challengeRating: "5", xp: 1800, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+7"],
      ["monster-deadly-leap-damage", "Deadly Leap Damage", "3d12"],
      ["monster-leap-effect", "Leap Effect", "0"],
    ]
  },
  {
    threatId: "camel", name: "SRD Camel",
    stats: { hp: { current: 17, max: 17 }, armorClass: 10, challengeRating: "1/8", xp: 25 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+4"],
      ["monster-bite-damage", "Bite Damage", "1d4+2"],
    ]
  },
  {
    threatId: "cat", name: "SRD Cat",
    stats: { hp: { current: 2, max: 2 }, armorClass: 12, challengeRating: "0", xp: 10, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-scratch-attack", "Scratch Attack", "1d20+4"],
      ["monster-scratch-damage", "Scratch Damage", "1"],
    ]
  },
  {
    threatId: "centaur-trooper", name: "SRD Centaur Trooper",
    stats: { hp: { current: 45, max: 45 }, armorClass: 16, challengeRating: "2", xp: 450, skillProficiencies: ["athletics", "perception"] },
    rolls: [
      ["monster-pike-attack", "Pike Attack", "1d20+6"],
      ["monster-longbow-damage", "Longbow Damage", "1d8+2"],
      ["monster-trampling-charge-damage", "Trampling Charge Damage", "1d6+4"],
    ]
  },
  {
    threatId: "chimera", name: "SRD Chimera",
    stats: { hp: { current: 114, max: 114 }, armorClass: 14, challengeRating: "6", xp: 2300, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-ram-damage", "Ram Damage", "1d12+4"],
      ["monster-bite-damage", "Bite Damage", "2d6+4"],
      ["monster-claw-damage", "Claw Damage", "1d6+4"],
      ["monster-fire-breath-damage", "Fire Breath Damage", "7d8"],
    ]
  },
  {
    threatId: "chuul", name: "SRD Chuul",
    stats: { hp: { current: 76, max: 76 }, armorClass: 16, challengeRating: "4", xp: 1100, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-pincer-attack", "Pincer Attack", "1d20+6"],
      ["monster-pincer-damage", "Pincer Damage", "1d10+4", { condition: "Grappled" }],
      ["monster-paralyzing-tentacles-effect", "Paralyzing Tentacles Effect", "0", { condition: "Poisoned/Paralyzed", save: { ability: "constitution", dc: 13 } }],
    ]
  },
  {
    threatId: "clay-golem", name: "SRD Clay Golem",
    stats: { hp: { current: 123, max: 123 }, armorClass: 14, challengeRating: "9", xp: 5000, skillProficiencies: [] },
    rolls: [
      ["monster-slam-attack", "Slam Attack", "1d20+9"],
      ["monster-slam-damage", "Slam Damage", "1d10+5+1d12"],
      ["monster-hasten-effect", "Hasten Effect", "0", { action: "bonusAction", recharge: "5-6" }],
    ]
  },
  {
    threatId: "cloaker", name: "SRD Cloaker",
    stats: { hp: { current: 91, max: 91 }, armorClass: 14, challengeRating: "8", xp: 3900, skillProficiencies: ["stealth"] },
    rolls: [
      ["monster-attach-attack", "Attach Attack", "1d20+6"],
      ["monster-attach-damage", "Attach Damage", "3d6+3", { condition: "Blinded" }],
      ["monster-tail-damage", "Tail Damage", "1d10+3"],
      ["monster-moan-effect", "Moan Effect", "0", { action: "bonusAction", condition: "Frightened" }],
      ["monster-phantasms-effect", "Phantasms Effect", "0"],
    ]
  },
  {
    threatId: "cloud-giant", name: "SRD Cloud Giant",
    stats: { hp: { current: 200, max: 200 }, armorClass: 14, challengeRating: "9", xp: 5000, skillProficiencies: ["insight", "perception"] },
    rolls: [
      ["monster-thunderous-mace-attack", "Thunderous Mace Attack", "1d20+12"],
      ["monster-thunderous-mace-damage", "Thunderous Mace Damage", "3d8+8+2d6"],
      ["monster-thundercloud-attack", "Thundercloud Attack", "1d20+12"],
      ["monster-thundercloud-damage", "Thundercloud Damage", "3d6+8", { condition: "Incapacitated" }],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
      ["monster-misty-step-effect", "Misty Step Effect", "0", { action: "bonusAction" }],
    ]
  },
  {
    threatId: "commoner", name: "SRD Commoner",
    stats: { hp: { current: 4, max: 4 }, armorClass: 10, challengeRating: "0", xp: 10, skillProficiencies: [] },
    rolls: [
      ["monster-club-attack", "Club Attack", "1d20+2"],
      ["monster-club-damage", "Club Damage", "1d4"],
    ]
  },
  {
    threatId: "swarm-of-crawling-claws", name: "SRD Swarm of Crawling Claws",
    stats: { hp: { current: 49, max: 49 }, armorClass: 12, challengeRating: "3", xp: 700, skillProficiencies: [] },
    rolls: [
      ["monster-swarm-of-grasping-hands-attack", "Swarm of Grasping Hands Attack", "1d20+4"],
      ["monster-swarm-of-grasping-hands-damage", "Swarm of Grasping Hands Damage", "4d8+2", { condition: "Prone" }],
    ]
  },
  {
    threatId: "cultist", name: "SRD Cultist",
    stats: { hp: { current: 9, max: 9 }, armorClass: 12, challengeRating: "1/8", xp: 25, skillProficiencies: ["deception", "religion"] },
    rolls: [
      ["monster-ritual-sickle-attack", "Ritual Sickle Attack", "1d20+3"],
      ["monster-ritual-sickle-damage", "Ritual Sickle Damage", "1d4+1+1"],
    ]
  },
  {
    threatId: "cultist-fanatic", name: "SRD Cultist Fanatic",
    stats: { hp: { current: 44, max: 44 }, armorClass: 13, challengeRating: "2", xp: 450, skillProficiencies: ["deception", "persuasion", "religion"] },
    rolls: [
      ["monster-pact-blade-attack", "Pact Blade Attack", "1d20+4"],
      ["monster-pact-blade-damage", "Pact Blade Damage", "1d8+2+2d6"],
      ["monster-spellcasting-attack", "Spellcasting Attack", "1d20+4"],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0", { save: { ability: "wisdom", dc: 12 } }],
      ["monster-spiritual-weapon-effect", "Spiritual Weapon Effect", "0", { action: "bonusAction", recharge: "2/day" }],
    ]
  },
  {
    threatId: "constrictor-snake", name: "SRD Constrictor Snake",
    stats: { hp: { current: 13, max: 13 }, armorClass: 13, challengeRating: "1/4", xp: 50, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+4"],
      ["monster-bite-damage", "Bite Damage", "1d8+2"],
      ["monster-constrict-damage", "Constrict Damage", "3d4", { save: { ability: "strength", dc: 12 }, condition: "Grappled" }],
    ]
  },
  {
    threatId: "crab", name: "SRD Crab",
    stats: { hp: { current: 3, max: 3 }, armorClass: 11, challengeRating: "0", xp: 10, skillProficiencies: ["stealth"] },
    rolls: [
      ["monster-claw-attack", "Claw Attack", "1d20+2"],
      ["monster-claw-damage", "Claw Damage", "1"],
    ]
  },
  {
    threatId: "crocodile", name: "SRD Crocodile",
    stats: { hp: { current: 13, max: 13 }, armorClass: 12, challengeRating: "1/2", xp: 100, skillProficiencies: ["stealth"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+4"],
      ["monster-bite-damage", "Bite Damage", "1d8+2", { condition: "Grappled/Restrained" }],
    ]
  },
  {
    threatId: "darkmantle", name: "SRD Darkmantle",
    stats: { hp: { current: 22, max: 22 }, armorClass: 11, challengeRating: "1/2", xp: 100, skillProficiencies: ["stealth"] },
    rolls: [
      ["monster-crush-attack", "Crush Attack", "1d20+5"],
      ["monster-crush-damage", "Crush Damage", "1d6+3"],
      ["monster-darkness-aura-effect", "Darkness Aura Effect", "0"],
    ]
  },
  {
    threatId: "death-dog", name: "SRD Death Dog",
    stats: { hp: { current: 39, max: 39 }, armorClass: 12, challengeRating: "1", xp: 200, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+4"],
      ["monster-bite-damage", "Bite Damage", "1d4+2", { condition: "Poisoned" }],
    ]
  },
  {
    threatId: "djinni", name: "SRD Djinni",
    stats: { hp: { current: 218, max: 218 }, armorClass: 17, challengeRating: "11", xp: 7200, skillProficiencies: [] },
    rolls: [
      ["monster-storm-blade-attack", "Storm Blade Attack", "1d20+9"],
      ["monster-storm-blade-damage", "Storm Blade Damage", "2d6+5+2d6"],
      ["monster-storm-bolt-attack", "Storm Bolt Attack", "1d20+9"],
      ["monster-storm-bolt-damage", "Storm Bolt Damage", "3d8", { condition: "Prone" }],
      ["monster-create-whirlwind-damage", "Create Whirlwind Damage", "6d6", { save: { ability: "strength", dc: 17 }, condition: "Restrained" }],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0", { save: { ability: "charisma", dc: 17 } }],
    ]
  },
  {
    threatId: "doppelganger", name: "SRD Doppelganger",
    stats: { hp: { current: 52, max: 52 }, armorClass: 14, challengeRating: "3", xp: 700, skillProficiencies: ["deception", "insight"] },
    rolls: [
      ["monster-slam-attack", "Slam Attack", "1d20+6"],
      ["monster-unsettling-visage-effect", "Unsettling Visage Effect", "0"],
      ["monster-shape-shift-effect", "Shape-Shift Effect", "0"],
    ]
  },
  {
    threatId: "dragon-turtle", name: "SRD Dragon Turtle",
    stats: { hp: { current: 356, max: 356 }, armorClass: 20, challengeRating: "17", xp: 18000 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+13"],
      ["monster-tail-damage", "Tail Damage", "2d10+7", { condition: "Prone" }],
      ["monster-steam-breath-damage", "Steam Breath Damage", "16d6"],
    ]
  },
  {
    threatId: "drider", name: "SRD Drider",
    stats: { hp: { current: 123, max: 123 }, armorClass: 19, challengeRating: "6", xp: 2300, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-foreleg-attack", "Foreleg Attack", "1d20+7"],
      ["monster-poison-burst-damage", "Poison Burst Damage", "3d6+3"],
      ["monster-magic-of-the-spider-queen-effect", "Magic of the Spider Queen Effect", "0"],
    ]
  },
  {
    threatId: "druid", name: "SRD Druid",
    stats: { hp: { current: 44, max: 44 }, armorClass: 13, challengeRating: "2", xp: 450, skillProficiencies: ["medicine", "nature", "perception"] },
    rolls: [
      ["monster-vine-staff-attack", "Vine Staff Attack", "1d20+5"],
      ["monster-verdant-wisp-damage", "Verdant Wisp Damage", "3d6"],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
    ]
  },
  {
    threatId: "dryad", name: "SRD Dryad",
    stats: { hp: { current: 22, max: 22 }, armorClass: 16, challengeRating: "1", xp: 200, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-vine-lash-attack", "Vine Lash Attack", "1d20+6"],
      ["monster-thorn-burst-damage", "Thorn Burst Damage", "1d6+4"],
      ["monster-tree-stride-effect", "Tree Stride Effect", "0"],
    ]
  },
  {
    threatId: "efreeti", name: "SRD Efreeti",
    stats: { hp: { current: 212, max: 212 }, armorClass: 17, challengeRating: "11", xp: 7200 },
    rolls: [
      ["monster-heated-blade-attack", "Heated Blade Attack", "1d20+10"],
      ["monster-hurl-flame-damage", "Hurl Flame Damage", "7d6"],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
    ]
  },
  {
    threatId: "ettercap", name: "SRD Ettercap",
    stats: { hp: { current: 44, max: 44 }, armorClass: 13, challengeRating: "2", xp: 450, skillProficiencies: ["perception", "stealth", "survival"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+4"],
      ["monster-web-strand-effect", "Web Strand Effect", "0"],
      ["monster-reel-effect", "Reel Effect", "0"],
    ]
  },
  {
    threatId: "ettin", name: "SRD Ettin",
    stats: { hp: { current: 85, max: 85 }, armorClass: 12, challengeRating: "4", xp: 1100, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-battleaxe-attack", "Battleaxe Attack", "1d20+7"],
      ["monster-battleaxe-damage", "Battleaxe Damage", "2d8+5"],
      ["monster-morningstar-damage", "Morningstar Damage", "2d8+5"],
    ]
  },
  {
    threatId: "flesh-golem", name: "SRD Flesh Golem",
    stats: { hp: { current: 127, max: 127 }, armorClass: 9, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-slam-attack", "Slam Attack", "1d20+7"],
      ["monster-slam-damage", "Slam Damage", "2d8+4+1d8"],
    ]
  },
  {
    threatId: "frost-giant", name: "SRD Frost Giant",
    stats: { hp: { current: 149, max: 149 }, armorClass: 15, challengeRating: "8", xp: 3900, skillProficiencies: ["athletics", "perception"] },
    rolls: [
      ["monster-frost-axe-attack", "Frost Axe Attack", "1d20+9"],
      ["monster-great-bow-damage", "Great Bow Damage", "2d10+6+2d6"],
      ["monster-war-cry-effect", "War Cry Effect", "0"],
    ]
  },
  {
    threatId: "fire-giant", name: "SRD Fire Giant",
    stats: { hp: { current: 162, max: 162 }, armorClass: 18, challengeRating: "9", xp: 5000, skillProficiencies: ["athletics", "perception"] },
    traits: ["Fire Immunity"],
    rolls: [
      ["monster-flame-sword-attack", "Flame Sword Attack", "1d20+11"],
      ["monster-flame-sword-damage", "Flame Sword Damage", "4d6+7+3d6"],
      ["monster-hammer-throw-damage", "Hammer Throw Damage", "3d10+7+1d8"],
    ]
  },
  {
    threatId: "shrieker-fungus", name: "SRD Shrieker Fungus",
    stats: { hp: { current: 13, max: 13 }, armorClass: 5, challengeRating: "0", xp: 0 },
    rolls: [
      ["monster-shriek-effect", "Shriek Effect", "0"],
    ]
  },
  {
    threatId: "violet-fungus", name: "SRD Violet Fungus",
    stats: { hp: { current: 18, max: 18 }, armorClass: 5, challengeRating: "1/4", xp: 50 },
    rolls: [
      ["monster-rotting-touch-attack", "Rotting Touch Attack", "1d20+2"],
      ["monster-rotting-touch-damage", "Rotting Touch Damage", "1d8"],
    ]
  },
  {
    threatId: "gargoyle", name: "SRD Gargoyle",
    stats: { hp: { current: 67, max: 67 }, armorClass: 15, challengeRating: "2", xp: 450, skillProficiencies: ["stealth"] },
    traits: ["Flyby", "Poison Immunity"],
    rolls: [
      ["monster-claw-attack", "Claw Attack", "1d20+4"],
      ["monster-claw-damage", "Claw Damage", "2d4+2"],
    ]
  },
  {
    threatId: "deer", name: "SRD Deer",
    stats: { hp: { current: 4, max: 4 }, armorClass: 13, challengeRating: "0", xp: 10, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-ram-attack", "Ram Attack", "1d20+2"],
      ["monster-ram-damage", "Ram Damage", "1d4"],
    ]
  },
  {
    threatId: "draft-horse", name: "SRD Draft Horse",
    stats: { hp: { current: 15, max: 15 }, armorClass: 10, challengeRating: "1/4", xp: 50 },
    rolls: [
      ["monster-hooves-attack", "Hooves Attack", "1d20+6"],
      ["monster-hooves-damage", "Hooves Damage", "1d4+4"],
    ]
  },
  {
    threatId: "eagle", name: "SRD Eagle",
    stats: { hp: { current: 4, max: 4 }, armorClass: 12, challengeRating: "0", xp: 10, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-talons-attack", "Talons Attack", "1d20+4"],
      ["monster-talons-damage", "Talons Damage", "1d4+2"],
    ]
  },
  {
    threatId: "elephant", name: "SRD Elephant",
    stats: { hp: { current: 76, max: 76 }, armorClass: 12, challengeRating: "4", xp: 1100 },
    rolls: [
      ["monster-gore-attack", "Gore Attack", "1d20+8"],
      ["monster-gore-damage", "Gore Damage", "2d8+6", { condition: "Prone" }],
      ["monster-trample-damage", "Trample Damage", "2d10+6", { action: "bonusAction", save: { ability: "dexterity", dc: 16, success: "half" } }],
    ]
  },
  {
    threatId: "elk", name: "SRD Elk",
    stats: { hp: { current: 11, max: 11 }, armorClass: 10, challengeRating: "1/4", xp: 50, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-ram-attack", "Ram Attack", "1d20+5"],
      ["monster-ram-damage", "Ram Damage", "1d6+3", { condition: "Prone" }],
    ]
  },
  {
    threatId: "flying-snake", name: "SRD Flying Snake",
    stats: { hp: { current: 5, max: 5 }, armorClass: 14, challengeRating: "1/8", xp: 25 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+4"],
      ["monster-bite-damage", "Bite Damage", "1+2d4", { damageType: "piercing/poison" }],
    ]
  },
  {
    threatId: "frog", name: "SRD Frog",
    stats: { hp: { current: 1, max: 1 }, armorClass: 11, challengeRating: "0", xp: 10, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+3"],
      ["monster-bite-damage", "Bite Damage", "1"],
    ]
  },
  {
    threatId: "giant-badger", name: "SRD Giant Badger",
    stats: { hp: { current: 15, max: 15 }, armorClass: 13, challengeRating: "1/4", xp: 50, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+3"],
      ["monster-bite-damage", "Bite Damage", "2d4+1"],
    ]
  },
  {
    threatId: "giant-bat", name: "SRD Giant Bat",
    stats: { hp: { current: 22, max: 22 }, armorClass: 13, challengeRating: "1/4", xp: 50 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+5"],
      ["monster-bite-damage", "Bite Damage", "1d6+3"],
    ]
  },
  {
    threatId: "giant-boar", name: "SRD Giant Boar",
    stats: { hp: { current: 42, max: 42 }, armorClass: 13, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-gore-attack", "Gore Attack", "1d20+5"],
      ["monster-gore-damage", "Gore Damage", "2d6+3", { condition: "Prone" }],
    ]
  },
  {
    threatId: "giant-centipede", name: "SRD Giant Centipede",
    stats: { hp: { current: 9, max: 9 }, armorClass: 14, challengeRating: "1/4", xp: 50 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+4"],
      ["monster-bite-damage", "Bite Damage", "1d4+2", { condition: "Poisoned" }],
    ]
  },
  {
    threatId: "giant-constrictor-snake", name: "SRD Giant Constrictor Snake",
    stats: { hp: { current: 60, max: 60 }, armorClass: 12, challengeRating: "2", xp: 450, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+6"],
      ["monster-bite-damage", "Bite Damage", "2d6+4"],
      ["monster-constrict-damage", "Constrict Damage", "2d8+4", { condition: "Grappled", save: { ability: "strength", dc: 14 } }],
    ]
  },
  {
    threatId: "giant-crab", name: "SRD Giant Crab",
    stats: { hp: { current: 13, max: 13 }, armorClass: 15, challengeRating: "1/8", xp: 25, skillProficiencies: ["stealth"] },
    rolls: [
      ["monster-claw-attack", "Claw Attack", "1d20+3"],
      ["monster-claw-damage", "Claw Damage", "1d6+1", { condition: "Grappled" }],
    ]
  },
  {
    threatId: "giant-crocodile", name: "SRD Giant Crocodile",
    stats: { hp: { current: 85, max: 85 }, armorClass: 14, challengeRating: "5", xp: 1800, skillProficiencies: ["stealth"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+8"],
      ["monster-bite-damage", "Bite Damage", "3d10+5", { condition: "Grappled/Restrained" }],
      ["monster-tail-attack", "Tail Attack", "1d20+8"],
      ["monster-tail-damage", "Tail Damage", "3d8+5", { condition: "Prone" }],
    ]
  },
  {
    threatId: "giant-elk", name: "SRD Giant Elk",
    stats: { hp: { current: 42, max: 42 }, armorClass: 14, challengeRating: "2", xp: 450, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-ram-attack", "Ram Attack", "1d20+6"],
      ["monster-ram-damage", "Ram Damage", "2d6+4+2d4", { condition: "Prone", damageType: "bludgeoning/radiant" }],
    ]
  },
  {
    threatId: "giant-fire-beetle", name: "SRD Giant Fire Beetle",
    stats: { hp: { current: 4, max: 4 }, armorClass: 13, challengeRating: "0", xp: 10 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+1"],
      ["monster-bite-damage", "Bite Damage", "1"],
    ]
  },
  {
    threatId: "giant-frog", name: "SRD Giant Frog",
    stats: { hp: { current: 18, max: 18 }, armorClass: 11, challengeRating: "1/4", xp: 50, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+3"],
      ["monster-bite-damage", "Bite Damage", "1d6+2", { condition: "Grappled" }],
      ["monster-swallow-damage", "Swallow Damage", "2d4", { condition: "Blinded/Restrained/Prone", damageType: "acid" }],
    ]
  },
  {
    threatId: "giant-goat", name: "SRD Giant Goat",
    stats: { hp: { current: 19, max: 19 }, armorClass: 11, challengeRating: "1/2", xp: 100, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-ram-attack", "Ram Attack", "1d20+5"],
      ["monster-ram-damage", "Ram Damage", "1d6+3", { damageType: "bludgeoning" }],
    ]
  },
  {
    threatId: "giant-hyena", name: "SRD Giant Hyena",
    stats: { hp: { current: 45, max: 45 }, armorClass: 12, challengeRating: "1", xp: 200, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+5"],
      ["monster-bite-damage", "Bite Damage", "2d6+3"],
      ["monster-rampage-effect", "Rampage Effect", "0", { action: "bonusAction", effectType: "utility" }],
    ]
  },
  {
    threatId: "giant-lizard", name: "SRD Giant Lizard",
    stats: { hp: { current: 19, max: 19 }, armorClass: 12, challengeRating: "1/4", xp: 50 },
    traits: ["Spider Climb"],
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+4"],
      ["monster-bite-damage", "Bite Damage", "1d8+2"],
    ]
  },
  {
    threatId: "giant-octopus", name: "SRD Giant Octopus",
    stats: { hp: { current: 45, max: 45 }, armorClass: 11, challengeRating: "1", xp: 200, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-tentacles-attack", "Tentacles Attack", "1d20+5"],
      ["monster-tentacles-damage", "Tentacles Damage", "2d6+3", { condition: "Grappled/Restrained" }],
      ["monster-ink-cloud-effect", "Ink Cloud Effect", "0", { action: "reaction", recharge: "1/day" }],
    ]
  },
  {
    threatId: "giant-owl", name: "SRD Giant Owl",
    stats: { hp: { current: 19, max: 19 }, armorClass: 12, challengeRating: "1/4", xp: 50, skillProficiencies: ["perception", "stealth"] },
    creatureType: "Celestial",
    traits: ["Flyby"],
    rolls: [
      ["monster-talons-attack", "Talons Attack", "1d20+4"],
      ["monster-talons-damage", "Talons Damage", "1d10+2"],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0", { action: "action", effectType: "utility" }],
    ]
  },
  {
    threatId: "giant-scorpion", name: "SRD Giant Scorpion",
    stats: { hp: { current: 52, max: 52 }, armorClass: 15, challengeRating: "3", xp: 700 },
    rolls: [
      ["monster-claw-attack", "Claw Attack", "1d20+5"],
      ["monster-claw-damage", "Claw Damage", "1d6+3", { condition: "Grappled" }],
      ["monster-sting-attack", "Sting Attack", "1d20+5"],
      ["monster-sting-damage", "Sting Damage", "1d8+3+2d10"],
    ]
  },
  {
    threatId: "giant-seahorse", name: "SRD Giant Seahorse",
    stats: { hp: { current: 16, max: 16 }, armorClass: 14, challengeRating: "1/2", xp: 100 },
    traits: ["Water Breathing"],
    rolls: [
      ["monster-ram-attack", "Ram Attack", "1d20+4"],
      ["monster-ram-damage", "Ram Damage", "2d6+2"],
      ["monster-bubble-dash-effect", "Bubble Dash Effect", "0", { action: "bonusAction", effectType: "utility" }],
    ]
  },
  {
    threatId: "giant-shark", name: "SRD Giant Shark",
    stats: { hp: { current: 92, max: 92 }, armorClass: 13, challengeRating: "5", xp: 1800, skillProficiencies: ["perception"] },
    traits: ["Water Breathing"],
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+9"],
      ["monster-bite-damage", "Bite Damage", "3d10+6"],
    ]
  },
  {
    threatId: "giant-toad", name: "SRD Giant Toad",
    stats: { hp: { current: 39, max: 39 }, armorClass: 11, challengeRating: "1", xp: 200 },
    traits: ["Amphibious", "Standing Leap"],
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+4"],
      ["monster-bite-damage", "Bite Damage", "1d6+2+2d4"],
      ["monster-swallow-damage", "Swallow Damage", "3d6", { action: "action", damageType: "acid", condition: "Blinded/Restrained/Prone" }],
    ]
  },
  {
    threatId: "giant-venomous-snake", name: "SRD Giant Venomous Snake",
    stats: { hp: { current: 11, max: 11 }, armorClass: 14, challengeRating: "1/4", xp: 50, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+6"],
      ["monster-bite-damage", "Bite Damage", "1d4+4+1d8"],
    ]
  },
  {
    threatId: "giant-vulture", name: "SRD Giant Vulture",
    stats: { hp: { current: 25, max: 25 }, armorClass: 10, challengeRating: "1", xp: 200, skillProficiencies: ["perception"] },
    traits: ["Necrotic Resistance", "Pack Tactics"],
    rolls: [
      ["monster-gouge-attack", "Gouge Attack", "1d20+4"],
      ["monster-gouge-damage", "Gouge Damage", "2d6+2"],
    ]
  },
  {
    threatId: "giant-wasp", name: "SRD Giant Wasp",
    stats: { hp: { current: 22, max: 22 }, armorClass: 13, challengeRating: "1/2", xp: 100 },
    traits: ["Flyby"],
    rolls: [
      ["monster-sting-attack", "Sting Attack", "1d20+4"],
      ["monster-sting-damage", "Sting Damage", "1d6+2+2d4"],
    ]
  },
  {
    threatId: "giant-weasel", name: "SRD Giant Weasel",
    stats: { hp: { current: 9, max: 9 }, armorClass: 13, challengeRating: "1/8", xp: 25, skillProficiencies: ["acrobatics", "perception", "stealth"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+5"],
      ["monster-bite-damage", "Bite Damage", "1d4+3"],
    ]
  },
  {
    threatId: "giant-wolf-spider", name: "SRD Giant Wolf Spider",
    stats: { hp: { current: 11, max: 11 }, armorClass: 13, challengeRating: "1/4", xp: 50, skillProficiencies: ["perception", "stealth"] },
    traits: ["Spider Climb"],
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+5"],
      ["monster-bite-damage", "Bite Damage", "1d4+3+2d4"],
    ]
  },
  {
    threatId: "goat", name: "SRD Goat",
    stats: { hp: { current: 4, max: 4 }, armorClass: 10, challengeRating: "0", xp: 10, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-ram-attack", "Ram Attack", "1d20+2"],
      ["monster-ram-damage", "Ram Damage", "1", { summary: expect.stringContaining("1d4") }],
    ]
  },
  {
    threatId: "hawk", name: "SRD Hawk",
    stats: { hp: { current: 1, max: 1 }, armorClass: 13, challengeRating: "0", xp: 10, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-talons-attack", "Talons Attack", "1d20+5"],
      ["monster-talons-damage", "Talons Damage", "1"],
    ]
  },
  {
    threatId: "jackal", name: "SRD Jackal",
    stats: { hp: { current: 3, max: 3 }, armorClass: 12, challengeRating: "0", xp: 10, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+1"],
      ["monster-bite-damage", "Bite Damage", "1d4-1"],
    ]
  },
  {
    threatId: "killer-whale", name: "SRD Killer Whale",
    stats: { hp: { current: 90, max: 90 }, armorClass: 12, challengeRating: "3", xp: 700, skillProficiencies: ["perception", "stealth"] },
    traits: ["Hold Breath"],
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+6"],
      ["monster-bite-damage", "Bite Damage", "5d6+4"],
    ]
  },
  {
    threatId: "lion", name: "SRD Lion",
    stats: { hp: { current: 22, max: 22 }, armorClass: 12, challengeRating: "1", xp: 200, skillProficiencies: ["perception", "stealth"] },
    traits: ["Pack Tactics", "Running Leap"],
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+5"],
      ["monster-rend-damage", "Rend Damage", "1d8+3"],
      ["monster-roar-effect", "Roar Effect", "0", { action: "action", range: "15 ft.", save: { ability: "wisdom", dc: 11 }, condition: "Frightened" }],
    ]
  },
  {
    threatId: "lizard", name: "SRD Lizard",
    stats: { hp: { current: 2, max: 2 }, armorClass: 10, challengeRating: "0", xp: 10 },
    traits: ["Spider Climb"],
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+2"],
      ["monster-bite-damage", "Bite Damage", "1"],
    ]
  },
  {
    threatId: "ghost", name: "SRD Ghost",
    stats: { hp: { current: 45, max: 45 }, armorClass: 11, challengeRating: "4", xp: 1100 },
    traits: ["Damage Resistances", "Incorporeal Movement"],
    rolls: [
      ["monster-withering-touch-attack", "Withering Touch Attack", "1d20+5"],
      ["monster-withering-touch-damage", "Withering Touch Damage", "3d10+3"],
      ["monster-horrific-visage-damage", "Horrific Visage Damage", "2d6+3"],
      ["monster-possession-effect", "Possession Effect", "0"],
    ]
  },
  {
    threatId: "gibbering-mouther", name: "SRD Gibbering Mouther",
    stats: { hp: { current: 52, max: 52 }, armorClass: 9, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+2"],
      ["monster-bite-damage", "Bite Damage", "2d6"],
      ["monster-blinding-spittle-damage", "Blinding Spittle Damage", "2d6", { condition: "Blinded", recharge: "5-6" }],
    ]
  },
  {
    threatId: "glabrezu", name: "SRD Glabrezu",
    stats: { hp: { current: 189, max: 189 }, armorClass: 17, challengeRating: "9", xp: 5000, skillProficiencies: ["deception", "perception"] },
    rolls: [
      ["monster-pincer-attack", "Pincer Attack", "1d20+9"],
      ["monster-pincer-damage", "Pincer Damage", "2d10+5", { damageType: "slashing" }],
      ["monster-pummel-damage", "Pummel Damage", "3d6+5", { save: { ability: "dexterity", dc: 17, success: "half" } }],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
    ]
  },
  {
    threatId: "gladiator", name: "SRD Gladiator",
    stats: { hp: { current: 112, max: 112 }, armorClass: 16, challengeRating: "5", xp: 1800, skillProficiencies: ["athletics", "intimidation", "performance"] },
    rolls: [
      ["monster-spear-attack", "Spear Attack", "1d20+7"],
      ["monster-spear-damage", "Spear Damage", "2d6+4"],
      ["monster-shield-bash-damage", "Shield Bash Damage", "2d4+4"],
      ["monster-parry-effect", "Parry Effect", "0"],
    ]
  },
  {
    threatId: "gnoll-warrior", name: "SRD Gnoll Warrior",
    stats: { hp: { current: 27, max: 27 }, armorClass: 15, challengeRating: "1/2", xp: 100 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+4"],
      ["monster-rend-damage", "Rend Damage", "1d6+2"],
      ["monster-bone-bow-attack", "Bone Bow Attack", "1d20+3"],
      ["monster-bone-bow-damage", "Bone Bow Damage", "1d10+1"],
    ]
  },
  {
    threatId: "gold-dragon-wyrmling", name: "SRD Gold Dragon Wyrmling",
    stats: { hp: { current: 60, max: 60 }, armorClass: 17, challengeRating: "3", xp: 700, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+6"],
      ["monster-rend-damage", "Rend Damage", "1d10+4"],
      ["monster-weakening-breath-effect", "Weakening Breath Effect", "0", { save: { ability: "strength", dc: 13 } }],
      ["monster-fire-breath-damage", "Fire Breath Damage", "4d10", { damageType: "fire", save: { ability: "dexterity", dc: 13, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "young-gold-dragon", name: "SRD Young Gold Dragon",
    stats: { hp: { current: 178, max: 178 }, armorClass: 18, challengeRating: "10", xp: 5900, skillProficiencies: ["insight", "perception", "persuasion", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+10"],
      ["monster-rend-damage", "Rend Damage", "2d10+6"],
      ["monster-weakening-breath-effect", "Weakening Breath Effect", "0", { save: { ability: "strength", dc: 17 } }],
      ["monster-fire-breath-damage", "Fire Breath Damage", "10d6", { damageType: "fire", save: { ability: "dexterity", dc: 17, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "adult-gold-dragon", name: "SRD Adult Gold Dragon",
    stats: { hp: { current: 243, max: 243 }, armorClass: 19, challengeRating: "17", xp: 18000, skillProficiencies: ["insight", "perception", "persuasion", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+14"],
      ["monster-rend-damage", "Rend Damage", "2d8+8+1d8"],
      ["monster-fire-breath-damage", "Fire Breath Damage", "12d10", { damageType: "fire", save: { ability: "dexterity", dc: 21, success: "half" }, recharge: "5-6" }],
      ["monster-weakening-breath-effect", "Weakening Breath Effect", "0", { condition: "Weakened", save: { ability: "strength", dc: 21 } }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "ancient-gold-dragon", name: "SRD Ancient Gold Dragon",
    stats: { hp: { current: 546, max: 546 }, armorClass: 22, challengeRating: "24", xp: 62000, skillProficiencies: ["insight", "perception", "persuasion", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+17"],
      ["monster-rend-damage", "Rend Damage", "2d8+10+2d8"],
      ["monster-fire-breath-damage", "Fire Breath Damage", "13d10", { damageType: "fire", save: { ability: "dexterity", dc: 24, success: "half" }, recharge: "5-6" }],
      ["monster-weakening-breath-effect", "Weakening Breath Effect", "0", { condition: "Weakened", save: { ability: "strength", dc: 24 } }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "gorgon", name: "SRD Gorgon",
    stats: { hp: { current: 114, max: 114 }, armorClass: 19, challengeRating: "5", xp: 1800, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-gore-attack", "Gore Attack", "1d20+8"],
      ["monster-gore-damage", "Gore Damage", "2d12+5"],
      ["monster-petrifying-breath-effect", "Petrifying Breath Effect", "0", { condition: "Restrained/Petrified", recharge: "5-6", save: { ability: "constitution", dc: 15 } }],
      ["monster-trample-damage", "Trample Damage", "2d10+5", { action: "bonusAction", save: { ability: "dexterity", dc: 16, success: "half" } }],
    ]
  },
  {
    threatId: "gray-ooze", name: "SRD Gray Ooze",
    stats: { hp: { current: 22, max: 22 }, armorClass: 9, challengeRating: "1/2", xp: 100, skillProficiencies: ["stealth"] },
    rolls: [
      ["monster-pseudopod-attack", "Pseudopod Attack", "1d20+3"],
      ["monster-pseudopod-damage", "Pseudopod Damage", "2d8+1"],
    ]
  },
  {
    threatId: "green-hag", name: "SRD Green Hag",
    stats: { hp: { current: 82, max: 82 }, armorClass: 17, challengeRating: "3", xp: 700, skillProficiencies: ["arcana", "deception", "perception", "stealth"] },
    rolls: [
      ["monster-claw-attack", "Claw Attack", "1d20+6"],
      ["monster-claw-damage", "Claw Damage", "1d8+4+1d6"],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
    ]
  },
  {
    threatId: "grick", name: "SRD Grick",
    stats: { hp: { current: 54, max: 54 }, armorClass: 14, challengeRating: "2", xp: 450, skillProficiencies: ["stealth"] },
    rolls: [
      ["monster-beak-attack", "Beak Attack", "1d20+4"],
      ["monster-beak-damage", "Beak Damage", "2d6+2"],
      ["monster-tentacles-attack", "Tentacles Attack", "1d20+4"],
      ["monster-tentacles-damage", "Tentacles Damage", "1d10+2", { condition: "Grappled" }],
    ]
  },
  {
    threatId: "griffon", name: "SRD Griffon",
    stats: { hp: { current: 59, max: 59 }, armorClass: 12, challengeRating: "2", xp: 450, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+6"],
      ["monster-rend-damage", "Rend Damage", "1d8+4", { condition: "Grappled" }],
    ]
  },
  {
    threatId: "grimlock", name: "SRD Grimlock",
    stats: { hp: { current: 11, max: 11 }, armorClass: 11, challengeRating: "1/4", xp: 50, skillProficiencies: ["athletics", "perception", "stealth"] },
    rolls: [
      ["monster-bone-cudgel-attack", "Bone Cudgel Attack", "1d20+5"],
      ["monster-bone-cudgel-damage", "Bone Cudgel Damage", "1d6+3+1d4"],
    ]
  },
  {
    threatId: "guardian-naga", name: "SRD Guardian Naga",
    stats: { hp: { current: 136, max: 136 }, armorClass: 18, challengeRating: "10", xp: 5900, skillProficiencies: ["arcana", "history", "religion"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "2d12+4+4d10"],
      ["monster-poisonous-spittle-damage", "Poisonous Spittle Damage", "7d8", { condition: "Blinded" }],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
    ]
  },
  {
    threatId: "half-dragon", name: "SRD Half-Dragon",
    stats: { hp: { current: 105, max: 105 }, armorClass: 18, challengeRating: "5", xp: 1800, skillProficiencies: ["athletics", "perception", "stealth"] },
    rolls: [
      ["monster-claw-damage", "Claw Damage", "1d4+4+2d6"],
      ["monster-dragon-s-breath-damage", "Dragon's Breath Damage", "8d6", { recharge: "5-6" }],
      ["monster-leap-effect", "Leap Effect", "0"],
    ]
  },
  {
    threatId: "harpy", name: "SRD Harpy",
    rolls: [
      ["monster-claw-damage", "Claw Damage", "2d4+1"],
      ["monster-luring-song-effect", "Luring Song Effect", "0", { condition: "Charmed/Incapacitated" }],
    ]
  },
  {
    threatId: "hell-hound", name: "SRD Hell Hound",
    stats: { hp: { current: 58, max: 58 }, armorClass: 15, challengeRating: "3", xp: 700, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1d8+3+1d6"],
      ["monster-fire-breath-damage", "Fire Breath Damage", "5d6", { recharge: "5-6" }],
    ]
  },
  {
    threatId: "hezrou", name: "SRD Hezrou",
    stats: { hp: { current: 157, max: 157 }, armorClass: 18, challengeRating: "8", xp: 3900 },
    rolls: [
      ["monster-rend-damage", "Rend Damage", "1d4+4+2d8"],
      ["monster-leap-effect", "Leap Effect", "0"],
    ]
  },
  {
    threatId: "hill-giant", name: "SRD Hill Giant",
    stats: { hp: { current: 105, max: 105 }, armorClass: 13, challengeRating: "5", xp: 1800, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-tree-club-damage", "Tree Club Damage", "3d8+5", { condition: "Prone" }],
      ["monster-trash-lob-damage", "Trash Lob Damage", "2d10+5", { condition: "Poisoned" }],
    ]
  },
  {
    threatId: "hippogriff", name: "SRD Hippogriff",
    stats: { hp: { current: 26, max: 26 }, armorClass: 11, challengeRating: "1", xp: 200, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-rend-damage", "Rend Damage", "1d8+3"],
    ]
  },
  {
    threatId: "hippopotamus", name: "SRD Hippopotamus",
    stats: { hp: { current: 82, max: 82 }, armorClass: 14, challengeRating: "4", xp: 1100, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "2d10+5"],
    ]
  },
  {
    threatId: "hobgoblin-warrior", name: "SRD Hobgoblin Warrior",
    stats: { hp: { current: 11, max: 11 }, armorClass: 18, challengeRating: "1/2", xp: 100 },
    rolls: [
      ["monster-longsword-damage", "Longsword Damage", "2d10+1"],
      ["monster-longbow-damage", "Longbow Damage", "1d8+1+3d4"],
    ]
  },
  {
    threatId: "homunculus", name: "SRD Homunculus",
    stats: { hp: { current: 4, max: 4 }, armorClass: 13, challengeRating: "0", xp: 10 },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1", { condition: "Poisoned/Unconscious" }],
    ]
  },
  {
    threatId: "hunter-shark", name: "SRD Hunter Shark",
    stats: { hp: { current: 45, max: 45 }, armorClass: 12, challengeRating: "2", xp: 450, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "3d6+4", { summary: expect.stringContaining("Advantage") }],
    ]
  },
  {
    threatId: "hyena", name: "SRD Hyena",
    stats: { hp: { current: 5, max: 5 }, armorClass: 11, challengeRating: "0", xp: 10, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1d6"],
    ]
  },
  {
    threatId: "ice-mephit", name: "SRD Ice Mephit",
    stats: { hp: { current: 21, max: 21 }, armorClass: 11, challengeRating: "1/2", xp: 100, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-claw-damage", "Claw Damage", "1d4+1+1d4"],
      ["monster-fog-cloud-effect", "Fog Cloud Effect", "0"],
      ["monster-frost-breath-damage", "Frost Breath Damage", "3d4", { recharge: "6" }],
    ]
  },
  {
    threatId: "magma-mephit", name: "SRD Magma Mephit",
    stats: { hp: { current: 18, max: 18 }, armorClass: 11, challengeRating: "1/2", xp: 100, skillProficiencies: ["stealth"] },
    rolls: [
      ["monster-claw-damage", "Claw Damage", "1d4+1+1d6"],
      ["monster-fire-breath-damage", "Fire Breath Damage", "2d6", { recharge: "6" }],
    ]
  },
  {
    threatId: "steam-mephit", name: "SRD Steam Mephit",
    stats: { hp: { current: 17, max: 17 }, armorClass: 10, challengeRating: "1/4", xp: 50, skillProficiencies: ["stealth"] },
    rolls: [
      ["monster-claw-damage", "Claw Damage", "1d4+1d4"],
      ["monster-steam-breath-damage", "Steam Breath Damage", "2d4", { condition: "Slowed", recharge: "6" }],
    ]
  },
  {
    threatId: "merfolk-skirmisher", name: "SRD Merfolk Skirmisher",
    stats: { hp: { current: 11, max: 11 }, armorClass: 11, challengeRating: "1/8", xp: 25 },
    rolls: [
      ["monster-ocean-spear-damage", "Ocean Spear Damage", "1d6+1d4", { condition: "Slowed" }],
    ]
  },
  {
    threatId: "merrow", name: "SRD Merrow",
    stats: { hp: { current: 45, max: 45 }, armorClass: 13, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1d4+4", { condition: "Poisoned" }],
      ["monster-claw-damage", "Claw Damage", "2d4+4"],
      ["monster-harpoon-damage", "Harpoon Damage", "2d6+4", { summary: expect.stringContaining("pulls") }],
    ]
  },
  {
    threatId: "mimic", name: "SRD Mimic",
    stats: { hp: { current: 58, max: 58 }, armorClass: 12, challengeRating: "2", xp: 450, skillProficiencies: ["stealth"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1d8+3+1d8", { summary: expect.stringContaining("Advantage") }],
      ["monster-pseudopod-damage", "Pseudopod Damage", "1d8+3+1d8", { condition: "Grappled" }],
      ["monster-shape-shift-effect", "Shape-Shift Effect", "0"],
    ]
  },
  {
    threatId: "nalfeshnee", name: "SRD Nalfeshnee",
    stats: { hp: { current: 184, max: 184 }, armorClass: 18, challengeRating: "13", xp: 10000 },
    rolls: [
      ["monster-rend-damage", "Rend Damage", "2d10+5+2d10"],
      ["monster-horror-nimbus-damage", "Horror Nimbus Damage", "8d6", { condition: "Frightened", recharge: "5-6" }],
      ["monster-pursuit-effect", "Pursuit Effect", "0"],
    ]
  },
  {
    threatId: "night-hag", name: "SRD Night Hag",
    stats: { hp: { current: 112, max: 112 }, armorClass: 17, challengeRating: "5", xp: 1800, skillProficiencies: ["deception", "insight", "perception", "stealth"] },
    rolls: [
      ["monster-claw-damage", "Claw Damage", "2d8+4"],
      ["monster-nightmare-haunting-effect", "Nightmare Haunting Effect", "0"],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
      ["monster-shape-shift-effect", "Shape-Shift Effect", "0"],
    ]
  },
  {
    threatId: "nightmare", name: "SRD Nightmare",
    stats: { hp: { current: 68, max: 68 }, armorClass: 13, challengeRating: "3", xp: 700 },
    rolls: [
      ["monster-hooves-damage", "Hooves Damage", "2d8+4+3d6"],
      ["monster-ethereal-stride-effect", "Ethereal Stride Effect", "0"],
    ]
  },
  {
    threatId: "noble", name: "SRD Noble",
    stats: { hp: { current: 9, max: 9 }, armorClass: 15, challengeRating: "1/8", xp: 25, skillProficiencies: ["deception", "insight", "persuasion"] },
    rolls: [
      ["monster-rapier-damage", "Rapier Damage", "1d8+1"],
      ["monster-parry-effect", "Parry Effect", "0"],
    ]
  },
  {
    threatId: "ochre-jelly", name: "SRD Ochre Jelly",
    stats: { hp: { current: 52, max: 52 }, armorClass: 8, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-pseudopod-damage", "Pseudopod Damage", "3d6+2"],
      ["monster-split-effect", "Split Effect", "0"],
    ]
  },
  {
    threatId: "oni", name: "SRD Oni",
    stats: { hp: { current: 119, max: 119 }, armorClass: 17, challengeRating: "7", xp: 2900, skillProficiencies: ["arcana", "deception", "perception"] },
    rolls: [
      ["monster-claw-damage", "Claw Damage", "1d12+4+2d8"],
      ["monster-nightmare-ray-damage", "Nightmare Ray Damage", "2d6+2", { condition: "Frightened" }],
      ["monster-invisibility-effect", "Invisibility Effect", "0"],
    ]
  },
  {
    threatId: "otyugh", name: "SRD Otyugh",
    stats: { hp: { current: 104, max: 104 }, armorClass: 14, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "2d8+3", { condition: "Poisoned" }],
      ["monster-tentacle-damage", "Tentacle Damage", "2d8+3", { condition: "Grappled" }],
      ["monster-tentacle-slam-damage", "Tentacle Slam Damage", "3d8+3", { condition: "Stunned" }],
    ]
  },
  {
    threatId: "pegasus", name: "SRD Pegasus",
    stats: { hp: { current: 59, max: 59 }, armorClass: 12, challengeRating: "2", xp: 450, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-hooves-damage", "Hooves Damage", "1d6+4+2d4"],
    ]
  },
  {
    threatId: "phase-spider", name: "SRD Phase Spider",
    stats: { hp: { current: 45, max: 45 }, armorClass: 14, challengeRating: "3", xp: 700, skillProficiencies: ["stealth"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1d10+3+2d8", { condition: "Poisoned/Paralyzed" }],
      ["monster-ethereal-jaunt-effect", "Ethereal Jaunt Effect", "0"],
    ]
  },
  {
    threatId: "pirate", name: "SRD Pirate",
    stats: { hp: { current: 33, max: 33 }, armorClass: 14, challengeRating: "1", xp: 200 },
    rolls: [
      ["monster-dagger-damage", "Dagger Damage", "1d4+3"],
      ["monster-enthralling-panache-effect", "Enthralling Panache Effect", "0", { condition: "Charmed" }],
    ]
  },
  {
    threatId: "pirate-captain", name: "SRD Pirate Captain",
    stats: { hp: { current: 84, max: 84 }, armorClass: 17, challengeRating: "6", xp: 2300, skillProficiencies: ["acrobatics", "perception"] },
    rolls: [
      ["monster-rapier-damage", "Rapier Damage", "2d8+4", { summary: expect.stringContaining("Advantage") }],
      ["monster-pistol-damage", "Pistol Damage", "2d10+4"],
      ["monster-captain-s-charm-effect", "Captain's Charm Effect", "0"],
      ["monster-riposte-effect", "Riposte Effect", "0"],
    ]
  },
  {
    threatId: "planetar", name: "SRD Planetar",
    stats: { hp: { current: 262, max: 262 }, armorClass: 19, challengeRating: "16", xp: 15000, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-radiant-sword-damage", "Radiant Sword Damage", "2d6+7+4d8"],
      ["monster-holy-burst-damage", "Holy Burst Damage", "7d6", { save: { ability: "dexterity", dc: 20, success: "half" } }],
      ["monster-divine-aid-effect", "Divine Aid Effect", "0"],
    ]
  },
  {
    threatId: "plesiosaurus", name: "SRD Plesiosaurus",
    stats: { hp: { current: 68, max: 68 }, armorClass: 13, challengeRating: "2", xp: 450, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "2d6+4"],
    ]
  },
  {
    threatId: "priest", name: "SRD Priest",
    stats: { hp: { current: 38, max: 38 }, armorClass: 13, challengeRating: "2", xp: 450, skillProficiencies: ["medicine", "perception", "religion"] },
    rolls: [
      ["monster-mace-damage", "Mace Damage", "1d6+3+2d4"],
      ["monster-radiant-flame-damage", "Radiant Flame Damage", "2d10"],
      ["monster-divine-aid-effect", "Divine Aid Effect", "0"],
    ]
  },
  {
    threatId: "pseudodragon", name: "SRD Pseudodragon",
    stats: { hp: { current: 10, max: 10 }, armorClass: 14, challengeRating: "1/4", xp: 50, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1d4+2"],
      ["monster-sting-damage", "Sting Damage", "2d4", { condition: "Poisoned/Unconscious" }],
    ]
  },
  {
    threatId: "rat", name: "SRD Rat",
    stats: { hp: { current: 1, max: 1 }, armorClass: 10, challengeRating: "0", xp: 10, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1"],
    ]
  },
  {
    threatId: "raven", name: "SRD Raven",
    stats: { hp: { current: 2, max: 2 }, armorClass: 12, challengeRating: "0", xp: 10, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-beak-damage", "Beak Damage", "1"],
    ]
  },
  {
    threatId: "swarm-of-bats", name: "SRD Swarm of Bats",
    stats: { hp: { current: 11, max: 11 }, armorClass: 12, challengeRating: "1/4", xp: 50 },
    traits: ["Damage Resistances", "Condition Immunities", "Swarm"],
    rolls: [
      ["monster-bites-damage", "Bites Damage", "2d4", { summary: expect.stringContaining("Bloodied") }],
    ]
  },
  {
    threatId: "swarm-of-insects", name: "SRD Swarm of Insects",
    stats: { hp: { current: 19, max: 19 }, armorClass: 11, challengeRating: "1/2", xp: 100 },
    rolls: [
      ["monster-bites-damage", "Bites Damage", "2d4+1", { damageType: "poison", summary: expect.stringContaining("Bloodied") }],
    ]
  },
  {
    threatId: "swarm-of-piranhas", name: "SRD Swarm of Piranhas",
    stats: { hp: { current: 28, max: 28 }, armorClass: 13, challengeRating: "1", xp: 200 },
    traits: ["Damage Resistances", "Condition Immunities", "Swarm", "Water Breathing"],
    rolls: [
      ["monster-bites-damage", "Bites Damage", "2d4+3", { summary: expect.stringContaining("Advantage") }],
    ]
  },
  {
    threatId: "swarm-of-rats", name: "SRD Swarm of Rats",
    stats: { hp: { current: 14, max: 14 }, armorClass: 10, challengeRating: "1/4", xp: 50 },
    rolls: [
      ["monster-bites-damage", "Bites Damage", "2d4", { summary: expect.stringContaining("Bloodied") }],
    ]
  },
  {
    threatId: "swarm-of-ravens", name: "SRD Swarm of Ravens",
    stats: { hp: { current: 11, max: 11 }, armorClass: 12, challengeRating: "1/4", xp: 50, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-beaks-damage", "Beaks Damage", "1d6+2", { summary: expect.stringContaining("Bloodied") }],
    ]
  },
  {
    threatId: "swarm-of-venomous-snakes", name: "SRD Swarm of Venomous Snakes",
    stats: { hp: { current: 36, max: 36 }, armorClass: 14, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-bites-damage", "Bites Damage", "1d8+4+3d6", { damageType: "piercing/poison", summary: expect.stringContaining("Bloodied") }],
    ]
  },
  {
    threatId: "reef-shark", name: "SRD Reef Shark",
    stats: { hp: { current: 22, max: 22 }, armorClass: 12, challengeRating: "1/2", xp: 100, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "2d4+2"],
    ]
  },
  {
    threatId: "rhinoceros", name: "SRD Rhinoceros",
    stats: { hp: { current: 45, max: 45 }, armorClass: 13, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-gore-damage", "Gore Damage", "2d8+5", { condition: "Prone" }],
    ]
  },
  {
    threatId: "riding-horse", name: "SRD Riding Horse",
    stats: { hp: { current: 13, max: 13 }, armorClass: 11, challengeRating: "1/4", xp: 50 },
    rolls: [
      ["monster-hooves-damage", "Hooves Damage", "1d8+3"],
    ]
  },
  {
    threatId: "roc", name: "SRD Roc",
    stats: { hp: { current: 248, max: 248 }, armorClass: 15, challengeRating: "11", xp: 7200, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-talons-damage", "Talons Damage", "4d6+9", { condition: "Grappled/Restrained" }],
      ["monster-swoop-effect", "Swoop Effect", "0"],
    ]
  },
  {
    threatId: "roper", name: "SRD Roper",
    stats: { hp: { current: 93, max: 93 }, armorClass: 20, challengeRating: "5", xp: 1800, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "3d8+4"],
      ["monster-tentacle-attack", "Tentacle Attack", "1d20+7"],
      ["monster-tentacle-effect", "Tentacle Effect", "0", { condition: "Grappled/Poisoned" }],
      ["monster-reel-effect", "Reel Effect", "0"],
    ]
  },
  {
    threatId: "saber-toothed-tiger", name: "SRD Saber-Toothed Tiger",
    stats: { hp: { current: 52, max: 52 }, armorClass: 13, challengeRating: "2", xp: 450, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-rend-damage", "Rend Damage", "2d6+4"],
      ["monster-nimble-escape-effect", "Nimble Escape Effect", "0"],
    ]
  },
  {
    threatId: "scorpion", name: "SRD Scorpion",
    stats: { hp: { current: 1, max: 1 }, armorClass: 11, challengeRating: "0", xp: 10 },
    rolls: [
      ["monster-sting-damage", "Sting Damage", "1+1d6"],
    ]
  },
  {
    threatId: "seahorse", name: "SRD Seahorse",
    stats: { hp: { current: 1, max: 1 }, armorClass: 12, challengeRating: "0", xp: 0, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-bubble-dash-effect", "Bubble Dash Effect", "0"],
    ]
  },
  {
    threatId: "spider", name: "SRD Spider",
    stats: { hp: { current: 1, max: 1 }, armorClass: 12, challengeRating: "0", xp: 10, skillProficiencies: ["stealth"] },
    traits: ["Spider Climb", "Web Walker"],
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1+1d4"],
    ]
  },
  {
    threatId: "tiger", name: "SRD Tiger",
    stats: { hp: { current: 30, max: 30 }, armorClass: 13, challengeRating: "1", xp: 200, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-rend-damage", "Rend Damage", "2d6+3", { condition: "Prone" }],
      ["monster-nimble-escape-effect", "Nimble Escape Effect", "0"],
    ]
  },
  {
    threatId: "triceratops", name: "SRD Triceratops",
    stats: { hp: { current: 114, max: 114 }, armorClass: 14, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-gore-damage", "Gore Damage", "2d12+6", { condition: "Prone" }],
    ]
  },
  {
    threatId: "tyrannosaurus-rex", name: "SRD Tyrannosaurus Rex",
    stats: { hp: { current: 136, max: 136 }, armorClass: 13, challengeRating: "8", xp: 3900, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "4d12+7", { condition: "Grappled/Restrained" }],
      ["monster-tail-damage", "Tail Damage", "4d8+7", { condition: "Prone" }],
    ]
  },
  {
    threatId: "venomous-snake", name: "SRD Venomous Snake",
    stats: { hp: { current: 5, max: 5 }, armorClass: 12, challengeRating: "1/8", xp: 25 },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1d4+2+1d6"],
    ]
  },
  {
    threatId: "vulture", name: "SRD Vulture",
    stats: { hp: { current: 5, max: 5 }, armorClass: 10, challengeRating: "0", xp: 10, skillProficiencies: ["perception"] },
    traits: ["Pack Tactics"],
    rolls: [
      ["monster-beak-damage", "Beak Damage", "1d4"],
    ]
  },
  {
    threatId: "warhorse", name: "SRD Warhorse",
    stats: { hp: { current: 19, max: 19 }, armorClass: 11, challengeRating: "1/2", xp: 100 },
    rolls: [
      ["monster-hooves-damage", "Hooves Damage", "2d4+4", { condition: "Prone" }],
    ]
  },
  {
    threatId: "weasel", name: "SRD Weasel",
    stats: { hp: { current: 1, max: 1 }, armorClass: 13, challengeRating: "0", xp: 10, skillProficiencies: ["acrobatics", "perception", "stealth"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1"],
    ]
  },
  {
    threatId: "wight", name: "SRD Wight",
    stats: { hp: { current: 82, max: 82 }, armorClass: 14, challengeRating: "3", xp: 700, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-necrotic-sword-damage", "Necrotic Sword Damage", "1d8+2+1d8"],
      ["monster-life-drain-damage", "Life Drain Damage", "1d8+2", { save: expect.objectContaining({ ability: "constitution", dc: 13 }) }],
    ]
  },
  {
    threatId: "will-o-wisp", name: "SRD Will-o'-Wisp",
    stats: { hp: { current: 27, max: 27 }, armorClass: 19, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-shock-damage", "Shock Damage", "2d8+2"],
      ["monster-consume-life-effect", "Consume Life Effect", "0"],
      ["monster-vanish-effect", "Vanish Effect", "0"],
    ]
  },
  {
    threatId: "winter-wolf", name: "SRD Winter Wolf",
    stats: { hp: { current: 75, max: 75 }, armorClass: 13, challengeRating: "3", xp: 700, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "2d6+4", { condition: "Prone" }],
      ["monster-cold-breath-damage", "Cold Breath Damage", "4d8", { recharge: "5-6" }],
    ]
  },
  {
    threatId: "worg", name: "SRD Worg",
    stats: { hp: { current: 26, max: 26 }, armorClass: 13, challengeRating: "1/2", xp: 100, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1d8+3"],
    ]
  },
  {
    threatId: "ogre-zombie", name: "SRD Ogre Zombie",
    stats: { hp: { current: 85, max: 85 }, armorClass: 8, challengeRating: "2", xp: 450 },
    traits: ["Undead Fortitude"],
    rolls: [
      ["monster-slam-damage", "Slam Damage", "2d8+4"],
    ]
  },
  {
    threatId: "scout", name: "SRD Scout",
    stats: { hp: { current: 16, max: 16 }, armorClass: 13, challengeRating: "1/2", xp: 100, skillProficiencies: ["nature", "perception", "stealth", "survival"] },
    rolls: [
      ["monster-shortsword-damage", "Shortsword Damage", "1d6+2"],
      ["monster-longbow-damage", "Longbow Damage", "1d8+2"],
    ]
  },
  {
    threatId: "sea-hag", name: "SRD Sea Hag",
    stats: { hp: { current: 52, max: 52 }, armorClass: 14, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-claw-damage", "Claw Damage", "2d6+3"],
      ["monster-death-glare-damage", "Death Glare Damage", "3d8"],
      ["monster-illusory-appearance-effect", "Illusory Appearance Effect", "0"],
    ]
  },
  {
    threatId: "mummy", name: "SRD Mummy",
    stats: { hp: { current: 58, max: 58 }, armorClass: 11, challengeRating: "3", xp: 700 },
    rolls: [
      ["monster-rotting-fist-attack", "Rotting Fist Attack", "1d20+5"],
      ["monster-rotting-fist-damage", "Rotting Fist Damage", "1d10+3+3d6"],
      ["monster-dreadful-glare-effect", "Dreadful Glare Effect", "0", { effectType: "condition", action: "action", range: "60 ft.", save: { ability: "wisdom", dc: 11 }, condition: "Frightened" }],
    ]
  },
  {
    threatId: "young-blue-dragon", name: "SRD Young Blue Dragon",
    stats: { hp: { current: 152, max: 152 }, armorClass: 18, challengeRating: "9", xp: 5000 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+9"],
      ["monster-rend-damage", "Rend Damage", "2d6+5+1d10"],
      ["monster-lightning-breath-damage", "Lightning Breath Damage", "10d10", { action: "action", range: "60-foot line", damageType: "lightning", save: { ability: "dexterity", dc: 16, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "adult-blue-dragon", name: "SRD Adult Blue Dragon",
    stats: { hp: { current: 212, max: 212 }, armorClass: 19, challengeRating: "16", xp: 15000 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+12"],
      ["monster-rend-damage", "Rend Damage", "2d8+7+1d10"],
      ["monster-lightning-breath-damage", "Lightning Breath Damage", "11d10", { action: "action", range: "90-foot line", damageType: "lightning", save: { ability: "dexterity", dc: 19, success: "half" }, recharge: "5-6" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0", { summary: expect.stringContaining("Sonic Boom") }],
    ]
  },
  {
    threatId: "young-green-dragon", name: "SRD Young Green Dragon",
    stats: { hp: { current: 136, max: 136 }, armorClass: 18, challengeRating: "8", xp: 3900 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+7"],
      ["monster-rend-damage", "Rend Damage", "2d6+4+2d6"],
      ["monster-poison-breath-damage", "Poison Breath Damage", "12d6", { action: "action", range: "30-foot cone", damageType: "poison", save: { ability: "constitution", dc: 14, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "adult-green-dragon", name: "SRD Adult Green Dragon",
    stats: { hp: { current: 207, max: 207 }, armorClass: 19, challengeRating: "15", xp: 13000 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+11"],
      ["monster-rend-damage", "Rend Damage", "2d8+6+2d6"],
      ["monster-poison-breath-damage", "Poison Breath Damage", "16d6", { action: "action", range: "60-foot cone", damageType: "poison", save: { ability: "constitution", dc: 18, success: "half" }, recharge: "5-6" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0", { summary: expect.stringContaining("Noxious Miasma") }],
    ]
  },
  {
    threatId: "young-black-dragon", name: "SRD Young Black Dragon",
    stats: { hp: { current: 127, max: 127 }, armorClass: 18, challengeRating: "7", xp: 2900 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+7"],
      ["monster-rend-damage", "Rend Damage", "2d4+4+1d6"],
      ["monster-acid-breath-damage", "Acid Breath Damage", "14d6", { action: "action", range: "30-foot line", damageType: "acid", save: { ability: "dexterity", dc: 14, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "adult-black-dragon", name: "SRD Adult Black Dragon",
    stats: { hp: { current: 195, max: 195 }, armorClass: 19, challengeRating: "14", xp: 11500 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+11"],
      ["monster-rend-damage", "Rend Damage", "2d6+6+1d8"],
      ["monster-acid-breath-damage", "Acid Breath Damage", "12d8", { action: "action", range: "60-foot line", damageType: "acid", save: { ability: "dexterity", dc: 18, success: "half" }, recharge: "5-6" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0", { summary: expect.stringContaining("Cloud of Insects") }],
    ]
  },
  {
    threatId: "young-white-dragon", name: "SRD Young White Dragon",
    stats: { hp: { current: 123, max: 123 }, armorClass: 17, challengeRating: "6", xp: 2300 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+7"],
      ["monster-rend-damage", "Rend Damage", "2d4+4+1d4"],
      ["monster-cold-breath-damage", "Cold Breath Damage", "9d8", { action: "action", range: "30-foot cone", damageType: "cold", save: { ability: "constitution", dc: 15, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "adult-white-dragon", name: "SRD Adult White Dragon",
    stats: { hp: { current: 200, max: 200 }, armorClass: 18, challengeRating: "13", xp: 10000 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+11"],
      ["monster-rend-damage", "Rend Damage", "2d6+6+1d8"],
      ["monster-cold-breath-damage", "Cold Breath Damage", "12d8", { action: "action", range: "60-foot cone", damageType: "cold", save: { ability: "constitution", dc: 19, success: "half" }, recharge: "5-6" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0", { summary: expect.stringContaining("Freezing Burst") }],
    ]
  },
  {
    threatId: "young-red-dragon", name: "SRD Young Red Dragon",
    stats: { hp: { current: 178, max: 178 }, armorClass: 18, challengeRating: "10", xp: 5900 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+10"],
      ["monster-rend-damage", "Rend Damage", "2d6+6+1d6"],
      ["monster-fire-breath-damage", "Fire Breath Damage", "16d6", { action: "action", range: "30-foot cone", damageType: "fire", save: { ability: "dexterity", dc: 17, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "adult-red-dragon", name: "SRD Adult Red Dragon",
    stats: { hp: { current: 256, max: 256 }, armorClass: 19, challengeRating: "17", xp: 18000 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+14"],
      ["monster-rend-damage", "Rend Damage", "1d10+8+2d4"],
      ["monster-fire-breath-damage", "Fire Breath Damage", "17d6", { action: "action", range: "60-foot cone", damageType: "fire", save: { ability: "dexterity", dc: 21, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "remorhaz", name: "SRD Remorhaz",
    stats: { hp: { current: 195, max: 195 }, armorClass: 17, challengeRating: "11", xp: 7200 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+11"],
      ["monster-bite-damage", "Bite Damage", "2d10+7+4d6"],
      ["monster-swallow-damage", "Swallow Damage", "3d6+3d6", { action: "bonusAction", range: "one Large or smaller Grappled creature", damageType: "acid/fire", save: { ability: "strength", dc: 19 } }],
    ]
  },
  {
    threatId: "purple-worm", name: "SRD Purple Worm",
    stats: { hp: { current: 247, max: 247 }, armorClass: 18, challengeRating: "15", xp: 13000 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+14"],
      ["monster-bite-damage", "Bite Damage", "3d8+9"],
      ["monster-tail-stinger-attack", "Tail Stinger Attack", "1d20+14"],
      ["monster-tail-stinger-damage", "Tail Stinger Damage", "2d6+9+10d6"],
      ["monster-swallow-damage", "Swallow Damage", "5d6", { action: "bonusAction", range: "one Large or smaller Grappled creature", damageType: "acid", save: { ability: "strength", dc: 19 } }],
    ]
  },
  {
    threatId: "mummy-lord", name: "SRD Mummy Lord",
    stats: { hp: { current: 187, max: 187 }, armorClass: 17, challengeRating: "15", xp: 13000 },
    rolls: [
      ["monster-rotting-fist-attack", "Rotting Fist Attack", "1d20+9"],
      ["monster-rotting-fist-damage", "Rotting Fist Damage", "2d10+4+3d6"],
      ["monster-channel-negative-energy-attack", "Channel Negative Energy Attack", "1d20+9"],
      ["monster-channel-negative-energy-damage", "Channel Negative Energy Damage", "6d6+4"],
      ["monster-dreadful-glare-damage", "Dreadful Glare Damage", "6d6+4", { action: "action", range: "60 ft.", damageType: "psychic", save: { ability: "wisdom", dc: 17 }, condition: "Paralyzed" }],
    ]
  },
  {
    threatId: "hobgoblin-captain", name: "SRD Hobgoblin Captain",
    stats: { hp: { current: 58, max: 58 }, armorClass: 17, challengeRating: "3", xp: 700 },
    traits: ["Aura of Authority"],
    rolls: [
      ["monster-greatsword-attack", "Greatsword Attack", "1d20+4", { range: "reach 5 ft." }],
      ["monster-greatsword-damage", "Greatsword Damage", "2d6+2+1d6", { damageType: "slashing/poison" }],
      ["monster-longbow-attack", "Longbow Attack", "1d20+4", { range: "150/600 ft." }],
      ["monster-longbow-damage", "Longbow Damage", "1d8+2+2d4", { damageType: "piercing/poison" }],
    ]
  },
  {
    threatId: "lich", name: "SRD Lich",
    stats: { hp: { current: 315, max: 315 }, armorClass: 20, challengeRating: "21", xp: 33000 },
    rolls: [
      ["monster-eldritch-burst-attack", "Eldritch Burst Attack", "1d20+12", { range: "reach 5 ft. or range 120 ft." }],
      ["monster-eldritch-burst-damage", "Eldritch Burst Damage", "4d12+5", { damageType: "force" }],
      ["monster-paralyzing-touch-attack", "Paralyzing Touch Attack", "1d20+12"],
      ["monster-paralyzing-touch-damage", "Paralyzing Touch Damage", "3d6+5", { action: "action", range: "reach 5 ft.", damageType: "cold", condition: "Paralyzed" }],
      ["monster-deathly-teleport-damage", "Deathly Teleport Damage", "2d10"],
      ["monster-disrupt-life-damage", "Disrupt Life Damage", "9d6", { action: "action", range: "20-foot emanation", damageType: "necrotic", save: { ability: "constitution", dc: 20, success: "half" } }],
      ["monster-frightening-gaze-effect", "Frightening Gaze Effect", "0", { effectType: "condition", action: "action", range: "Fear spell", save: { ability: "wisdom", dc: 20 }, condition: "Frightened" }],
    ]
  },
  {
    threatId: "vampire-spawn", name: "SRD Vampire Spawn",
    stats: { hp: { current: 90, max: 90 }, armorClass: 16, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-claw-attack", "Claw Attack", "1d20+6"],
      ["monster-claw-damage", "Claw Damage", "2d4+3", { action: "action", range: "reach 5 ft.", damageType: "slashing", condition: "Grappled" }],
      ["monster-bite-damage", "Bite Damage", "1d4+3+3d6", { action: "action", range: "5 ft.; willing, Grappled, Incapacitated, or Restrained creature", damageType: "piercing/necrotic", save: { ability: "constitution", dc: 14 } }],
    ]
  },
  {
    threatId: "vampire", name: "SRD Vampire",
    stats: { hp: { current: 195, max: 195 }, armorClass: 16, challengeRating: "13", xp: 10000 },
    rolls: [
      ["monster-grave-strike-attack", "Grave Strike Attack", "1d20+9"],
      ["monster-grave-strike-damage", "Grave Strike Damage", "1d8+4+2d6", { action: "action", range: "reach 5 ft.", damageType: "bludgeoning/necrotic", condition: "Grappled" }],
      ["monster-bite-damage", "Bite Damage", "1d4+4+3d8", { action: "action", range: "5 ft.; willing, Grappled, Incapacitated, or Restrained creature", damageType: "piercing/necrotic", save: { ability: "constitution", dc: 17 } }],
      ["monster-charm-effect", "Charm Effect", "0", { effectType: "condition", action: "bonusAction", range: "30 ft.", save: { ability: "wisdom", dc: 17 }, condition: "Charmed", recharge: "5-6" }],
    ]
  },
  {
    threatId: "medusa", name: "SRD Medusa",
    stats: { hp: { current: 127, max: 127 }, armorClass: 15, challengeRating: "6", xp: 2300 },
    rolls: [
      ["monster-claw-attack", "Claw Attack", "1d20+6"],
      ["monster-claw-damage", "Claw Damage", "2d6+3"],
      ["monster-snake-hair-attack", "Snake Hair Attack", "1d20+6"],
      ["monster-snake-hair-damage", "Snake Hair Damage", "1d4+3+4d6"],
      ["monster-poison-ray-attack", "Poison Ray Attack", "1d20+5"],
      ["monster-poison-ray-damage", "Poison Ray Damage", "2d8+2"],
      ["monster-petrifying-gaze-effect", "Petrifying Gaze Effect", "0", { effectType: "condition", action: "bonusAction", range: "30-foot cone", save: { ability: "constitution", dc: 13 }, condition: "Restrained", recharge: "5-6" }],
    ]
  },
  {
    threatId: "hydra", name: "SRD Hydra",
    stats: { hp: { current: 184, max: 184 }, armorClass: 15, challengeRating: "8", xp: 3900 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+8"],
      ["monster-bite-damage", "Bite Damage", "1d10+5"],
    ]
  },
  {
    threatId: "wyvern", name: "SRD Wyvern",
    stats: { hp: { current: 127, max: 127 }, armorClass: 14, challengeRating: "6", xp: 2300 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+7"],
      ["monster-bite-damage", "Bite Damage", "2d8+4"],
      ["monster-sting-attack", "Sting Attack", "1d20+7"],
      ["monster-sting-damage", "Sting Damage", "2d6+4+7d6", { action: "action", range: "reach 10 ft.", damageType: "piercing/poison", condition: "Poisoned" }],
    ]
  },
  {
    threatId: "gelatinous-cube", name: "SRD Gelatinous Cube",
    stats: { hp: { current: 63, max: 63 }, armorClass: 6, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-pseudopod-attack", "Pseudopod Attack", "1d20+4"],
      ["monster-pseudopod-damage", "Pseudopod Damage", "3d6+2"],
      ["monster-engulf-damage", "Engulf Damage", "3d6", { action: "action", range: "Speed", damageType: "acid", save: { ability: "dexterity", dc: 12, success: "half" }, condition: "Restrained" }],
    ]
  },
  {
    threatId: "ghast", name: "SRD Ghast",
    stats: { hp: { current: 36, max: 36 }, armorClass: 13, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+5"],
      ["monster-bite-damage", "Bite Damage", "1d8+3+2d8"],
      ["monster-claw-attack", "Claw Attack", "1d20+5"],
      ["monster-claw-damage", "Claw Damage", "2d6+3", { action: "action", range: "reach 5 ft.", damageType: "slashing", save: { ability: "constitution", dc: 10 }, condition: "Paralyzed" }],
    ]
  },
  {
    threatId: "sphinx-of-wonder", name: "SRD Sphinx of Wonder",
    stats: { hp: { current: 24, max: 24 }, armorClass: 13, challengeRating: "1", xp: 200, skillProficiencies: ["arcana", "religion", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+5"],
      ["monster-rend-damage", "Rend Damage", "1d4+3+2d6"],
      ["monster-burst-of-ingenuity-effect", "Burst of Ingenuity Effect", "0", { action: "reaction" }],
    ]
  },
  {
    threatId: "sphinx-of-lore", name: "SRD Sphinx of Lore",
    stats: { hp: { current: 170, max: 170 }, armorClass: 17, challengeRating: "11", xp: 7200, skillProficiencies: ["arcana", "history", "perception", "religion"] },
    rolls: [
      ["monster-claw-attack", "Claw Attack", "1d20+8"],
      ["monster-claw-damage", "Claw Damage", "3d6+4"],
      ["monster-mind-rending-roar-damage", "Mind-Rending Roar Damage", "10d6", { save: { ability: "wisdom", dc: 16 }, condition: "Incapacitated", recharge: "5-6" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "sphinx-of-valor", name: "SRD Sphinx of Valor",
    stats: { hp: { current: 199, max: 199 }, armorClass: 17, challengeRating: "17", xp: 18000, skillProficiencies: ["arcana", "perception", "religion"] },
    rolls: [
      ["monster-claw-attack", "Claw Attack", "1d20+12"],
      ["monster-claw-damage", "Claw Damage", "4d6+6"],
      ["monster-roar-damage", "Roar Damage", "8d10", { save: { ability: "constitution", dc: 20, success: "half" }, condition: "Frightened/Paralyzed/Prone", recharge: "3/day" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "wraith", name: "SRD Wraith",
    stats: { hp: { current: 67, max: 67 }, armorClass: 13, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-life-drain-attack", "Life Drain Attack", "1d20+6"],
      ["monster-life-drain-damage", "Life Drain Damage", "4d8+3", { action: "action", range: "reach 5 ft.", damageType: "necrotic", summary: expect.stringContaining("Hit Point maximum decreases") }],
      ["monster-create-specter-effect", "Create Specter Effect", "0", { effectType: "utility", action: "action", range: "10 ft.; Humanoid corpse dead no longer than 1 minute", effects: expect.arrayContaining([expect.stringContaining("Raises a Specter")]) }],
    ]
  },
  {
    threatId: "air-elemental", name: "SRD Air Elemental",
    stats: { hp: { current: 90, max: 90 }, armorClass: 15, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-thunderous-slam-attack", "Thunderous Slam Attack", "1d20+8"],
      ["monster-thunderous-slam-damage", "Thunderous Slam Damage", "2d8+5"],
      ["monster-whirlwind-damage", "Whirlwind Damage", "4d10+2", { action: "action", damageType: "thunder", save: { ability: "strength", dc: 13, success: "half" }, condition: "Prone", recharge: "4-6" }],
    ]
  },
  {
    threatId: "earth-elemental", name: "SRD Earth Elemental",
    stats: { hp: { current: 147, max: 147 }, armorClass: 17, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-slam-attack", "Slam Attack", "1d20+8"],
      ["monster-slam-damage", "Slam Damage", "2d8+5"],
      ["monster-rock-launch-damage", "Rock Launch Damage", "1d6+5", { action: "action", range: "60 ft.", damageType: "bludgeoning", condition: "Prone" }],
    ]
  },
  {
    threatId: "fire-elemental", name: "SRD Fire Elemental",
    stats: { hp: { current: 93, max: 93 }, armorClass: 13, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-burn-attack", "Burn Attack", "1d20+6"],
      ["monster-burn-damage", "Burn Damage", "2d6+3", { action: "action", range: "reach 5 ft.", damageType: "fire", summary: expect.stringContaining("starts burning") }],
    ]
  },
  {
    threatId: "water-elemental", name: "SRD Water Elemental",
    stats: { hp: { current: 114, max: 114 }, armorClass: 14, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-slam-attack", "Slam Attack", "1d20+7"],
      ["monster-slam-damage", "Slam Damage", "2d8+4", { action: "action", range: "reach 5 ft.", damageType: "bludgeoning", condition: "Prone" }],
      ["monster-whelm-damage", "Whelm Damage", "4d8+4", { action: "action", range: "elemental's space", damageType: "bludgeoning", save: { ability: "strength", dc: 15, success: "half" }, condition: "Grappled", recharge: "4-6" }],
    ]
  },
  {
    threatId: "basilisk", name: "SRD Basilisk",
    stats: { hp: { current: 52, max: 52 }, armorClass: 15, challengeRating: "3", xp: 700 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+5"],
      ["monster-bite-damage", "Bite Damage", "2d6+3+2d6"],
      ["monster-petrifying-gaze-effect", "Petrifying Gaze Effect", "0", { effectType: "condition", action: "bonusAction", range: "30-foot Cone", save: { ability: "constitution", dc: 12 }, condition: "Restrained", recharge: "4-6" }],
    ]
  },
  {
    threatId: "cockatrice", name: "SRD Cockatrice",
    stats: { hp: { current: 22, max: 22 }, armorClass: 11, challengeRating: "1/2", xp: 100 },
    rolls: [
      ["monster-petrifying-bite-attack", "Petrifying Bite Attack", "1d20+3"],
      ["monster-petrifying-bite-damage", "Petrifying Bite Damage", "1d4+1", { action: "action", range: "reach 5 ft.", damageType: "piercing", save: { ability: "constitution", dc: 11 }, condition: "Restrained", summary: expect.stringContaining("24 hours") }],
    ]
  },
  {
    threatId: "manticore", name: "SRD Manticore",
    stats: { hp: { current: 68, max: 68 }, armorClass: 14, challengeRating: "3", xp: 700 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+5"],
      ["monster-rend-damage", "Rend Damage", "1d8+3"],
      ["monster-tail-spike-attack", "Tail Spike Attack", "1d20+5"],
      ["monster-tail-spike-damage", "Tail Spike Damage", "1d8+3"],
    ]
  },
  {
    threatId: "minotaur-of-baphomet", name: "SRD Minotaur of Baphomet",
    stats: { hp: { current: 85, max: 85 }, armorClass: 14, challengeRating: "3", xp: 700 },
    rolls: [
      ["monster-abyssal-glaive-attack", "Abyssal Glaive Attack", "1d20+6"],
      ["monster-abyssal-glaive-damage", "Abyssal Glaive Damage", "1d12+4+3d6"],
      ["monster-gore-attack", "Gore Attack", "1d20+6"],
      ["monster-gore-damage", "Gore Damage", "4d6+4", { action: "action", range: "reach 5 ft.", damageType: "piercing", condition: "Prone", recharge: "5-6", summary: expect.stringContaining("extra 3d6") }],
    ]
  },
  {
    threatId: "rust-monster", name: "SRD Rust Monster",
    stats: { hp: { current: 33, max: 33 }, armorClass: 14, challengeRating: "1/2", xp: 100 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+3"],
      ["monster-bite-damage", "Bite Damage", "1d8+1"],
      ["monster-antennae-effect", "Antennae Effect", "0", { effectType: "utility", action: "action", save: { ability: "dexterity", dc: 11 }, effects: expect.arrayContaining([expect.stringContaining("-1 penalty")]) }],
    ]
  },
  {
    threatId: "sahuagin-warrior", name: "SRD Sahuagin Warrior",
    stats: { hp: { current: 22, max: 22 }, armorClass: 12, challengeRating: "1/2", xp: 100 },
    rolls: [
      ["monster-claw-attack", "Claw Attack", "1d20+3"],
      ["monster-claw-damage", "Claw Damage", "1d6+1"],
      ["monster-aquatic-charge-effect", "Aquatic Charge Effect", "0", { effectType: "utility", action: "bonusAction", range: "Swim Speed" }],
    ]
  },
  {
    threatId: "salamander", name: "SRD Salamander",
    stats: { hp: { current: 90, max: 90 }, armorClass: 15, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-flame-spear-attack", "Flame Spear Attack", "1d20+7"],
      ["monster-flame-spear-damage", "Flame Spear Damage", "2d8+4+2d6"],
      ["monster-constrict-damage", "Constrict Damage", "2d6+4+2d6", { save: { ability: "strength", dc: 15 }, condition: "Grappled", summary: expect.stringContaining("Restrained") }],
    ]
  },
  {
    threatId: "satyr", name: "SRD Satyr",
    stats: { hp: { current: 31, max: 31 }, armorClass: 13, challengeRating: "1/2", xp: 100 },
    rolls: [
      ["monster-hooves-attack", "Hooves Attack", "1d20+5"],
      ["monster-hooves-damage", "Hooves Damage", "1d4+3", { summary: expect.stringContaining("pushes") }],
      ["monster-mockery-damage", "Mockery Damage", "1d6+2", { save: { ability: "wisdom", dc: 12 } }],
    ]
  },
  {
    threatId: "shadow", name: "SRD Shadow",
    stats: { hp: { current: 27, max: 27 }, armorClass: 12, challengeRating: "1/2", xp: 100 },
    rolls: [
      ["monster-draining-swipe-attack", "Draining Swipe Attack", "1d20+4"],
      ["monster-draining-swipe-damage", "Draining Swipe Damage", "1d6+2", { summary: expect.stringContaining("Strength score decreases") }],
      ["monster-shadow-stealth-effect", "Shadow Stealth Effect", "0", { effectType: "utility", action: "bonusAction" }],
    ]
  },
  {
    threatId: "shambling-mound", name: "SRD Shambling Mound",
    stats: { hp: { current: 110, max: 110 }, armorClass: 15, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-charged-tendril-attack", "Charged Tendril Attack", "1d20+7"],
      ["monster-charged-tendril-damage", "Charged Tendril Damage", "1d6+4+2d4", { summary: expect.stringContaining("pulls") }],
      ["monster-engulf-damage", "Engulf Damage", "3d6", { save: { ability: "strength", dc: 15 }, condition: "Grappled", summary: expect.stringContaining("Blinded and Restrained") }],
    ]
  },
  {
    threatId: "shield-guardian", name: "SRD Shield Guardian",
    stats: { hp: { current: 142, max: 142 }, armorClass: 17, challengeRating: "7", xp: 2900 },
    rolls: [
      ["monster-fist-attack", "Fist Attack", "1d20+7"],
      ["monster-fist-damage", "Fist Damage", "2d6+4+2d6"],
      ["monster-protection-effect", "Protection Effect", "0", { effectType: "utility", action: "reaction" }],
    ]
  },
  {
    threatId: "brass-dragon-wyrmling", name: "SRD Brass Dragon Wyrmling",
    stats: { hp: { current: 22, max: 22 }, armorClass: 15, challengeRating: "1", xp: 200, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+4"],
      ["monster-fire-breath-damage", "Fire Breath Damage", "4d6"],
      ["monster-sleep-breath-effect", "Sleep Breath Effect", "0"],
    ]
  },
  {
    threatId: "young-brass-dragon", name: "SRD Young Brass Dragon",
    stats: { hp: { current: 110, max: 110 }, armorClass: 17, challengeRating: "6", xp: 2300, skillProficiencies: ["perception", "persuasion", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+7"],
      ["monster-fire-breath-damage", "Fire Breath Damage", "11d6"],
      ["monster-sleep-breath-effect", "Sleep Breath Effect", "0"],
    ]
  },
  {
    threatId: "adult-brass-dragon", name: "SRD Adult Brass Dragon",
    stats: { hp: { current: 172, max: 172 }, armorClass: 18, challengeRating: "13", xp: 10000, skillProficiencies: ["history", "perception", "persuasion", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+11"],
      ["monster-fire-breath-damage", "Fire Breath Damage", "10d8"],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "ancient-brass-dragon", name: "SRD Ancient Brass Dragon",
    stats: { hp: { current: 332, max: 332 }, armorClass: 20, challengeRating: "20", xp: 25000, skillProficiencies: ["history", "perception", "persuasion", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+14"],
      ["monster-fire-breath-damage", "Fire Breath Damage", "13d8"],
      ["monster-sleep-breath-effect", "Sleep Breath Effect", "0"],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "bronze-dragon-wyrmling", name: "SRD Bronze Dragon Wyrmling",
    stats: { hp: { current: 39, max: 39 }, armorClass: 15, challengeRating: "2", xp: 450, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+5"],
      ["monster-lightning-breath-damage", "Lightning Breath Damage", "3d10"],
      ["monster-repulsion-breath-effect", "Repulsion Breath Effect", "0"],
    ]
  },
  {
    threatId: "young-bronze-dragon", name: "SRD Young Bronze Dragon",
    stats: { hp: { current: 142, max: 142 }, armorClass: 17, challengeRating: "8", xp: 3900, skillProficiencies: ["insight", "perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+8"],
      ["monster-lightning-breath-damage", "Lightning Breath Damage", "9d10"],
      ["monster-repulsion-breath-effect", "Repulsion Breath Effect", "0"],
    ]
  },
  {
    threatId: "adult-bronze-dragon", name: "SRD Adult Bronze Dragon",
    stats: { hp: { current: 212, max: 212 }, armorClass: 18, challengeRating: "15", xp: 13000, skillProficiencies: ["insight", "perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+12"],
      ["monster-lightning-breath-damage", "Lightning Breath Damage", "10d10"],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "ancient-bronze-dragon", name: "SRD Ancient Bronze Dragon",
    stats: { hp: { current: 444, max: 444 }, armorClass: 22, challengeRating: "22", xp: 41000, skillProficiencies: ["insight", "perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+16"],
      ["monster-lightning-breath-damage", "Lightning Breath Damage", "15d10"],
      ["monster-repulsion-breath-effect", "Repulsion Breath Effect", "0"],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "copper-dragon-wyrmling", name: "SRD Copper Dragon Wyrmling",
    stats: { hp: { current: 22, max: 22 }, armorClass: 16, challengeRating: "1", xp: 200, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+4"],
      ["monster-acid-breath-damage", "Acid Breath Damage", "4d8"],
      ["monster-slowing-breath-effect", "Slowing Breath Effect", "0"],
    ]
  },
  {
    threatId: "young-copper-dragon", name: "SRD Young Copper Dragon",
    stats: { hp: { current: 119, max: 119 }, armorClass: 17, challengeRating: "7", xp: 2900, skillProficiencies: ["deception", "perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+7"],
      ["monster-acid-breath-damage", "Acid Breath Damage", "9d8"],
      ["monster-slowing-breath-effect", "Slowing Breath Effect", "0"],
    ]
  },
  {
    threatId: "adult-copper-dragon", name: "SRD Adult Copper Dragon",
    stats: { hp: { current: 184, max: 184 }, armorClass: 18, challengeRating: "14", xp: 11500, skillProficiencies: ["deception", "perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+11"],
      ["monster-acid-breath-damage", "Acid Breath Damage", "12d8"],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "ancient-copper-dragon", name: "SRD Ancient Copper Dragon",
    stats: { hp: { current: 367, max: 367 }, armorClass: 21, challengeRating: "21", xp: 33000, skillProficiencies: ["deception", "perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+15"],
      ["monster-acid-breath-damage", "Acid Breath Damage", "14d8"],
      ["monster-slowing-breath-effect", "Slowing Breath Effect", "0"],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "silver-dragon-wyrmling", name: "SRD Silver Dragon Wyrmling",
    stats: { hp: { current: 45, max: 45 }, armorClass: 17, challengeRating: "2", xp: 450, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+6"],
      ["monster-rend-damage", "Rend Damage", "1d10+4"],
      ["monster-cold-breath-damage", "Cold Breath Damage", "4d8", { save: { ability: "constitution", dc: 13, success: "half" }, recharge: "5-6" }],
      ["monster-paralyzing-breath-effect", "Paralyzing Breath Effect", "0", { condition: "Incapacitated/Paralyzed" }],
    ]
  },
  {
    threatId: "young-silver-dragon", name: "SRD Young Silver Dragon",
    stats: { hp: { current: 168, max: 168 }, armorClass: 18, challengeRating: "9", xp: 5000, skillProficiencies: ["history", "perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+10"],
      ["monster-rend-damage", "Rend Damage", "2d8+6"],
      ["monster-cold-breath-damage", "Cold Breath Damage", "11d8", { save: { ability: "constitution", dc: 17, success: "half" }, recharge: "5-6" }],
      ["monster-paralyzing-breath-effect", "Paralyzing Breath Effect", "0", { condition: "Incapacitated/Paralyzed" }],
    ]
  },
  {
    threatId: "adult-silver-dragon", name: "SRD Adult Silver Dragon",
    stats: { hp: { current: 216, max: 216 }, armorClass: 19, challengeRating: "16", xp: 15000, skillProficiencies: ["history", "perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+13"],
      ["monster-rend-damage", "Rend Damage", "2d8+8+1d8"],
      ["monster-cold-breath-damage", "Cold Breath Damage", "12d8", { save: { ability: "constitution", dc: 20, success: "half" }, recharge: "5-6" }],
      ["monster-paralyzing-breath-effect", "Paralyzing Breath Effect", "0", { condition: "Incapacitated/Paralyzed" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "ancient-silver-dragon", name: "SRD Ancient Silver Dragon",
    stats: { hp: { current: 468, max: 468 }, armorClass: 22, challengeRating: "23", xp: 50000, skillProficiencies: ["history", "perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+17"],
      ["monster-rend-damage", "Rend Damage", "2d8+10+2d8"],
      ["monster-cold-breath-damage", "Cold Breath Damage", "15d8", { save: { ability: "constitution", dc: 24, success: "half" }, recharge: "5-6" }],
      ["monster-paralyzing-breath-effect", "Paralyzing Breath Effect", "0", { condition: "Incapacitated/Paralyzed" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "solar", name: "SRD Solar",
    stats: { hp: { current: 297, max: 297 }, armorClass: 21, challengeRating: "21", xp: 33000, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-flying-sword-attack", "Flying Sword Attack", "1d20+15"],
      ["monster-flying-sword-damage", "Flying Sword Damage", "4d6+8+8d8", { damageType: "slashing/radiant" }],
      ["monster-slaying-bow-damage", "Slaying Bow Damage", "4d8+6+8d8", { condition: "Slain", save: { ability: "dexterity", dc: 21 } }],
      ["monster-divine-aid-effect", "Divine Aid Effect", "0", { action: "bonusAction" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0"],
    ]
  },
  {
    threatId: "sprite", name: "SRD Sprite",
    stats: { hp: { current: 10, max: 10 }, armorClass: 15, challengeRating: "1/4", xp: 50 },
    rolls: [
      ["monster-needle-sword-attack", "Needle Sword Attack", "1d20+6"],
      ["monster-needle-sword-damage", "Needle Sword Damage", "1d4+4"],
      ["monster-enchanting-bow-damage", "Enchanting Bow Damage", "1", { condition: "Charmed" }],
      ["monster-heart-sight-effect", "Heart Sight Effect", "0", { save: { ability: "charisma", dc: 10 } }],
      ["monster-invisibility-effect", "Invisibility Effect", "0"],
    ]
  },
  {
    threatId: "stone-giant", name: "SRD Stone Giant",
    stats: { hp: { current: 126, max: 126 }, armorClass: 17, challengeRating: "7", xp: 2900 },
    rolls: [
      ["monster-stone-club-attack", "Stone Club Attack", "1d20+9"],
      ["monster-stone-club-damage", "Stone Club Damage", "3d10+6"],
      ["monster-boulder-damage", "Boulder Damage", "2d8+6", { condition: "Prone" }],
      ["monster-deflect-missile-damage", "Deflect Missile Damage", "1d10+6", { action: "reaction", recharge: "5-6" }],
    ]
  },
  {
    threatId: "stone-golem", name: "SRD Stone Golem",
    stats: { hp: { current: 220, max: 220 }, armorClass: 18, challengeRating: "10", xp: 5900 },
    rolls: [
      ["monster-slam-attack", "Slam Attack", "1d20+10"],
      ["monster-slam-damage", "Slam Damage", "2d8+6+2d8"],
      ["monster-force-bolt-damage", "Force Bolt Damage", "4d10"],
      ["monster-slow-effect", "Slow Effect", "0", { action: "bonusAction", recharge: "5-6" }],
    ]
  },
  {
    threatId: "storm-giant", name: "SRD Storm Giant",
    stats: { hp: { current: 230, max: 230 }, armorClass: 16, challengeRating: "13", xp: 10000 },
    rolls: [
      ["monster-storm-sword-attack", "Storm Sword Attack", "1d20+14"],
      ["monster-storm-sword-damage", "Storm Sword Damage", "4d6+9+3d8"],
      ["monster-thunderbolt-damage", "Thunderbolt Damage", "2d12+9", { condition: "Blinded/Deafened" }],
      ["monster-lightning-storm-damage", "Lightning Storm Damage", "10d10", { save: { ability: "dexterity", dc: 18, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "succubus", name: "SRD Succubus",
    stats: { hp: { current: 71, max: 71 }, armorClass: 15, challengeRating: "4", xp: 1100 },
    rolls: [
      ["monster-fiendish-touch-attack", "Fiendish Touch Attack", "1d20+7"],
      ["monster-fiendish-touch-damage", "Fiendish Touch Damage", "2d10+5"],
      ["monster-charm-effect", "Charm Effect", "0"],
      ["monster-draining-kiss-damage", "Draining Kiss Damage", "3d8", { save: { ability: "constitution", dc: 15, success: "half" }, summary: expect.stringContaining("Hit Point maximum decreases") }],
      ["monster-shape-shift-effect", "Shape-Shift Effect", "0", { action: "bonusAction" }],
    ]
  },
  {
    threatId: "balor", name: "SRD Balor",
    stats: { hp: { current: 287, max: 287 }, armorClass: 19, challengeRating: "19", xp: 22000 },
    rolls: [
      ["monster-flame-whip-damage", "Flame Whip Damage", "3d6+8+5d6", { condition: "Prone", summary: expect.stringContaining("pulled up to 25 feet") }],
      ["monster-lightning-blade-damage", "Lightning Blade Damage", "3d8+8+4d10", { summary: expect.stringContaining("can't take Reactions") }],
      ["monster-teleport-effect", "Teleport Effect", "0"],
    ]
  },
  {
    threatId: "dretch", name: "SRD Dretch",
    stats: { hp: { current: 18, max: 18 }, armorClass: 11, challengeRating: "1/4", xp: 50 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+3"],
      ["monster-rend-damage", "Rend Damage", "1d6+1"],
      ["monster-fetid-cloud-effect", "Fetid Cloud Effect", "0", { save: { ability: "constitution", dc: 11 }, condition: "Poisoned", summary: expect.stringContaining("Once per day") }],
    ]
  },
  {
    threatId: "quasit", name: "SRD Quasit",
    stats: { hp: { current: 25, max: 25 }, armorClass: 13, challengeRating: "1", xp: 200 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+5"],
      ["monster-rend-damage", "Rend Damage", "1d4+3", { condition: "Poisoned", summary: expect.stringContaining("quasit's next turn") }],
      ["monster-invisibility-effect", "Invisibility Effect", "0"],
      ["monster-scare-effect", "Scare Effect", "0", { save: { ability: "wisdom", dc: 10 }, condition: "Frightened" }],
      ["monster-shape-shift-effect", "Shape-Shift Effect", "0"],
    ]
  },
  {
    threatId: "vrock", name: "SRD Vrock",
    stats: { hp: { current: 152, max: 152 }, armorClass: 15, challengeRating: "6", xp: 2300 },
    rolls: [
      ["monster-shred-attack", "Shred Attack", "1d20+6"],
      ["monster-shred-damage", "Shred Damage", "2d6+3+3d6"],
      ["monster-spores-damage", "Spores Damage", "1d10", { save: { ability: "constitution", dc: 15 }, condition: "Poisoned", recharge: "6", summary: expect.stringContaining("Holy Water") }],
      ["monster-stunning-screech-damage", "Stunning Screech Damage", "3d6", { save: { ability: "constitution", dc: 15 }, condition: "Stunned", summary: expect.stringContaining("Once per day") }],
    ]
  },
  {
    threatId: "lemure", name: "SRD Lemure",
    stats: { hp: { current: 9, max: 9 }, armorClass: 9, challengeRating: "0", xp: 10 },
    rolls: [
      ["monster-vile-slime-attack", "Vile Slime Attack", "1d20+2"],
      ["monster-vile-slime-damage", "Vile Slime Damage", "1d4"],
    ]
  },
  {
    threatId: "imp", name: "SRD Imp",
    stats: { hp: { current: 21, max: 21 }, armorClass: 13, challengeRating: "1", xp: 200 },
    rolls: [
      ["monster-sting-attack", "Sting Attack", "1d20+5"],
      ["monster-sting-damage", "Sting Damage", "1d6+3+2d6"],
      ["monster-invisibility-effect", "Invisibility Effect", "0"],
      ["monster-shape-shift-effect", "Shape-Shift Effect", "0"],
    ]
  },
  {
    threatId: "incubus", name: "SRD Incubus",
    stats: { hp: { current: 66, max: 66 }, armorClass: 15, challengeRating: "4", xp: 1100, skillProficiencies: ["deception", "insight", "perception", "persuasion", "stealth"] },
    rolls: [
      ["monster-restless-touch-attack", "Restless Touch Attack", "1d20+7"],
      ["monster-restless-touch-damage", "Restless Touch Damage", "3d6+5", { condition: "Cursed" }],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
      ["monster-nightmare-damage", "Nightmare Damage", "4d8", { condition: "Unconscious", recharge: "6" }],
    ]
  },
  {
    threatId: "invisible-stalker", name: "SRD Invisible Stalker",
    stats: { hp: { current: 97, max: 97 }, armorClass: 14, challengeRating: "6", xp: 2300, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-wind-swipe-attack", "Wind Swipe Attack", "1d20+7"],
      ["monster-wind-swipe-damage", "Wind Swipe Damage", "2d6+4"],
      ["monster-vortex-damage", "Vortex Damage", "1d8+3", { condition: "Grappled" }],
    ]
  },
  {
    threatId: "iron-golem", name: "SRD Iron Golem",
    stats: { hp: { current: 252, max: 252 }, armorClass: 20, challengeRating: "16", xp: 15000 },
    rolls: [
      ["monster-bladed-arm-attack", "Bladed Arm Attack", "1d20+12"],
      ["monster-bladed-arm-damage", "Bladed Arm Damage", "3d8+7+3d6"],
      ["monster-fiery-bolt-damage", "Fiery Bolt Damage", "8d8"],
      ["monster-poison-breath-damage", "Poison Breath Damage", "10d10", { save: { ability: "constitution", dc: 18, success: "half" }, recharge: "6" }],
    ]
  },
  {
    threatId: "kobold-warrior", name: "SRD Kobold Warrior",
    stats: { hp: { current: 7, max: 7 }, armorClass: 14, challengeRating: "1/8", xp: 25 },
    rolls: [
      ["monster-dagger-attack", "Dagger Attack", "1d20+4"],
      ["monster-dagger-damage", "Dagger Damage", "1d4+2"],
    ]
  },
  {
    threatId: "kraken", name: "SRD Kraken",
    stats: { hp: { current: 481, max: 481 }, armorClass: 18, challengeRating: "23", xp: 50000, skillProficiencies: ["history", "perception"] },
    rolls: [
      ["monster-tentacle-attack", "Tentacle Attack", "1d20+17"],
      ["monster-tentacle-damage", "Tentacle Damage", "4d6+10", { condition: "Grappled/Restrained" }],
      ["monster-fling-damage", "Fling Damage", "4d8", { save: { ability: "dexterity", dc: 25, success: "half" }, condition: "Prone" }],
      ["monster-lightning-strike-damage", "Lightning Strike Damage", "6d10", { save: { ability: "dexterity", dc: 23, success: "half" } }],
      ["monster-swallow-damage", "Swallow Damage", "3d8+10+7d6", { save: { ability: "dexterity", dc: 25 }, condition: "Restrained" }],
      ["monster-storm-bolt-damage", "Storm Bolt Damage", "6d10"],
      ["monster-toxic-ink-effect", "Toxic Ink Effect", "0", { save: { ability: "constitution", dc: 23 }, condition: "Blinded/Poisoned" }],
    ]
  },
  {
    threatId: "lamia", name: "SRD Lamia",
    stats: { hp: { current: 97, max: 97 }, armorClass: 13, challengeRating: "4", xp: 1100, skillProficiencies: ["deception", "insight", "stealth"] },
    rolls: [
      ["monster-claw-attack", "Claw Attack", "1d20+5"],
      ["monster-claw-damage", "Claw Damage", "1d8+3+2d6"],
      ["monster-corrupting-touch-damage", "Corrupting Touch Damage", "3d8", { save: { ability: "wisdom", dc: 13 }, condition: "Charmed/Poisoned" }],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0", { save: { ability: "charisma", dc: 13 } }],
      ["monster-leap-effect", "Leap Effect", "0"],
    ]
  },
  {
    threatId: "mage", name: "SRD Mage",
    stats: { hp: { current: 81, max: 81 }, armorClass: 15, challengeRating: "6", xp: 2300, skillProficiencies: ["arcana", "history", "perception"] },
    rolls: [
      ["monster-arcane-burst-attack", "Arcane Burst Attack", "1d20+6"],
      ["monster-arcane-burst-damage", "Arcane Burst Damage", "3d8+3"],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0", { save: { ability: "intelligence", dc: 14 } }],
    ]
  },
  {
    threatId: "mammoth", name: "SRD Mammoth",
    stats: { hp: { current: 126, max: 126 }, armorClass: 13, challengeRating: "6", xp: 2300 },
    rolls: [
      ["monster-gore-attack", "Gore Attack", "1d20+10"],
      ["monster-gore-damage", "Gore Damage", "2d10+7", { condition: "Prone" }],
      ["monster-trample-damage", "Trample Damage", "4d10+7", { save: { ability: "dexterity", dc: 18, success: "half" }, action: "bonusAction" }],
    ]
  },
  {
    threatId: "mastiff", name: "SRD Mastiff",
    stats: { hp: { current: 5, max: 5 }, armorClass: 12, challengeRating: "1/8", xp: 25, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+3"],
      ["monster-bite-damage", "Bite Damage", "1d6+1", { condition: "Prone" }],
    ]
  },
  {
    threatId: "mule", name: "SRD Mule",
    stats: { hp: { current: 11, max: 11 }, armorClass: 10, challengeRating: "1/8", xp: 25 },
    rolls: [
      ["monster-hooves-attack", "Hooves Attack", "1d20+4"],
      ["monster-hooves-damage", "Hooves Damage", "1d4+2"],
    ]
  },
  {
    threatId: "octopus", name: "SRD Octopus",
    stats: { hp: { current: 3, max: 3 }, armorClass: 12, challengeRating: "0", xp: 10, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-tentacles-attack", "Tentacles Attack", "1d20+4"],
      ["monster-tentacles-damage", "Tentacles Damage", "1"],
      ["monster-ink-cloud-effect", "Ink Cloud Effect", "0", { action: "reaction" }],
    ]
  },
  {
    threatId: "owl", name: "SRD Owl",
    stats: { hp: { current: 1, max: 1 }, armorClass: 11, challengeRating: "0", xp: 10, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-talons-attack", "Talons Attack", "1d20+3"],
      ["monster-talons-damage", "Talons Damage", "1"],
    ]
  },
  {
    threatId: "panther", name: "SRD Panther",
    stats: { hp: { current: 13, max: 13 }, armorClass: 13, challengeRating: "1/4", xp: 50, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+5"],
      ["monster-rend-damage", "Rend Damage", "1d6+3"],
      ["monster-nimble-escape-effect", "Nimble Escape Effect", "0"],
    ]
  },
  {
    threatId: "piranha", name: "SRD Piranha",
    stats: { hp: { current: 1, max: 1 }, armorClass: 13, challengeRating: "0", xp: 10 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+5"],
      ["monster-bite-damage", "Bite Damage", "1"],
    ]
  },
  {
    threatId: "polar-bear", name: "SRD Polar Bear",
    stats: { hp: { current: 42, max: 42 }, armorClass: 12, challengeRating: "2", xp: 450, skillProficiencies: ["perception", "stealth"] },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+7"],
      ["monster-rend-damage", "Rend Damage", "1d8+5"],
    ]
  },
  {
    threatId: "pony", name: "SRD Pony",
    stats: { hp: { current: 11, max: 11 }, armorClass: 10, challengeRating: "1/8", xp: 25 },
    rolls: [
      ["monster-hooves-attack", "Hooves Attack", "1d20+4"],
      ["monster-hooves-damage", "Hooves Damage", "1d4+2"],
    ]
  },
  {
    threatId: "pteranodon", name: "SRD Pteranodon",
    stats: { hp: { current: 13, max: 13 }, armorClass: 13, challengeRating: "1/4", xp: 50, skillProficiencies: ["perception"] },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+4"],
      ["monster-bite-damage", "Bite Damage", "1d8+2"],
    ]
  },
  {
    threatId: "bearded-devil", name: "SRD Bearded Devil",
    stats: { hp: { current: 58, max: 58 }, armorClass: 13, challengeRating: "3", xp: 700 },
    rolls: [
      ["monster-beard-damage", "Beard Damage", "1d8+3", { condition: "Poisoned", summary: expect.stringContaining("can't regain Hit Points") }],
      ["monster-infernal-glaive-attack", "Infernal Glaive Attack", "1d20+5"],
      ["monster-infernal-glaive-damage", "Infernal Glaive Damage", "1d10+3", { save: { ability: "constitution", dc: 12 }, summary: expect.stringContaining("infernal wound") }],
    ]
  },
  {
    threatId: "barbed-devil", name: "SRD Barbed Devil",
    stats: { hp: { current: 110, max: 110 }, armorClass: 15, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-claws-damage", "Claws Damage", "2d6+3", { condition: "Grappled", summary: expect.stringContaining("Grappled") }],
      ["monster-tail-damage", "Tail Damage", "2d10+3"],
      ["monster-hurl-flame-attack", "Hurl Flame Attack", "1d20+5"],
      ["monster-hurl-flame-damage", "Hurl Flame Damage", "5d6"],
    ]
  },
  {
    threatId: "bone-devil", name: "SRD Bone Devil",
    stats: { hp: { current: 161, max: 161 }, armorClass: 16, challengeRating: "9", xp: 5000 },
    rolls: [
      ["monster-claw-damage", "Claw Damage", "2d8+4"],
      ["monster-infernal-sting-damage", "Infernal Sting Damage", "2d10+4+4d8", { condition: "Poisoned", summary: expect.stringContaining("can't regain Hit Points") }],
    ]
  },
  {
    threatId: "chain-devil", name: "SRD Chain Devil",
    stats: { hp: { current: 85, max: 85 }, armorClass: 15, challengeRating: "8", xp: 3900 },
    rolls: [
      ["monster-chain-damage", "Chain Damage", "2d6+4", { condition: "Grappled/Restrained", summary: expect.stringContaining("escape DC 14") }],
      ["monster-conjure-infernal-chain-damage", "Conjure Infernal Chain Damage", "2d4+4", { save: { ability: "dexterity", dc: 15 }, condition: "Restrained" }],
      ["monster-unnerving-gaze-effect", "Unnerving Gaze Effect", "0", { save: { ability: "wisdom", dc: 15 }, condition: "Frightened" }],
    ]
  },
  {
    threatId: "horned-devil", name: "SRD Horned Devil",
    stats: { hp: { current: 199, max: 199 }, armorClass: 18, challengeRating: "11", xp: 7200 },
    rolls: [
      ["monster-searing-fork-damage", "Searing Fork Damage", "2d8+6+2d8"],
      ["monster-hurl-flame-damage", "Hurl Flame Damage", "5d8+4"],
      ["monster-infernal-tail-damage", "Infernal Tail Damage", "1d8+6", { save: { ability: "dexterity", dc: 17 }, summary: expect.stringContaining("infernal wound") }],
    ]
  },
  {
    threatId: "ice-devil", name: "SRD Ice Devil",
    stats: { hp: { current: 228, max: 228 }, armorClass: 18, challengeRating: "14", xp: 11500 },
    rolls: [
      ["monster-ice-spear-damage", "Ice Spear Damage", "2d8+5+3d6", { summary: expect.stringContaining("can't take a Bonus Action") }],
      ["monster-tail-damage", "Tail Damage", "3d6+5+4d8"],
      ["monster-ice-wall-effect", "Ice Wall Effect", "0", { effects: expect.arrayContaining([expect.stringContaining("Wall of Ice")]) }],
    ]
  },
  {
    threatId: "erinyes", name: "SRD Erinyes",
    stats: { hp: { current: 178, max: 178 }, armorClass: 18, challengeRating: "12", xp: 8400 },
    rolls: [
      ["monster-withering-sword-damage", "Withering Sword Damage", "2d8+4+2d10"],
      ["monster-entangling-rope-damage", "Entangling Rope Damage", "4d6", { save: { ability: "strength", dc: 16 }, condition: "Restrained", summary: expect.stringContaining("Requires Magic Rope") }],
      ["monster-parry-effect", "Parry Effect", "0"],
    ]
  },
  {
    threatId: "couatl", name: "SRD Couatl",
    stats: { hp: { current: 60, max: 60 }, armorClass: 19, challengeRating: "4", xp: 1100 },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "1d12+5", { condition: "Poisoned" }],
      ["monster-constrict-damage", "Constrict Damage", "1d6+5", { save: { ability: "strength", dc: 15 }, condition: "Grappled/Restrained" }],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
      ["monster-divine-aid-effect", "Divine Aid Effect", "0"],
    ]
  },
  {
    threatId: "deva", name: "SRD Deva",
    stats: { hp: { current: 229, max: 229 }, armorClass: 17, challengeRating: "10", xp: 5900 },
    rolls: [
      ["monster-holy-mace-damage", "Holy Mace Damage", "1d6+4+4d8"],
      ["monster-spellcasting-effect", "Spellcasting Effect", "0"],
      ["monster-divine-aid-effect", "Divine Aid Effect", "0"],
    ]
  },
  {
    threatId: "werebear", name: "SRD Werebear",
    stats: { hp: { current: 135, max: 135 }, armorClass: 15, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "2d12+4", { save: { ability: "constitution", dc: 14 }, summary: expect.stringContaining("curses") }],
      ["monster-handaxe-damage", "Handaxe Damage", "3d6+4"],
      ["monster-shape-shift-effect", "Shape-Shift Effect", "0"],
    ]
  },
  {
    threatId: "wereboar", name: "SRD Wereboar",
    stats: { hp: { current: 97, max: 97 }, armorClass: 15, challengeRating: "4", xp: 1100 },
    rolls: [
      ["monster-gore-damage", "Gore Damage", "2d8+3", { save: { ability: "constitution", dc: 12 }, summary: expect.stringContaining("Wereboar") }],
      ["monster-tusk-damage", "Tusk Damage", "2d6+3", { condition: "Prone" }],
      ["monster-shape-shift-effect", "Shape-Shift Effect", "0"],
    ]
  },
  {
    threatId: "wererat", name: "SRD Wererat",
    stats: { hp: { current: 60, max: 60 }, armorClass: 13, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "2d4+3", { save: { ability: "constitution", dc: 11 } }],
      ["monster-hand-crossbow-damage", "Hand Crossbow Damage", "1d6+3"],
      ["monster-shape-shift-effect", "Shape-Shift Effect", "0"],
    ]
  },
  {
    threatId: "weretiger", name: "SRD Weretiger",
    stats: { hp: { current: 120, max: 120 }, armorClass: 12, challengeRating: "4", xp: 1100 },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "2d8+3", { save: { ability: "constitution", dc: 13 } }],
      ["monster-prowl-effect", "Prowl Effect", "0", { action: "bonusAction" }],
      ["monster-shape-shift-effect", "Shape-Shift Effect", "0"],
    ]
  },
  {
    threatId: "werewolf", name: "SRD Werewolf",
    stats: { hp: { current: 71, max: 71 }, armorClass: 15, challengeRating: "3", xp: 700 },
    rolls: [
      ["monster-bite-damage", "Bite Damage", "2d8+3", { save: { ability: "constitution", dc: 12 }, summary: expect.stringContaining("Werewolf") }],
      ["monster-scratch-damage", "Scratch Damage", "2d6+3"],
      ["monster-shape-shift-effect", "Shape-Shift Effect", "0"],
    ]
  },
  {
    threatId: "white-dragon-wyrmling", name: "SRD White Dragon Wyrmling",
    stats: { hp: { current: 32, max: 32 }, armorClass: 16, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-rend-damage", "Rend Damage", "1d8+2+1d4"],
      ["monster-cold-breath-damage", "Cold Breath Damage", "5d8", { save: { ability: "constitution", dc: 12, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "blue-dragon-wyrmling", name: "SRD Blue Dragon Wyrmling",
    stats: { hp: { current: 65, max: 65 }, armorClass: 17, challengeRating: "3", xp: 700 },
    rolls: [
      ["monster-rend-damage", "Rend Damage", "1d10+3+1d6"],
      ["monster-lightning-breath-damage", "Lightning Breath Damage", "6d6", { save: { ability: "dexterity", dc: 12, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "green-dragon-wyrmling", name: "SRD Green Dragon Wyrmling",
    stats: { hp: { current: 38, max: 38 }, armorClass: 17, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-rend-damage", "Rend Damage", "1d10+2+1d6"],
      ["monster-poison-breath-damage", "Poison Breath Damage", "6d6", { save: { ability: "constitution", dc: 11, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "black-dragon-wyrmling", name: "SRD Black Dragon Wyrmling",
    stats: { hp: { current: 33, max: 33 }, armorClass: 17, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-rend-damage", "Rend Damage", "1d6+2+1d4"],
      ["monster-acid-breath-damage", "Acid Breath Damage", "5d8", { save: { ability: "dexterity", dc: 11, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "xorn", name: "SRD Xorn",
    stats: { hp: { current: 84, max: 84 }, armorClass: 19, challengeRating: "5", xp: 1800 },
    rolls: [
      ["monster-bite-attack", "Bite Attack", "1d20+6"],
      ["monster-bite-damage", "Bite Damage", "4d6+3"],
      ["monster-claw-attack", "Claw Attack", "1d20+6"],
      ["monster-claw-damage", "Claw Damage", "1d10+3"],
      ["monster-charge-effect", "Charge Effect", "0", { effectType: "utility", action: "bonusAction", range: "Speed or Burrow Speed", effects: expect.arrayContaining([expect.stringContaining("Moves up to its Speed or Burrow Speed")]) }],
    ]
  },
  {
    threatId: "ancient-white-dragon", name: "SRD Ancient White Dragon",
    stats: { hp: { current: 333, max: 333 }, armorClass: 20, challengeRating: "20", xp: 25000 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+14"],
      ["monster-rend-damage", "Rend Damage", "2d8+8+2d6"],
      ["monster-cold-breath-damage", "Cold Breath Damage", "14d8", { action: "action", range: "90-foot cone", damageType: "cold", save: { ability: "constitution", dc: 22, success: "half" }, recharge: "5-6" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0", { summary: expect.stringContaining("Pounce") }],
    ]
  },
  {
    threatId: "ancient-black-dragon", name: "SRD Ancient Black Dragon",
    stats: { hp: { current: 367, max: 367 }, armorClass: 22, challengeRating: "21", xp: 33000 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+15"],
      ["monster-rend-damage", "Rend Damage", "2d8+8+2d8"],
      ["monster-acid-breath-damage", "Acid Breath Damage", "15d8", { action: "action", range: "90-foot line", damageType: "acid", save: { ability: "dexterity", dc: 22, success: "half" }, recharge: "5-6" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0", { summary: expect.stringContaining("Cloud of Insects") }],
    ]
  },
  {
    threatId: "ancient-blue-dragon", name: "SRD Ancient Blue Dragon",
    stats: { hp: { current: 481, max: 481 }, armorClass: 22, challengeRating: "23", xp: 50000 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+16"],
      ["monster-rend-damage", "Rend Damage", "2d8+9+2d10"],
      ["monster-lightning-breath-damage", "Lightning Breath Damage", "16d10", { action: "action", range: "120-foot line", damageType: "lightning", save: { ability: "dexterity", dc: 23, success: "half" }, recharge: "5-6" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0", { summary: expect.stringContaining("Tail Swipe") }],
    ]
  },
  {
    threatId: "ancient-green-dragon", name: "SRD Ancient Green Dragon",
    stats: { hp: { current: 402, max: 402 }, armorClass: 21, challengeRating: "22", xp: 41000 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+15"],
      ["monster-rend-damage", "Rend Damage", "2d8+8+3d6"],
      ["monster-poison-breath-damage", "Poison Breath Damage", "22d6", { action: "action", range: "90-foot cone", damageType: "poison", save: { ability: "constitution", dc: 22, success: "half" }, recharge: "5-6" }],
      ["monster-legendary-actions-effect", "Legendary Actions Effect", "0", { summary: expect.stringContaining("Mind Invasion") }],
    ]
  },
  {
    threatId: "ancient-red-dragon", name: "SRD Ancient Red Dragon",
    stats: { hp: { current: 507, max: 507 }, armorClass: 22, challengeRating: "24", xp: 62000 },
    rolls: [
      ["monster-rend-attack", "Rend Attack", "1d20+17"],
      ["monster-rend-damage", "Rend Damage", "2d8+10+3d6"],
      ["monster-fire-breath-damage", "Fire Breath Damage", "26d6", { action: "action", range: "90-foot cone", damageType: "fire", save: { ability: "dexterity", dc: 24, success: "half" }, recharge: "5-6" }],
    ]
  },
  {
    threatId: "giant-ape", name: "SRD Giant Ape",
    rolls: [
      ["monster-fist-attack", "Fist Attack", "1d20+9"],
      ["monster-fist-damage", "Fist Damage", "3d10+6"],
      ["monster-boulder-toss-damage", "Boulder Toss Damage", "7d6", { action: "action", range: "90 ft.", damageType: "bludgeoning", save: { ability: "dexterity", dc: 17, success: "half" }, condition: "Prone", recharge: "6" }],
    ]
  },
  {
    threatId: "bandit-captain", name: "SRD Bandit Captain",
    stats: { hp: { current: 52, max: 52 }, armorClass: 15, challengeRating: "2", xp: 450 },
    rolls: [
      ["monster-pistol-attack", "Pistol Attack", "1d20+5"],
      ["monster-pistol-damage", "Pistol Damage", "1d10+3"],
    ]
  },
];
