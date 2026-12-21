import { DND_5E_SRD_VERSION } from "./dnd-static-content.js";
import type {
  Dnd5eSrdBackgroundStartingEquipment,
  Dnd5eSrdCharacterBackground,
  Dnd5eSrdCharacterSpecies,
  Dnd5eSrdClassLanguageChoice,
  Dnd5eSrdClassSkillChoice,
  Dnd5eSrdClassStartingEquipment,
  Dnd5eSrdDraconicAncestor,
  Dnd5eSrdEquipmentChoice,
  Dnd5eSrdEquipmentGrant,
  Dnd5eSrdGiantAncestryChoice,
  Dnd5eSrdLanguageOption,
  Dnd5eSrdOriginLanguageChoice,
  Dnd5eSrdStartingEquipmentPackage,
} from "./index.js";

export const DND_5E_SRD_BACKGROUNDS: Dnd5eSrdCharacterBackground[] = [
  {
    id: "acolyte",
    name: "Acolyte",
    abilityScores: ["intelligence", "wisdom", "charisma"],
    feat: "Magic Initiate (Cleric)",
    skillProficiencies: ["insight", "religion"],
    toolProficiencies: ["calligraphers-supplies"],
    startingGp: 50,
    source: DND_5E_SRD_VERSION
  },
  {
    id: "criminal",
    name: "Criminal",
    abilityScores: ["dexterity", "constitution", "intelligence"],
    feat: "Alert",
    skillProficiencies: ["sleight-of-hand", "stealth"],
    toolProficiencies: ["thieves-tools"],
    startingGp: 50,
    source: DND_5E_SRD_VERSION
  },
  {
    id: "sage",
    name: "Sage",
    abilityScores: ["constitution", "intelligence", "wisdom"],
    feat: "Magic Initiate (Wizard)",
    skillProficiencies: ["arcana", "history"],
    toolProficiencies: ["calligraphers-supplies"],
    startingGp: 50,
    source: DND_5E_SRD_VERSION
  },
  {
    id: "soldier",
    name: "Soldier",
    abilityScores: ["strength", "dexterity", "constitution"],
    feat: "Savage Attacker",
    skillProficiencies: ["athletics", "intimidation"],
    toolProficiencies: ["gaming-set"],
    startingGp: 50,
    source: DND_5E_SRD_VERSION
  }
];

export const DND_5E_SRD_SPECIES: Dnd5eSrdCharacterSpecies[] = [
  { id: "dragonborn", name: "Dragonborn", creatureType: "Humanoid", size: "Medium", speed: 30, traits: ["Draconic Ancestry", "Breath Weapon", "Damage Resistance", "Darkvision", "Draconic Flight"], senses: ["Darkvision 60 ft."], source: DND_5E_SRD_VERSION },
  { id: "dwarf", name: "Dwarf", creatureType: "Humanoid", size: "Medium", speed: 30, traits: ["Darkvision", "Dwarven Resilience", "Dwarven Toughness", "Stonecunning"], senses: ["Darkvision 120 ft."], source: DND_5E_SRD_VERSION },
  { id: "elf", name: "Elf", creatureType: "Humanoid", size: "Medium", speed: 30, traits: ["Darkvision", "Elven Lineage", "Fey Ancestry", "Keen Senses", "Trance"], senses: ["Darkvision 60 ft."], source: DND_5E_SRD_VERSION },
  { id: "gnome", name: "Gnome", creatureType: "Humanoid", size: "Small", speed: 30, traits: ["Darkvision", "Gnomish Cunning", "Gnomish Lineage"], senses: ["Darkvision 60 ft."], source: DND_5E_SRD_VERSION },
  { id: "goliath", name: "Goliath", creatureType: "Humanoid", size: "Medium", speed: 35, traits: ["Giant Ancestry", "Large Form", "Powerful Build"], source: DND_5E_SRD_VERSION },
  { id: "halfling", name: "Halfling", creatureType: "Humanoid", size: "Small", speed: 30, traits: ["Brave", "Halfling Nimbleness", "Luck", "Naturally Stealthy"], source: DND_5E_SRD_VERSION },
  { id: "human", name: "Human", creatureType: "Humanoid", size: "Medium or Small", speed: 30, traits: ["Resourceful", "Skillful", "Versatile"], source: DND_5E_SRD_VERSION },
  { id: "orc", name: "Orc", creatureType: "Humanoid", size: "Medium", speed: 30, traits: ["Adrenaline Rush", "Darkvision", "Relentless Endurance"], senses: ["Darkvision 120 ft."], source: DND_5E_SRD_VERSION },
  { id: "tiefling", name: "Tiefling", creatureType: "Humanoid", size: "Medium or Small", speed: 30, traits: ["Darkvision", "Fiendish Legacy", "Otherworldly Presence"], senses: ["Darkvision 60 ft."], source: DND_5E_SRD_VERSION }
];

export const DND_5E_SRD_DRACONIC_ANCESTORS: Dnd5eSrdDraconicAncestor[] = [
  { id: "black", name: "Black Dragon", damageType: "acid", source: DND_5E_SRD_VERSION },
  { id: "blue", name: "Blue Dragon", damageType: "lightning", source: DND_5E_SRD_VERSION },
  { id: "brass", name: "Brass Dragon", damageType: "fire", source: DND_5E_SRD_VERSION },
  { id: "bronze", name: "Bronze Dragon", damageType: "lightning", source: DND_5E_SRD_VERSION },
  { id: "copper", name: "Copper Dragon", damageType: "acid", source: DND_5E_SRD_VERSION },
  { id: "gold", name: "Gold Dragon", damageType: "fire", source: DND_5E_SRD_VERSION },
  { id: "green", name: "Green Dragon", damageType: "poison", source: DND_5E_SRD_VERSION },
  { id: "red", name: "Red Dragon", damageType: "fire", source: DND_5E_SRD_VERSION },
  { id: "silver", name: "Silver Dragon", damageType: "cold", source: DND_5E_SRD_VERSION },
  { id: "white", name: "White Dragon", damageType: "cold", source: DND_5E_SRD_VERSION }
];

export const DND_5E_SRD_GIANT_ANCESTRIES: Dnd5eSrdGiantAncestryChoice[] = [
  {
    id: "cloud",
    name: "Cloud's Jaunt",
    giantType: "Cloud Giant",
    activation: "bonus-action",
    summary: "Teleport up to 30 feet to an unoccupied space you can see.",
    teleportRangeFt: 30,
    source: DND_5E_SRD_VERSION
  },
  {
    id: "fire",
    name: "Fire's Burn",
    giantType: "Fire Giant",
    activation: "on-hit",
    summary: "After an attack roll hits and deals damage, deal 1d10 additional Fire damage to that target.",
    damageFormula: "1d10",
    damageType: "fire",
    source: DND_5E_SRD_VERSION
  },
  {
    id: "frost",
    name: "Frost's Chill",
    giantType: "Frost Giant",
    activation: "on-hit",
    summary: "After an attack roll hits and deals damage, deal 1d6 additional Cold damage and reduce that target's Speed by 10 feet until your next turn starts.",
    damageFormula: "1d6",
    damageType: "cold",
    speedReductionFt: 10,
    source: DND_5E_SRD_VERSION
  },
  {
    id: "hill",
    name: "Hill's Tumble",
    giantType: "Hill Giant",
    activation: "on-hit",
    summary: "After an attack roll hits and deals damage, give a Large or smaller target the Prone condition.",
    condition: "Prone",
    targetMaxSize: "Large",
    source: DND_5E_SRD_VERSION
  },
  {
    id: "stone",
    name: "Stone's Endurance",
    giantType: "Stone Giant",
    activation: "reaction",
    summary: "When you take damage, roll 1d12 and add your Constitution modifier to reduce that damage by the total.",
    damageReductionFormula: "1d12",
    damageReductionAbility: "constitution",
    source: DND_5E_SRD_VERSION
  },
  {
    id: "storm",
    name: "Storm's Thunder",
    giantType: "Storm Giant",
    activation: "reaction",
    summary: "When a creature within 60 feet damages you, deal 1d8 Thunder damage to it.",
    damageFormula: "1d8",
    damageType: "thunder",
    triggerRangeFt: 60,
    source: DND_5E_SRD_VERSION
  }
];

export type Dnd5eSrdElfLineageId = "drow" | "high-elf" | "wood-elf";
export type Dnd5eSrdGnomeLineageId = "forest-gnome" | "rock-gnome";
export type Dnd5eSrdTieflingLegacyId = "abyssal" | "chthonic" | "infernal";

interface Dnd5eSrdElfLineage {
  id: Dnd5eSrdElfLineageId;
  name: string;
  cantrip: string;
  level3Spell: string;
  level5Spell: string;
  senses?: string[];
  speed?: number;
}

export interface Dnd5eSrdGnomeLineage {
  id: Dnd5eSrdGnomeLineageId;
  name: string;
  cantrips: string[];
  spell?: string;
  clockworkDevice?: boolean;
}

interface Dnd5eSrdTieflingLegacy {
  id: Dnd5eSrdTieflingLegacyId;
  name: string;
  resistance: string;
  cantrip: string;
  level3Spell: string;
  level5Spell: string;
}

export const DND_5E_SRD_SPECIES_SPELLCASTING_ABILITIES = ["intelligence", "wisdom", "charisma"];
export const DND_5E_SRD_HIGH_ELF_WIZARD_CANTRIPS = ["chill-touch", "dancing-lights", "elementalism", "fire-bolt", "mending", "minor-illusion", "poison-spray", "prestidigitation"];

export const DND_5E_SRD_ELF_LINEAGES: Record<Dnd5eSrdElfLineageId, Dnd5eSrdElfLineage> = {
  drow: { id: "drow", name: "Drow", cantrip: "dancing-lights", level3Spell: "faerie-fire", level5Spell: "darkness", senses: ["Darkvision 120 ft."] },
  "high-elf": { id: "high-elf", name: "High Elf", cantrip: "prestidigitation", level3Spell: "detect-magic", level5Spell: "misty-step" },
  "wood-elf": { id: "wood-elf", name: "Wood Elf", cantrip: "druidcraft", level3Spell: "longstrider", level5Spell: "pass-without-trace", speed: 35 }
};

export const DND_5E_SRD_GNOME_LINEAGES: Record<Dnd5eSrdGnomeLineageId, Dnd5eSrdGnomeLineage> = {
  "forest-gnome": { id: "forest-gnome", name: "Forest Gnome", cantrips: ["minor-illusion"], spell: "speak-with-animals" },
  "rock-gnome": { id: "rock-gnome", name: "Rock Gnome", cantrips: ["mending", "prestidigitation"], clockworkDevice: true }
};

export const DND_5E_SRD_TIEFLING_LEGACIES: Record<Dnd5eSrdTieflingLegacyId, Dnd5eSrdTieflingLegacy> = {
  abyssal: { id: "abyssal", name: "Abyssal", resistance: "poison", cantrip: "poison-spray", level3Spell: "ray-of-sickness", level5Spell: "hold-person" },
  chthonic: { id: "chthonic", name: "Chthonic", resistance: "necrotic", cantrip: "chill-touch", level3Spell: "false-life", level5Spell: "ray-of-enfeeblement" },
  infernal: { id: "infernal", name: "Infernal", resistance: "fire", cantrip: "fire-bolt", level3Spell: "hellish-rebuke", level5Spell: "darkness" }
};

export const DND_5E_SRD_CLASS_SKILL_CHOICES: Dnd5eSrdClassSkillChoice[] = [
  { templateId: "barbarian", className: "Barbarian", count: 2, skillIds: ["animal-handling", "athletics", "intimidation", "nature", "perception", "survival"], source: DND_5E_SRD_VERSION },
  { templateId: "bard", className: "Bard", count: 3, skillIds: ["acrobatics", "animal-handling", "arcana", "athletics", "deception", "history", "insight", "intimidation", "investigation", "medicine", "nature", "perception", "performance", "persuasion", "religion", "sleight-of-hand", "stealth", "survival"], source: DND_5E_SRD_VERSION },
  { templateId: "cleric", className: "Cleric", count: 2, skillIds: ["history", "insight", "medicine", "persuasion", "religion"], source: DND_5E_SRD_VERSION },
  { templateId: "druid", className: "Druid", count: 2, skillIds: ["animal-handling", "arcana", "insight", "medicine", "nature", "perception", "religion", "survival"], source: DND_5E_SRD_VERSION },
  { templateId: "fighter", className: "Fighter", count: 2, skillIds: ["acrobatics", "animal-handling", "athletics", "history", "insight", "intimidation", "persuasion", "perception", "survival"], source: DND_5E_SRD_VERSION },
  { templateId: "monk", className: "Monk", count: 2, skillIds: ["acrobatics", "athletics", "history", "insight", "religion", "stealth"], source: DND_5E_SRD_VERSION },
  { templateId: "paladin", className: "Paladin", count: 2, skillIds: ["athletics", "insight", "intimidation", "medicine", "persuasion", "religion"], source: DND_5E_SRD_VERSION },
  { templateId: "ranger", className: "Ranger", count: 3, skillIds: ["animal-handling", "athletics", "insight", "investigation", "nature", "perception", "stealth", "survival"], source: DND_5E_SRD_VERSION },
  { templateId: "rogue", className: "Rogue", count: 4, skillIds: ["acrobatics", "athletics", "deception", "insight", "intimidation", "investigation", "perception", "persuasion", "sleight-of-hand", "stealth"], source: DND_5E_SRD_VERSION },
  { templateId: "sorcerer", className: "Sorcerer", count: 2, skillIds: ["arcana", "deception", "insight", "intimidation", "persuasion", "religion"], source: DND_5E_SRD_VERSION },
  { templateId: "warlock", className: "Warlock", count: 2, skillIds: ["arcana", "deception", "history", "intimidation", "investigation", "nature", "religion"], source: DND_5E_SRD_VERSION },
  { templateId: "wizard", className: "Wizard", count: 2, skillIds: ["arcana", "history", "insight", "investigation", "medicine", "nature", "religion"], source: DND_5E_SRD_VERSION }
];

export const DND_5E_SRD_LANGUAGE_OPTIONS: Dnd5eSrdLanguageOption[] = [
  { id: "common", label: "Common", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "common-sign-language", label: "Common Sign Language", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "draconic", label: "Draconic", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "dwarvish", label: "Dwarvish", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "elvish", label: "Elvish", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "giant", label: "Giant", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "gnomish", label: "Gnomish", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "goblin", label: "Goblin", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "halfling", label: "Halfling", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "orc", label: "Orc", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "abyssal", label: "Abyssal", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "celestial", label: "Celestial", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "deep-speech", label: "Deep Speech", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "druidic", label: "Druidic", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "infernal", label: "Infernal", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "primordial", label: "Primordial", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "sylvan", label: "Sylvan", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "thieves-cant", label: "Thieves' Cant", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "undercommon", label: "Undercommon", category: "rare", source: DND_5E_SRD_VERSION }
];

export const DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE: Dnd5eSrdOriginLanguageChoice = {
  count: 2,
  fixedLanguageIds: ["common"],
  languageIds: DND_5E_SRD_LANGUAGE_OPTIONS.filter((language) => language.category === "standard" && language.id !== "common").map((language) => language.id),
  source: DND_5E_SRD_VERSION
};

export const DND_5E_SRD_CLASS_LANGUAGE_CHOICES: Dnd5eSrdClassLanguageChoice[] = DND_5E_SRD_CLASS_SKILL_CHOICES.map(({ templateId, className }) => ({
  templateId,
  className,
  count: templateId === "rogue" ? 1 : 0,
  fixedLanguageIds: templateId === "druid" ? ["druidic"] : templateId === "rogue" ? ["thieves-cant"] : [],
  languageIds: templateId === "rogue" ? DND_5E_SRD_LANGUAGE_OPTIONS.filter((language) => language.id !== "thieves-cant").map((language) => language.id) : [],
  source: DND_5E_SRD_VERSION
}));

const DND_5E_SRD_ARTISAN_TOOL_IDS = [
  "alchemists-supplies", "brewers-supplies", "calligraphers-supplies", "carpenters-tools", "cartographers-tools",
  "cobblers-tools", "cooks-utensils", "glassblowers-tools", "jewelers-tools", "leatherworkers-tools", "masons-tools",
  "painters-supplies", "potters-tools", "smiths-tools", "tinkers-tools", "weavers-tools", "woodcarvers-tools"
];
const DND_5E_SRD_GAMING_SET_IDS = ["dice-set", "dragonchess-set", "playing-cards", "three-dragon-ante-set"];
export const DND_5E_SRD_MUSICAL_INSTRUMENT_IDS = ["bagpipes", "drum", "dulcimer", "flute", "horn", "lute", "lyre", "pan-flute", "shawm", "viol"];
const DND_5E_SRD_HOLY_SYMBOL_IDS = ["holy-symbol-amulet", "holy-symbol-emblem", "holy-symbol-reliquary"];

const equipmentGrant = (entryId: string, quantity?: number, data?: Record<string, unknown>): Dnd5eSrdEquipmentGrant => ({
  entryId,
  ...(quantity === undefined ? {} : { quantity }),
  ...(data ? { data } : {})
});
const equipmentChoice = (
  id: string,
  label: string,
  optionIds: string[],
  matchSelection?: Dnd5eSrdEquipmentChoice["matchSelection"]
): Dnd5eSrdEquipmentChoice => ({ id, label, count: 1, optionIds, ...(matchSelection ? { matchSelection } : {}) });
const equipmentPackage = (
  id: string,
  label: string,
  gp: number,
  grants: Dnd5eSrdEquipmentGrant[] = [],
  choices: Dnd5eSrdEquipmentChoice[] = []
): Dnd5eSrdStartingEquipmentPackage => ({ id, label, gp, grants, choices });

export const DND_5E_SRD_CLASS_STARTING_EQUIPMENT: Dnd5eSrdClassStartingEquipment[] = [
  {
    templateId: "barbarian", className: "Barbarian", source: DND_5E_SRD_VERSION, sourcePage: 28, sourcePdfPage: 27,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Greataxe, four Handaxes, Explorer's Pack, and 15 GP", 15, [equipmentGrant("greataxe"), equipmentGrant("handaxe", 4), equipmentGrant("explorers-pack")]),
      equipmentPackage("gold", "75 GP", 75)
    ]
  },
  {
    templateId: "bard", className: "Bard", source: DND_5E_SRD_VERSION, sourcePage: 31, sourcePdfPage: 30,
    toolProficiencyChoice: { count: 3, optionIds: DND_5E_SRD_MUSICAL_INSTRUMENT_IDS }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Leather Armor, two Daggers, a Musical Instrument, Entertainer's Pack, and 19 GP", 19, [equipmentGrant("leather-armor"), equipmentGrant("dagger", 2), equipmentGrant("entertainers-pack")], [equipmentChoice("instrument", "Musical Instrument", DND_5E_SRD_MUSICAL_INSTRUMENT_IDS)]),
      equipmentPackage("gold", "90 GP", 90)
    ]
  },
  {
    templateId: "cleric", className: "Cleric", source: DND_5E_SRD_VERSION, sourcePage: 36, sourcePdfPage: 35,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Chain Shirt, Shield, Mace, Holy Symbol, Priest's Pack, and 7 GP", 7, [equipmentGrant("chain-shirt"), equipmentGrant("shield-armor"), equipmentGrant("mace"), equipmentGrant("priests-pack")], [equipmentChoice("holy-symbol", "Holy Symbol", DND_5E_SRD_HOLY_SYMBOL_IDS)]),
      equipmentPackage("gold", "110 GP", 110)
    ]
  },
  {
    templateId: "druid", className: "Druid", source: DND_5E_SRD_VERSION, sourcePage: 41, sourcePdfPage: 40,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: ["herbalism-kit"],
    packages: [
      equipmentPackage("equipment-a", "Leather Armor, Shield, Sickle, Druidic Focus (Quarterstaff), Explorer's Pack, Herbalism Kit, and 9 GP", 9, [equipmentGrant("leather-armor"), equipmentGrant("shield-armor"), equipmentGrant("sickle"), equipmentGrant("druidic-focus-wooden-staff"), equipmentGrant("explorers-pack"), equipmentGrant("herbalism-kit")]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  },
  {
    templateId: "fighter", className: "Fighter", source: DND_5E_SRD_VERSION, sourcePage: 47, sourcePdfPage: 46,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Chain Mail, Greatsword, Flail, eight Javelins, Dungeoneer's Pack, and 4 GP", 4, [equipmentGrant("chain-mail"), equipmentGrant("greatsword"), equipmentGrant("flail"), equipmentGrant("javelin", 8), equipmentGrant("dungeoneers-pack")]),
      equipmentPackage("equipment-b", "Studded Leather Armor, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Dungeoneer's Pack, and 11 GP", 11, [equipmentGrant("studded-leather-armor"), equipmentGrant("scimitar"), equipmentGrant("shortsword"), equipmentGrant("longbow"), equipmentGrant("arrows"), equipmentGrant("quiver"), equipmentGrant("dungeoneers-pack")]),
      equipmentPackage("gold", "155 GP", 155)
    ]
  },
  {
    templateId: "monk", className: "Monk", source: DND_5E_SRD_VERSION, sourcePage: 49, sourcePdfPage: 48,
    toolProficiencyChoice: { count: 1, optionIds: [...DND_5E_SRD_ARTISAN_TOOL_IDS, ...DND_5E_SRD_MUSICAL_INSTRUMENT_IDS] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Spear, five Daggers, the chosen Artisan's Tools or Musical Instrument, Explorer's Pack, and 11 GP", 11, [equipmentGrant("spear"), equipmentGrant("dagger", 5), equipmentGrant("explorers-pack")], [equipmentChoice("chosen-tool", "Chosen Tool Proficiency", [...DND_5E_SRD_ARTISAN_TOOL_IDS, ...DND_5E_SRD_MUSICAL_INSTRUMENT_IDS], "class-tool-proficiency")]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  },
  {
    templateId: "paladin", className: "Paladin", source: DND_5E_SRD_VERSION, sourcePage: 53, sourcePdfPage: 52,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Chain Mail, Shield, Longsword, six Javelins, Holy Symbol, Priest's Pack, and 9 GP", 9, [equipmentGrant("chain-mail"), equipmentGrant("shield-armor"), equipmentGrant("longsword"), equipmentGrant("javelin", 6), equipmentGrant("priests-pack")], [equipmentChoice("holy-symbol", "Holy Symbol", DND_5E_SRD_HOLY_SYMBOL_IDS)]),
      equipmentPackage("gold", "150 GP", 150)
    ]
  },
  {
    templateId: "ranger", className: "Ranger", source: DND_5E_SRD_VERSION, sourcePage: 57, sourcePdfPage: 56,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Studded Leather Armor, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Druidic Focus (sprig of mistletoe), Explorer's Pack, and 7 GP", 7, [equipmentGrant("studded-leather-armor"), equipmentGrant("scimitar"), equipmentGrant("shortsword"), equipmentGrant("longbow"), equipmentGrant("arrows"), equipmentGrant("quiver"), equipmentGrant("druidic-focus-sprig-of-mistletoe"), equipmentGrant("explorers-pack")]),
      equipmentPackage("gold", "150 GP", 150)
    ]
  },
  {
    templateId: "rogue", className: "Rogue", source: DND_5E_SRD_VERSION, sourcePage: 61, sourcePdfPage: 60,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: ["thieves-tools"],
    packages: [
      equipmentPackage("equipment-a", "Leather Armor, two Daggers, Shortsword, Shortbow, 20 Arrows, Quiver, Thieves' Tools, Burglar's Pack, and 8 GP", 8, [equipmentGrant("leather-armor"), equipmentGrant("dagger", 2), equipmentGrant("shortsword"), equipmentGrant("shortbow"), equipmentGrant("arrows"), equipmentGrant("quiver"), equipmentGrant("thieves-tools"), equipmentGrant("burglars-pack")]),
      equipmentPackage("gold", "100 GP", 100)
    ]
  },
  {
    templateId: "sorcerer", className: "Sorcerer", source: DND_5E_SRD_VERSION, sourcePage: 64, sourcePdfPage: 63,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Spear, two Daggers, Arcane Focus (crystal), Dungeoneer's Pack, and 28 GP", 28, [equipmentGrant("spear"), equipmentGrant("dagger", 2), equipmentGrant("arcane-focus-crystal"), equipmentGrant("dungeoneers-pack")]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  },
  {
    templateId: "warlock", className: "Warlock", source: DND_5E_SRD_VERSION, sourcePage: 70, sourcePdfPage: 69,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Leather Armor, Sickle, two Daggers, Arcane Focus (orb), Book (occult lore), Scholar's Pack, and 15 GP", 15, [equipmentGrant("leather-armor"), equipmentGrant("sickle"), equipmentGrant("dagger", 2), equipmentGrant("arcane-focus-orb"), equipmentGrant("book", undefined, { subject: "occult lore" }), equipmentGrant("scholars-pack")]),
      equipmentPackage("gold", "100 GP", 100)
    ]
  },
  {
    templateId: "wizard", className: "Wizard", source: DND_5E_SRD_VERSION, sourcePage: 77, sourcePdfPage: 76,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Two Daggers, Arcane Focus (Quarterstaff), Robe, Spellbook, Scholar's Pack, and 5 GP", 5, [equipmentGrant("dagger", 2), equipmentGrant("arcane-focus-staff"), equipmentGrant("robe"), equipmentGrant("spellbook"), equipmentGrant("scholars-pack")]),
      equipmentPackage("gold", "55 GP", 55)
    ]
  }
];

export const DND_5E_SRD_BACKGROUND_STARTING_EQUIPMENT: Dnd5eSrdBackgroundStartingEquipment[] = [
  {
    backgroundId: "acolyte", backgroundName: "Acolyte", source: DND_5E_SRD_VERSION, sourcePage: 83, sourcePdfPage: 82,
    toolProficiencyChoice: { count: 0, optionIds: [] },
    packages: [
      equipmentPackage("equipment-a", "Calligrapher's Supplies, Book (prayers), Holy Symbol, ten Parchment sheets, Robe, and 8 GP", 8, [equipmentGrant("calligraphers-supplies"), equipmentGrant("book", undefined, { subject: "prayers" }), equipmentGrant("parchment", 10), equipmentGrant("robe")], [equipmentChoice("holy-symbol", "Holy Symbol", DND_5E_SRD_HOLY_SYMBOL_IDS)]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  },
  {
    backgroundId: "criminal", backgroundName: "Criminal", source: DND_5E_SRD_VERSION, sourcePage: 83, sourcePdfPage: 82,
    toolProficiencyChoice: { count: 0, optionIds: [] },
    packages: [
      equipmentPackage("equipment-a", "Two Daggers, Thieves' Tools, Crowbar, two Pouches, Traveler's Clothes, and 16 GP", 16, [equipmentGrant("dagger", 2), equipmentGrant("thieves-tools"), equipmentGrant("crowbar"), equipmentGrant("pouch", 2), equipmentGrant("travelers-clothes")]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  },
  {
    backgroundId: "sage", backgroundName: "Sage", source: DND_5E_SRD_VERSION, sourcePage: 83, sourcePdfPage: 82,
    toolProficiencyChoice: { count: 0, optionIds: [] },
    packages: [
      equipmentPackage("equipment-a", "Quarterstaff, Calligrapher's Supplies, Book (history), eight Parchment sheets, Robe, and 8 GP", 8, [equipmentGrant("quarterstaff"), equipmentGrant("calligraphers-supplies"), equipmentGrant("book", undefined, { subject: "history" }), equipmentGrant("parchment", 8), equipmentGrant("robe")]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  },
  {
    backgroundId: "soldier", backgroundName: "Soldier", source: DND_5E_SRD_VERSION, sourcePage: 83, sourcePdfPage: 82,
    toolProficiencyChoice: { count: 1, optionIds: DND_5E_SRD_GAMING_SET_IDS },
    packages: [
      equipmentPackage("equipment-a", "Spear, Shortbow, 20 Arrows, chosen Gaming Set, Healer's Kit, Quiver, Traveler's Clothes, and 14 GP", 14, [equipmentGrant("spear"), equipmentGrant("shortbow"), equipmentGrant("arrows"), equipmentGrant("healers-kit"), equipmentGrant("quiver"), equipmentGrant("travelers-clothes")], [equipmentChoice("chosen-gaming-set", "Chosen Gaming Set Proficiency", DND_5E_SRD_GAMING_SET_IDS, "background-tool-proficiency")]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  }
];
