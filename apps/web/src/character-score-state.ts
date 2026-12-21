import { dnd5eAbilities, dnd5eStandardArray, type Dnd5eAbility, type Dnd5eAbilityScoreMethod } from "@open-tabletop/api-contracts/domain-types";
import {
  characterScoreIssue, validAbilityScores, type CharacterScores, type Dnd5eAbilityScores, type CharacterScoreRoll
} from "@open-tabletop/api-contracts/character-scores";
import { validCreationKey } from "./creation-receipt.js";

export const scoreLabels: Record<Dnd5eAbilityScoreMethod, string> = {
  "standard-array": "Standard array", "point-buy": "Point buy", rolled: "Rolled", manual: "Manual"
};

type ManualScores = Record<Dnd5eAbility, string>;
export type ScoreChoices = {
  "standard-array": Dnd5eAbilityScores;
  "point-buy": Dnd5eAbilityScores;
  rolled?: { scoreRoll: CharacterScoreRoll; abilityScores: Dnd5eAbilityScores };
  /** Private to the draft. A refresh must not cause a second score roll. */
  pendingRollKey?: string;
  manual: ManualScores;
};

function abilityMap<T>(value: (ability: Dnd5eAbility, index: number) => T): Record<Dnd5eAbility, T> {
  return Object.fromEntries(dnd5eAbilities.map((ability, index) => [ability, value(ability, index)])) as Record<Dnd5eAbility, T>;
}

export function validStandardAssignment(value: unknown): value is Dnd5eAbilityScores {
  return validAbilityScores(value) && Object.values(value).sort((a, b) => b - a).every((value, i) => value === dnd5eStandardArray[i]);
}

/** The last valid selections for the other methods stay in this seat's
 * draft. Only the active method is ever sent for preview or creation. */
export function initialScoreChoices(input?: CharacterScores, saved?: ScoreChoices): ScoreChoices {
  const method = input?.abilityScoreMethod;
  return {
    "standard-array": input?.standardArrayAssignment ?? saved?.["standard-array"] ?? abilityMap((_, i) => dnd5eStandardArray[i]!),
    "point-buy": (method === "point-buy" && input?.abilityScores) || saved?.["point-buy"] || abilityMap(() => 8),
    manual: method === "manual" && input?.abilityScores
      ? abilityMap((ability) => String(input.abilityScores![ability]))
      : saved?.manual ?? abilityMap(() => ""),
    ...(saved?.pendingRollKey && { pendingRollKey: saved.pendingRollKey }),
    rolled: method === "rolled" && input?.abilityScores && input.scoreRoll
      ? { scoreRoll: input.scoreRoll, abilityScores: input.abilityScores } : saved?.rolled
  };
}

export function validScoreChoices(value: unknown): value is ScoreChoices {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const choices = value as Partial<ScoreChoices>;
  const { manual, rolled } = choices;
  return (choices.pendingRollKey === undefined || validCreationKey(choices.pendingRollKey)) &&
    validStandardAssignment(choices["standard-array"]) &&
    !!choices["point-buy"] && !characterScoreIssue({ abilityScoreMethod: "point-buy", abilityScores: choices["point-buy"] }) &&
    !!manual && typeof manual === "object" && !Array.isArray(manual) && Object.keys(manual).length === 6 &&
    dnd5eAbilities.every((ability) => typeof manual[ability] === "string" && manual[ability].length <= 8) &&
    (rolled === undefined || (!!rolled && typeof rolled === "object" &&
      !characterScoreIssue({ abilityScoreMethod: "rolled", abilityScores: rolled.abilityScores, scoreRoll: rolled.scoreRoll })));
}

export function validDraftScores(input: CharacterScores, saved: ScoreChoices | undefined, pending: boolean) {
  if (saved !== undefined && !validScoreChoices(saved)) return false;
  if (input.abilityScoreMethod === "standard-array" && !validStandardAssignment(input.standardArrayAssignment)) return false;
  // An unfinished roll or partly typed score is recoverable, but never a
  // valid pending submission.
  if (!pending && saved && input.standardArrayAssignment === undefined && input.abilityScores === undefined && input.scoreRoll === undefined &&
      (input.abilityScoreMethod === "manual" || input.abilityScoreMethod === "rolled")) return true;
  return !characterScoreIssue(input);
}

export function manualScore(raw: string) {
  const score = Number(raw);
  return /^\d{1,2}$/.test(raw) && score >= 3 && score <= 18 ? score : undefined;
}

export function selectedScores(method: Dnd5eAbilityScoreMethod, choices: ScoreChoices): Dnd5eAbilityScores | undefined {
  if (method === "rolled") return choices.rolled?.abilityScores;
  if (method !== "manual") return choices[method];
  const scores = abilityMap((ability) => manualScore(choices.manual[ability]));
  return validAbilityScores(scores) ? scores : undefined;
}

export function swapCreatorScore(
  assignment: Dnd5eAbilityScores, ability: Dnd5eAbility, score: number, abilities: readonly Dnd5eAbility[] = dnd5eAbilities
): Dnd5eAbilityScores {
  if (assignment[ability] === score) return assignment;
  const previous = abilities.find((key) => assignment[key] === score);
  return previous ? { ...assignment, [ability]: score, [previous]: assignment[ability] } : assignment;
}

export function previewCreatorAbilityScores(assignment: Dnd5eAbilityScores, increases: Record<string, number>) {
  return abilityMap((ability) => {
    const base = assignment[ability];
    const increase = increases[ability] ?? 0;
    const score = base + increase;
    return { base, increase, score, modifier: Math.floor((score - 10) / 2) };
  });
}
