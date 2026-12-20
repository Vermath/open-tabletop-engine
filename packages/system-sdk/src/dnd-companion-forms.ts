import type { DndControlledCreatureActionHandoff } from "@open-tabletop/api-contracts";
import { DND_5E_SRD_MONSTER_STAT_BLOCKS, type Dnd5eSrdMonsterStatBlock } from "./dnd-monster-stat-blocks.js";
import { DND_5E_SRD_VERSION } from "./dnd-static-content.js";

type Data = Record<string, unknown>;
type Form = NonNullable<DndControlledCreatureActionHandoff["forms"]>[number];
export type CompanionCaster = (ability: string) => { attackBonus: number; saveDc: number; proficiencyBonus: number };

const independent = { mode: "independent" };
const shared = { mode: "shared" };
const persistent = { mode: "persistent" };
const noCommand = { required: false, action: "none" };

/** Also covers existing compendium grants. Never infer a companion from a spell name or prose. */
export function companionDescriptor(data: Data): Data | undefined {
  if (data.source !== DND_5E_SRD_VERSION) return;
  if (data.oneFamiliarOnly === true && data.familiarCannotAttack === true && Array.isArray(data.familiarForms)) {
    return { profile: "familiar", kind: "persistent_companion", duration: persistent, concentration: false, initiative: independent, command: noCommand };
  }
  if (data.controlledMountWhileRidden === true && data.replacesExistingSteed === true && data.sharesInitiative === true) {
    return { profile: "steed", kind: "persistent_companion", duration: persistent, concentration: false, initiative: shared, command: noCommand };
  }
}

// The walking speed used by the movement planner is separate from the text listing all movement modes.
const familiarSpeeds: Record<string, number> = {
  bat: 5, cat: 40, frog: 20, hawk: 10, lizard: 20, octopus: 5, owl: 5, rat: 20, raven: 10, spider: 20, weasel: 30,
  baboon: 30, badger: 20, crab: 20, deer: 50, eagle: 10, "giant-fire-beetle": 30, goat: 40, jackal: 40, hyena: 50,
  scorpion: 10, seahorse: 5, vulture: 10, piranha: 5,
};

function form(id: string, name: string, kind: "familiar" | "steed" | "dragon", summary: string,
  source: Data, block: Dnd5eSrdMonsterStatBlock, speed: number, types = [block.creatureType], spellLevel?: number): Form {
  const { abilities, armorClass, initiative, hitPoints, challengeRating, proficiencyBonus } = block;
  return {
    id, name, types, summary,
    data: {
      ...source, ruleset: DND_5E_SRD_VERSION, dnd5eCompanion: { kind, formId: id, ...(spellLevel ? { spellLevel } : {}) },
      monster: { role: kind, summary, statBlock: block },
      hp: { current: hitPoints, max: hitPoints }, armorClass, initiative, speed, challengeRating, proficiencyBonus,
      xp: 0, attributes: abilities, skillProficiencies: Object.keys(block.skills ?? {}), conditions: [],
    },
  };
}

function familiars(wild: boolean, source: Data): Form[] {
  const notes = wild ? "Dismiss after a Long Rest." : "Verify and consume 10 GP of incense at the table.";
  const forms: Form[] = [];
  for (const [id, speed] of Object.entries(familiarSpeeds)) {
    const animal = DND_5E_SRD_MONSTER_STAT_BLOCKS[id];
    if (animal?.creatureType !== "Beast" || animal.challengeRating !== "0") continue;
    const block = { ...structuredClone(animal), creatureType: "Fey", xp: 0, actions: [] };
    const label = id.split("-").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
    forms.push(form(id, label, "familiar", "Cannot attack. Telepathy within 100 ft. " + notes,
      { ...source, familiarCannotAttack: true }, block, speed, wild ? ["Fey"] : ["Fey", "Celestial", "Fiend"]));
  }
  return forms;
}

function spiritBlock(dragon: boolean, level: number, proficiencyBonus: number): Dnd5eSrdMonsterStatBlock {
  const abilities = dragon
    ? { strength: 19, dexterity: 14, constitution: 17, intelligence: 10, wisdom: 14, charisma: 14 }
    : { strength: 18, dexterity: 12, constitution: 14, intelligence: 6, wisdom: 12, charisma: 8 };
  return {
    source: DND_5E_SRD_VERSION, size: "Large", creatureType: dragon ? "Dragon" : "Celestial", alignment: "Neutral",
    armorClass: (dragon ? 14 : 10) + level, initiative: dragon ? 2 : 1, hitPoints: level * 10 + (dragon ? 0 : 5),
    hitDice: level + "d10", speed: dragon ? "30 ft., Fly 60 ft., Swim 30 ft." : level >= 4 ? "60 ft., Fly 60 ft." : "60 ft.",
    challengeRating: "None", xp: 0, proficiencyBonus, abilities,
    saves: Object.fromEntries(Object.entries(abilities).map(([key, score]) => [key, Math.floor((score - 10) / 2)])),
    senses: dragon ? ["Blindsight 30 ft.", "Darkvision 60 ft.", "Passive Perception 12"] : ["Passive Perception 11"],
    languages: dragon ? ["Draconic", "Understands the caster’s languages"] : ["Telepathy with caster within 1 mile"], actions: [],
  };
}

const steedTypes = [
  ["Celestial", "radiant", "Healing Touch"], ["Fey", "psychic", "Fey Step"], ["Fiend", "necrotic", "Fell Glare"],
] as const;
const elements = ["acid", "cold", "fire", "lightning", "poison"];

/** Capture the caster's values at action review, including the selected slot and any equipped spell attack bonus. */
export function companionForms(profile: unknown, source: Data, spellLevel: number | undefined, ability?: string, caster?: CompanionCaster): Form[] | undefined {
  if (profile === "familiar" || profile === "wild-companion") return familiars(profile === "wild-companion", source);
  if (!caster || (profile !== "steed" && profile !== "dragon" && profile !== "faithful-steed" && profile !== "dragon-companion")) return;
  const dragon = profile === "dragon" || profile === "dragon-companion";
  const base = dragon ? 5 : 2;
  const level = profile === "dragon-companion" || profile === "faithful-steed" ? base : spellLevel ?? base;
  if (!Number.isInteger(level) || level < base || level > 9) return;
  const { proficiencyBonus, attackBonus, saveDc } = caster(ability ?? (profile === "dragon" ? "intelligence" : "charisma"));
  const stats = spiritBlock(dragon, level, proficiencyBonus);
  if (dragon) {
    const summary = Math.floor(level / 2) + " Rend attacks and one breath per Multiattack. Adjudicate the caster’s shared Resistance separately.";
    return elements.map((damageType) => {
      const block = structuredClone(stats);
      block.actions.push(
        { kind: "action", name: "Rend", attackBonus, range: "reach 10 ft.", damageFormula: "1d6+" + (4 + level), damageType: "piercing" },
        { kind: "action", name: "Breath Weapon", range: "30-foot cone", damageFormula: "2d6", damageType, save: { ability: "dexterity", dc: saveDc, success: "half" } },
      );
      return form("dragon-" + damageType, "Draconic Spirit · " + damageType, "dragon", summary,
        { ...source, resistances: [...elements], conditionImmunities: ["Charmed", "Frightened", "Poisoned"] }, block, 30, undefined, level);
    });
  }
  return steedTypes.map(([type, damageType, bonusAction]) => {
    const block = structuredClone(stats);
    block.creatureType = type;
    block.actions.push({ kind: "action", name: "Otherworldly Slam", attackBonus, range: "reach 5 ft.", damageFormula: "1d8+" + level, damageType });
    return form("steed-" + damageType, type + " steed", "steed",
      "Use controlled mount rules while riding. Review Life Bond and " + bonusAction + " at the table.", source, block, 60);
  });
}
