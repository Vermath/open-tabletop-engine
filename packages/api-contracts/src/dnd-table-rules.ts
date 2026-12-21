import type { RuleProgram } from "./rule-program.js";

// Keep the host, visual editor and SRD strike resolver on the same damage vocabulary.
export const dndRuleDamageTypes = [
  "acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing",
  "poison", "psychic", "radiant", "slashing", "thunder",
] as const;

/** The tracker owns incapacitation, exhaustion, life state and concentration changes. */
export const dndRuleConditions = [
  "blinded", "charmed", "deafened", "frightened", "grappled", "invisible", "poisoned", "prone", "restrained",
] as const;

export function dndTableRuleProblem(game: RuleProgram): string | undefined {
  for (const entry of [...game.predicates, ...game.steps]) {
    if ("damageType" in entry && !dndRuleDamageTypes.some((name) => name === entry.damageType.toLowerCase())) {
      return "Choose a D&D damage type such as cold, fire or slashing.";
    }
    if (entry.kind === "condition" && "until" in entry &&
        !dndRuleConditions.some((name) => name === entry.condition.toLowerCase())) {
      return "Choose a temporary condition from the list. Use the condition controls for incapacitation, exhaustion or unconsciousness.";
    }
  }
}
