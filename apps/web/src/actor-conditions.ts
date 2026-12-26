import type { Actor } from "@open-tabletop/core";
import { titleCaseLabel } from "./sheet-format.js";

export function actorConditionLabels(actor: Actor): string[] {
  const names: Record<string, string> = {
    blessed: "Blessed",
    poisoned: "Poisoned",
    restrained: "Restrained",
    "locked-in": "Locked In",
    jammed: "Jammed",
    "vacuum-exposed": "Vacuum Exposed",
    focused: "Focused",
    shaken: "Shaken",
    marked: "Marked"
  };
  const value = actor.data.conditions;
  if (!Array.isArray(value)) return [];
  return value
    .map((condition) => {
      if (typeof condition === "string") return names[condition] ?? titleCaseLabel(condition);
      if (condition && typeof condition === "object" && "id" in condition && typeof condition.id === "string") return names[condition.id] ?? titleCaseLabel(condition.id);
      return undefined;
    })
    .filter((condition): condition is string => Boolean(condition));
}

export function formatActorConditions(actor: Actor): string {
  const value = actor.data.conditions;
  if (!Array.isArray(value)) return "";
  return value
    .map((condition) => {
      if (typeof condition === "string") return condition;
      if (condition && typeof condition === "object" && "id" in condition && typeof condition.id === "string") return condition.id;
      return undefined;
    })
    .filter((condition): condition is string => Boolean(condition))
    .join(", ");
}

export function parseActorConditions(value: string): string[] {
  return [...new Set(value.split(",").map((condition) => condition.trim()).filter(Boolean))].slice(0, 20);
}
