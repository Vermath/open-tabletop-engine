import type { DiceRoll, DiceRollTerm } from "@open-tabletop/core";
import { selectableD20Faces as heroicInspirationDieChoices } from "@open-tabletop/dice-engine";

export { heroicInspirationDieChoices };
export type { D20Choice as HeroicInspirationDieChoice } from "@open-tabletop/dice-engine";

export interface HeroicInspirationRerollResult {
  terms: DiceRollTerm[];
  total: number;
  originalResult: number;
  replacementResult: number;
}

/** Replaces exactly one selected d20 and recomputes only that term's contribution. */
export function applyHeroicInspirationReroll(
  original: Pick<DiceRoll, "terms" | "total">,
  selection: { termIndex: number; resultIndex: number },
  replacementResult: number,
): HeroicInspirationRerollResult {
  if (!Number.isInteger(replacementResult) || replacementResult < 1 || replacementResult > 20) {
    throw new Error("Heroic Inspiration replacement must be a d20 result from 1 to 20");
  }
  const choice = heroicInspirationDieChoices(original).find(
    (candidate) => candidate.termIndex === selection.termIndex && candidate.resultIndex === selection.resultIndex,
  );
  if (!choice) throw new Error("Selected die is not an eligible d20 result");
  const terms = structuredClone(original.terms);
  const term = terms[choice.termIndex]!;
  const sign = term.sign === -1 ? -1 : 1;
  const previousContribution = term.kept![0]! * sign;
  term.results![choice.resultIndex] = replacementResult;
  term.kept = [term.keep === "lowest" ? Math.min(...term.results!) : Math.max(...term.results!)];
  const nextContribution = term.kept[0]! * sign;
  return {
    terms,
    total: original.total - previousContribution + nextContribution,
    originalResult: choice.value,
    replacementResult,
  };
}
