import { dicePerTermLimit, type DiceSuccess } from "./pools.js";

export interface ParsedDie {
  type: "die";
  count: number;
  sides: number;
  fate?: true;
  success?: DiceSuccess;
  sign?: -1;
  keep?: "highest" | "lowest";
  keepCount?: number;
  drop?: "highest" | "lowest";
  dropCount?: number;
  reroll?: number;
  explode: boolean;
}

export interface ParsedModifier {
  type: "modifier";
  value: number;
}

export interface ParsedBinding {
  type: "binding";
  path: string;
  sign?: -1;
}

export type ParsedTerm = ParsedDie | ParsedModifier | ParsedBinding;

const diePattern = /^(\d*)d(\d+|%|f)(?:(kh|kl|dh|dl)(\d*))?(?:r(\d+))?(!)?(?:(>=|<=|≥|≤)(\d+))?$/i;
const bindingPattern = /^@([a-zA-Z0-9_.-]+)$/;
const MAX_FORMULA_LENGTH = 4096;
const MAX_TERMS = 100;
const MAX_TOTAL_DICE = 10_000;

export function parseFormula(formula: string): ParsedTerm[] {
  return parseTerms(formula, false);
}

/** The pre-validation grammar is only for reproducing already recorded rolls. */
export function parseRecordedTerms(formula: string): ParsedTerm[] {
  return parseTerms(formula, true);
}

export function checkDigitSpacing(formula: string): void {
  if (/\d\s+\d/.test(formula)) throw new Error("Separate numbers with + or -.");
}

export function checkedRollValue(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
    throw new RangeError("Dice values and running totals must stay within the safe integer range.");
  }
  return value;
}

function parseTerms(formula: string, historical: boolean): ParsedTerm[] {
  if (formula.length > MAX_FORMULA_LENGTH) throw new Error(`Dice formula cannot exceed ${MAX_FORMULA_LENGTH} characters`);
  const expression = (historical ? formula : formula.trim()).replace(/^\/(?:roll|r|gmroll)\s+/i, "");
  if (!historical) checkDigitSpacing(expression);
  const normalized = historical ? expression.replace(/\s+/g, "") : expression;
  if (!normalized) throw new Error("Dice formula is empty");
  const tokens = tokenizeFormula(normalized);
  if (tokens.length > MAX_TERMS) throw new Error(`Dice formula cannot exceed ${MAX_TERMS} terms`);
  const terms = tokens.map(token => parseToken(token.replace(/\s+/g, ""), historical));
  const totalDice = terms.reduce((total, term) => total + (term.type === "die" ? term.count : 0), 0);
  if (totalDice > MAX_TOTAL_DICE) throw new Error(`Dice formula cannot exceed ${MAX_TOTAL_DICE} dice`);
  return terms;
}

function parseToken(rawToken: string, historical: boolean): ParsedTerm {
  const sign = rawToken.startsWith("-") ? -1 : 1;
  const token = rawToken.replace(/^[+-]/, "");
  if (!token) throw new Error(`Unsupported dice token: ${rawToken}`);
  const shorthand = token.toLowerCase();
  if (shorthand === "adv" || shorthand === "dis") {
    return compactParsedDie({
      type: "die",
      count: 2,
      sides: 20,
      sign: sign === -1 ? -1 : undefined,
      keep: shorthand === "adv" ? "highest" : "lowest",
      keepCount: 1,
      explode: false
    });
  }
  const dieMatch = token.match(diePattern);
  if (dieMatch) {
    const count = Number(dieMatch[1] || "1");
    if (!Number.isInteger(count) || count < 1 || count > dicePerTermLimit) throw new Error(`Dice count must be between 1 and ${dicePerTermLimit}: ${count}`);
    const fate = dieMatch[2]?.toLowerCase() === "f" ? true : undefined;
    if (fate && (dieMatch[5] || dieMatch[6] || dieMatch[7])) {
      throw new Error("Fate dice support keep and drop. Use numbered dice for rerolls, explosions and success targets.");
    }
    const sides = fate ? 3 : dieMatch[2] === "%" ? 100 : Number(dieMatch[2]);
    if (!Number.isInteger(sides) || sides < 2) throw new Error(`Die sides must be at least 2: ${sides}`);
    if (!historical) checkedRollValue(sides);
    const success: DiceSuccess | undefined = dieMatch[7] ? {
      comparison: dieMatch[7] === ">=" || dieMatch[7] === "≥" ? "atLeast" : "atMost", target: Number(dieMatch[8]),
    } : undefined;
    if (success && (!Number.isSafeInteger(sides) || !Number.isSafeInteger(success.target) || success.target < 1 || success.target > sides)) {
      throw new Error(`Success target must be a face between 1 and ${sides}.`);
    }
    const keepOrDrop = dieMatch[3]?.toLowerCase();
    const keep = keepOrDrop === "kh" ? "highest" : keepOrDrop === "kl" ? "lowest" : undefined;
    const drop = keepOrDrop === "dh" ? "highest" : keepOrDrop === "dl" ? "lowest" : undefined;
    const keepCount = keep ? Number(dieMatch[4] || "1") : undefined;
    const dropCount = drop ? Number(dieMatch[4] || "1") : undefined;
    const reroll = dieMatch[5] ? Number(dieMatch[5]) : undefined;
    if (keepCount !== undefined && (!Number.isInteger(keepCount) || keepCount < 0)) throw new Error(`Keep count must be zero or greater: ${keepCount}`);
    if (dropCount !== undefined && (!Number.isInteger(dropCount) || dropCount < 0)) throw new Error(`Drop count must be zero or greater: ${dropCount}`);
    if (reroll !== undefined && (!Number.isInteger(reroll) || reroll < 1 || reroll > sides)) throw new Error(`Reroll face must be between 1 and ${sides}: ${reroll}`);
    if (!historical) {
      if (keepCount !== undefined) checkedRollValue(keepCount);
      if (dropCount !== undefined) checkedRollValue(dropCount);
    }
    return compactParsedDie({
      type: "die",
      sign: sign === -1 ? -1 : undefined,
      count,
      sides,
      fate,
      success,
      keep,
      keepCount,
      drop,
      dropCount,
      reroll,
      explode: Boolean(dieMatch[6])
    });
  }
  if (/[<>≥≤]/.test(token)) throw new Error("Use one inclusive success target after the dice term, like 6d10>=8 or 3d6<=2.");
  const bindingMatch = token.match(bindingPattern);
  if (bindingMatch?.[1]) return sign === -1 ? { type: "binding", path: bindingMatch[1], sign: -1 } : { type: "binding", path: bindingMatch[1] };
  const numeric = Number(token);
  if (Number.isFinite(numeric)) return { type: "modifier", value: sign * (historical ? numeric : checkedRollValue(numeric)) };
  throw new Error(`Unsupported dice token: ${rawToken}`);
}

function tokenizeFormula(normalized: string): string[] {
  const tokens: string[] = [];
  let tokenStart = 0;

  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if ((char === "+" || char === "-") && index > tokenStart) {
      // In a field name an unspaced hyphen is literal, e.g. @str-mod.
      if (char === "-" && !/\s/.test(normalized[index - 1]!) &&
          !/[\s@]/.test(normalized[index + 1] ?? "") && tokenStartsWithBinding(normalized, tokenStart)) continue;
      tokens.push(normalized.slice(tokenStart, index));
      tokenStart = index;
    }
  }

  tokens.push(normalized.slice(tokenStart));
  return tokens.filter(Boolean);
}

function tokenStartsWithBinding(formula: string, tokenStart: number): boolean {
  const first = formula[tokenStart];
  let bodyStart = first === "+" || first === "-" ? tokenStart + 1 : tokenStart;
  while (bodyStart < formula.length && /\s/.test(formula[bodyStart]!)) bodyStart++;
  return formula[bodyStart] === "@";
}

function compactParsedDie(term: ParsedDie): ParsedDie {
  return Object.fromEntries(Object.entries(term).filter(([, value]) => value !== undefined)) as ParsedDie;
}
