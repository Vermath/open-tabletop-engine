import type { PreparedTypedDamageResponse } from "./actor-action-review.js";
import { recordValue } from "./sheet-format.js";

type Target = PreparedTypedDamageResponse["batch"]["targets"][number];
type Defense = "normal" | "resistance" | "immunity" | "vulnerability" | "resistance-and-vulnerability";
interface Component {
  amount: number;
  damageType: string;
  adjustedAmount: number;
  defense: Defense;
}

export function resolvedMixedDamageComponents(details: unknown): Component[] {
  const components = recordValue(details).components;
  if (!Array.isArray(components)) return [];
  return components.flatMap((raw) => {
    const value = recordValue(raw);
    if (!Number.isInteger(value.amount) || !Number.isInteger(value.adjustedAmount) || typeof value.damageType !== "string") return [];
    if (!["normal", "resistance", "immunity", "vulnerability", "resistance-and-vulnerability"].includes(String(value.defense))) return [];
    return [{ amount: value.amount as number, damageType: value.damageType, adjustedAmount: value.adjustedAmount as number, defense: value.defense as Defense }];
  });
}

/** The single-hit API reports its adjusted amount and defenses on the effect. */
export function damageBreakdown(target: Target): Component[] {
  const details = target.preview.details;
  const components = resolvedMixedDamageComponents(details);
  if (components.length || !details || typeof details.amount !== "number" || typeof details.damageType !== "string") return components;
  const effects = Array.isArray(details.effects) ? details.effects : [];
  const result = effects.map(recordValue).find((entry) => entry.type === "damage" && entry.targetActorId === target.actorId);
  if (!result || typeof result.amount !== "number") return [];
  const applies = (kind: string) => Array.isArray(result[kind]) && result[kind].includes(details.damageType);
  const defense: Defense = applies("immunity") ? "immunity" : applies("resistance") && applies("vulnerability")
    ? "resistance-and-vulnerability" : applies("resistance") ? "resistance" : applies("vulnerability") ? "vulnerability" : "normal";
  return [{ amount: details.amount, damageType: details.damageType, adjustedAmount: result.amount, defense }];
}

export function typedDamagePreviewValue(value: unknown): string {
  if (value === undefined) return "not set";
  if (value === null) return "none";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return "structured value";
  }
}

/** The sheet and template both summarize the server preview, even if the
 * actor was changed locally while the review was being prepared. */
export function damageImpact(target: Target) {
  const { changes = [], proposedData } = target.preview;
  const hp = changes.find((entry) => entry.path === "/hp/current");
  const hpAfter = hp?.after ?? recordValue(proposedData?.hp).current;
  const temp = changes.find((entry) => /^\/(temporaryHitPoints|temporaryHp|tempHp)(\/current)?$/.test(entry.path));
  const lifecycle = changes.find((entry) => entry.path === "/lifeState");
  const lostConcentration = changes.some((entry) => entry.path === "/rulesEngine/concentration" && entry.operation === "remove");
  const saves = recordValue(proposedData?.deathSaves);
  const components = damageBreakdown(target);
  const hpLabel = typeof hpAfter === "number"
    ? "HP " + (typeof hp?.before === "number" && hp.before !== hpAfter ? hp.before + " → " : "") + hpAfter
    : undefined;
  return { hpLabel, hpAfter, temp, lifecycle, lostConcentration, saves, components };
}

export function damageChangeValue(value: unknown): string {
  const record = recordValue(value);
  if (typeof record.successes === "number" && typeof record.failures === "number") {
    return record.successes + " passed, " + record.failures + " failed";
  }
  if (typeof record.current === "number") return String(record.current);
  if (typeof record.label === "string") return record.label;
  return typedDamagePreviewValue(value);
}
