import type { Actor } from "@open-tabletop/api-contracts";
import {
  reviewAdvancementSkills, type AdvancementSkillPool, type AdvancementTrainingSelection,
} from "@open-tabletop/api-contracts/character-progression";
import {
  dnd5eSrdSkillProficienciesForClass, dnd5eSrdSkillProficienciesFromExplicit, dnd5eSrdSkills,
} from "./dnd-check-proficiencies.js";
import { dnd5eSrdActorClassLevels } from "./dnd-class-levels.js";

function startingSkills(actor: Actor) {
  const startingClass = dnd5eSrdActorClassLevels(actor)[0]?.className;
  return dnd5eSrdSkillProficienciesForClass(startingClass, actor.data.skillProficiencies);
}

export function dnd5eSrdAdvancementSkillPool(actor: Actor): AdvancementSkillPool {
  const trained = new Set(startingSkills(actor));
  const experts = new Set(dnd5eSrdSkillProficienciesFromExplicit(actor.data.skillExpertise));
  const pool: AdvancementSkillPool = { untrained: [], proficient: [] };
  for (const { id } of dnd5eSrdSkills()) {
    if (experts.has(id)) continue;
    (trained.has(id) ? pool.proficient : pool.untrained).push(id);
  }
  return pool;
}

/** The original sheet determines eligibility. Append to the proposed data so
 * first-level multiclass training and unknown table-specific skills survive. */
export function applyAdvancementSkills(
  actor: Actor, data: Actor["data"], className: string, level: number, subclass: string | undefined,
  choices: AdvancementTrainingSelection,
): void {
  if (choices.skillExpertiseChoices === undefined && choices.bonusSkillChoices === undefined) return;
  const { issue } = reviewAdvancementSkills(dnd5eSrdAdvancementSkillPool(actor), className, level, subclass, choices);
  if (issue) throw new Error(issue.message);
  if (choices.skillExpertiseChoices) {
    data.skillExpertise = [...(Array.isArray(data.skillExpertise) ? data.skillExpertise : []), ...choices.skillExpertiseChoices];
  }
  if (choices.bonusSkillChoices) {
    const previous = Array.isArray(data.skillProficiencies) ? data.skillProficiencies : startingSkills(actor);
    data.skillProficiencies = [...previous, ...choices.bonusSkillChoices];
  }
}
