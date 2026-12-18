import { isRecord } from "./route-input.js";
import {
  dnd5eSrdConcentrationCleanupActorUpdates,
  type RulesActionResolutionResult,
  type Dnd5eSrdWeaponMasteryUse,
} from "@open-tabletop/system-sdk";
import type { StateStore } from "./store.js";
import { campaignActorsInOrder } from "./system-actor-access.js";

export function systemRollTargetActorIds(targetActorIds: string[] | undefined, targetActorId?: string, fallbackTargetActorId?: string): string[] {
  const explicitTargets = [...(Array.isArray(targetActorIds) ? targetActorIds : []), targetActorId].filter(
    (value): value is string => typeof value === "string" && value.trim().length > 0,
  );
  const targets = explicitTargets.length > 0 ? explicitTargets : fallbackTargetActorId ? [fallbackTargetActorId] : [];
  return [...new Set(targets.map((value) => value.trim()))];
}

export function normalizeSystemRollWeaponMasteryUse(value: unknown): { value?: Dnd5eSrdWeaponMasteryUse; error?: string } {
  if (value === undefined) return {};
  if (!isRecord(value)) return { error: "weaponMastery must be an object" };
  const allowed = new Set(["use", "damageDealt", "nickExtraAttack", "secondaryTargetActorId", "geometryConfirmed", "pushDistanceFeet"]);
  if (Object.keys(value).some((key) => !allowed.has(key))) return { error: "weaponMastery contains an unsupported field" };
  if (typeof value.use !== "boolean") return { error: "weaponMastery.use must be a boolean" };
  for (const key of ["damageDealt", "nickExtraAttack", "geometryConfirmed"] as const)
    if (value[key] !== undefined && typeof value[key] !== "boolean") return { error: `weaponMastery.${key} must be a boolean` };
  if (value.secondaryTargetActorId !== undefined && (typeof value.secondaryTargetActorId !== "string" || !value.secondaryTargetActorId.trim()))
    return { error: "weaponMastery.secondaryTargetActorId must be a non-empty string" };
  if (
    value.pushDistanceFeet !== undefined &&
    (typeof value.pushDistanceFeet !== "number" ||
      !Number.isInteger(value.pushDistanceFeet) ||
      value.pushDistanceFeet < 0 ||
      value.pushDistanceFeet > 10)
  )
    return { error: "weaponMastery.pushDistanceFeet must be an integer from 0 through 10" };
  return {
    value: {
      use: value.use,
      ...(typeof value.damageDealt === "boolean" ? { damageDealt: value.damageDealt } : {}),
      ...(typeof value.nickExtraAttack === "boolean" ? { nickExtraAttack: value.nickExtraAttack } : {}),
      ...(typeof value.secondaryTargetActorId === "string" ? { secondaryTargetActorId: value.secondaryTargetActorId.trim() } : {}),
      ...(typeof value.geometryConfirmed === "boolean" ? { geometryConfirmed: value.geometryConfirmed } : {}),
      ...(typeof value.pushDistanceFeet === "number" ? { pushDistanceFeet: value.pushDistanceFeet } : {}),
    },
  };
}

export function dnd5eSrdRollModeLabelSuffix(roll: RulesActionResolutionResult["rolls"][number]): string {
  const advantageSources = roll.advantageSources ?? [];
  const disadvantageSources = roll.disadvantageSources ?? [];
  if (roll.d20Mode === "advantage") return ` [Advantage${advantageSources.length > 0 ? `: ${advantageSources.join(", ")}` : ""}]`;
  if (roll.d20Mode === "disadvantage") return ` [Disadvantage${disadvantageSources.length > 0 ? `: ${disadvantageSources.join(", ")}` : ""}]`;
  if (roll.d20Mode === "normal" && advantageSources.length > 0 && disadvantageSources.length > 0)
    return ` [Normal: Advantage (${advantageSources.join(", ")}) and Disadvantage (${disadvantageSources.join(", ")}) cancel]`;
  return "";
}

export function dnd5eSrdCommitInputMessage(resolution: RulesActionResolutionResult, applyEffect: boolean): string | undefined {
  if (resolution.pendingSaves.some((save) => save.requiredForCommit)) return "Save outcomes are required before this D&D action can be committed.";
  if (applyEffect && resolution.weaponMastery?.status === "choice-required") return resolution.weaponMastery.message;
  if (applyEffect && resolution.pendingChoice) return resolution.pendingChoice.reason;
  if (applyEffect && resolution.manualResolutionRequired?.supportStatus === "unsupported") return resolution.manualResolutionRequired.reason;
  return undefined;
}

export function dnd5eSrdResolutionWithConcentrationCleanups(
  store: StateStore,
  campaignId: string,
  resolution: RulesActionResolutionResult,
): RulesActionResolutionResult {
  const cleanups = resolution.concentrationCleanups ?? [];
  if (cleanups.length === 0) return resolution;
  const actorUpdates = new Map(resolution.actorUpdates.map((update) => [update.actorId, update]));
  const targetIds = new Set(cleanups.flatMap((cleanup) => cleanup.targetActorIds));
  const targetActors = campaignActorsInOrder(store.state.actors, campaignId, targetIds).map((actor) => {
    const pendingUpdate = actorUpdates.get(actor.id);
    return pendingUpdate ? { ...actor, data: pendingUpdate.after } : actor;
  });
  for (const cleanupUpdate of dnd5eSrdConcentrationCleanupActorUpdates(targetActors, cleanups)) {
    const pendingUpdate = actorUpdates.get(cleanupUpdate.actorId);
    actorUpdates.set(
      cleanupUpdate.actorId,
      pendingUpdate ? { ...pendingUpdate, after: cleanupUpdate.after, reason: `${pendingUpdate.reason}; ${cleanupUpdate.reason}` } : cleanupUpdate,
    );
  }
  return { ...resolution, actorUpdates: [...actorUpdates.values()] };
}
