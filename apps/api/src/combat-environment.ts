import { dndRuleDamageTypes } from "@open-tabletop/api-contracts/table-rules";
import {
  createId, type Combat, type CombatEnvironmentMechanic, type CombatEnvironmentMechanicKind,
  type CombatEnvironmentMechanicSchedule, type CombatEnvironmentMechanicTiming,
} from "@open-tabletop/core";
import { parseFormula } from "@open-tabletop/dice-engine";
import { combatEnvironmentTiming } from "@open-tabletop/system-sdk";
import { isRecord, normalizeNonEmptyString } from "./route-input.js";

/** Keep initiative reminders private. Even a later decision to share the
 * mechanic must not reveal the GM's previous choices or their count. */
export function combatEnvironmentView(combat: Combat, manager: boolean) {
  const due = manager && combat.active ? (combat.environmentMechanics ?? []).flatMap((rule) => {
    const when = combatEnvironmentTiming(rule, combat);
    return when ? [{ mechanicId: rule.id, when }] : [];
  }) : [];
  if (manager || (!combat.environmentMechanics && !combat.environmentMechanicTriggers)) return { due, visible: {} };
  const history = combat.environmentMechanicTriggers?.filter((row) => row.visibility === "public");
  const mechanics = combat.environmentMechanics?.filter((row) => row.visibility === "public").map((mechanic) => {
    const { lastTriggeredAt, lastTriggeredRound, lastOptionId, ...publicRule } = mechanic;
    const uses = history?.filter((row) => row.mechanicId === mechanic.id);
    const last = uses?.at(-1);
    return {
      ...publicRule, triggerCount: uses?.length ?? 0,
      ...(last ? { lastTriggeredRound: last.round, lastTriggeredAt: last.updatedAt, lastOptionId: last.optionId } : {}),
    };
  });
  return { due, visible: {
    ...(mechanics ? { environmentMechanics: mechanics } : {}),
    ...(history ? { environmentMechanicTriggers: history } : {}),
  } };
}

function reviewedDamage(value: unknown) {
  if (!isRecord(value) || Object.keys(value).length !== 2) return false;
  const formula = normalizeNonEmptyString(value.formula);
  const type = normalizeNonEmptyString(value.damageType)?.toLowerCase();
  const damageType = dndRuleDamageTypes.find((item) => item === type);
  if (!formula || formula.length > 500 || !damageType) return false;
  try {
    const terms = parseFormula(formula);
    if (!terms.every((term) => term.type === "modifier" ? Number.isSafeInteger(term.value) && term.value > 0 :
      term.type === "die" && !term.sign && !term.fate && !term.explode && !term.success && !term.keep && !term.drop && !term.reroll)) return false;
    return { formula, damageType };
  } catch {
    return false;
  }
}

export interface CombatEnvironmentMechanicBody {
  kind?: unknown;
  name?: unknown;
  description?: unknown;
  visibility?: unknown;
  enabled?: unknown;
  schedule?: unknown;
  options?: unknown;
  expectedUpdatedAt?: unknown;
}

export function normalizeCombatEnvironmentMechanic(body: CombatEnvironmentMechanicBody | undefined, updating: boolean, current?: CombatEnvironmentMechanic): { ok: true; value: Pick<CombatEnvironmentMechanic, "kind" | "name" | "description" | "visibility" | "enabled" | "schedule" | "options"> } | { ok: false; message: string } {
  const kindValue = body?.kind ?? current?.kind;
  if (kindValue !== "lair_action" && kindValue !== "regional_effect") return { ok: false, message: "kind must be lair_action or regional_effect" };
  const name = normalizeNonEmptyString(body?.name ?? current?.name);
  if (!name || name.length > 120) return { ok: false, message: "name must be 1-120 characters" };
  const description = normalizeNonEmptyString(body?.description ?? current?.description);
  if (!description || description.length > 2000) return { ok: false, message: "description must be 1-2000 characters" };
  const visibilityValue = body?.visibility ?? current?.visibility ?? "gm_only";
  if (visibilityValue !== "public" && visibilityValue !== "gm_only") return { ok: false, message: "visibility must be public or gm_only" };
  const enabledValue = body?.enabled ?? current?.enabled ?? true;
  if (typeof enabledValue !== "boolean") return { ok: false, message: "enabled must be a boolean" };

  const scheduleValue = body?.schedule ?? current?.schedule;
  if (!isRecord(scheduleValue)) return { ok: false, message: "schedule is required" };
  const timing = scheduleValue.timing;
  if (timing !== "initiative_count" && timing !== "round_start" && timing !== "round_end" && timing !== "manual") {
    return { ok: false, message: "schedule.timing must be initiative_count, round_start, round_end, or manual" };
  }
  const startsAtRound = typeof scheduleValue.startsAtRound === "number" && Number.isInteger(scheduleValue.startsAtRound) ? scheduleValue.startsAtRound : (current?.schedule.startsAtRound ?? 1);
  const intervalRounds = typeof scheduleValue.intervalRounds === "number" && Number.isInteger(scheduleValue.intervalRounds) ? scheduleValue.intervalRounds : (current?.schedule.intervalRounds ?? 1);
  if (startsAtRound < 1 || startsAtRound > 1_000_000) return { ok: false, message: "schedule.startsAtRound must be an integer from 1 to 1000000" };
  if (intervalRounds < 1 || intervalRounds > 1_000_000) return { ok: false, message: "schedule.intervalRounds must be an integer from 1 to 1000000" };
  const initiativeCount = typeof scheduleValue.initiativeCount === "number" && Number.isFinite(scheduleValue.initiativeCount) ? scheduleValue.initiativeCount : current?.schedule.initiativeCount;
  if (timing === "initiative_count" && (initiativeCount === undefined || initiativeCount < -1000 || initiativeCount > 1000)) {
    return { ok: false, message: "initiative-count scheduling requires initiativeCount from -1000 to 1000" };
  }
  const schedule: CombatEnvironmentMechanicSchedule = { timing: timing as CombatEnvironmentMechanicTiming, ...(timing === "initiative_count" ? { initiativeCount } : {}), startsAtRound, intervalRounds };

  const rawOptions = body?.options ?? current?.options ?? [];
  if (!Array.isArray(rawOptions) || rawOptions.length > 20) return { ok: false, message: "options must contain at most 20 entries" };
  const options: CombatEnvironmentMechanic["options"] = [];
  for (const rawOption of rawOptions) {
    if (!isRecord(rawOption)) return { ok: false, message: "Each option must be an object" };
    const optionName = normalizeNonEmptyString(rawOption.name);
    const optionDescription = normalizeNonEmptyString(rawOption.description);
    if (!optionName || optionName.length > 120 || !optionDescription || optionDescription.length > 1000) {
      return { ok: false, message: "Each option requires a 1-120 character name and 1-1000 character description" };
    }
    const requestedId = normalizeNonEmptyString(rawOption.id);
    const existingId = updating && requestedId && current?.options.some((option) => option.id === requestedId) ? requestedId : undefined;
    if (existingId && options.some((item) => item.id === existingId)) return { ok: false, message: "Option ids must be unique" };
    const damage = rawOption.damage === undefined ? undefined : reviewedDamage(rawOption.damage);
    if (damage === false) return { ok: false, message: "Choose one D&D damage type and use positive dice or amounts such as 2d6+3." };
    options.push({ id: existingId ?? createId("cmechopt"), name: optionName, description: optionDescription, ...(damage ? { damage } : {}) });
  }
  return { ok: true, value: { kind: kindValue as CombatEnvironmentMechanicKind, name, description, visibility: visibilityValue, enabled: enabledValue, schedule, options } };
}

export function environmentMechanicAuditSummary(mechanic: CombatEnvironmentMechanic): Record<string, unknown> {
  return { id: mechanic.id, kind: mechanic.kind, name: mechanic.name, visibility: mechanic.visibility, enabled: mechanic.enabled, schedule: mechanic.schedule, optionIds: mechanic.options.map((option) => option.id), triggerCount: mechanic.triggerCount, lastTriggeredRound: mechanic.lastTriggeredRound };
}
