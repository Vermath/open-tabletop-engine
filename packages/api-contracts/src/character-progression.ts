/** Read-only advancement data. Future choices stay in the editor, outside this response. */
export interface AdvancementTraining {
  weapons: string[];
  armor: string[];
  tools: string[];
  skillChoices: string[];
  toolChoices: string[];
}

export interface AdvancementTrainingSelection {
  multiclassSkillId?: string;
  multiclassToolId?: string;
  /** Style gained at this class level. Omit for manual adjudication. */
  fightingStyle?: string;
  /** Optional, complete sets for one advancement. Omission leaves the choice to the table. */
  skillExpertiseChoices?: string[];
  bonusSkillChoices?: string[];
}

/** Skills still available for training or Expertise. Existing experts are in neither set. */
export interface AdvancementSkillPool {
  untrained: string[];
  proficient: string[];
}

type SkillField = "skillExpertiseChoices" | "bonusSkillChoices";
export interface AdvancementSkillGrant {
  title: string;
  field: SkillField;
  count: number;
  options: string[];
}

function skillGrant(pool: AdvancementSkillPool, name: string, level: number, subclass?: string): AdvancementSkillGrant | undefined {
  const field = "skillExpertiseChoices";
  if (name === "Bard" && level === 3 && subclass?.toLowerCase().replaceAll(" ", "-") === "college-of-lore") {
    return { title: "College of Lore · Bonus Proficiencies", field: "bonusSkillChoices", count: 3, options: pool.untrained };
  }
  if (name === "Wizard" && level === 2) {
    const scholar = ["arcana", "history", "investigation", "medicine", "nature", "religion"];
    return { title: "Scholar · Expertise", field, count: 1, options: pool.proficient.filter((id) => scholar.includes(id)) };
  }
  if (name === "Ranger" && level === 2) return { title: "Deft Explorer · Expertise", field, count: 1, options: pool.proficient };
  if ((name === "Bard" && level === 2) || ((name === "Bard" || name === "Ranger") && level === 9) ||
    (name === "Rogue" && (level === 1 || level === 6))) return { title: "Expertise", field, count: 2, options: pool.proficient };
}

function train(pool: AdvancementSkillPool, ids: string[]): AdvancementSkillPool {
  return { untrained: pool.untrained.filter((id) => !ids.includes(id)), proficient: [...pool.proficient, ...ids] };
}

/** Class-level skill choices used by forecasts, the editor and the authoritative review.
 * Validate a multiclass skill against the entering class separately before applying it. */
export function reviewAdvancementSkills(
  pool: AdvancementSkillPool, name: string, level: number, subclass: string | undefined, selection: AdvancementTrainingSelection,
): { grant?: AdvancementSkillGrant; next: AdvancementSkillPool; issue?: { field: SkillField; message: string } } {
  const entry = selection.multiclassSkillId;
  const next = entry && level === 1 && pool.untrained.includes(entry) ? train(pool, [entry]) : pool;
  const grant = skillGrant(next, name, level, subclass);
  for (const field of ["skillExpertiseChoices", "bonusSkillChoices"] as const) {
    const ids = selection[field];
    if (ids === undefined) continue;
    let message: string | undefined;
    if (!grant || grant.field !== field) message = "This class or subclass does not grant these skill choices at this level.";
    else if (!Array.isArray(ids) || ids.length !== grant.count || new Set(ids).size !== grant.count) {
      message = "Choose " + grant.count + " distinct " + (grant.count === 1 ? "skill" : "skills") + " or clear the choices for GM review.";
    } else if (!ids.every((id) => grant.options.includes(id))) {
      message = field === "bonusSkillChoices" ? "Choose only skills you do not have." : "Choose eligible proficient skills without Expertise.";
    }
    if (message) return { grant, next, issue: { field, message } };
  }
  if (!grant) return { next };
  const selected = selection[grant.field];
  if (!selected) return { grant, next };
  return { grant, next: grant.field === "bonusSkillChoices" ? train(next, selected)
    : { ...next, proficient: next.proficient.filter((id) => !selected.includes(id)) } };
}

/** Existing, verified knowledge and a bounded repair option for older Wizard sheets. */
export interface AdvancementWizardBook {
  spellIds: string[];
  recovery?: { count: number; maxSpellLevel: number };
  issue?: string;
}

export interface AdvancementCantrips {
  additions: number;
  options: { id: string; name: string }[];
}

export interface ProgressionFeat {
  id: string;
  name: string;
  category: string;
  summary: string;
  source: "SRD 5.2.1" | "Campaign" | "Table option";
  requiresFeature?: string;
  abilityPoints: number;
  abilityChoices: string[];
  maximumScore: number;
  minimumLevel: number;
  repeatable: boolean;
  alreadySelected: boolean;
  prerequisite?: { anyAbility: string[]; minimumScore: number };
  hitPointBonus?: number;
}

export interface ClassRequirements {
  multiclassPrerequisiteMode: "all" | "any";
  multiclassPrerequisites: { ability: string; minimum: number }[];
}

export interface ProgressionResource {
  key: string;
  /** Fixed maximum, or the fallback if the governing score is unavailable. */
  max: number;
  recovery: "short" | "long";
  ability?: string;
  requiresFeature?: string;
}

export interface ProgressionSubclass {
  id: string;
  name: string;
  selectionLevel: number;
  features: { level: number; names: string[] }[];
  hitPoints?: { atSelection: number; perClassLevel: number };
}

export interface ProgressionMilestone {
  /** Newly gained at this class level. */
  features: string[];
  feat?: "general" | "epic-boon";
  abilityBoost?: { abilities: string[]; points: number; maximum: number };
  /** Totals at this class level. */
  attacks?: number;
  weaponMasteries?: number;
  resources?: ProgressionResource[];
  casterLevel?: number;
  pact?: { level: number; slots: number };
  spells?: { ability: string; maximumLevel: number; capacity: number; bookAdditions: number; cantrips?: number };
}

export interface ProgressionClass extends ClassRequirements {
  id: string;
  name: string;
  custom: boolean;
  hitDie: string;
  fixedHitPoints: number;
  spellcastingProgression: "none" | "full" | "half" | "third" | "pact";
  subclassSelectionLevel: number;
  subclasses: ProgressionSubclass[];
  training?: AdvancementTraining;
  /** Indexed by class level minus one. */
  levels: ProgressionMilestone[];
}

export interface CharacterProgression {
  rulesVersion: string;
  actorUpdatedAt: string;
  classes: ProgressionClass[];
  currentClasses: { className: string; level: number; subclassId?: string }[];
  attributes: Record<string, number>;
  hitPointMaximum: number;
  bonusHitPointsPerLevel: number;
  feats: ProgressionFeat[];
  learnedFightingStyles?: string[];
  skillPool?: AdvancementSkillPool;
  /** Explicitly granted features that affect feat eligibility outside class schedules. */
  prerequisitesMet: string[];
  /** Indexed by character level minus one. */
  levels: { xp: number; proficiencyBonus: number; resources?: Record<string, number> }[];
  /** Indexed by effective caster level minus one, then slot level minus one. */
  spellSlots: readonly number[][];
}

/** Callers treat an empty authored prerequisite list as unavailable. */
export function unmetClassRequirements(profile: ClassRequirements, scores: Record<string, number>) {
  const checks = profile.multiclassPrerequisites;
  const missing = checks.filter(({ ability, minimum }) => (scores[ability] ?? 10) < minimum);
  return profile.multiclassPrerequisiteMode === "any" && missing.length < checks.length ? [] : missing;
}

export function progressionResourceMaximum(resource: ProgressionResource, scores: Record<string, unknown>): number {
  const score = resource.ability && scores[resource.ability];
  return typeof score === "number" && Number.isFinite(score)
    ? Math.max(1, Math.floor((score - 10) / 2))
    : resource.max;
}

/** An increase with a cap can never reduce an already higher score. */
export function progressionBoost(score: number, points: number, maximum: number): number {
  return Math.max(score, Math.min(score + points, maximum));
}

const level = { type: "integer", minimum: 1, maximum: 20 };
const levels = (items: object) => ({ type: "array", minItems: 20, maxItems: 20, items });
const text = { type: "string" };
const count = { type: "integer", minimum: 0 };
const totals = { type: "object", additionalProperties: count };

const skillList = { type: "array", uniqueItems: true, maxItems: 18, items: text } as const;
export const advancementSkillPoolSchema = {
  type: "object", additionalProperties: false, required: ["untrained", "proficient"],
  properties: { untrained: skillList, proficient: skillList }
} as const;

export const characterProgressionSchema = {
  type: "object",
  additionalProperties: false,
  required: ["rulesVersion", "actorUpdatedAt", "classes", "currentClasses", "attributes", "hitPointMaximum", "bonusHitPointsPerLevel", "feats", "prerequisitesMet", "levels", "spellSlots"],
  properties: {
    rulesVersion: text,
    actorUpdatedAt: { type: "string", format: "date-time" },
    currentClasses: { type: "array", items: {
      type: "object", required: ["className", "level"],
      properties: { className: text, level, subclassId: text }
    } },
    classes: { type: "array", items: {
      type: "object", required: ["id", "name", "custom", "hitDie", "fixedHitPoints", "levels", "subclasses", "subclassSelectionLevel", "multiclassPrerequisites", "multiclassPrerequisiteMode"],
      properties: {
        id: text, name: text, custom: { type: "boolean" }, hitDie: text, fixedHitPoints: count,
        multiclassPrerequisiteMode: { type: "string", enum: ["all", "any"] },
        multiclassPrerequisites: { type: "array", items: { type: "object", required: ["ability", "minimum"], properties: { ability: text, minimum: count } } },
        subclassSelectionLevel: level, subclasses: { type: "array", items: { type: "object", additionalProperties: true } },
        levels: levels({ type: "object", required: ["features"], properties: { features: { type: "array", items: text } } })
      }
    } },
    feats: { type: "array", items: { type: "object", required: ["id", "name", "category"], properties: { id: text, name: text, category: text } } },
    prerequisitesMet: { type: "array", items: text },
    learnedFightingStyles: { type: "array", items: text },
    skillPool: advancementSkillPoolSchema,
    attributes: totals,
    hitPointMaximum: count,
    bonusHitPointsPerLevel: count,
    levels: levels({ type: "object", required: ["xp", "proficiencyBonus"], properties: { xp: count, proficiencyBonus: count, resources: totals } }),
    spellSlots: levels({ type: "array", items: count })
  }
} as const;
