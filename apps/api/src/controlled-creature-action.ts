import { type VerifiedActorRoll, verifyPreparedActorRoll, sameReviewedRolls } from "./prepared-actor-roll.js";
import { calculationOverrideContextForActor, systemActionOptions } from "./actor-runtime.js";
import { systemQuickRolls, systemActionFormula } from "./system-catalog.js";
import { actorItems } from "./campaign-record-access.js";
import { numberFromRecord, isRecord } from "./route-input.js";
import { hashStableJson } from "./stable-json.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import {
  createTimestamped,
  nowIso,
  type ChatMessage,
  type DiceRoll,
  type EngineState,
  type DndControlledCreatureActionHandoff,
  type DndControlledCreatureCreateRequest,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID,
  dndControlledCreatureHandoffRequestErrors,
  dnd5eSrdDeathSaveChatSuffix,
  dnd5eSrdNaturalD20FromRollTerms,
  resolveDnd5eSrdAction,
  type RulesActionResolutionResult,
} from "@open-tabletop/system-sdk";
import type { StateStore } from "./store.js";
import { syncDnd5eSrdResolvedConditionToCombat, syncCombatDefeatedFromActorIds } from "./combat-actor-sync.js";
import {
  systemRollTargetActorIds,
  normalizeSystemRollWeaponMasteryUse,
  dnd5eSrdRollModeLabelSuffix,
  dnd5eSrdCommitInputMessage,
  dnd5eSrdResolutionWithConcentrationCleanups,
} from "./actor-action-resolution.js";
import type { PreparedPreviewReader } from "./prepared-preview.js";

interface PreparedControlledCreatureAction extends VerifiedActorRoll {
  handoff: DndControlledCreatureActionHandoff;
}

export interface AppliedPreparedControlledCreatureAction {
  state: EngineState;
  resolution: RulesActionResolutionResult;
  sourceActorId: string;
  updatedActorIds: string[];
  rolls: DiceRoll[];
  chatMessages: ChatMessage[];
}

export function applyPreparedControlledCreatureAction(
  state: EngineState,
  campaignId: string,
  userId: string,
  prepared: PreparedControlledCreatureAction,
): AppliedPreparedControlledCreatureAction {
  const workingStore: StateStore = {
    state,
    save() {},
    replace(nextState) {
      this.state = nextState;
    },
  };
  const actionBody = prepared.request;
  const actor = workingStore.state.actors.find(
    (candidate) =>
      candidate.id === prepared.handoff.action.actorId && candidate.campaignId === campaignId && candidate.systemId === DND_5E_SRD_SYSTEM_ID,
  );
  if (!actor) throw new Error("Prepared D&D action source actor no longer exists");
  const items = actorItems(workingStore, actor);
  const calculationContext = calculationOverrideContextForActor(workingStore, actor, items);
  const rollDefinition = systemQuickRolls(actor, items, calculationContext).find((roll) => roll.id === prepared.handoff.action.rollId);
  if (!rollDefinition) throw new Error("Prepared D&D action is no longer available for this actor");
  const spellSlotLevel = numberFromRecord(actionBody, "spellSlotLevel", 1, 9);
  const actionOptions = systemActionOptions(spellSlotLevel, actionBody.resourceAmount, actionBody.useFreeResource, actionBody);
  const formula = systemActionFormula(actor, items, rollDefinition.id, actionOptions, calculationContext) ?? rollDefinition.formula;
  const resolvedRollDefinition = { ...rollDefinition, formula };
  const masteryInput = normalizeSystemRollWeaponMasteryUse(actionBody.weaponMastery);
  if (masteryInput.error) throw new Error(masteryInput.error);
  const masteryEffectRequested = masteryInput.value?.use === true;
  const effectRequested = Boolean(actionBody.applyEffect || masteryEffectRequested);
  const masteryTargetIds = masteryEffectRequested
    ? [actionBody.targetActorId, ...(actionBody.targetActorIds ?? []), masteryInput.value?.secondaryTargetActorId].filter(
        (value): value is string => typeof value === "string" && value.trim().length > 0,
      )
    : undefined;
  const targetActorIds = masteryTargetIds
    ? systemRollTargetActorIds(masteryTargetIds)
    : systemRollTargetActorIds(actionBody.targetActorIds, actionBody.targetActorId, actionBody.applyEffect ? actor.id : undefined);
  const targets = targetActorIds.map((actorId) => {
    const target = workingStore.state.actors.find((candidate) => candidate.id === actorId && candidate.campaignId === campaignId);
    if (!target) throw new Error("Prepared D&D action target actor no longer exists");
    return target;
  });
  const combat = workingStore.state.combats.find((candidate) => candidate.campaignId === campaignId && candidate.active);
  const resolutionOptions = {
    ...actionOptions,
    consumeResources: Boolean(actionBody.consumeResources),
    applyEffect: Boolean(actionBody.applyEffect),
    commit: true,
    effectChoice: actionBody.effectChoice,
    saveOutcomes: actionBody.saveOutcomes,
    reactionUse: actionBody.reactionUse,
    sneakAttackEligible: actionBody.sneakAttackEligible,
    lightExtraAttack: actionBody.lightExtraAttack,
    rechargeCheck: actionBody.rechargeCheck,
    weaponMastery: masteryInput.value,
  };
  let resolution = resolveDnd5eSrdAction({
    actor,
    items,
    roll: resolvedRollDefinition,
    targets: targets.map((target) => ({
      actor: target,
      items: actorItems(workingStore, target),
      saveOutcome: actionBody.saveOutcomes?.[target.id],
    })),
    combat,
    options: resolutionOptions,
    now: prepared.preparedAt,
  });
  if (resolution.blocked) throw new Error(resolution.blocked.reason);
  const pending = dnd5eSrdCommitInputMessage(resolution, effectRequested);
  if (pending) throw new Error(pending);
  if (!sameReviewedRolls(prepared.rolledResults, resolution.rolls))
    throw new Error("D&D action rolls changed after review; review the action again");
  const defaultRollTotal = prepared.rolledResults[0]?.rolled.total;
  const rollTotalByTarget = new Map<string, number>();
  const naturalD20ByTarget = new Map<string, number>();
  for (const result of prepared.rolledResults) {
    if (!result.resolutionRoll.targetActorId) continue;
    rollTotalByTarget.set(result.resolutionRoll.targetActorId, result.rolled.total);
    const naturalD20 = dnd5eSrdNaturalD20FromRollTerms(result.rolled.terms);
    if (naturalD20 !== undefined) naturalD20ByTarget.set(result.resolutionRoll.targetActorId, naturalD20);
  }
  const selfRoll = prepared.rolledResults.find(({ resolutionRoll }) => !resolutionRoll.targetActorId);
  const selfNaturalD20 = selfRoll ? dnd5eSrdNaturalD20FromRollTerms(selfRoll.rolled.terms) : undefined;
  const selfRollResult = selfRoll
    ? { total: selfRoll.rolled.total, ...(selfNaturalD20 !== undefined ? { naturalD20: selfNaturalD20 } : {}) }
    : undefined;
  resolution = resolveDnd5eSrdAction({
    actor,
    items,
    roll: resolvedRollDefinition,
    targets: targets.map((target) => ({
      actor: target,
      items: actorItems(workingStore, target),
      saveOutcome: actionBody.saveOutcomes?.[target.id],
      rollTotal: rollTotalByTarget.get(target.id) ?? defaultRollTotal,
      naturalD20: naturalD20ByTarget.get(target.id),
    })),
    combat,
    options: selfRollResult ? { ...resolutionOptions, selfRollResult } : resolutionOptions,
    now: prepared.preparedAt,
  });
  if (resolution.blocked) throw new Error(resolution.blocked.reason);
  const finalPending = dnd5eSrdCommitInputMessage(resolution, effectRequested);
  if (finalPending) throw new Error(finalPending);
  resolution = dnd5eSrdResolutionWithConcentrationCleanups(workingStore, campaignId, resolution);
  const resolutionHash = hashStableJson({
    actorUpdates: resolution.actorUpdates,
    itemUpdates: resolution.itemUpdates.map((item) => ({ id: item.id, data: item.data })),
    effects: resolution.effects,
    conditions: resolution.conditions,
    resourceConsumption: resolution.resourceConsumption,
    usage: resolution.usage,
    weaponMastery: resolution.weaponMastery,
    concentrationCleanups: resolution.concentrationCleanups,
    auditEvents: resolution.auditEvents,
  });
  if (resolutionHash !== prepared.resolutionHash) throw new Error("D&D action consequences changed after review; review the action again");

  const updatedActorIds: string[] = [];
  for (const update of resolution.actorUpdates) {
    const storedActor = workingStore.state.actors.find((candidate) => candidate.id === update.actorId && candidate.campaignId === campaignId);
    if (!storedActor) throw new Error("Prepared D&D action update actor no longer exists");
    storedActor.data = structuredClone(update.after);
    storedActor.updatedAt = nextRevisionTimestamp(storedActor.updatedAt);
    updatedActorIds.push(storedActor.id);
  }
  const itemRevision = nowIso();
  for (const update of resolution.itemUpdates) {
    const storedItem = workingStore.state.items.find((candidate) => candidate.id === update.id && candidate.campaignId === campaignId);
    if (!storedItem) throw new Error("Prepared D&D action update item no longer exists");
    storedItem.data = structuredClone(update.data);
    storedItem.updatedAt = nextRevisionTimestamp(storedItem.updatedAt || itemRevision);
  }
  let combatUpdated = false;
  if (effectRequested && combat) {
    for (const condition of resolution.conditions) combatUpdated = syncDnd5eSrdResolvedConditionToCombat(combat, condition) || combatUpdated;
  }
  if (combat && resolution.actorUpdates.length > 0)
    combatUpdated = syncCombatDefeatedFromActorIds(combat, workingStore.state.actors, updatedActorIds) || combatUpdated;
  if (combatUpdated && combat) combat.updatedAt = nextRevisionTimestamp(combat.updatedAt);

  const deathSaveSuffix = resolution.deathSave ? ` — ${dnd5eSrdDeathSaveChatSuffix(resolution.deathSave)}` : "";
  const rolls = prepared.rolledResults.map(
    ({ resolutionRoll, rolled, fairness }) =>
      createTimestamped("roll", {
        campaignId,
        userId,
        actorId: actor.id,
        formula: resolutionRoll.formula,
        label: `${resolutionRoll.targetActorId && prepared.rolledResults.length > 1 ? `${rollDefinition.label} (${targets.find((target) => target.id === resolutionRoll.targetActorId)?.name ?? resolutionRoll.targetActorId})` : rollDefinition.label}${dnd5eSrdRollModeLabelSuffix(resolutionRoll)}${deathSaveSuffix}`,
        visibility: actionBody.visibility ?? "public",
        terms: structuredClone(rolled.terms),
        total: rolled.total,
        fairness: structuredClone(fairness),
      }) satisfies DiceRoll,
  );
  const chatMessages = rolls.map(
    (roll) =>
      createTimestamped("msg", {
        campaignId,
        userId,
        type: "roll" as const,
        body: `${actor.name} ${roll.label}: ${roll.formula} = ${roll.total}`,
        visibility: roll.visibility,
        recipientUserIds: [],
        rollId: roll.id,
      }) satisfies ChatMessage,
  );
  workingStore.state.rolls.push(...rolls);
  workingStore.state.chat.push(...chatMessages);
  workingStore.state.auditLogs.push(
    createTimestamped("audit", {
      campaignId,
      actorUserId: userId,
      actorType: "user" as const,
      action: "system.actor.roll",
      targetType: "actor",
      targetId: actor.id,
      after: {
        systemId: actor.systemId,
        actorId: actor.id,
        rollId: rollDefinition.id,
        label: rollDefinition.label,
        consumeResources: Boolean(actionBody.consumeResources),
        applyEffect: effectRequested,
        hasResolution: true,
        preparedPreviewKey: prepared.handoff.action.preparedPreviewKey,
        controlledCreatureHandoff: true,
      },
    }),
  );
  return { state: workingStore.state, resolution, sourceActorId: actor.id, updatedActorIds: [...new Set(updatedActorIds)], rolls, chatMessages };
}

export function preparedControlledCreatureAction(
  { store, readPreparedPreview }: { store: StateStore; readPreparedPreview: PreparedPreviewReader },
  headers: Record<string, string | string[] | undefined>,
  userId: string,
  campaignId: string,
  request: DndControlledCreatureCreateRequest,
): { value: PreparedControlledCreatureAction } | { error: string } {
  const origin = request.originatingAction;
  if (!origin) return { error: "Controlled-creature request is not linked to a prepared action" };
  const path = `/api/v1/campaigns/${campaignId}/systems/${DND_5E_SRD_SYSTEM_ID}/actors/${origin.actorId}/roll`;
  const reviewed = readPreparedPreview(store, headers, { userId, key: origin.preparedPreviewKey, path });
  if ("reason" in reviewed) return { error: `Prepared D&D action is ${reviewed.reason}; review the action again` };
  const stored = reviewed.value;
  if (
    !isRecord(stored) ||
    stored.status !== "ready" ||
    !isControlledCreatureActionHandoff(stored.controlledCreatureHandoff) ||
    !isRecord(stored.preparation)
  )
    return { error: "Prepared D&D action does not contain a controlled-creature handoff" };
  const verified = verifyPreparedActorRoll(stored.preparation, {
    kind: "controlled-creature",
    actorId: origin.actorId,
    preparedPreviewKey: origin.preparedPreviewKey,
  });
  if ("error" in verified) return verified;
  const handoff = stored.controlledCreatureHandoff;
  if (
    handoff.action.actorId !== origin.actorId ||
    handoff.action.rollId !== origin.rollId ||
    handoff.action.label !== origin.label ||
    handoff.action.preparedPreviewKey !== origin.preparedPreviewKey ||
    handoff.action.resolutionHash !== origin.resolutionHash ||
    verified.value.resolutionHash !== origin.resolutionHash
  )
    return { error: "Controlled-creature handoff does not match its prepared action" };
  const requestErrors = dndControlledCreatureHandoffRequestErrors(handoff, request);
  if (requestErrors.length > 0) return { error: requestErrors.join(" ") };
  return { value: { handoff, ...verified.value } };
}

function isControlledCreatureActionHandoff(value: unknown): value is DndControlledCreatureActionHandoff {
  return (
    isRecord(value) &&
    value.version === 1 &&
    (value.status === "supported" || value.status === "manual_required") &&
    isRecord(value.action) &&
    typeof value.action.actorId === "string" &&
    typeof value.action.rollId === "string" &&
    typeof value.action.label === "string" &&
    isRecord(value.prefill) &&
    Array.isArray(value.sourcedFields) &&
    value.sourcedFields.every((field) => typeof field === "string") &&
    Array.isArray(value.manualChoices)
  );
}
