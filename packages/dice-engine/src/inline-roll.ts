import { parseFormula } from "./parser.js";

export interface InlineRoll {
  before: string;
  formula: string;
  after: string;
}

/** Only a new, explicitly confirmed message is parsed. No chat history,
 * generated card or pasted string ever rolls as a side effect of rendering. */
export function parseInlineRoll(body: string): InlineRoll {
  const start = body.indexOf("[[");
  const end = body.indexOf("]]");
  if (start < 0 || end <= start + 2 || body.lastIndexOf("[[") !== start || body.lastIndexOf("]]") !== end) {
    throw new Error("Enclose one roll in double brackets, like [[1d20+2]].");
  }
  const formula = body.slice(start + 2, end).trim();
  if (!formula || /[\r\n\[\]@/]/.test(formula)) {
    throw new Error("Use one numeric expression. Commands and sheet fields belong in the dice tray.");
  }
  const terms = parseFormula(formula);
  if (!terms.some((term) => term.type === "die")) throw new Error("Include a die, like 1d6.");
  if (terms.some((term) => term.type === "binding" || !Number.isSafeInteger(term.type === "die" ? term.sides : term.value))) {
    throw new Error("Use whole numbers within the safe integer range.");
  }
  return { before: body.slice(0, start), formula, after: body.slice(end + 2) };
}

export function renderInlineRoll({ before, after }: InlineRoll, total: number) {
  if (!Number.isSafeInteger(total)) throw new Error("Inline roll total is outside the safe integer range.");
  return { body: before + total + after, inlineRollAt: before.length };
}
