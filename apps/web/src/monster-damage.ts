import { dndRuleDamageTypes } from "@open-tabletop/api-contracts/table-rules";
import { recordValue, stringValue } from "./sheet-format.js";

/** Read the host's catalog split. A slash in a stat block alone never proves
 * which dice belong to a damage type. */
export function monsterDamageParts(rollId: string | undefined, metadata?: Record<string, unknown>) {
  const components = metadata?.damageComponents;
  if (!rollId?.startsWith("monster-") || !rollId.endsWith("-damage") || metadata?.calculationOverride ||
      !Array.isArray(components) || components.length !== 2) return;
  const parts: { formula: string; damageType: string }[] = [];
  for (const row of components) {
    const { formula, damageType } = recordValue(row);
    const type = dndRuleDamageTypes.find((type) => type === damageType);
    const dice = stringValue(formula);
    if (!type || !dice || parts.some((part) => part.damageType === type)) return;
    parts.push({ formula: dice, damageType: type });
  }
  if (metadata?.damageType && metadata.damageType !== parts.map((part) => part.damageType).join("/")) return;
  return parts;
}

export function monsterDamageFormula(parts: { formula: string; damageType: string }[]) {
  return parts.map((part) => part.formula + " " + part.damageType).join(" + ");
}
