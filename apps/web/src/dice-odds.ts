import { parseFormula, probabilityDistribution, type DiceChance, type DiceComparison, type DiceDistribution } from "@open-tabletop/dice-engine";

export interface DicePreview {
  distribution?: DiceDistribution;
  error?: string;
}

export function previewDice(formula: string): DicePreview {
  if (!formula.trim()) return { error: "Enter a formula such as 2d6+1." };
  try {
    return { distribution: probabilityDistribution(formula) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Check your dice notation.";
    return { error: message.length > 180 ? message.slice(0, 178) + "…" : message };
  }
}

function splitCommand(formula: string) {
  const prefix = formula.match(/^\/(?:roll|r|gmroll)\s+/i)?.[0] ?? "";
  return { prefix, body: formula.slice(prefix.length).replace(/\s+/g, "") };
}

/** Only rewrite a recognized leading d20 check. Preserve every subsequent term. */
export function d20Choices(formula: string) {
  const { prefix, body } = splitCommand(formula);
  let first;
  try { [first] = parseFormula(formula); } catch { return; }
  if (first?.type !== "die" || first.sides !== 20 || first.success || first.sign === -1 || first.explode || first.reroll) return;
  const plain = first.count === 1 && !first.keep && !first.drop;
  const pair = first.count === 2 && (first.keepCount === 1 || first.dropCount === 1);
  if (!plain && !pair) return;
  const suffix = body.replace(/^\+?[^+-]+/, "");
  const mode = plain ? "normal" : first.keep === "highest" || first.drop === "lowest" ? "advantage" : "disadvantage";
  return { mode, normal: prefix + "1d20" + suffix, advantage: prefix + "adv" + suffix, disadvantage: prefix + "dis" + suffix };
}

export function formulaExamples(formula: string) {
  const { prefix } = splitCommand(formula);
  return [
    { label: "d20+5", value: prefix + "1d20+5" },
    { label: "2d6", value: prefix + "2d6" },
    { label: "4d6 drop low", value: prefix + "4d6dl1" }
  ];
}

export function poolExamples(formula: string) {
  const { prefix } = splitCommand(formula);
  return [
    { label: "Pool", value: prefix + "6d10>=8" },
    { label: "Fate", value: prefix + "4dF" },
  ];
}

export function diceScoringHint(formula: string): string | undefined {
  let terms;
  try { terms = parseFormula(formula); } catch { return; }
  const first = terms[0];
  if (first?.type === "die" && first.success && terms.length === 1) {
    const direction = first.success.comparison === "atLeast" ? "or higher" : "or lower";
    return `Each kept face of ${first.success.target} ${direction} counts as one success. Set the target to the number needed.`;
  }
  if (terms.some((term) => term.type === "die" && term.success)) return "Count matching kept dice before applying other dice and modifiers.";
  if (terms.some((term) => term.type === "die" && term.fate)) return "Each Fate die has an equal chance of −1, 0 or +1.";
}

export function suggestedComparison(formula: string): string {
  const choices = d20Choices(formula);
  if (choices) return choices.mode === "normal" ? choices.advantage : choices.normal;
  const { prefix, body } = splitCommand(formula);
  const pool = body.match(/^(\d*)d(\d+|%)((?:>=|<=|≥|≤)\d+)$/i);
  if (pool) {
    const size = Number(pool[1] || 1);
    return prefix + (size >= 128 ? size - 1 : size + 1) + "d" + pool[2] + pool[3];
  }
  if (/^\d*df$/i.test(body)) return prefix + body + "+1";
  return prefix + (body.toLowerCase() === "2d6" ? "1d12" : "2d6");
}

export function suggestedTarget(formula: string, distribution?: DiceDistribution) {
  if (!distribution) return 15;
  if (d20Choices(formula) && distribution.min <= 15 && distribution.max >= 15) return 15;
  const { weightedSum, outcomes } = distribution;
  return Number((weightedSum + (weightedSum < 0n ? -1n : 1n) * (outcomes / 2n)) / outcomes);
}

export function readTarget(input: string): number | undefined {
  const value = Number(input);
  return input.trim() && Number.isSafeInteger(value) ? value : undefined;
}

function decimal(hundredths: bigint) {
  const sign = hundredths < 0n ? "−" : "";
  const value = hundredths < 0n ? -hundredths : hundredths;
  const fractional = String(value % 100n).padStart(2, "0").replace(/0+$/, "");
  return sign + (value / 100n).toString() + (fractional ? "." + fractional : "");
}

function roundedRatio(numerator: bigint, denominator: bigint, scale: bigint) {
  return (numerator * scale + (numerator < 0n ? -1n : 1n) * (denominator / 2n)) / denominator;
}

export function meanLabel({ weightedSum, outcomes }: DiceDistribution) {
  return decimal(roundedRatio(weightedSum, outcomes, 100n));
}

function percentageNumber({ favorable, outcomes }: DiceChance) {
  const hundredths = roundedRatio(favorable, outcomes, 10_000n);
  if (hundredths === 0n && favorable > 0n) return "<0.01";
  if (hundredths === 10_000n && favorable < outcomes) return ">99.99";
  return decimal(hundredths);
}

export function percent(chance: DiceChance): string {
  return percentageNumber(chance) + "%";
}

export function fraction({ favorable, outcomes }: DiceChance) {
  let a = favorable;
  let b = outcomes;
  while (b) [a, b] = [b, a % b];
  return `${favorable / a}/${outcomes / a}`;
}

export function compareChances(a: DiceChance, b: DiceChance) {
  const diff = b.favorable * a.outcomes - a.favorable * b.outcomes;
  if (!diff) return "A and B have the same chance.";
  const points = percentageNumber({ favorable: diff < 0n ? -diff : diff, outcomes: a.outcomes * b.outcomes });
  return `B is ${points} percentage point${points === "1" ? "" : "s"} ${diff > 0n ? "higher" : "lower"} than A.`;
}

export function meetsGoal(total: number, target: number, comparison: DiceComparison): boolean {
  return comparison === "atLeast" ? total >= target : comparison === "atMost" ? total <= target : total === target;
}

/** Group long distributions only for drawing. The exact counts remain available for each total. */
export function histogram(distribution: DiceDistribution, target: number, comparison: DiceComparison) {
  const { min, counts } = distribution;
  const perColumn = Math.ceil(counts.length / 60);
  const columns = Array.from({ length: Math.ceil(counts.length / perColumn) }, (_, column) => {
    const start = column * perColumn;
    const end = Math.min(start + perColumn, counts.length);
    let mass = 0n;
    let selected = 0n;
    for (let i = start; i < end; i++) {
      mass += counts[i]!;
      if (meetsGoal(min + i, target, comparison)) selected += counts[i]!;
    }
    return { low: min + start, high: min + (end - 1), width: end - start, mass, selected };
  });
  // Normalize by bin width so a uniform percentile die stays flat. The
  // shorter final group occupies proportionally less space on the x axis.
  const peak = columns.reduce((max, bar) => bar.mass * BigInt(max.width) > max.mass * BigInt(bar.width) ? bar : max);
  return columns.map((bar) => ({
    ...bar,
    height: Number(roundedRatio(bar.mass * BigInt(peak.width), peak.mass * BigInt(bar.width), 10_000n)) / 100,
    highlight: bar.mass ? Number(roundedRatio(bar.selected, bar.mass, 10_000n)) / 100 : 0,
  }));
}
