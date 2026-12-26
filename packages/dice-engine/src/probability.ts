import type { ParsedDie, ParsedTerm } from "./parser.js";
import { meetsDiceTarget } from "./pools.js";

/** Counts of equally likely, completed face combinations. No RNG is consumed. */
export interface DiceDistribution {
  min: number;
  max: number;
  /** Entry i counts total min + i. Zero preserves gaps, e.g. 1d6r3. */
  counts: readonly bigint[];
  outcomes: bigint;
  /** Divide by outcomes to obtain the mean without intermediate rounding. */
  weightedSum: bigint;
  rerolls: boolean;
}

export type DiceComparison = "atLeast" | "exactly" | "atMost";
export interface DiceChance {
  favorable: bigint;
  outcomes: bigint;
}

const maxDice = 128;
const maxSides = 1000;
const maxTotals = 2048;
const maxWork = 240_000;
type Charge = (work: number) => void;

export function effectiveKeptCount(term: ParsedDie): number {
  if (term.dropCount !== undefined) return Math.max(0, term.count - term.dropCount);
  return Math.min(term.count, term.keepCount ?? term.count);
}

/** Inclusive contribution of one kept die after removing a rerolled face. */
export function faceRange(term: ParsedDie) {
  if (term.fate) return { low: -1, high: 1 };
  const low = term.reroll === 1 ? 2 : 1;
  const high = term.reroll === term.sides ? term.sides - 1 : term.sides;
  if (!term.success) return { low, high };
  const left = Number(meetsDiceTarget(low, term.success));
  const right = Number(meetsDiceTarget(high, term.success));
  return { low: Math.min(left, right), high: Math.max(left, right) };
}

export function diceChance(distribution: DiceDistribution, target: number, comparison: DiceComparison = "atLeast"): DiceChance {
  if (!Number.isSafeInteger(target)) throw new RangeError("Use a whole number for the target.");
  const { min, counts, outcomes } = distribution;
  if (comparison === "exactly") return { favorable: counts[target - min] ?? 0n, outcomes };
  let favorable = 0n;
  for (let i = 0; i < counts.length; i++) {
    if (comparison === "atLeast" ? min + i >= target : min + i <= target) favorable += counts[i]!;
  }
  return { favorable, outcomes };
}

// Add a uniform die in linear time. Subtract the forbidden face from the
// sliding window for rerolls. The retained faces of completed rolls are
// equiprobable even with the roller's finite retry guard.
function uniform(counts: bigint[], span: number, hole: number | undefined, charge: Charge): bigint[] {
  const length = counts.length + span;
  charge(length);
  const result: bigint[] = [];
  let window = 0n;
  for (let i = 0; i < length; i++) {
    window += (counts[i] ?? 0n) - (counts[i - span - 1] ?? 0n);
    result.push(hole === undefined ? window : window - (counts[i - hole] ?? 0n));
  }
  return result;
}

function convolve(a: bigint[], b: bigint[], charge: Charge): bigint[] {
  charge(a.length * b.length);
  const result = Array<bigint>(a.length + b.length - 1).fill(0n);
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) result[i + j] = result[i + j]! + a[i]! * b[j]!;
  }
  return result;
}

function binomialRow(n: number) {
  const row = [1n];
  for (let i = 1; i <= n; i++) row.push(row[i - 1]! * BigInt(n - i + 1) / BigInt(i));
  return row;
}

/** An inclusive target divides the ordered faces into two contiguous
 * groups. For k successes, keep/drop either keeps successes first or
 * discards up to n-kept of them. No face tuple enumeration is needed. */
function poolCounts(term: ParsedDie, kept: number, charge: Charge): bigint[] {
  const { count: n, sides, reroll, success } = term;
  if (!success) throw new Error("Missing dice pool target.");
  const legal = sides - Number(reroll !== undefined);
  const wins = (success.comparison === "atLeast" ? sides - success.target + 1 : success.target)
    - Number(reroll !== undefined && meetsDiceTarget(reroll, success));
  if (!kept || !wins || wins === legal) return [BigInt(legal) ** BigInt(n)];
  charge(n * n + kept + 1);
  const keepHigh = term.keep === "highest" || term.drop === "lowest";
  const removed = keepHigh === (success.comparison === "atLeast") ? 0 : n - kept;
  const counts = Array<bigint>(kept + 1).fill(0n);
  const choose = binomialRow(n);
  for (let k = 0; k <= n; k++) {
    const score = Math.max(0, Math.min(kept, k - removed));
    counts[score] = counts[score]! + choose[k]! * BigInt(wins) ** BigInt(k) * BigInt(legal - wins) ** BigInt(n - k);
  }
  return counts;
}

/**
 * Visit faces in keep order. Each state counts assignments to higher-priority
 * faces by how many dice were selected and their subtotal. Choosing c of the
 * remaining dice for this face gives C(remaining, c) assignments. Once the
 * kept slots fill, all assignments of lower-priority faces count immediately.
 * This counts ties exactly without enumerating sides ** count tuples.
 */
function orderedCounts(n: number, kept: number, span: number, hole: number | undefined, highest: boolean, charge: Charge) {
  const faces = Array.from({ length: span + 1 }, (_, i) => i).filter((i) => i !== hole);
  const result = Array<bigint>(kept * span + 1).fill(0n);
  if (kept === 0) return [BigInt(faces.length) ** BigInt(n)];
  if (kept === 1) {
    // A maximum is at most face i iff every die is at most face i.
    if (!highest) faces.reverse();
    charge(faces.length);
    let previous = 0n;
    for (let i = 0; i < faces.length; i++) {
      const cumulative = BigInt(i + 1) ** BigInt(n);
      result[faces[i]!] = cumulative - previous;
      previous = cumulative;
    }
    return result;
  }
  if (highest) faces.reverse();
  charge(n * kept);
  const coefficients = Array.from({ length: kept }, (_, taken) => binomialRow(n - taken));
  const states = () => Array.from({ length: kept }, () => new Map<number, bigint>());
  let current = states();
  current[0]!.set(0, 1n);
  for (const [rank, face] of faces.entries()) {
    const rest = faces.length - rank - 1;
    const next = states();
    charge(kept + n);
    const powers = [1n];
    for (let i = 1; i <= n; i++) powers.push(powers[i - 1]! * BigInt(rest));
    for (let taken = 0; taken < kept; taken++) {
      const subtotals = current[taken]!;
      if (!subtotals.size) continue;
      const remaining = n - taken;
      const needed = kept - taken;
      const choose = coefficients[taken]!;
      charge(remaining + subtotals.size * (needed + 1));
      let terminal = 0n;
      for (let c = needed; c <= remaining; c++) terminal += choose[c]! * powers[remaining - c]!;
      for (const [sum, weight] of subtotals) {
        const total = sum + needed * face;
        result[total] = result[total]! + weight * terminal;
        if (!rest) continue;
        for (let c = 0; c < needed; c++) {
          const bucket = next[taken + c]!;
          const subtotal = sum + c * face;
          bucket.set(subtotal, (bucket.get(subtotal) ?? 0n) + weight * choose[c]!);
        }
      }
    }
    current = next;
  }
  return result;
}

export function distributionForTerms(terms: readonly ParsedTerm[]): DiceDistribution {
  let min = 0;
  let counts = [1n];
  let dice = 0;
  let work = 0;
  let rerolls = false;
  const charge = (cost: number) => {
    work += cost;
    if (work > maxWork) throw new RangeError("This combination takes too many steps to chart. Try fewer dice or keep fewer results.");
  };
  for (const term of terms) {
    if (term.type === "binding") throw new RangeError(`Replace @${term.path} with a number to calculate the odds.`);
    if (term.type === "modifier") {
      if (!Number.isSafeInteger(term.value)) throw new RangeError("Use whole-number modifiers within the safe integer range.");
      min += term.value;
    } else {
      if (term.explode && term.reroll !== term.sides) throw new RangeError("Exploding dice can keep adding results. Remove ! to chart a finite range.");
      dice += term.count;
      if (dice > maxDice || term.sides > maxSides) throw new RangeError(`The chart supports up to ${maxDice} dice and ${maxSides} sides per die.`);
      const kept = effectiveKeptCount(term);
      const { low, high } = faceRange(term);
      const span = high - low;
      if (counts.length + kept * span > maxTotals) throw new RangeError(`The chart can span up to ${maxTotals} totals. Try fewer dice or smaller sides.`);
      rerolls ||= term.reroll !== undefined;
      const omitted = term.reroll !== undefined && term.reroll > low && term.reroll < high ? term.reroll - low : undefined;
      min += kept * (term.sign === -1 ? -high : low);
      if (term.success) {
        const values = poolCounts(term, kept, charge);
        counts = convolve(counts, term.sign === -1 ? values.reverse() : values, charge);
      } else if (kept === term.count) {
        const hole = term.sign === -1 && omitted !== undefined ? span - omitted : omitted;
        for (let i = 0; i < term.count; i++) counts = uniform(counts, span, hole, charge);
      } else {
        const highest = term.keep === "highest" || term.drop === "lowest";
        const values = orderedCounts(term.count, kept, span, omitted, highest, charge);
        counts = convolve(counts, term.sign === -1 ? values.reverse() : values, charge);
      }
    }
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(min + (counts.length - 1))) {
      throw new RangeError("The totals exceed the safe integer range. Use smaller modifiers.");
    }
  }
  let outcomes = 0n;
  let weightedSum = 0n;
  for (let i = 0; i < counts.length; i++) {
    outcomes += counts[i]!;
    weightedSum += counts[i]! * BigInt(min + i);
  }
  return { min, max: min + (counts.length - 1), counts, outcomes, weightedSum, rerolls };
}
