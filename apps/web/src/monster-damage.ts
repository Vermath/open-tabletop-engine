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

/** Use the same server-confirmed amounts in the roller's review and the
 * GM's queue. Missing defenses or health values stay hidden. */
export function monsterDamageReview(value: unknown) {
  const resolution = recordValue(value);
  const first = Array.isArray(resolution.rolls) && recordValue(resolution.rolls[0]);
  const rollId = stringValue(resolution.rollId) ?? (first ? stringValue(first.rollId) : undefined);
  if (!rollId?.startsWith("monster-")) return;
  const metadata = recordValue(recordValue(resolution.action).metadata);
  const parts = monsterDamageParts(rollId, metadata);
  const amounts = recordValue(metadata.damageBreakdown);
  if (!parts || Object.keys(amounts).length !== parts.length || !parts.every(({ damageType }) => {
    const amount = amounts[damageType];
    return typeof amount === "number" && Number.isSafeInteger(amount) && amount >= 0;
  })) return;
  return {
    formula: monsterDamageFormula(parts),
    before: parts.map(({ damageType }) => amounts[damageType] + " " + damageType).join(" + "),
    defenses(effect: unknown) {
      const row = recordValue(effect);
      return parts.flatMap(({ damageType }) => ["resistance", "immunity", "vulnerability"]
        .filter((kind) => Array.isArray(row[kind]) && row[kind].includes(damageType))
        .map((kind) => damageType + " " + kind));
    },
  };
}

export function pendingMonsterDamage(value: unknown) {
  const split = monsterDamageReview(value);
  const effects = recordValue(value).effects;
  if (!split || !Array.isArray(effects) || effects.length !== 1) return;
  const hit = recordValue(effects[0]);
  if (hit.type !== "damage") return;
  const hp = typeof hit.before === "number" && typeof hit.after === "number" ? hit.before + " → " + hit.after + " HP" : "";
  return [stringValue(hit.targetActorName), split.before + " before defenses", ...split.defenses(hit), hp].filter(Boolean).join(" · ");
}
