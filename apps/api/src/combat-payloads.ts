import type { AuditLog, Combat } from "@open-tabletop/core";
import { canCampaign, canReadActorPrivateDataById } from "./campaign-record-access.js";
import { combatActionPayloadForUser, combatantPayloadForUser } from "./combat-action-projection.js";
import { combatEnvironmentView } from "./combat-environment.js";
import { legendaryView } from "./dnd-legendary-combat.js";
import { isRecord } from "./route-input.js";
import { createTokenVisibilityCache, isTokenVisibleToUser } from "./scene-sight.js";
import type { StateStore } from "./store.js";

export function nextCombatantInTurnOrder(combat: Combat): Combat["combatants"][number] | undefined {
  if (combat.combatants.length < 2 || combat.combatants.every((combatant) => combatant.defeated)) return undefined;
  for (let step = 1; step <= combat.combatants.length; step += 1) {
    const combatant = combat.combatants[(combat.turnIndex + step) % combat.combatants.length];
    if (combatant && !combatant.defeated) return combatant.id === combat.combatants[combat.turnIndex]?.id ? undefined : combatant;
  }
  return undefined;
}

/** Splitting a location must not disclose another floor's token IDs through
 * initiative. Standalone scene combat keeps its existing campaign semantics. */
function hiddenCombatTokensOnLevels(store: StateStore, userId: string, campaignId: string, ids: string[]): Set<string> {
  const floors = new Set(store.state.scenes.filter((scene) => scene.campaignId === campaignId && scene.levels).map((scene) => scene.id));
  const hidden = new Set<string>();
  if (!floors.size || !ids.length) return hidden;
  const targets = new Set(ids);
  const cache = createTokenVisibilityCache();
  for (const token of store.state.tokens) {
    if (targets.has(token.id) && floors.has(token.sceneId) && !isTokenVisibleToUser(store, userId, campaignId, token, undefined, cache)) hidden.add(token.id);
  }
  return hidden;
}

export function combatPayloadForUser(store: StateStore, userId: string, combat: Combat): Combat {
  const canManage = canCampaign(store, userId, combat.campaignId, "combat.manage");
  const activeCombatant = combat.combatants[combat.turnIndex];
  const activeCombatantId = activeCombatant?.id;
  const nextCombatant = nextCombatantInTurnOrder(combat);
  const hidden = canManage ? new Set<string>() : hiddenCombatTokensOnLevels(store, userId, combat.campaignId, combat.combatants.map((item) => item.tokenId));
  const canPresent = (combatant: Combat["combatants"][number] | undefined) => combatant && (canManage || (combatant.hidden !== true && !hidden.has(combatant.tokenId)));
  if (hidden.size && combat.actions) {
    const actors = new Set(combat.combatants.filter((item) => hidden.has(item.tokenId)).map((item) => item.actorId));
    combat = { ...combat, olderConfirmedActions: undefined, actions: combat.actions.filter((action) => !actors.has(action.actorId) && !action.targetActorIds.some((id) => actors.has(id))) };
  }
  const environment = combatEnvironmentView(combat, canManage);
  const legendary = canManage ? legendaryView(store, userId, combat, nextCombatant) : undefined;
  const turnPresentation: NonNullable<Combat["turnPresentation"]> = {
    ...(legendary?.closing ? { legendaryAction: legendary.closing } : {}),
    ...(environment.due.length ? { environmentActions: environment.due } : {}),
    ...(canPresent(activeCombatant) ? { currentCombatantId: activeCombatant!.id } : {}),
    ...(canPresent(nextCombatant) ? { nextCombatantId: nextCombatant!.id } : {}),
  };
  const visibleCombatants = combat.combatants.filter(canPresent);
  const visibleTurnIndex = activeCombatantId
    ? Math.max(
        0,
        visibleCombatants.findIndex((combatant) => combatant.id === activeCombatantId),
      )
    : Math.min(combat.turnIndex, Math.max(0, visibleCombatants.length - 1));
  return { ...combat, turnIndex: visibleTurnIndex, turnPresentation, combatants: visibleCombatants.map((combatant) => combatantPayloadForUser(store, userId, combat.campaignId, combatant)), ...(combat.actions ? { actions: combat.actions.map((action) => combatActionPayloadForUser(store, userId, combat.campaignId, action)) } : {}), ...environment.visible, ...(combat.effectScheduleEvents ? { effectScheduleEvents: combat.effectScheduleEvents.filter((event) => canManage || canReadActorPrivateDataById(store, userId, combat.campaignId, event.actorId)) } : {}), ...(combat.legendaryActionPrompts ? { legendaryActionPrompts: legendary?.prompts ?? [] } : {}) };
}

// Apply the same visibility before pagination and in the snapshot. A change
// from private to public must not expose the previous private title or choices.
export function combatAuditForUser(store: StateStore, userId: string, combat: Combat): AuditLog[] {
  const { campaignId } = combat;
  const manager = canCampaign(store, userId, campaignId, "combat.manage");
  return store.state.auditLogs.filter((log) => {
    if (log.campaignId !== campaignId || log.targetType !== "combat" || log.targetId !== combat.id) return false;
    if (log.action === "combat.legendaryActionSpent") {
      return manager && (!isRecord(log.after) || !log.after.strike || canCampaign(store, userId, campaignId, "actor.readPrivate"));
    }
    if (manager || !log.action.startsWith("combat.environmentMechanic")) return true;
    return [log.before, log.after].every((part) => part === undefined || (isRecord(part) && part.visibility === "public"));
  }).sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .map((log) => combatAuditLogPayloadForUser(store, userId, campaignId, log));
}

function combatAuditLogPayloadForUser(store: StateStore, userId: string, campaignId: string, log: AuditLog): AuditLog {
  return { ...log, ...(log.before === undefined ? {} : { before: combatAuditValueForUser(store, userId, campaignId, log.before) }), ...(log.after === undefined ? {} : { after: combatAuditValueForUser(store, userId, campaignId, log.after) }) };
}

function combatAuditValueForUser(store: StateStore, userId: string, campaignId: string, value: unknown): unknown {
  if (!isRecord(value)) return value;
  if (value.visibility === "public" && Array.isArray(value.optionIds) && !canCampaign(store, userId, campaignId, "combat.manage")) {
    const { triggerCount: _count, lastTriggeredRound: _round, ...publicRule } = value;
    return publicRule;
  }
  if (!Array.isArray(value.combatants)) return value;
  const hidden = canCampaign(store, userId, campaignId, "combat.manage") ? new Set<string>() :
    hiddenCombatTokensOnLevels(store, userId, campaignId, value.combatants.flatMap((combatant) =>
      isRecord(combatant) && typeof combatant.tokenId === "string" ? [combatant.tokenId] : []));
  return {
    ...value,
    combatants: value.combatants.filter((combatant) => !isRecord(combatant) || typeof combatant.tokenId !== "string" || !hidden.has(combatant.tokenId)).map((combatant) => {
      if (!isRecord(combatant) || typeof combatant.actorId !== "string" || canReadActorPrivateDataById(store, userId, campaignId, combatant.actorId)) return combatant;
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
    }),
  };
}

export function combatAuditSummary(combat: Combat) {
  return {
    id: combat.id,
    campaignId: combat.campaignId,
    encounterId: combat.encounterId,
    active: combat.active,
    round: combat.round,
    turnIndex: combat.turnIndex,
    manualTurnOrder: combat.manualTurnOrder ?? false,
    combatantCount: combat.combatants.length,
    activeCombatantId: combat.combatants[combat.turnIndex]?.id,
    defeatedCount: combat.combatants.filter((combatant) => combatant.defeated).length,
    rewardCount: combat.rewards?.length ?? 0,
    combatants: combat.combatants.map((combatant) => ({ id: combatant.id, tokenId: combatant.tokenId, actorId: combatant.actorId, name: combatant.name, initiative: combatant.initiative, defeated: combatant.defeated, readiness: combatant.readiness ?? "normal", conditions: combatant.conditions ?? [], deathSaveSuccesses: combatant.deathSaveSuccesses ?? 0, deathSaveFailures: combatant.deathSaveFailures ?? 0, deathSaveOutcome: combatant.deathSaveOutcome, resourceLabel: combatant.resourceLabel, resourceUsed: combatant.resourceUsed ?? false, resourceSpent: combatant.resourceSpent ?? false })),
  };
}

export function orderedCombatants(combatants: Combat["combatants"], manualTurnOrder: boolean): Combat["combatants"] {
  if (manualTurnOrder) return combatants;
  return combatants
    .map((combatant, index) => ({ combatant, index }))
    .sort((left, right) => right.combatant.initiative - left.combatant.initiative || left.index - right.index)
    .map(({ combatant }) => combatant);
}
