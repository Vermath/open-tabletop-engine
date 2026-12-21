import {
  createTimestamped, nowIso, type Actor, type Combat, type CombatAction, type Item, type ChatMessage, type DiceRoll,
  type Dnd5eSrdCriticalOutcome,
} from "@open-tabletop/core";
import type { RulesActionResolutionResult } from "@open-tabletop/system-sdk";
import { syncCombatDefeatedFromActorIds, syncDnd5eSrdResolvedConditionToCombat } from "./combat-actor-sync.js";
import { isRecord, normalizeNonEmptyString } from "./route-input.js";
import { cloneRecord, hashStableJson, stableJson } from "./stable-json.js";
import { appendServerAuditLog } from "./server-audit.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { campaignActorsInOrder } from "./system-actor-access.js";
import type { StateStore } from "./store.js";
import type { FairActionRollResult } from "./prepared-actor-roll.js";

export interface SystemRollPoolEffectResult {
  type: "damage" | "healing";
  targetActorId: string;
  targetActorName: string;
  pool: string;
  amount: number;
  before: number;
  after: number;
  max: number;
  damageType?: string;
  damageTypes?: string[];
  effectChoice?: string;
  choiceKind?: string;
}

interface SystemRollUtilityEffectResult {
  type: "utility";
  targetActorId: string;
  targetActorName: string;
  effectChoice?: string;
  choiceKind?: string;
  resistance?: string[];
  immunity?: string[];
  vulnerability?: string[];
  duration?: string;
}

interface SystemRollConditionEffectResult {
  type: "condition";
  targetActorId: string;
  targetActorName: string;
  conditionId: string;
  conditionName: string;
  before: string[];
  after: string[];
  alreadyPresent: boolean;
}

export type SystemRollEffectResult = SystemRollPoolEffectResult | SystemRollConditionEffectResult | SystemRollUtilityEffectResult;

export function dnd5eSrdCriticalOutcomesForCombatAction(value: unknown): Dnd5eSrdCriticalOutcome[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isRecord(candidate)) return [];
    const targetActorId = normalizeNonEmptyString(candidate.targetActorId);
    const criticalMinimum = candidate.criticalMinimum;
    const outcome = candidate.outcome;
    const naturalD20 = candidate.naturalD20;
    if (!targetActorId || typeof criticalMinimum !== "number" || !Number.isInteger(criticalMinimum) || criticalMinimum < 1 || criticalMinimum > 20 || (outcome !== "miss" && outcome !== "hit" && outcome !== "critical-hit" && outcome !== "unresolved")) return [];
    if (naturalD20 !== undefined && (typeof naturalD20 !== "number" || !Number.isInteger(naturalD20) || naturalD20 < 1 || naturalD20 > 20)) return [];
    return [{ targetActorId, ...(typeof naturalD20 === "number" ? { naturalD20 } : {}), criticalMinimum, outcome, criticalNegated: candidate.criticalNegated === true, finalCritical: candidate.finalCritical === true }];
  });
}

export function isStrikeResolution(value: unknown): boolean {
  return isRecord(value) && isRecord(value.action) && isRecord(value.action.metadata) && value.action.metadata.strike === true;
}

// A shield or magic item equipped after the review can change the final hit
// or damage without changing the actor itself. Include new and removed items.
export function strikeEquipmentRevision(items: Item[], campaignId: string, source: string, targets: string[]) {
  return hashStableJson(Object.fromEntries(items
    .filter((item) => item.campaignId === campaignId && item.actorId && (source === item.actorId || targets.includes(item.actorId)))
    .map((item) => [item.id, item.updatedAt])));
}

export function createPendingCombatAction(input: { combat: Combat; actor: Actor; currentActors: Actor[]; currentItems: Item[]; userId: string; rollId: string; actionLabel: string; targetActorIds: string[]; applyEffect: boolean; consumeResources: boolean; resolution: RulesActionResolutionResult; rolledResults: FairActionRollResult[]; actorUpdates: RulesActionResolutionResult["actorUpdates"]; itemUpdates: Item[]; effects: SystemRollEffectResult[]; visibility: DiceRoll["visibility"]; preparedPreviewKey: string }): CombatAction {
  const itemUpdates = input.itemUpdates.map((item) => {
    const currentItem = input.currentItems.find((candidate) => candidate.id === item.id);
    return { itemId: item.id, before: currentItem && isRecord(currentItem.data) ? cloneRecord(currentItem.data) : {}, after: isRecord(item.data) ? cloneRecord(item.data) : { value: item.data } };
  });
  const continuationId = normalizeNonEmptyString(input.resolution.action.metadata.continuationId);
  const criticalOutcomes = dnd5eSrdCriticalOutcomesForCombatAction(input.resolution.action.metadata.criticalOutcomes);
  // A separate damage card also depends on equipment it doesn't modify.
  // Bind it at submission. A strike already carries its original review through reactions.
  let resolution = input.resolution;
  if (!isStrikeResolution(resolution) && input.effects.some((effect) => effect.type === "damage")) {
    const strikeEquipment = strikeEquipmentRevision(input.currentItems, input.combat.campaignId, input.actor.id, input.targetActorIds);
    const metadata = { ...resolution.action.metadata, strikeEquipment };
    resolution = { ...resolution, action: { ...resolution.action, metadata } };
  }
  const action = createTimestamped("cact", {
    campaignId: input.combat.campaignId,
    combatId: input.combat.id,
    actorId: input.actor.id,
    actorName: input.actor.name,
    requestedByUserId: input.userId,
    status: "pending_gm" as const,
    rollId: input.rollId,
    actionLabel: input.actionLabel,
    targetActorIds: input.targetActorIds,
    applyEffect: input.applyEffect,
    consumeResources: input.consumeResources,
    preparedPreviewKey: input.preparedPreviewKey,
    ...(continuationId ? { continuationId } : {}),
    ...(criticalOutcomes.length > 0 ? { criticalOutcomes } : {}),
    expectedActorUpdatedAt: Object.fromEntries(
      input.actorUpdates.flatMap((update) => {
        const actor = input.currentActors.find((candidate) => candidate.id === update.actorId);
        return actor ? [[actor.id, actor.updatedAt]] : [];
      }),
    ),
    expectedItemUpdatedAt: Object.fromEntries(
      input.itemUpdates.flatMap((updatedItem) => {
        const currentItem = input.currentItems.find((candidate) => candidate.id === updatedItem.id);
        return currentItem ? [[currentItem.id, currentItem.updatedAt]] : [];
      }),
    ),
    resolution,
    rolls: input.rolledResults.map(({ resolutionRoll, rolled, fairness }) => ({ label: resolutionRoll.label ?? input.actionLabel, formula: resolutionRoll.formula, terms: rolled.terms, total: rolled.total, fairness, targetActorId: resolutionRoll.targetActorId, visibility: input.visibility })),
    actorUpdates: input.actorUpdates.map((update) => ({ actorId: update.actorId, before: cloneRecord(update.before), after: cloneRecord(update.after) })),
    itemUpdates,
    effects: input.effects.map((effect) => combatActionEffectSummary(effect)),
    resultSummary: combatActionResultSummary(
      input.effects,
      input.rolledResults.map((result) => result.rolled.total),
    ),
  }) satisfies CombatAction;
  return action;
}

export function applyPendingCombatAction(store: StateStore, userId: string, combat: Combat, action: CombatAction): { combat: Combat; combatAction: CombatAction; updatedActors: Actor[]; rolls: DiceRoll[]; chatMessages: ChatMessage[] } | { error: string; conflict?: true } {
  const resolution = action.resolution as RulesActionResolutionResult | undefined;
  if ((isStrikeResolution(resolution) || action.effects?.some((effect) => effect.type === "damage")) &&
      resolution?.action?.metadata?.strikeEquipment !== strikeEquipmentRevision(store.state.items, combat.campaignId, action.actorId, action.targetActorIds)) {
    return { error: "Equipment no longer matches the review. Reject this request and review the action again.", conflict: true };
  }
  const actorIds = new Set(action.actorUpdates.map((update) => update.actorId));
  const missingActorId = [...actorIds].find((actorId) => !store.state.actors.some((actor) => actor.id === actorId && actor.campaignId === combat.campaignId));
  if (missingActorId) return { error: `Actor update target not found: ${missingActorId}` };
  const missingItemId = (action.itemUpdates ?? []).find((update) => !store.state.items.some((item) => item.id === update.itemId && item.campaignId === combat.campaignId))?.itemId;
  if (missingItemId) return { error: `Item update target not found: ${missingItemId}` };
  const staleActorUpdate = action.actorUpdates.find((update) => {
    const actor = store.state.actors.find((candidate) => candidate.id === update.actorId && candidate.campaignId === combat.campaignId);
    return actor && stableJson(actor.data) !== stableJson(update.before);
  });
  if (staleActorUpdate) return { error: `Actor changed after this combat action was proposed: ${staleActorUpdate.actorId}`, conflict: true };
  const staleItemUpdate = (action.itemUpdates ?? []).find((update) => {
    const item = store.state.items.find((candidate) => candidate.id === update.itemId && candidate.campaignId === combat.campaignId);
    return item && stableJson(item.data) !== stableJson(update.before);
  });
  if (staleItemUpdate) return { error: `Item changed after this combat action was proposed: ${staleItemUpdate.itemId}`, conflict: true };

  const latestRootRevision =
    [
      combat.updatedAt,
      action.updatedAt,
      ...action.actorUpdates.flatMap((update) => {
        const actor = store.state.actors.find((candidate) => candidate.id === update.actorId && candidate.campaignId === combat.campaignId);
        return actor ? [actor.updatedAt] : [];
      }),
      ...(action.itemUpdates ?? []).flatMap((update) => {
        const item = store.state.items.find((candidate) => candidate.id === update.itemId && candidate.campaignId === combat.campaignId);
        return item ? [item.updatedAt] : [];
      }),
    ]
      .sort()
      .at(-1) ?? nowIso();
  const updatedAt = nextRevisionTimestamp(latestRootRevision);
  for (const actorUpdate of action.actorUpdates) {
    const actor = store.state.actors.find((item) => item.id === actorUpdate.actorId && item.campaignId === combat.campaignId);
    if (actor) {
      actor.data = cloneRecord(actorUpdate.after);
      actor.updatedAt = updatedAt;
    }
  }
  for (const itemUpdate of action.itemUpdates ?? []) {
    const item = store.state.items.find((candidate) => candidate.id === itemUpdate.itemId && candidate.campaignId === combat.campaignId);
    if (item) {
      item.data = cloneRecord(itemUpdate.after);
      item.updatedAt = updatedAt;
    }
  }
  // A reviewed action must update the same tracker state on the GM path
  // as it does when the acting player controls every affected character.
  for (const condition of resolution?.conditions ?? []) syncDnd5eSrdResolvedConditionToCombat(combat, condition);
  syncCombatDefeatedFromActorIds(combat, store.state.actors, [...actorIds]);
  action.status = "confirmed";
  action.confirmedByUserId = userId;
  action.confirmedAt = updatedAt;
  action.updatedAt = updatedAt;
  combat.updatedAt = updatedAt;

  const rolls = action.rolls.map((roll) => createTimestamped("roll", { campaignId: combat.campaignId, userId: action.requestedByUserId, actorId: action.actorId, formula: roll.formula, label: isStrikeResolution(resolution) ? roll.label : roll.targetActorId && action.rolls.length > 1 ? `${action.actionLabel} (${roll.targetActorId})` : action.actionLabel, visibility: roll.visibility, terms: roll.terms, total: roll.total, ...(roll.fairness ? { fairness: roll.fairness } : {}) }) satisfies DiceRoll);
  const chatMessages = rolls.map((roll) => createTimestamped("msg", { campaignId: combat.campaignId, userId: action.requestedByUserId, type: "roll" as const, body: `${action.actorName} ${roll.label}: ${roll.formula} = ${roll.total}`, visibility: roll.visibility, recipientUserIds: [], rollId: roll.id }) satisfies ChatMessage);
  store.state.rolls.push(...rolls);
  store.state.chat.push(...chatMessages);
  appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.actionConfirmed", targetType: "combat", targetId: combat.id, after: { actionId: action.id, actorId: action.actorId, rollId: action.rollId, targetActorIds: action.targetActorIds, actorUpdateCount: action.actorUpdates.length, itemUpdateCount: action.itemUpdates?.length ?? 0, resultSummary: action.resultSummary } });
  const updatedActors = campaignActorsInOrder(store.state.actors, combat.campaignId, actorIds);
  return { combat, combatAction: action, updatedActors, rolls, chatMessages };
}

export function combatActionEffectSummary(effect: SystemRollEffectResult): NonNullable<CombatAction["effects"]>[number] {
  if (effect.type === "damage" || effect.type === "healing") {
    return { type: effect.type, targetActorId: effect.targetActorId, amount: effect.amount };
  }
  if (effect.type === "condition") {
    return { type: effect.type, targetActorId: effect.targetActorId, amount: (effect.after?.length ?? 0) - (effect.before?.length ?? 0) };
  }
  return { type: effect.type, targetActorId: effect.targetActorId };
}

function combatActionResultSummary(effects: SystemRollEffectResult[], totals: number[]): string {
  const damage = effects.filter((effect): effect is SystemRollPoolEffectResult => effect.type === "damage");
  const healing = effects.filter((effect): effect is SystemRollPoolEffectResult => effect.type === "healing");
  const conditions = effects.filter((effect): effect is SystemRollConditionEffectResult => effect.type === "condition");
  const parts: string[] = [];
  if (totals.length > 0) parts.push(`roll ${totals.join(", ")}`);
  if (damage.length > 0) parts.push(`${damage.reduce((sum, effect) => sum + effect.amount, 0)} damage`);
  if (healing.length > 0) parts.push(`${healing.reduce((sum, effect) => sum + effect.amount, 0)} healing`);
  if (conditions.length > 0) parts.push(`${conditions.map((effect) => effect.conditionName).join(", ")} condition`);
  return parts.join("; ") || "No automatic effect";
}
