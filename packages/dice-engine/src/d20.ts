import type { RollResult, RollTerm } from "./index.js";

export interface D20Choice {
  termIndex: number;
  resultIndex: number;
  value: number;
  kept: boolean;
}

/** A single d20 or the engine's advantage/disadvantage pair. A target
 * counts successes and cannot be recomputed as a change in face value. */
function selectable(term: RollTerm) {
  if (term.type !== "die" || term.sides !== 20 || term.success || term.fate || term.drop ||
    !Array.isArray(term.results) || !Array.isArray(term.kept) || term.kept.length !== 1) return false;
  if (term.results.some((face) => !Number.isInteger(face) || face < 1 || face > 20)) return false;
  if (term.results.length === 1 && (term.count === undefined || term.count === 1)) {
    return !term.keep && term.kept[0] === term.results[0];
  }
  if (term.results.length !== 2 || term.count !== 2 || term.keepCount !== 1) return false;
  return (term.keep === "highest" && term.kept[0] === Math.max(...term.results)) ||
    (term.keep === "lowest" && term.kept[0] === Math.min(...term.results));
}

export function selectableD20Faces(roll: Pick<RollResult, "terms">): D20Choice[] {
  const termIndex = roll.terms.findIndex(selectable);
  if (termIndex < 0) return [];
  const term = roll.terms[termIndex]!;
  const results = term.results!;
  // The die sorter is stable. On a tie exactly the first face was kept.
  const retained = results.indexOf(term.kept![0]!);
  return results.map((value, resultIndex) => ({ termIndex, resultIndex, value, kept: resultIndex === retained }));
}
