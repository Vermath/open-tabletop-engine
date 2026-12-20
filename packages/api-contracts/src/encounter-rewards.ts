// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import type { ID } from "./domain-types.js";

export interface EncounterTreasure {
  name: string;
  quantity: number;
  /** Weight per item in pounds. */
  weightLb: number;
  /** Omit to put the stack in the shared party stash. */
  recipientActorId?: ID;
}

export interface EncounterSplit {
  /** Defaults to participating PCs, or the party when a tracker has no PC links. */
  recipientActorIds?: ID[];
  /** Defeated opponents are counted once per combatant. */
  omitCombatantIds?: ID[];
  /** Omit to use remaining defeated XP after previous awards. */
  totalXp?: number;
  totalGp?: number;
  items?: EncounterTreasure[];
  note?: string;
}

export type EncounterRewardCommand = {
  expectedUserId: ID;
  expectedUpdatedAt: string;
  split: EncounterSplit;
} & ({ action: "preview" } | { action: "distribute"; previewKey: string });

export interface EncounterRewardPreview {
  status: "preview" | "distributed";
  combatId: ID;
  previewKey: string;
  rewardId?: ID;
  threats: { combatantId: ID; name: string; included: boolean; xp?: number }[];
  party: {
    actorId: ID; name: string; included: boolean; inCombat: boolean;
    level: number; xp: number; afterXp: number; nextLevelXp?: number; readyToLevel: boolean;
  }[];
  priorXp: number;
  suggestedXp: number;
  totalXp: number;
  totalGp: number;
  xpPerActor: number;
  gpPerActor: number;
  unallocatedXp: number;
  unallocatedGp: number;
  items: EncounterTreasure[];
  newStash: boolean;
  blockers: string[];
}

const str = (maxLength = 160) => ({ type: "string", minLength: 1, maxLength });
const count = { type: "integer", minimum: 0, maximum: 1_000_000_000 };
const flag = { type: "boolean" };
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: "object", additionalProperties: false, properties, required });
const list = (items: unknown, maxItems: number) => ({ type: "array", items, maxItems });
const id = str();
const treasure = object({
  name: str(), recipientActorId: id,
  quantity: { type: "integer", minimum: 1, maximum: 999_999 },
  weightLb: { type: "number", minimum: 0, maximum: 1_000_000 },
}, ["name", "quantity", "weightLb"]);
const common = {
  expectedUserId: id, expectedUpdatedAt: { type: "string", format: "date-time" },
  split: object({
    recipientActorIds: { ...list(id, 100), uniqueItems: true },
    omitCombatantIds: { ...list(id, 500), uniqueItems: true },
    totalXp: count, totalGp: count, items: list(treasure, 50), note: str(500),
  }, []),
};
const member = {
  actorId: id, name: str(500), included: flag, inCombat: flag, level: count, xp: { type: "integer" },
  afterXp: { type: "integer" }, readyToLevel: flag,
};
const summary = {
  status: { type: "string", enum: ["preview", "distributed"] }, combatId: id, previewKey: str(),
  threats: list(object({ combatantId: id, name: str(500), included: flag, xp: count }, ["combatantId", "name", "included"]), 500),
  party: list(object({ ...member, nextLevelXp: count }, Object.keys(member)), 500),
  priorXp: { type: "integer" }, suggestedXp: count, totalXp: count, totalGp: count,
  xpPerActor: count, gpPerActor: count, unallocatedXp: count, unallocatedGp: count,
  items: list(treasure, 50), newStash: flag, blockers: list(str(1000), 20),
};
export const encounterRewardSchemas = {
  EncounterRewardCommand: { oneOf: [
    object({ action: { type: "string", enum: ["preview"] }, ...common }),
    object({ action: { type: "string", enum: ["distribute"] }, ...common, previewKey: str() }),
  ] },
  EncounterRewardPreview: object({ ...summary, rewardId: id }, Object.keys(summary)),
};

/** The quick award forms and the guided distribution use the same integer split. */
export function rewardShares(totalXp: number, totalGp: number, count: number) {
  const xpPerActor = count ? Math.floor(totalXp / count) : 0;
  const gpPerActor = count ? Math.floor(totalGp / count) : 0;
  return { xpPerActor, gpPerActor, unallocatedXp: totalXp - count * xpPerActor, unallocatedGp: totalGp - count * gpPerActor };
}

export function suggestedExperience(threats: EncounterRewardPreview["threats"], priorXp: number) {
  const defeatedXp = threats.reduce((total, threat) => total + (threat.included ? threat.xp ?? 0 : 0), 0);
  return Math.max(0, defeatedXp - priorXp);
}
