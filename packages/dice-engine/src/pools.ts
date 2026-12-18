export const dicePerTermLimit = 1000;

/** A target applies to each kept face independently. */
export interface DiceSuccess {
  comparison: "atLeast" | "atMost";
  target: number;
}

export function meetsDiceTarget(face: number, success: DiceSuccess): boolean {
  return success.comparison === "atLeast" ? face >= success.target : face <= success.target;
}

export function scoreKeptDice(kept: readonly number[], success?: DiceSuccess, sign?: -1): number {
  let total = 0;
  for (const face of kept) total += success ? Number(meetsDiceTarget(face, success)) : face;
  return sign === -1 && total !== 0 ? -total : total;
}
