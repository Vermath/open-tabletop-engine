import type { AuditLog, Combat } from "@open-tabletop/core";
import { canCampaign, canReadActorPrivateDataById } from "./campaign-record-access.js";
import { combatActionPayloadForUser, combatantPayloadForUser } from "./combat-action-projection.js";
import { isHiddenParticipant } from "./combat-initiative.js";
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

/** Apply the same participant policy to live state and historical rows,
 * including older combats which did not record the hidden flag. */
function hiddenCombatTokens(store: StateStore, userId: string, combat: Combat): Set<string> {
  const { campaignId, combatants } = combat;
  const hidden = new Set(combatants.filter((item) => item.hidden).map((item) => item.tokenId));
  const targets = new Set(combatants.map((item) => item.tokenId));
  const floors = new Set(store.state.scenes.filter((scene) => scene.campaignId === campaignId && scene.levels).map((scene) => scene.id));
  const cache = createTokenVisibilityCache();
  for (const token of store.state.tokens) {
    if (!targets.has(token.id)) continue;
    if (isHiddenParticipant(token) || (floors.has(token.sceneId) && !isTokenVisibleToUser(store, userId, campaignId, token, undefined, cache))) {
      hidden.add(token.id);
    }
  }
  return hidden;
}

export function combatPayloadForUser(store: StateStore, userId: string, combat: Combat): Combat {
  const canManage = canCampaign(store, userId, combat.campaignId, "combat.manage");
  const activeCombatant = combat.combatants[combat.turnIndex];
  const activeCombatantId = activeCombatant?.id;
  const nextCombatant = nextCombatantInTurnOrder(combat);
  const hidden = canManage ? new Set<string>() : hiddenCombatTokens(store, userId, combat);
  const canPresent = (combatant: Combat["combatants"][number] | undefined) => combatant && (canManage || (combatant.hidden !== true && !hidden.has(combatant.tokenId)));
  if (hidden.size) {
    const actors = new Set(combat.combatants.flatMap((item) => hidden.has(item.tokenId) && item.actorId ? [item.actorId] : []));
    combat = {
      ...combat,
      olderConfirmedActions: undefined,
      actions: combat.actions?.filter((action) => !actors.has(action.actorId) && !action.targetActorIds.some((id) => actors.has(id))),
      rewards: combat.rewards?.filter((reward) => !reward.recipientActorIds.some((id) => actors.has(id))),
      effectScheduleEvents: combat.effectScheduleEvents?.filter((event) => !actors.has(event.actorId)),
    };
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
  const hidden = manager ? new Set<string>() : hiddenCombatTokens(store, userId, combat);
  const visible = new Map(combat.combatants.filter((row) => !hidden.has(row.tokenId)).map((row) => [row.id, row.tokenId]));
  const hiddenActors = new Set(combat.combatants.flatMap((row) => hidden.has(row.tokenId) && row.actorId ? [row.actorId] : []));
  const project = (value: unknown) => combatAuditValueForUser(store, userId, campaignId, value, manager, visible);
  return store.state.auditLogs.filter((log) => {
    if (log.campaignId !== campaignId || log.targetType !== "combat" || log.targetId !== combat.id) return false;
    if (log.action === "combat.legendaryActionSpent") {
      return manager && (!isRecord(log.after) || !log.after.strike || canCampaign(store, userId, campaignId, "actor.readPrivate"));
    }
    if (!manager && hiddenActors.size && [log.before, log.after].some((part) => {
      if (!isRecord(part) || Array.isArray(part.combatants)) return false;
      const ids = [part.actorId, part.blockedByPermission, ...[part.targetActorIds, part.updatedActorIds].flatMap((ids) => Array.isArray(ids) ? ids : [])];
      return ids.some((id) => typeof id === "string" && hiddenActors.has(id));
    })) return false;
    if (manager || !log.action.startsWith("combat.environmentMechanic")) return true;
    return [log.before, log.after].every((part) => part === undefined || (isRecord(part) && part.visibility === "public"));
  }).sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .map((log) => ({ ...log, before: project(log.before), after: project(log.after) }));
}

function combatAuditValueForUser(
  store: StateStore, userId: string, campaignId: string, value: unknown, manager: boolean, visible: Map<string, string>,
): unknown {
  if (!isRecord(value)) return value;
  if (value.visibility === "public" && Array.isArray(value.optionIds) && !manager) {
    const { triggerCount: _count, lastTriggeredRound: _round, ...publicRule } = value;
    return publicRule;
  }
  if (!Array.isArray(value.combatants)) return value;
  const combatants = value.combatants.filter((row) => manager || (
    isRecord(row) && row.hidden !== true && typeof row.id === "string" && typeof row.tokenId === "string" &&
    visible.get(row.id) === row.tokenId
  )).map((row) => {
    if (!isRecord(row) || typeof row.actorId !== "string" || canReadActorPrivateDataById(store, userId, campaignId, row.actorId)) return row;
    const { conditions, deathSaveSuccesses, deathSaveFailures, deathSaveOutcome, resourceKey, resourceLabel, resourceUsed, resourceSpent, ...redacted } = row;
    return redacted;
  });
  if (manager) return { ...value, combatants };
  const current = combatants.findIndex((row) => row.id === value.activeCombatantId);
  // Counts, turn indices, rewards and derived rule activity can identify
  // participants even if the initiative list itself has been filtered.
  const summary = {
    id: value.id, campaignId: value.campaignId, encounterId: value.encounterId,
    active: value.active, round: value.round, manualTurnOrder: value.manualTurnOrder,
    combatants, combatantCount: combatants.length, defeatedCount: combatants.filter((row) => row.defeated).length,
    ...(current < 0 ? {} : { turnIndex: current, activeCombatantId: value.activeCombatantId }),
  };
  return combatants.length === value.combatants.length ? { ...value, ...summary } : summary;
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
    combatants: combat.combatants.map((combatant) => ({ id: combatant.id, tokenId: combatant.tokenId, actorId: combatant.actorId, hidden: combatant.hidden === true, name: combatant.name, initiative: combatant.initiative, defeated: combatant.defeated, readiness: combatant.readiness ?? "normal", conditions: combatant.conditions ?? [], deathSaveSuccesses: combatant.deathSaveSuccesses ?? 0, deathSaveFailures: combatant.deathSaveFailures ?? 0, deathSaveOutcome: combatant.deathSaveOutcome, resourceLabel: combatant.resourceLabel, resourceUsed: combatant.resourceUsed ?? false, resourceSpent: combatant.resourceSpent ?? false })),
  };
}

export function orderedCombatants(combatants: Combat["combatants"], manualTurnOrder: boolean): Combat["combatants"] {
  if (manualTurnOrder) return combatants;
  return combatants
    .map((combatant, index) => ({ combatant, index }))
    .sort((left, right) => right.combatant.initiative - left.combatant.initiative || left.index - right.index)
    .map(({ combatant }) => combatant);
}
