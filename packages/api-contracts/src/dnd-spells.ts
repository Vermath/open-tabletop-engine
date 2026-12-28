// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import type { Item } from "./domain-types.js";

/** Compare stored SRD spell references without rewriting item IDs or grants. */
export function canonicalDndSpellId(id: string): string;
export function canonicalDndSpellId(id: unknown): unknown;
export function canonicalDndSpellId(id: unknown): unknown {
  return id === "enlarge-reduce" ? "enlargereduce" : id;
}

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
  if (Array.isArray(data.levelScaling)) {
    const steps = data.levelScaling.filter((step) => typeof step?.formula === "string" && typeof step.level === "number" && step.level <= level);
    return steps.sort((a, b) => b.level - a.level)[0]?.formula;
  }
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

/** An origin-only spell keeps its own item on class advancement. With an
 * ability specified, only a different casting ability warrants offering
 * a second copy of an already available spell on that class list. */
export function dnd5eIndependentSpellOrigin(data: Item["data"], classAbility?: string): boolean {
  if (data.classSpell === true || data.preparedForClass || data.spellcastingClass) return false;
  if (!data.speciesSpell && !data.originFeatSpell && !data.invocationSpell && !data.pactTomeSpell) return false;
  return !classAbility || (typeof data.spellcastingAbility === "string" && data.spellcastingAbility !== classAbility);
}

/** Combat rounds in a length of time. A minute is ten. */
export function dndDurationRounds(value: unknown): number | undefined {
  const match = typeof value === "string" ? /(\d{1,4}) (round|minute|hour|day)s?\b/i.exec(value) : undefined;
  if (!match) return;
  const unit = { round: 1, minute: 10, hour: 600, day: 14_400 }[match[2]!.toLowerCase() as "round" | "minute" | "hour" | "day"];
  return Math.min(144_000, Number(match[1]) * unit) || undefined;
}
