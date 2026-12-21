import type { Combat, CombatEnvironmentMechanic, CombatEnvironmentMechanicOption } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { damageTypes } from "./typed-damage-plan.js";

type Option = Omit<CombatEnvironmentMechanicOption, "id"> & { id?: string };
export type EnvironmentDraft = Pick<CombatEnvironmentMechanic, "name" | "description" | "kind" | "visibility"> & {
  source?: { id: string; updatedAt: string };
  timing: CombatEnvironmentMechanic["schedule"]["timing"];
  count: string;
  firstRound: string;
  interval: string;
  options: Option[];
};

export function environmentDraftKey(combat: Combat, seat?: CampaignMemberInfo) {
  if (!combat.active || seat?.campaignId !== combat.campaignId || !seat.updatedAt ||
      !["owner", "gm", "assistant_gm"].includes(seat.role) || !seat.permissions.includes("combat.manage")) return;
  return localDraftKeyForSeat("combat-environment", seat, seat.updatedAt, combat.id, combat.createdAt);
}

export function environmentDraft(rule?: CombatEnvironmentMechanic): EnvironmentDraft {
  if (!rule) return {
    kind: "lair_action", name: "", description: "", visibility: "gm_only",
    timing: "initiative_count", count: "20", firstRound: "", interval: "1", options: [],
  };
  const { id, updatedAt, kind, name, description, visibility, schedule, options } = rule;
  return {
    source: { id, updatedAt }, kind, name, description, visibility, options,
    timing: schedule.timing, count: String(schedule.initiativeCount ?? 20),
    firstRound: String(schedule.startsAtRound), interval: String(schedule.intervalRounds),
  };
}

const text = (value: unknown, limit: number) => typeof value === "string" && value.length <= limit;
export function isEnvironmentDraft(value: unknown): value is EnvironmentDraft {
  if (value === null || typeof value !== "object") return false;
  const { source, kind, name, description, visibility, timing, count, firstRound, interval, options } = value as EnvironmentDraft;
  return (source === undefined || !!source && text(source.id, 200) && text(source.updatedAt, 80)) &&
    (kind === "lair_action" || kind === "regional_effect") && text(name, 120) && text(description, 2000) &&
    (visibility === "public" || visibility === "gm_only") &&
    ["initiative_count", "round_start", "round_end", "manual"].includes(timing) &&
    text(count, 30) && text(firstRound, 30) && text(interval, 30) &&
    Array.isArray(options) && options.length <= 20 && options.every((row) => !!row &&
      (row.id === undefined || text(row.id, 200)) && text(row.name, 120) && text(row.description, 1000) &&
      (row.damage === undefined || !!row.damage && text(row.damage.formula, 500) &&
        damageTypes.some((name) => name === row.damage!.damageType)));
}

/** Recheck both the binding and revision after a reload or another GM's edit.
 * Never convert a missing rule into a create, or publish stored extra fields. */
export function environmentPayload(draft: EnvironmentDraft, combat: Combat) {
  const { source, kind, visibility, timing } = draft;
  const current = combat.environmentMechanics?.find((rule) => rule.id === source?.id);
  if (source && current?.updatedAt !== source.updatedAt) return;
  return {
    kind, name: draft.name.trim(), description: draft.description.trim(), visibility,
    schedule: {
      timing, ...(timing === "initiative_count" ? { initiativeCount: Number(draft.count) } : {}),
      startsAtRound: draft.firstRound ? Number(draft.firstRound) : combat.round, intervalRounds: Number(draft.interval),
    },
    options: draft.options.map(({ id, name, description, damage }) => ({
      ...(id && current?.options.some((row) => row.id === id) ? { id } : {}),
      name: name.trim(), description: description.trim(),
      ...(damage ? { damage: { formula: damage.formula.trim(), damageType: damage.damageType } } : {}),
    })),
    expectedUpdatedAt: combat.updatedAt,
  };
}

export function floodExample(): EnvironmentDraft {
  return {
    ...environmentDraft(), name: "Flooded chamber", description: "Water bursts through the cracked sluice. Choose one surge.",
    options: [
      { name: "Freezing spray", description: "Check who is in the spray, then review cold damage.", damage: { formula: "2d6", damageType: "cold" } },
      { name: "Backwash", description: "Loose objects drift one square toward the drain." },
    ],
  };
}
