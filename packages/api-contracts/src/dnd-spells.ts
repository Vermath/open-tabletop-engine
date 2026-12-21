// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import type { Item } from "./domain-types.js";

/** Some older catalog records identify the initial cast as an attack only
 * through attackType. Do not treat a later action (e.g. Produce Flame) as one. */
export function dnd5eSpellUsesAttack(data: Item["data"]): boolean {
  if (data.spellAttack !== undefined) return data.spellAttack === true;
  if (data.action !== "action" || data.level !== 0) return false;
  const id = data.compendiumId ?? data.compendiumEntryId;
  return (id === "ray-of-frost" && data.attackType === "ranged spell") ||
    (id === "shocking-grasp" && data.attackType === "melee spell");
}

/** Both level5 and 5 occur in stored spell grants. Preserve an explicit
 * named override. Never replace the original formula with an empty value. */
export function dnd5eCantripScalingFormula(data: Item["data"], level: number): string | undefined {
  const raw = data.cantripScaling;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const scaling = raw as Record<string, unknown>;
  for (const step of [17, 11, 5]) {
    if (level < step) continue;
    for (const key of ["level" + step, String(step)]) {
      const formula = scaling[key];
      if (typeof formula === "string" && formula.trim()) return formula.trim();
    }
  }
}
