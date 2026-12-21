import type { Combat, CombatAction } from "@open-tabletop/core";
import type { RulesActionResolutionResult } from "@open-tabletop/system-sdk";
import {
  canCampaign, canReadActorPrivateDataById, canReadItemPrivateData, canReadItemPrivateDataById,
} from "./campaign-record-access.js";
import { isStrikeResolution } from "./pending-combat-action.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";
import { canAnswerDefense, defenseParticipantsCurrent } from "./strike-defense.js";

export function combatantPayloadForUser(store: StateStore, userId: string, campaignId: string, combatant: Combat["combatants"][number]): Combat["combatants"][number] {
  if (!combatant.actorId || canReadActorPrivateDataById(store, userId, campaignId, combatant.actorId)) return combatant;
  const redacted = { ...combatant };
  delete redacted.conditions;
  delete redacted.deathSaveSuccesses;
  delete redacted.deathSaveFailures;
  delete redacted.deathSaveOutcome;
  delete redacted.resourceKey;
  delete redacted.resourceLabel;
  delete redacted.resourceUsed;
  delete redacted.resourceSpent;
  return redacted;
}

export function combatActionPayloadForUser(store: StateStore, userId: string, campaignId: string, action: CombatAction): CombatAction {
  const manager = canCampaign(store, userId, campaignId, "combat.manage");
  const canModerate = manager || canCampaign(store, userId, campaignId, "chat.moderate");
  const canReadRoll = (visibility: CombatAction["rolls"][number]["visibility"]): boolean => visibility === "public" || canModerate || (visibility === "whisper" && action.requestedByUserId === userId);
  const rolls = action.rolls.filter((roll) => canReadRoll(roll.visibility));
  const privateStrike = isStrikeResolution(action.resolution) && !manager;
  const actorUpdates = action.actorUpdates
    .filter((row) => !privateStrike || row.actorId === action.actorId || action.targetActorIds.includes(row.actorId))
    .map((update) => (canReadActorPrivateDataById(store, userId, campaignId, update.actorId) ? update : { ...update, before: {}, after: {} }));
  const itemUpdates = action.itemUpdates?.filter((update) => canReadItemPrivateDataById(store, userId, campaignId, update.itemId));
  const hiddenRoll = rolls.length !== action.rolls.length;
  const resolution = hiddenRoll ? undefined : rulesResolutionPayloadForUser(store, userId, campaignId, action.resolution);
  const { defense, ...base } = action;
  const visibleDefense = defense && canAnswerDefense(store, userId, action) && defenseParticipantsCurrent(store, action);
  return {
    ...base, ...(visibleDefense && { defense }), rolls, resolution,
    actorUpdates: hiddenRoll ? [] : actorUpdates,
    ...(!manager && { expectedActorUpdatedAt: undefined, expectedItemUpdatedAt: undefined }),
    ...(action.itemUpdates && { itemUpdates: hiddenRoll ? [] : itemUpdates }),
    ...(hiddenRoll && { resultSummary: undefined, effects: [], criticalOutcomes: undefined, continuationId: undefined }),
  };
}

export function rulesResolutionPayloadForUser(store: StateStore, userId: string, campaignId: string, value: unknown): RulesActionResolutionResult | undefined {
  if (!isRulesActionResolutionResult(value)) return undefined;
  const sourceVisible = canReadActorPrivateDataById(store, userId, campaignId, value.actorId);
  const strike = isStrikeResolution(value);
  const actorUpdates = value.actorUpdates
    .filter((row) => !strike || row.actorId === value.actorId || value.rolls.some((roll) => roll.targetActorId === row.actorId)
      || canReadActorPrivateDataById(store, userId, campaignId, row.actorId))
    .map((update) => (canReadActorPrivateDataById(store, userId, campaignId, update.actorId) ? update : { ...update, before: {}, after: {} }));
  const itemUpdates = value.itemUpdates.filter((item) => canReadItemPrivateData(store, userId, campaignId, item));
  const referencedActorIds = [value.actorId, ...value.actorUpdates.map((update) => update.actorId), ...value.effects.map((effect) => effect.targetActorId), ...value.conditions.map((condition) => condition.actorId), ...value.pendingSaves.map((pendingSave) => pendingSave.actorId), ...value.pendingReactions.map((pendingReaction) => pendingReaction.actorId), ...value.rolls.map((roll) => roll.targetActorId), ...(value.concentrationCleanups ?? []).flatMap((cleanup) => [cleanup.sourceActorId, ...cleanup.targetActorIds]), ...value.auditEvents.flatMap((auditEvent) => [auditEvent.actorId, auditEvent.targetActorId])].filter((actorId): actorId is string => typeof actorId === "string" && actorId.length > 0);
  const hiddenActorIds = new Set(referencedActorIds.filter((actorId) => !canReadActorPrivateDataById(store, userId, campaignId, actorId)));
  const effects = value.effects.map((effect) => {
    if (!hiddenActorIds.has(effect.targetActorId)) return effect;
    return { type: effect.type, targetActorId: effect.targetActorId, targetActorName: effect.targetActorName, ...(typeof effect.amount === "number" ? { amount: effect.amount } : {}), ...(typeof effect.damageType === "string" ? { damageType: effect.damageType } : {}), ...(Array.isArray(effect.damageTypes) ? { damageTypes: effect.damageTypes } : {}), ...(typeof effect.effectChoice === "string" ? { effectChoice: effect.effectChoice } : {}), ...(effect.choiceKind ? { choiceKind: effect.choiceKind } : {}), ...(typeof effect.conditionId === "string" ? { conditionId: effect.conditionId } : {}), ...(typeof effect.conditionName === "string" ? { conditionName: effect.conditionName } : {}), ...(typeof effect.duration === "string" ? { duration: effect.duration } : {}) };
  });
  const rolls = value.rolls.map((roll) => {
    const rollActorVisible = roll.targetActorId ? !hiddenActorIds.has(roll.targetActorId) : sourceVisible;
    return rollActorVisible ? roll : { ...roll, baseFormula: "", formula: "", d20Mode: undefined, advantageSources: [], disadvantageSources: [], saveOutcome: undefined };
  });
  const auditEvents = value.auditEvents.filter((row) => !strike || !hiddenActorIds.has(row.actorId) && (!row.targetActorId || !hiddenActorIds.has(row.targetActorId))).map((auditEvent) => {
    const hiddenActor = auditEvent.actorId ? hiddenActorIds.has(auditEvent.actorId) : !sourceVisible;
    const hiddenTarget = auditEvent.targetActorId ? hiddenActorIds.has(auditEvent.targetActorId) : false;
    return hiddenActor || hiddenTarget ? { ...auditEvent, message: "Resolution event redacted", data: undefined } : auditEvent;
  });
  const { defenseBinding: _binding, defenseReceipt: _receipt, defenseRollId: _defenseRoll, strikeEquipment: _equipment, ...metadata } = value.action.metadata ?? {};
  return {
    ...value,
    action: sourceVisible ? { ...value.action, metadata } : { ...value.action, metadata: {}, ledger: undefined },
    rolls,
    resourceConsumption: sourceVisible ? value.resourceConsumption : [],
    usage: sourceVisible ? value.usage : undefined,
    attunement: sourceVisible ? value.attunement : undefined,
    actorUpdates,
    itemUpdates,
    effects,
    conditions: value.conditions.filter((condition) => !hiddenActorIds.has(condition.actorId)),
    pendingSaves: value.pendingSaves.map((pendingSave) => (hiddenActorIds.has(pendingSave.actorId) ? { ...pendingSave, reason: "Save required", success: undefined, conditionIds: undefined } : pendingSave)),
    pendingReactions: value.pendingReactions.filter((pendingReaction) => !hiddenActorIds.has(pendingReaction.actorId)),
    concentrationCleanups: sourceVisible ? value.concentrationCleanups?.filter((cleanup) => !strike || !hiddenActorIds.has(cleanup.sourceActorId)).map((cleanup) => ({ ...cleanup, targetActorIds: cleanup.targetActorIds.filter((actorId) => !hiddenActorIds.has(actorId)) })) : undefined,
    warnings: sourceVisible && hiddenActorIds.size === 0 ? value.warnings :
      sourceVisible && typeof value.action.metadata.weaponMapSummary === "string" ? [value.action.metadata.weaponMapSummary] : [],
    auditEvents,
    blocked: value.blocked ? (sourceVisible && hiddenActorIds.size === 0 ? value.blocked : { code: "resolution_blocked", reason: "Resolution blocked" }) : undefined,
    pendingChoice: sourceVisible ? value.pendingChoice : undefined,
    deathSave: sourceVisible ? value.deathSave : undefined,
    manualResolutionRequired: value.manualResolutionRequired ? (sourceVisible && hiddenActorIds.size === 0 ? value.manualResolutionRequired : { reason: "Manual resolution required", metadata: {} }) : undefined,
  };
}

export function isRulesActionResolutionResult(value: unknown): value is RulesActionResolutionResult {
  return Boolean(isRecord(value) && isRecord(value.action) && isRecord(value.action.metadata) && typeof value.systemId === "string" && typeof value.actorId === "string" && typeof value.rollId === "string" && Array.isArray(value.rolls) && Array.isArray(value.actorUpdates) && Array.isArray(value.itemUpdates) && Array.isArray(value.effects) && Array.isArray(value.conditions) && Array.isArray(value.pendingSaves) && Array.isArray(value.pendingReactions) && Array.isArray(value.auditEvents));
}
