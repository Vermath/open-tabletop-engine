export interface Dnd5eSrdSkill {
  id: string;
  label: string;
  ability: string;
}

export function defaultDnd5eSrdAttributes(): Record<string, number> {
  return { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 };
}

export function dnd5eSrdAbilityKeys(): string[] {
  return Object.keys(defaultDnd5eSrdAttributes());
}

const skills: Dnd5eSrdSkill[] = [
  { id: "acrobatics", label: "Acrobatics", ability: "dexterity" },
  { id: "animal-handling", label: "Animal Handling", ability: "wisdom" },
  { id: "arcana", label: "Arcana", ability: "intelligence" },
  { id: "athletics", label: "Athletics", ability: "strength" },
  { id: "deception", label: "Deception", ability: "charisma" },
  { id: "history", label: "History", ability: "intelligence" },
  { id: "insight", label: "Insight", ability: "wisdom" },
  { id: "intimidation", label: "Intimidation", ability: "charisma" },
  { id: "investigation", label: "Investigation", ability: "intelligence" },
  { id: "medicine", label: "Medicine", ability: "wisdom" },
  { id: "nature", label: "Nature", ability: "intelligence" },
  { id: "perception", label: "Perception", ability: "wisdom" },
  { id: "performance", label: "Performance", ability: "charisma" },
  { id: "persuasion", label: "Persuasion", ability: "charisma" },
  { id: "religion", label: "Religion", ability: "intelligence" },
  { id: "sleight-of-hand", label: "Sleight of Hand", ability: "dexterity" },
  { id: "stealth", label: "Stealth", ability: "dexterity" },
  { id: "survival", label: "Survival", ability: "wisdom" }
];
const skillById = new Map(skills.map((skill) => [skill.id, skill]));

/** Return independent records to callers constructing editable character catalogs. */
export function dnd5eSrdSkills(): Dnd5eSrdSkill[] {
  return skills.map((skill) => ({ ...skill }));
}

export function normalizeDnd5eSrdSkillId(skill: string): string {
  return skill.trim().replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function dnd5eSrdSkillDefinition(skillId: string): Dnd5eSrdSkill {
  const skill = skillById.get(normalizeDnd5eSrdSkillId(skillId)) ?? skillById.get("perception")!;
  return { ...skill };
}

const defaults = new Map<string, { saves: string[]; skills: string[] }>([
  ["barbarian", { saves: ["strength", "constitution"], skills: ["athletics", "intimidation"] }],
  ["bard", { saves: ["dexterity", "charisma"], skills: ["performance", "persuasion", "perception"] }],
  ["cleric", { saves: ["wisdom", "charisma"], skills: ["medicine", "religion"] }],
  ["druid", { saves: ["intelligence", "wisdom"], skills: [] }],
  ["fighter", { saves: ["strength", "constitution"], skills: ["athletics", "intimidation"] }],
  ["monk", { saves: ["strength", "dexterity"], skills: ["acrobatics", "stealth"] }],
  ["paladin", { saves: ["wisdom", "charisma"], skills: ["athletics", "persuasion"] }],
  ["ranger", { saves: ["strength", "dexterity"], skills: ["nature", "perception", "survival"] }],
  ["rogue", { saves: ["dexterity", "intelligence"], skills: ["stealth", "sleight-of-hand"] }],
  ["sorcerer", { saves: ["constitution", "charisma"], skills: ["arcana", "persuasion"] }],
  ["warlock", { saves: ["wisdom", "charisma"], skills: ["arcana", "intimidation"] }],
  ["wizard", { saves: ["intelligence", "wisdom"], skills: ["arcana", "history"] }],
]);

export function dnd5eSrdSaveProficienciesForClass(className: string | undefined, explicit: unknown): string[] {
  if (!Array.isArray(explicit)) return [...(defaults.get(className?.toLowerCase() ?? "")?.saves ?? [])];
  const attributes = defaultDnd5eSrdAttributes();
  return explicit.filter((value): value is string => typeof value === "string")
    .map((ability) => ability.toLowerCase()).filter((ability) => ability in attributes);
}

export function dnd5eSrdSkillProficienciesForClass(className: string | undefined, explicit: unknown): string[] {
  if (Array.isArray(explicit)) return dnd5eSrdSkillProficienciesFromExplicit(explicit);
  return [...(defaults.get(className?.toLowerCase() ?? "")?.skills ?? [])];
}

export function dnd5eSrdSkillProficienciesFromExplicit(explicit: unknown): string[] {
  const ids = new Set<string>();
  if (Array.isArray(explicit)) {
    for (const value of explicit) {
      if (typeof value !== "string") continue;
      const id = normalizeDnd5eSrdSkillId(value);
      if (skillById.has(id)) ids.add(id);
    }
  }
  return [...ids];
}
