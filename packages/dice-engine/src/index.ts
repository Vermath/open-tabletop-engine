import { distributionForTerms, effectiveKeptCount, faceRange, type DiceDistribution } from "./probability.js";
import { checkedRollValue, parseFormula, parseRecordedTerms, type ParsedDie, type ParsedTerm } from "./parser.js";
export { parseFormula, type ParsedBinding, type ParsedDie, type ParsedModifier, type ParsedTerm } from "./parser.js";
import { scoreKeptDice, type DiceSuccess } from "./pools.js";
export { meetsDiceTarget, scoreKeptDice, type DiceSuccess } from "./pools.js";
export { diceChance, type DiceChance, type DiceComparison, type DiceDistribution } from "./probability.js";

export interface RollTerm {
  type: "die" | "modifier" | "binding";
  sign?: -1;
  count?: number;
  sides?: number;
  fate?: true;
  success?: DiceSuccess;
  results?: number[];
  kept?: number[];
  exploded?: number[];
  keep?: "highest" | "lowest";
  keepCount?: number;
  drop?: "highest" | "lowest";
  dropCount?: number;
  reroll?: number;
  rerolled?: number[];
  value?: number;
  path?: string;
}

export interface RollResult {
  formula: string;
  terms: RollTerm[];
  total: number;
}

export interface RollOptions {
  rng?: () => number;
  bindings?: Record<string, number>;
}

export * from "./macros.js";
export * from "./inline-roll.js";
export * from "./d20.js";

const MAX_EXPLOSIONS_PER_DIE = 100;
const MAX_REROLLS_PER_DIE = 100;

export class MissingDiceBindingError extends Error {
  constructor(path: string) {
    super(`Missing value for @${path}.` + (path.includes("-") ? " Use spaces around - for subtraction." : ""));
    this.name = "MissingDiceBindingError";
  }
}

export function rollFormula(formula: string, options: RollOptions = {}): RollResult {
  return rollTerms(formula, parseFormula(formula), options, false);
}

/** Reproduce old arithmetic and tokenization only when checking an existing record. */
export function replayHistoricalFormula(formula: string, rng: () => number): RollResult {
  return rollTerms(formula, parseRecordedTerms(formula), { rng }, true);
}

function rollTerms(formula: string, parsed: ParsedTerm[], options: RollOptions, historical: boolean): RollResult {
  // Check the whole expression before drawing a die. Historical verification
  // alone retains zero for unresolved fields in previously recorded rolls.
  if (!historical) for (const term of parsed) {
    if (term.type !== "binding") continue;
    const values = options.bindings;
    if (!values || !Object.hasOwn(values, term.path) || values[term.path] === undefined) {
      throw new MissingDiceBindingError(term.path);
    }
    checkedRollValue(values[term.path]!);
  }
  const rng = options.rng ?? Math.random;
  const terms: RollTerm[] = [];
  let total = 0;

  for (const term of parsed) {
    if (term.type === "modifier") {
      terms.push({ type: "modifier", value: term.value });
      total += term.value;
    } else if (term.type === "binding") {
      const sign = term.sign === -1 ? -1 : 1;
      const value = (historical ? 0 : options.bindings![term.path]!) * sign;
      if (!historical) checkedRollValue(value);
      terms.push(compactRollTerm({ type: "binding", path: term.path, value, sign: sign === -1 ? -1 : undefined }));
      total += value;
    } else {
      const results: number[] = [];
      const exploded: number[] = [];
      const rerolled: number[] = [];
      for (let i = 0; i < term.count; i += 1) {
        let value = term.fate ? rollDie(3, rng) - 2 : rollDieWithRerolls(term, rng, rerolled);
        let explosionsForDie = 0;
        results.push(value);
        while (term.explode && value === term.sides) {
          if (explosionsForDie >= MAX_EXPLOSIONS_PER_DIE) throw new Error("Explosion limit exceeded");
          value = rollDieWithRerolls(term, rng, rerolled);
          explosionsForDie += 1;
          exploded.push(value);
          results.push(value);
        }
      }
      const kept = keepResults(results, term);
      terms.push(compactRollTerm({
        type: "die", sign: term.sign, count: term.count, sides: term.sides, fate: term.fate, success: term.success,
        results, kept, exploded, keep: term.keep, keepCount: term.keepCount,
        drop: term.drop, dropCount: term.dropCount, reroll: term.reroll, rerolled,
      }));
      const score = scoreKeptDice(kept, term.success, term.sign);
      if (!historical) checkedRollValue(score);
      total += score;
    }
    if (!historical) checkedRollValue(total);
  }

  return { formula, terms, total };
}

/**
 * Composes the final RNG seed for deterministic roll replay. A client seed
 * contributes to the recorded output, but without an independently witnessed
 * pre-roll server commitment it does not prevent a host from selecting among
 * server seeds.
 */
export function composeFairnessSeed(serverSeed: string, clientSeed?: string): string {
  return clientSeed ? `${clientSeed}:${serverSeed}` : serverSeed;
}

/**
 * Deterministic, dependency-free PRNG (xmur3 seed hash + mulberry32 stream) so a
 * roll can be reproduced from its seed in any JS runtime, including the browser.
 */
export function seededRng(seed: string): () => number {
  const nextSeed = xmur3(seed);
  return mulberry32(nextSeed());
}

function xmur3(input: string): () => number {
  let h = 1779033703 ^ input.length;
  for (let index = 0; index < input.length; index += 1) {
    h = Math.imul(h ^ input.charCodeAt(index), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  };
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatRoll(result: RollResult): string {
  return `${result.formula} = ${result.total}`;
}

/** Exact odds conditional on a completed roll. Unsupported or excessive work throws before the UI can stall. */
export function probabilityDistribution(formula: string): DiceDistribution {
  return distributionForTerms(parseFormula(formula));
}

export function probabilityRange(formula: string): { min: number; max: number } {
  const terms = parseFormula(formula);
  return terms.reduce(
    (range, term) => {
      if (term.type === "modifier") return { min: checkedRollValue(range.min + term.value), max: checkedRollValue(range.max + term.value) };
      if (term.type === "binding") throw new MissingDiceBindingError(term.path);
      if (term.explode && term.reroll !== term.sides) throw new Error("Probability range is unbounded for exploding dice");
      const keptCount = effectiveKeptCount(term);
      const { low: faceMin, high: faceMax } = faceRange(term);
      const low = checkedRollValue(keptCount * faceMin);
      const high = checkedRollValue(keptCount * faceMax);
      return {
        min: checkedRollValue(range.min + (term.sign === -1 ? -high : low)),
        max: checkedRollValue(range.max + (term.sign === -1 ? -low : high)),
      };
    },
    { min: 0, max: 0 }
  );
}

function rollDie(sides: number, rng: () => number): number {
  if (!Number.isInteger(sides) || sides < 2) throw new Error(`Invalid die sides: ${sides}`);
  const random = rng();
  if (!Number.isFinite(random) || random < 0 || random >= 1) {
    throw new Error("Dice RNG must return a finite number from 0 (inclusive) to 1 (exclusive)");
  }
  return Math.floor(random * sides) + 1;
}

function rollDieWithRerolls(term: ParsedDie, rng: () => number, rerolled: number[]): number {
  let value = rollDie(term.sides, rng);
  let rerollsForDie = 0;
  while (term.reroll !== undefined && value === term.reroll) {
    if (rerollsForDie >= MAX_REROLLS_PER_DIE) throw new Error("Reroll limit exceeded");
    rerolled.push(value);
    value = rollDie(term.sides, rng);
    rerollsForDie += 1;
  }
  return value;
}

function keepResults(results: number[], term: ParsedDie): number[] {
  if (term.drop && term.dropCount !== undefined) {
    const keptCount = Math.max(0, results.length - term.dropCount);
    const sorted = [...results].sort((a, b) => (term.drop === "lowest" ? b - a : a - b));
    return sorted.slice(0, keptCount);
  }
  if (!term.keep || term.keepCount === undefined) return results;
  const sorted = [...results].sort((a, b) => (term.keep === "highest" ? b - a : a - b));
  return sorted.slice(0, term.keepCount);
}

function compactRollTerm(term: RollTerm): RollTerm {
  return Object.fromEntries(
    Object.entries(term).filter(([key, value]) => {
      if (value === undefined) return false;
      if (Array.isArray(value) && value.length === 0 && key !== "kept") return false;
      return true;
    })
  ) as RollTerm;
}
