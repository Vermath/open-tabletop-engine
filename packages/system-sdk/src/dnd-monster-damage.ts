import type { DiceRollTerm } from "@open-tabletop/api-contracts";
import { dnd5eSrdCriticalDamageFormula } from "./dnd-rules-completion.js";
import type { RulesResolutionTargetInput } from "./index.js";

type Component = { damageType: string; formula: string };

/** Only the literal dice and flat amounts in the catalog qualify. Consume the
 * recorded faces in order so even two components using the same die stay distinct. */
function termAmount(formula: string, term?: DiceRollTerm): number | undefined {
  if (term?.type === "modifier" && String(term.value) === formula) return term.value;
  if (term?.type !== "die" || term.sign || term.success || term.fate || !term.sides ||
      term.count + "d" + term.sides !== formula || !term.kept || term.kept.length !== term.count ||
      term.results?.length !== term.count) return;
  let amount = 0;
  for (const [index, face] of term.kept.entries()) {
    if (!Number.isInteger(face) || face < 1 || face > term.sides || term.results[index] !== face) return;
    amount += face;
  }
  return amount;
}

/** A monster's one saved roll is the only source of component totals. No
 * second draw, proportional rounding or guessed split of a combined number. */
export function reviewedMonsterDamage(
  parts: Component[], formula: string, target: RulesResolutionTargetInput, preview: boolean,
) {
  if (target.strikeReduction !== undefined) return;
  const normal = parts.map((part) => part.formula).join("+");
  const damageComponents = formula === normal ? parts :
    parts.map((part) => ({ ...part, formula: dnd5eSrdCriticalDamageFormula(part.formula) }));
  if (damageComponents.map((part) => part.formula).join("+") !== formula) return;
  const { rollTerms, rollTotal } = target;
  if (preview && rollTotal === undefined && !rollTerms) return { damageComponents };
  if (!rollTerms || rollTotal === undefined) return;
  let next = 0;
  let total = 0;
  const damageBreakdown: Record<string, number> = {};
  for (const { damageType, formula } of damageComponents) {
    let subtotal = 0;
    for (const token of formula.split("+")) {
      const amount = termAmount(token, rollTerms[next++]);
      if (amount === undefined) return;
      subtotal += amount;
    }
    damageBreakdown[damageType] = subtotal;
    total += subtotal;
  }
  if (next === rollTerms.length && total === rollTotal) return { damageComponents, damageBreakdown };
}
