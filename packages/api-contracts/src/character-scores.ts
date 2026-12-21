import { dnd5eAbilities, type Dnd5eAbility, type Dnd5eAbilityScoreMethod } from "./domain-types.js";

export type Dnd5eAbilityScores = Record<Dnd5eAbility, number>;

export interface CharacterScoreRoll {
  rollId: string;
  /** Six groups in original roll order, each including its dropped die. */
  dice: number[][];
}

/** Additional options for the character creator. The original standard array
 * continues to travel under standardArrayAssignment. */
export interface CharacterScores {
  abilityScoreMethod?: Dnd5eAbilityScoreMethod;
  standardArrayAssignment?: Dnd5eAbilityScores;
  abilityScores?: Dnd5eAbilityScores;
  scoreRoll?: CharacterScoreRoll;
}

export interface CharacterPreviewDetails {
  initiative: string;
  armor: { name: string; base: number; dexterity: number; shield: number; bonus: number };
  armorPenalty: number;
  actions: Array<{ label: string; formula: string; kind: string }>;
  equipment: Array<{ name: string; quantity: number; equipped: boolean }>;
}

export const abilityRollFormula = dnd5eAbilities.map(() => "4d6kh3").join("+");
export const pointBuyBudget = 27;
export const pointBuyCosts = Object.freeze([0, 1, 2, 3, 4, 5, 7, 9] as const);

export function pointBuyCost(assignment: Dnd5eAbilityScores): number {
  return dnd5eAbilities.reduce((sum, key) => sum + (pointBuyCosts[assignment[key] - 8] ?? Infinity), 0);
}

export function validAbilityScores(value: unknown, minimum = 3, maximum = 18): value is Dnd5eAbilityScores {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== dnd5eAbilities.length) return false;
  return dnd5eAbilities.every((ability) => {
    const score = (value as Record<string, unknown>)[ability];
    return typeof score === "number" && Number.isInteger(score) && score >= minimum && score <= maximum;
  });
}

export function validScoreRoll(value: unknown): value is CharacterScoreRoll {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2) return false;
  const { rollId, dice } = value as Partial<CharacterScoreRoll>;
  return typeof rollId === "string" && rollId.length > 0 && rollId.length <= 256 && rollId.trim() === rollId &&
    Array.isArray(dice) && dice.length === dnd5eAbilities.length && dice.every((group) =>
      Array.isArray(group) && group.length === 4 && group.every((face) => Number.isInteger(face) && face >= 1 && face <= 6));
}

export function rolledScore(group: readonly number[]): number {
  return group.reduce((sum, face) => sum + face, 0) - Math.min(...group);
}

type ScoreIssue = { field: keyof CharacterScores; code: string; message: string };

/** Validate the method and its inputs. The standard array permutation and
 * the server's original dice receipt are checked separately. */
export function characterScoreIssue(input: Partial<Record<keyof CharacterScores, unknown>>): ScoreIssue | undefined {
  const { abilityScoreMethod: method, standardArrayAssignment, abilityScores, scoreRoll } = input;
  if (method === undefined && standardArrayAssignment === undefined && abilityScores === undefined && scoreRoll === undefined) return;
  if (method === "standard-array") {
    if (standardArrayAssignment === undefined) return { field: "standardArrayAssignment", code: "required", message: "Assign every standard-array score to one ability." };
    if (abilityScores !== undefined || scoreRoll !== undefined) return { field: "abilityScoreMethod", code: "conflict", message: "Use only the standard array assignment for this method." };
    return;
  }
  if (method !== "point-buy" && method !== "manual" && method !== "rolled") {
    return { field: "abilityScoreMethod", code: "invalid_choice", message: "Choose standard array, point buy, rolled or manual scores." };
  }
  if (standardArrayAssignment !== undefined || (method !== "rolled" && scoreRoll !== undefined)) {
    return { field: "abilityScoreMethod", code: "conflict", message: "Only include the scores for your selected method." };
  }
  if (method === "point-buy") {
    if (!validAbilityScores(abilityScores, 8, 15)) return { field: "abilityScores", code: "range", message: "Choose six scores from 8 to 15 before background increases." };
    if (pointBuyCost(abilityScores) > pointBuyBudget) return { field: "abilityScores", code: "over_budget", message: "Spend at most 27 points. Lower another score to free up points." };
    return;
  }
  if (method === "rolled" && !validScoreRoll(scoreRoll)) {
    return { field: "scoreRoll", code: "required", message: "Roll six scores or choose a different method." };
  }
  if (!validAbilityScores(abilityScores)) return { field: "abilityScores", code: "range", message: "Enter six whole numbers from 3 to 18 before background increases." };
  if (method === "rolled" && validScoreRoll(scoreRoll)) {
    const results = scoreRoll.dice.map(rolledScore).sort((a, b) => b - a);
    if (dnd5eAbilities.map((key) => abilityScores[key]).sort((a, b) => b - a).some((score, index) => score !== results[index])) {
      return { field: "abilityScores", code: "roll_mismatch", message: "Assign each rolled result once, including any tied scores." };
    }
  }
}

export const characterScoreProperties = {
  abilityScoreMethod: { type: "string", enum: ["standard-array", "point-buy", "rolled", "manual"] },
  abilityScores: {
    type: "object", additionalProperties: false, required: [...dnd5eAbilities],
    description: "Six base scores before background increases. Point buy uses scores from 8 to 15 worth up to 27 points.",
    properties: Object.fromEntries(dnd5eAbilities.map((ability) => [ability, { type: "integer", minimum: 3, maximum: 18 }])),
  },
  scoreRoll: {
    type: "object", additionalProperties: false, required: ["rollId", "dice"],
    description: "Required only for rolled scores. The host verifies all six groups against the creator's recorded roll.",
    properties: {
      rollId: { type: "string", minLength: 1, maxLength: 256 },
      dice: { type: "array", minItems: 6, maxItems: 6, items: { type: "array", minItems: 4, maxItems: 4, items: { type: "integer", minimum: 1, maximum: 6 } } }
    }
  }
} as const;
