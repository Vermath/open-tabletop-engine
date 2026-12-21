import type { AdvancementTraining, ProgressionMilestone, ProgressionSubclass } from "@open-tabletop/api-contracts";

/** SRD 5.2.1 "As a Multiclass Character" grants, never the starting class package. */
export function entryTraining(className: string, skills: string[], instruments: string[]): AdvancementTraining | undefined {
  const training: AdvancementTraining = { weapons: [], armor: [], tools: [], skillChoices: [], toolChoices: [] };
  switch (className) {
    case "Barbarian": return { ...training, weapons: ["martial"], armor: ["shields"] };
    case "Bard": return { ...training, armor: ["light"], skillChoices: skills, toolChoices: instruments };
    case "Cleric": return { ...training, armor: ["light", "medium", "shields"] };
    case "Druid": return { ...training, armor: ["light", "shields"] };
    case "Ranger": training.skillChoices = skills;
      return { ...training, weapons: ["martial"], armor: ["light", "medium", "shields"] };
    case "Fighter":
    case "Paladin": return { ...training, weapons: ["martial"], armor: ["light", "medium", "shields"] };
    case "Rogue": return { ...training, tools: ["thieves-tools"], armor: ["light"], skillChoices: skills };
    case "Warlock": return { ...training, armor: ["light"] };
    default: return undefined;
  }
}

export function classAbilityBoost(className: string, level: number): ProgressionMilestone["abilityBoost"] {
  if (level !== 20) return;
  if (className === "Barbarian") return { abilities: ["strength", "constitution"], points: 4, maximum: 25 };
  if (className === "Monk") return { abilities: ["dexterity", "wisdom"], points: 4, maximum: 25 };
}

export function subclassHitPoints(className: string, subclassId?: string): ProgressionSubclass["hitPoints"] {
  if (className === "Sorcerer" && subclassId === "draconic-sorcery") return { atSelection: 3, perClassLevel: 1 };
}
