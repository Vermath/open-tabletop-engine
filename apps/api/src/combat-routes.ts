/** Combat setup, turns, effects and rewards. */
import { rewardShares } from "@open-tabletop/api-contracts/encounter-rewards";
import {
  type Actor, campaignSurpriseEnabled, type ChatMessage, type Combat, type CombatEnvironmentMechanic, type CombatReward,
  createEvent, createId, createTimestamped, type DiceRoll, type Dnd5eSrdCombatantSyncMutationResult, type DndRulesMutation,
  type EngineEvent, type Item, nowIso,
} from "@open-tabletop/core";
import {
  combatEnvironmentMechanicDue, DND_5E_SRD_SYSTEM_ID, dnd5eSrdActionItem, dnd5eSrdCompendiumEntry, evaluateDnd5eSrdEffectSchedules,
  previewDnd5eSrdSpellHelper,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import { effectScheduleEvaluationPayload } from "./ai-evaluations.js";
import {
  actorItems, actorPayloadForUser, canReadActorPrivateData, canReadEncounter, canUpdateActorForUser,
} from "./campaign-record-access.js";
import { broadcastActorUpdated, broadcastItemsUpdated } from "./campaign-record-write.js";
import { countBy } from "./collection-counts.js";
import { combatActionPayloadForUser, isRulesActionResolutionResult } from "./combat-action-projection.js";
import {
  type CombatEnvironmentMechanicBody, environmentMechanicAuditSummary, normalizeCombatEnvironmentMechanic,
} from "./combat-environment.js";
import { canRollCharacterInitiative, combatInitiativeResult, isHiddenParticipant, isNpcInitiativeActor } from "./combat-initiative.js";
import {
  combatAuditForUser, combatAuditSummary, combatPayloadForUser, nextCombatantInTurnOrder, orderedCombatants,
} from "./combat-payloads.js";
import {
  actorConditionIdSet, actorForCombatant, applyCombatantRulesAutomation, combatDndActors,
  type CombatEnvironmentMechanicTriggerBody, type CombatStartBody, type CombatStartParticipantBody, combatStartResourceForActor,
  dndCharacterApprovalConflict, type DndCombatTurnProgression, isForwardCombatTurnProgression, previewDndCombatTurnProgression,
  requireCombatMechanicMutationGuard, syncCombatantToActorSheet, validateCombatantSurpriseInputs,
} from "./combat-rules.js";
import { observeZoneTurnEnd, observeZoneTurnStart } from "./combat-zone-observation.js";
import { dndCharacterIsApproved } from "./dnd-character-review.js";
import { type LegendaryInput, planLegendaryUse } from "./dnd-legendary-combat.js";
import { checkMonsterRecharge } from "./dnd-monster-recharge.js";
import { rewardedData } from "./encounter-reward-plan.js";
import { type ListPaginationQuery, normalizeListPagination, paginateList } from "./list-pagination.js";
import { actionMoment, momentViewers, type ShowMoment } from "./map-moments.js";
import { applyPendingCombatAction } from "./pending-combat-action.js";
import { dndRulesMutationUndoDescriptor, rememberRulesMutation, settleCombatActions } from "./recent-history.js";
import { requireCampaignPermission, requireCampaignPermissionForUser, requireUser } from "./request-access.js";
import { type EngineEventDispatchOptions, readPreparedPreview, stageRequestEventsUntilDurableSave } from "./request-durability.js";
import {
  type CombatantPatchBody, type CombatEffectScheduleBody, type CombatPatchBody, combatPatchFromBody, type CombatRewardCreateBody,
  type Dnd5eSpellHelperPreviewBody, normalizeCombatEffectScheduleInput, normalizeCombatRewardCreateBody,
  normalizeCombatSaveOutcomes, normalizeConditionId, normalizeSpellHelperOptions,
} from "./request-patches.js";
import {
  advanceCampaignAggregateRevision, matchesCampaignRevisions, requireExpectedRevision, staleWriteConflict,
} from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord, isStringRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import type { RulesTokenVisibility } from "./rules-review-seat.js";
import { createCreatureSight } from "./scene-sight.js";
import { appendServerAuditLog } from "./server-audit.js";
import { hashStableJson, stableJson } from "./stable-json.js";
import { spendAttackRiders } from "./spell-aftermath.js";
import type { StateStore } from "./store.js";
import { defenseParticipantsCurrent } from "./strike-defense.js";
import { dispatchResolvedAction, dispatchRuleTurn, reactionSpellEvents } from "./table-rule-actions.js";
import { expireRuleModifiers } from "./table-rule-modifiers.js";
import { pendingWeaponTargetConflict } from "./weapon-targeting.js";

export interface CombatRouteDependencies {
  store: StateStore;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
  showMoment: ShowMoment;
  sightForRequest: () => { sight: ReturnType<typeof createCreatureSight>; visible: RulesTokenVisibility };
}

export function registerCombatRoutes(
  app: FastifyInstance,
  { store, broadcast, showMoment, sightForRequest }: CombatRouteDependencies,
): void {
  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/combats", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    return store.state.combats.filter((item) => item.campaignId === request.params.campaignId).map((combat) => combatPayloadForUser(store, userId, combat));
  });

  app.get<{ Params: { combatId: string }; Querystring: ListPaginationQuery }>("/api/v1/combats/:combatId/audit", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const pagination = normalizeListPagination(request.query);
    if ("error" in pagination) return badRequest(reply, pagination.error);
    const auditLogs = combatAuditForUser(store, userId, combat);
    return pagination.requested ? paginateList(auditLogs, pagination) : auditLogs;
  });

  app.post<{ Params: { combatId: string }; Body: CombatRewardCreateBody }>("/api/v1/combats/:combatId/rewards", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const idempotencyKey = opaqueHeaderText(request.headers["idempotency-key"]);
    if (!idempotencyKey) return badRequest(reply, "Combat rewards require an Idempotency-Key header");
    const normalized = normalizeCombatRewardCreateBody(request.body ?? {});
    if (!normalized.ok) return badRequest(reply, normalized.error);
    if (normalized.value.expectedUpdatedAt !== undefined && normalized.value.expectedUpdatedAt !== combat.updatedAt) {
      return staleWriteConflict(reply, { resourceType: "combat", resourceId: combat.id, expectedUpdatedAt: normalized.value.expectedUpdatedAt, currentUpdatedAt: combat.updatedAt, current: combatPayloadForUser(store, userId, combat) });
    }
    const recipients: Actor[] = [];
    for (const actorId of normalized.value.recipientActorIds) {
      const actor = store.state.actors.find((item) => item.id === actorId && item.campaignId === combat.campaignId);
      if (!actor) return notFound(reply, `Reward recipient actor not found: ${actorId}`);
      if (!canUpdateActorForUser(store, userId, actor)) return forbidden(reply, "Missing permission: actor.update");
      const expectedActorUpdatedAt = normalized.value.expectedActorUpdatedAt?.[actor.id];
      if (expectedActorUpdatedAt !== undefined && expectedActorUpdatedAt !== actor.updatedAt) {
        return staleWriteConflict(reply, { resourceType: "actor", resourceId: actor.id, expectedUpdatedAt: expectedActorUpdatedAt, currentUpdatedAt: actor.updatedAt, current: actorPayloadForUser(store, userId, actor) });
      }
      recipients.push(actor);
    }
    const { totalXp, totalGp, note, loot } = normalized.value;
    const shares = rewardShares(totalXp, totalGp, recipients.length);
    const changedAt = nextRevisionTimestamp([combat.updatedAt, ...recipients.map((actor) => actor.updatedAt)].sort().at(-1)!);
    for (const actor of recipients) {
      actor.data = rewardedData(store, userId, actor, shares);
      actor.updatedAt = changedAt;
    }
    const reward = createTimestamped("rwrd", {
      campaignId: combat.campaignId, combatId: combat.id, awardedByUserId: userId, recipientActorIds: recipients.map((actor) => actor.id),
      totalXp, totalGp, ...shares, loot, ...(note && { note }),
    }) satisfies CombatReward;
    combat.rewards = [...(combat.rewards ?? []), reward];
    combat.updatedAt = changedAt;
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.rewardsAwarded", targetType: "combat", targetId: combat.id, after: { ...combatAuditSummary(combat), reward } });
    store.save();
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
    for (const actor of recipients) broadcastActorUpdated(broadcast, actor);
    return { combat: combatPayloadForUser(store, userId, combat), actors: recipients.map((actor) => actorPayloadForUser(store, userId, actor)), reward };
  });

  app.post<{ Params: { combatId: string; actionId: string }; Body: { expectedUpdatedAt?: string; expectedActorUpdatedAt?: Record<string, string>; expectedItemUpdatedAt?: Record<string, string> } }>("/api/v1/combats/:combatId/actions/:actionId/confirm", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Confirming a prepared combat action requires an Idempotency-Key header");
    const updateAllowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, combat.campaignId, "actor.update");
    if (updateAllowed !== true) return updateAllowed;
    if (typeof request.body?.expectedUpdatedAt !== "string" || !request.body.expectedUpdatedAt.trim()) return badRequest(reply, "expectedUpdatedAt is required");
    if (!isStringRecord(request.body?.expectedActorUpdatedAt) || !isStringRecord(request.body?.expectedItemUpdatedAt)) return badRequest(reply, "Exact actor and item revisions are required");
    if (request.body.expectedUpdatedAt !== combat.updatedAt) {
      return staleWriteConflict(reply, { resourceType: "combat", resourceId: combat.id, expectedUpdatedAt: request.body.expectedUpdatedAt, currentUpdatedAt: combat.updatedAt, current: combatPayloadForUser(store, userId, combat) });
    }
    const action = combat.actions?.find((item) => item.id === request.params.actionId);
    if (!action) return notFound(reply, "Combat action not found");
    if (action.status !== "pending_gm") return conflict(reply, "Combat action is not pending GM confirmation");
    if (action.defense && !action.defense.choice) return conflict(reply, "The defender or GM must decide the reaction before confirming.");
    if (!defenseParticipantsCurrent(store, action)) return conflict(reply, "The defender or attacker changed. Review the strike again.");
    if (!action.preparedPreviewKey || !action.expectedCombatUpdatedAt || !isStringRecord(action.expectedActorUpdatedAt) || !isStringRecord(action.expectedItemUpdatedAt)) return conflict(reply, "Legacy pending combat actions must be reviewed and prepared again");
    if (request.body.expectedUpdatedAt !== action.expectedCombatUpdatedAt) return conflict(reply, "Combat changed after the pending action was authored; review the action again");
    if (hashStableJson(request.body.expectedActorUpdatedAt) !== hashStableJson(action.expectedActorUpdatedAt) || hashStableJson(request.body.expectedItemUpdatedAt) !== hashStableJson(action.expectedItemUpdatedAt)) return conflict(reply, "Combat action revisions do not match the reviewed pending action");
    const actors = action.actorUpdates.map((update) => store.state.actors.find((candidate) => candidate.id === update.actorId && candidate.campaignId === combat.campaignId));
    if (actors.some((candidate) => !candidate)) return conflict(reply, "A pending combat action actor no longer exists");
    for (const actor of actors as Actor[]) {
      if (!canUpdateActorForUser(store, userId, actor)) return forbidden(reply, "Missing permission: actor.update");
      if (actor.updatedAt !== action.expectedActorUpdatedAt[actor.id]) return conflict(reply, `${actor.name} changed after the pending action was reviewed`);
    }
    const items = (action.itemUpdates ?? []).map((update) => store.state.items.find((candidate) => candidate.id === update.itemId && candidate.campaignId === combat.campaignId));
    if (items.some((candidate) => !candidate)) return conflict(reply, "A pending combat action item no longer exists");
    for (const item of items as Item[]) {
      if (item.updatedAt !== action.expectedItemUpdatedAt[item.id]) return conflict(reply, `${item.name} changed after the pending action was reviewed`);
      const owner = item.actorId ? store.state.actors.find((candidate) => candidate.id === item.actorId && candidate.campaignId === combat.campaignId) : undefined;
      if (owner && !canUpdateActorForUser(store, userId, owner)) return forbidden(reply, "Missing permission: actor.update");
    }
    const actorRoots = (actors as Actor[]).map((actor) => ({ actorId: actor.id, before: { data: structuredClone(actor.data), revision: actor.updatedAt }, afterRevision: "" }));
    const itemRoots = (items as Item[]).map((item) => ({ itemId: item.id, before: { data: structuredClone(item.data), revision: item.updatedAt }, afterRevision: "" }));
    const combatBefore = structuredClone(combat);
    const changedPath = pendingWeaponTargetConflict(store, action, sightForRequest);
    if (changedPath) return conflict(reply, changedPath);
    const applied = applyPendingCombatAction(store, userId, combat, action);
    if ("error" in applied) return applied.conflict ? conflict(reply, applied.error) : badRequest(reply, applied.error);
    const riders = isRulesActionResolutionResult(action.resolution)
      ? spendAttackRiders(store, combat.campaignId, action.resolution.action.metadata, action.targetActorIds) : undefined;
    for (const actor of riders?.actors ?? []) if (!applied.updatedActors.includes(actor)) applied.updatedActors.push(actor);
    for (const root of actorRoots) root.afterRevision = store.state.actors.find((candidate) => candidate.id === root.actorId)!.updatedAt;
    for (const root of itemRoots) root.afterRevision = store.state.items.find((candidate) => candidate.id === root.itemId)!.updatedAt;
    const mutation = rememberRulesMutation(store.state, {
      campaignId: combat.campaignId, kind: "action", preparedPreviewKey: action.preparedPreviewKey, committedByUserId: userId,
      roots: { actors: actorRoots, items: itemRoots, combat: { combatId: combat.id, before: combatBefore, afterRevision: combat.updatedAt } },
      ...(riders?.spent.length && { spentRiders: riders.spent }),
    });
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "dnd.rulesMutationCommitted", targetType: "combat", targetId: combat.id, after: { rulesMutationId: mutation.id, preparedPreviewKey: mutation.preparedPreviewKey, actionId: action.id, ...(action.continuationId ? { continuationId: action.continuationId } : {}), ...(action.criticalOutcomes?.length ? { criticalOutcomes: action.criticalOutcomes } : {}) } });
    const source = store.state.actors.find((row) => row.campaignId === combat.campaignId && row.id === action.actorId);
    if (source && isRulesActionResolutionResult(action.resolution) && isRecord(action.resolution.action?.metadata)) {
      const defenseRollId = action.resolution.action.metadata.defenseRollId;
      const reactions = action.defense?.choice === "shield" && typeof defenseRollId === "string"
        ? reactionSpellEvents(combat.campaignId, mutation.id, action.defense.actorId, action.defense.actorId, "Shield", defenseRollId)
        : [];
      showMoment(actionMoment(store, {
        campaignId: combat.campaignId, source, targetActorIds: action.targetActorIds, resolution: action.resolution,
        item: dnd5eSrdActionItem(source, actorItems(store, source), action.resolution.rollId),
        viewers: momentViewers(store, combat.campaignId, action.requestedByUserId, action.rolls[0]?.visibility),
      }));
      dispatchResolvedAction({ store, broadcast }, { source, eventId: mutation.id, targetActorIds: action.targetActorIds, resolution: action.resolution }, reactions);
    }
    settleCombatActions(combat);
    applied.combatAction = combat.actions!.find((row) => row.id === action.id)!;
    store.save();
    stageRequestEventsUntilDurableSave(request, () => {
      for (const updatedActor of applied.updatedActors) broadcastActorUpdated(broadcast, updatedActor);
      broadcastItemsUpdated(broadcast, userId, items as Item[]);
      broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", targetId: combat.id, payload: combat }));
      for (const roll of applied.rolls) {
        broadcast(createEvent({ campaignId: roll.campaignId, type: "dice.roll.created", actorUserId: action.requestedByUserId, targetId: roll.id, payload: roll }));
      }
      for (const message of applied.chatMessages) {
        broadcast(createEvent({ campaignId: message.campaignId, type: "chat.message.created", actorUserId: action.requestedByUserId, targetId: message.id, payload: message }));
      }
    });
    return { ...applied, combat: combatPayloadForUser(store, userId, applied.combat), combatAction: combatActionPayloadForUser(store, userId, combat.campaignId, applied.combatAction), updatedActors: applied.updatedActors.map((updatedActor) => actorPayloadForUser(store, userId, updatedActor)), rulesMutationId: mutation.id, undo: dndRulesMutationUndoDescriptor(mutation) };
  });

  app.post<{ Params: { combatId: string; actionId: string }; Body: { reason?: string; expectedUpdatedAt?: string } }>("/api/v1/combats/:combatId/actions/:actionId/reject", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (request.body?.expectedUpdatedAt !== undefined && (typeof request.body.expectedUpdatedAt !== "string" || !request.body.expectedUpdatedAt.trim())) {
      return badRequest(reply, "expectedUpdatedAt must be a non-empty string");
    }
    if (request.body?.expectedUpdatedAt !== undefined && request.body.expectedUpdatedAt !== combat.updatedAt) {
      return staleWriteConflict(reply, { resourceType: "combat", resourceId: combat.id, expectedUpdatedAt: request.body.expectedUpdatedAt, currentUpdatedAt: combat.updatedAt, current: combatPayloadForUser(store, userId, combat) });
    }
    const action = combat.actions?.find((item) => item.id === request.params.actionId);
    if (!action) return notFound(reply, "Combat action not found");
    if (action.status !== "pending_gm") return conflict(reply, "Combat action is not pending GM confirmation");
    action.status = "rejected";
    action.rejectedByUserId = userId;
    action.rejectedAt = nowIso();
    action.rejectionReason = request.body.reason?.trim() || "Rejected by GM";
    action.updatedAt = action.rejectedAt;
    combat.updatedAt = action.rejectedAt;
    settleCombatActions(combat);
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.actionRejected", targetType: "combat", targetId: combat.id, after: { actionId: action.id, rollId: action.rollId, actorId: action.actorId, reason: action.rejectionReason } });
    store.save();
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", targetId: combat.id, payload: combat }));
    return { combat: combatPayloadForUser(store, userId, combat), combatAction: combatActionPayloadForUser(store, userId, combat.campaignId, action) };
  });

  app.post<{ Params: { campaignId: string }; Body: CombatStartBody }>("/api/v1/campaigns/:campaignId/combats/start", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const body = request.body ?? {};
    const sceneId = typeof body.sceneId === "string" ? body.sceneId.trim() : "";
    if (!sceneId) return badRequest(reply, "sceneId is required to start combat");
    const encounter = body.encounterId ? store.state.encounters.find((entry) => entry.id === body.encounterId && entry.campaignId === campaign.id) : undefined;
    if (body.encounterId && (!encounter || !canReadEncounter(store, userId, encounter))) return notFound(reply, "Encounter not found in this campaign");
    const scene = store.state.scenes.find((item) => item.id === sceneId && item.campaignId === campaign.id);
    if (!scene) return notFound(reply, "Scene not found in this campaign");
    if (store.state.combats.some((combat) => combat.campaignId === campaign.id && combat.active)) {
      return conflict(reply, "End the active combat before starting another");
    }
    if (!Array.isArray(body.participants) || body.participants.length === 0) {
      return badRequest(reply, "Choose at least one combat participant");
    }
    if (body.participants.length > 100) return badRequest(reply, "Combat supports at most 100 participants");
    if (body.manualTurnOrder !== undefined && typeof body.manualTurnOrder !== "boolean") {
      return badRequest(reply, "manualTurnOrder must be a boolean");
    }

    const manualTurnOrder = body.manualTurnOrder === true;
    const surpriseInitiativeEnabled = campaignSurpriseEnabled(campaign);
    const seenTokenIds = new Set<string>();
    const combatants: Combat["combatants"] = [];
    const rolls: DiceRoll[] = [];
    const chatMessages: ChatMessage[] = [];
    for (const rawParticipant of body.participants) {
      if (!isRecord(rawParticipant)) return badRequest(reply, "Each combat participant must be an object");
      const participant = rawParticipant as CombatStartParticipantBody;
      const tokenId = typeof participant.tokenId === "string" ? participant.tokenId.trim() : "";
      if (!tokenId) return badRequest(reply, "Each combat participant requires a tokenId");
      if (seenTokenIds.has(tokenId)) return badRequest(reply, `Token ${tokenId} is selected more than once`);
      seenTokenIds.add(tokenId);
      const token = store.state.tokens.find((item) => item.id === tokenId && item.sceneId === scene.id);
      if (!token) return badRequest(reply, `Token ${tokenId} was not found in scene ${scene.name}`);
      if (token.layer === "map") return badRequest(reply, `Map-layer token ${token.name} cannot join combat`);
      if (participant.expectedTokenUpdatedAt !== undefined && participant.expectedTokenUpdatedAt !== token.updatedAt) {
        return conflict(reply, "A token changed during initiative setup. Review the combatants again.");
      }
      const actor = token.actorId ? store.state.actors.find((item) => item.id === token.actorId && item.campaignId === campaign.id) : undefined;
      if (token.actorId && !actor) return badRequest(reply, `Linked actor for ${token.name} was not found in this campaign`);
      if (actor && !dndCharacterIsApproved(campaign, actor, actorItems(store, actor))) {
        return reply.code(409).send({ error: "conflict", code: "character_approval_required", message: `${actor.name} must have a current DM approval before joining combat while character approval is required.`, actorId: actor.id });
      }
      if (participant.surprised !== undefined && typeof participant.surprised !== "boolean") {
        return badRequest(reply, `surprised must be a boolean for ${token.name}`);
      }
      if (participant.surprised === true && !surpriseInitiativeEnabled) {
        return badRequest(reply, "Surprise initiative is disabled by this campaign's rules profile");
      }
      const surprised = participant.surprised === true;

      const initiativeMode = participant.initiativeMode;
      let initiative: number;
      const hidden = isHiddenParticipant(token);
      if (initiativeMode === "server" || initiativeMode === "character") {
        if (initiativeMode === "character") {
          if (!actor || actor.type !== "character" || actor.systemId !== DND_5E_SRD_SYSTEM_ID) {
            return badRequest(reply, `Character initiative requires a linked D&D SRD character: ${token.name}`);
          }
          if (participant.initiative !== undefined) return badRequest(reply, "Select manual initiative to supply a total.");
          if (!canRollCharacterInitiative(store, userId, actor)) {
            return forbidden(reply, "Character initiative requires a GM with sheet access and permission to roll dice.");
          }
        } else if (!actor || !isNpcInitiativeActor(actor)) {
          return badRequest(reply, `Server initiative is only available for linked NPCs and monsters: ${token.name}`);
        }
        // Chat and roll history reach the whole campaign. Other floors may
        // have a smaller audience, even when this token isn't marked hidden.
        const { roll, message } = combatInitiativeResult(store, userId, actor, {
          name: token.name, surprised, privateRoll: hidden || Boolean(scene.levels),
        });
        initiative = roll.total;
        rolls.push(roll);
        chatMessages.push(message);
      } else if (initiativeMode === "manual") {
        if (typeof participant.initiative !== "number" || !Number.isFinite(participant.initiative)) {
          return badRequest(reply, `Manual initiative is required for ${token.name}`);
        }
        initiative = participant.initiative;
      } else {
        return badRequest(reply, `initiativeMode must be manual, server or character for ${token.name}`);
      }

      const resource = actor ? combatStartResourceForActor(actor) : undefined;
      combatants.push(applyCombatantRulesAutomation({ id: `cmbt_${token.id}`, tokenId: token.id, ...(token.actorId ? { actorId: token.actorId } : {}), ...(hidden ? { hidden: true } : {}), ...(surprised ? { surprised: true } : {}), name: token.name, initiative, defeated: false, readiness: "normal", conditions: token.conditions?.map((condition) => condition.name) ?? [], deathSaveSuccesses: 0, deathSaveFailures: 0, ...(resource ? { resourceKey: resource.key, resourceLabel: resource.label } : {}), resourceUsed: false }));
    }

    const combat = createTimestamped("cmb", { campaignId: campaign.id, ...(encounter ? { encounterId: encounter.id } : {}), active: true, round: 1, turnIndex: 0, manualTurnOrder, combatants: orderedCombatants(combatants, manualTurnOrder) }) satisfies Combat;
    store.state.combats.push(combat);
    const notifyRecharges = checkMonsterRecharge(store, userId, combat);
    dispatchRuleTurn({ store, broadcast }, combat);
    const campaignRevision = advanceCampaignAggregateRevision(store, combat.campaignId);
    store.state.rolls.push(...rolls);
    store.state.chat.push(...chatMessages);
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.started", targetType: "combat", targetId: combat.id, after: { ...combatAuditSummary(combat), sceneId: scene.id, rolledInitiativeCount: rolls.length } });
    store.save();
    notifyRecharges?.(broadcast);
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.started", actorUserId: userId, targetId: combat.id, payload: combat }));
    for (const roll of rolls) {
      broadcast(createEvent({ campaignId: roll.campaignId, type: "dice.roll.created", actorUserId: userId, targetId: roll.id, payload: roll }));
    }
    for (const message of chatMessages) {
      broadcast(createEvent({ campaignId: message.campaignId, type: "chat.message.created", actorUserId: userId, targetId: message.id, payload: message }));
    }
    if (campaignRevision) broadcast(createEvent({ campaignId: campaignRevision.id, type: "campaign.updated", actorUserId: userId, targetId: campaignRevision.id, payload: campaignRevision }));
    return { combat: combatPayloadForUser(store, userId, combat), rolls, chatMessages };
  });

  app.post<{ Params: { campaignId: string }; Body: Partial<Combat> }>("/api/v1/campaigns/:campaignId/combats", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const surpriseValidation = validateCombatantSurpriseInputs(campaign, request.body.combatants ?? []);
    if (surpriseValidation) return badRequest(reply, surpriseValidation);
    for (const combatant of request.body.combatants ?? []) {
      const actor = actorForCombatant(store, campaign.id, combatant);
      const approvalConflict = actor ? dndCharacterApprovalConflict(campaign, actor, actorItems(store, actor), "joining combat") : undefined;
      if (approvalConflict) return reply.code(409).send(approvalConflict);
    }
    const deactivatedCombats: Combat[] = [];
    const deactivatedAt = nowIso();
    for (const existingCombat of store.state.combats) {
      if (existingCombat.campaignId === request.params.campaignId && existingCombat.active) {
        existingCombat.active = false;
        existingCombat.updatedAt = deactivatedAt;
        expireRuleModifiers({ store, broadcast }, existingCombat);
        deactivatedCombats.push(existingCombat);
      }
    }
    const combat = createTimestamped("cmb", {
      campaignId: request.params.campaignId,
      encounterId: request.body.encounterId,
      active: true,
      round: 1,
      turnIndex: 0,
      manualTurnOrder: request.body.manualTurnOrder === true,
      combatants: orderedCombatants(
        (request.body.combatants ?? []).map((combatant) => applyCombatantRulesAutomation(combatant)),
        request.body.manualTurnOrder === true,
      ),
    }) satisfies Combat;
    store.state.combats.push(combat);
    const notifyRecharges = checkMonsterRecharge(store, userId, combat);
    dispatchRuleTurn({ store, broadcast }, combat);
    const campaignRevision = advanceCampaignAggregateRevision(store, combat.campaignId);
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.started", targetType: "combat", targetId: combat.id, after: combatAuditSummary(combat) });
    store.save();
    for (const deactivatedCombat of deactivatedCombats) {
      broadcast(createEvent({ campaignId: deactivatedCombat.campaignId, type: "combat.ended", targetId: deactivatedCombat.id, payload: deactivatedCombat }));
    }
    notifyRecharges?.(broadcast);
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.started", targetId: combat.id, payload: combat }));
    if (campaignRevision) broadcast(createEvent({ campaignId: campaignRevision.id, type: "campaign.updated", actorUserId: userId, targetId: campaignRevision.id, payload: campaignRevision }));
    return combatPayloadForUser(store, userId, combat);
  });

  app.patch<{ Params: { combatId: string }; Body: CombatPatchBody }>("/api/v1/combats/:combatId", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (request.body.expectedUpdatedAt !== undefined && (typeof request.body.expectedUpdatedAt !== "string" || !request.body.expectedUpdatedAt.trim())) {
      return badRequest(reply, "expectedUpdatedAt must be a non-empty string");
    }
    if (request.body.expectedUpdatedAt !== undefined && request.body.expectedUpdatedAt !== combat.updatedAt) {
      return staleWriteConflict(reply, { resourceType: "combat", resourceId: combat.id, expectedUpdatedAt: request.body.expectedUpdatedAt, currentUpdatedAt: combat.updatedAt, current: combatPayloadForUser(store, userId, combat) });
    }
    const before = combatAuditSummary(combat);
    const wasActive = combat.active;
    const previousRound = combat.round;
    const previousCombatant = combat.combatants[combat.turnIndex];
    const previousActorId = previousCombatant?.actorId;
    const mutablePatch = combatPatchFromBody(request.body);
    const campaign = store.state.campaigns.find((candidate) => candidate.id === combat.campaignId)!;
    if (mutablePatch.combatants) {
      const surpriseValidation = validateCombatantSurpriseInputs(campaign, mutablePatch.combatants);
      if (surpriseValidation) return badRequest(reply, surpriseValidation);
      for (const candidate of mutablePatch.combatants) {
        const current = combat.combatants.find((combatant) => combatant.id === candidate.id);
        const currentActorId = current ? actorForCombatant(store, campaign.id, current)?.id : undefined;
        const nextActor = actorForCombatant(store, campaign.id, candidate);
        const approvalConflict = nextActor && nextActor.id !== currentActorId ? dndCharacterApprovalConflict(campaign, nextActor, actorItems(store, nextActor), "joining combat") : undefined;
        if (approvalConflict) return reply.code(409).send(approvalConflict);
      }
    }
    const requestedRound = Math.max(1, mutablePatch.round ?? combat.round);
    const manualTurnOrder = mutablePatch.manualTurnOrder ?? combat.manualTurnOrder ?? false;
    const combatantsChanged = mutablePatch.combatants !== undefined || mutablePatch.manualTurnOrder !== undefined;
    const nextCombatants = orderedCombatants(
      (mutablePatch.combatants ?? combat.combatants).map((combatant) => applyCombatantRulesAutomation(combatant, { applyConcentrationLifecycle: false })),
      manualTurnOrder,
    );
    const activeCombatantId = combat.combatants[combat.turnIndex]?.id;
    const preservedTurnIndex = activeCombatantId ? nextCombatants.findIndex((combatant) => combatant.id === activeCombatantId) : -1;
    const rosterTurnIndex = preservedTurnIndex >= 0 ? preservedTurnIndex : Math.min(combat.turnIndex, Math.max(0, nextCombatants.length - 1));
    const requestedTurnIndex = mutablePatch.turnIndex ?? (combatantsChanged ? rosterTurnIndex : combat.turnIndex);
    const nextTurnIndex = Math.max(0, Math.min(requestedTurnIndex, Math.max(0, nextCombatants.length - 1)));
    if (combat.active && (mutablePatch.active ?? combat.active) && combatantsChanged && (requestedRound !== combat.round || nextTurnIndex !== rosterTurnIndex)) {
      return badRequest(reply, "Update combatants and change the turn in separate requests so combat rules resolve against one turn order");
    }
    const changedAt = nextRevisionTimestamp(combat.updatedAt);
    let nextCombat: Combat = { ...combat, ...mutablePatch, manualTurnOrder, combatants: nextCombatants, turnIndex: nextTurnIndex, round: requestedRound, updatedAt: changedAt };
    // Reindexing a roster (or removing its active member) does not end a turn.
    const forwardTurnProgression = !combatantsChanged && isForwardCombatTurnProgression(combat, nextCombat);
    if (combat.legendaryActionPrompts?.length && !forwardTurnProgression && (
      !nextCombat.active || requestedRound !== combat.round || nextTurnIndex !== combat.turnIndex ||
      nextCombatants[nextTurnIndex]?.id !== activeCombatantId ||
      combat.legendaryActionPrompts.some(({ afterTurnIndex }) => nextCombatants[afterTurnIndex]?.id !== combat.combatants[afterTurnIndex]?.id)
    )) nextCombat.legendaryActionPrompts = [];
    const saveOutcomes = normalizeCombatSaveOutcomes(request.body.saveOutcomes);
    if (!saveOutcomes.ok) return badRequest(reply, saveOutcomes.message);
    if (request.body.saveOutcomes !== undefined && !forwardTurnProgression) {
      return badRequest(reply, "saveOutcomes may only be supplied while advancing the combat turn or round");
    }
    let rulesProgression: DndCombatTurnProgression | undefined;
    let notifyRecharges: ReturnType<typeof checkMonsterRecharge>;
    let updatedActors: Actor[] = [];
    if (forwardTurnProgression) {
      const actorAllowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "actor.update");
      if (actorAllowed !== true) return actorAllowed;
      rulesProgression = previewDndCombatTurnProgression(store, combat, nextCombat, changedAt, saveOutcomes.value);
      if (!rulesProgression.canApply) {
        return reply.code(422).send({ error: "combat_progression_outcomes_required", message: "Resolve every due repeat save before advancing combat.", phases: rulesProgression.results.map((result) => result.phase), events: rulesProgression.results.flatMap((result) => result.events), unresolvedEventIds: rulesProgression.results.flatMap((result) => result.unresolvedEventIds), canApply: false, combatUpdatedAt: combat.updatedAt });
      }
      nextCombat = rulesProgression.combat;
      notifyRecharges = checkMonsterRecharge(store, userId, nextCombat, rulesProgression.actors);
      updatedActors = rulesProgression.actors.flatMap((nextActor) => {
        const actor = store.state.actors.find((candidate) => candidate.id === nextActor.id && candidate.campaignId === combat.campaignId);
        if (!actor || stableJson(actor.data) === stableJson(nextActor.data)) return [];
        actor.data = structuredClone(nextActor.data);
        // An independent sheet edit may already be at or ahead of the combat revision.
        actor.updatedAt = Date.parse(actor.updatedAt) >= Date.parse(changedAt) ? nextRevisionTimestamp(actor.updatedAt) : changedAt;
        return [actor];
      });
    }
    Object.assign(combat, nextCombat);
    if (forwardTurnProgression || combatantsChanged || !combat.active) expireRuleModifiers(
      { store, broadcast }, combat, forwardTurnProgression ? { round: previousRound, actorId: previousActorId } : undefined,
    );
    if (forwardTurnProgression) {
      observeZoneTurnEnd(store, combat, previousRound, previousCombatant);
      observeZoneTurnStart(store, combat);
    }
    dispatchRuleTurn({ store, broadcast }, combat, wasActive ? { round: previousRound, actorId: previousActorId, advanced: forwardTurnProgression } : undefined);
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: combat.active ? (combat.round !== previousRound ? "combat.roundAdvanced" : "combat.updated") : "combat.ended", targetType: "combat", targetId: combat.id, before, after: { ...combatAuditSummary(combat), ...(rulesProgression ? { rulesProgression: { phases: rulesProgression.results.map((result) => result.phase), actorIds: updatedActors.map((actor) => actor.id), eventIds: rulesProgression.results.flatMap((result) => result.events.map((event) => event.id)) } } : {}) } });
    store.save();
    for (const actor of updatedActors) broadcastActorUpdated(broadcast, actor);
    notifyRecharges?.(broadcast);
    broadcast(createEvent({ campaignId: combat.campaignId, type: combat.active ? (combat.round !== previousRound ? "combat.roundAdvanced" : "combat.turnChanged") : "combat.ended", targetId: combat.id, payload: combat }));
    return combatPayloadForUser(store, userId, combat);
  });

  app.post<{ Params: { combatId: string; actorId: string }; Body: LegendaryInput }>("/api/v1/combats/:combatId/legendary-actions/:actorId/spend", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const manageAllowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (manageAllowed !== true) return manageAllowed;
    const actorAllowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "actor.update");
    if (actorAllowed !== true) return actorAllowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Spending a legendary action requires an Idempotency-Key header");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const actor = store.state.actors.find((candidate) => candidate.id === request.params.actorId && candidate.campaignId === combat.campaignId);
    if (!actor || actor.systemId !== DND_5E_SRD_SYSTEM_ID || !combat.combatants.some((combatant) => combatant.actorId === actor.id)) return notFound(reply, "Legendary actor not found in combat");
    const combatRevision = requireExpectedRevision(reply, { resourceType: "combat", resourceId: combat.id, currentUpdatedAt: combat.updatedAt, expectedUpdatedAt: request.body?.expectedCombatUpdatedAt, current: combatPayloadForUser(store, userId, combat), label: "Combat" });
    if (combatRevision !== true) return combatRevision;
    const actorRevision = requireExpectedRevision(reply, { resourceType: "actor", resourceId: actor.id, currentUpdatedAt: actor.updatedAt, expectedUpdatedAt: request.body?.expectedActorUpdatedAt, current: actorPayloadForUser(store, userId, actor), label: "Actor" });
    if (actorRevision !== true) return actorRevision;
    const promptId = normalizeNonEmptyString(request.body?.promptId);
    const optionName = normalizeNonEmptyString(request.body?.optionName);
    const cost = request.body?.cost;
    if (!promptId || !optionName || typeof cost !== "number") return badRequest(reply, "promptId, optionName, and integer cost are required");
    const changedAt = nextRevisionTimestamp(combat.updatedAt > actor.updatedAt ? combat.updatedAt : actor.updatedAt);
    const result = planLegendaryUse(store, userId, combat, nextCombatantInTurnOrder(combat), actor, {
      ...request.body, promptId, optionName, cost,
    }, changedAt, reply);
    if ("response" in result) return result.response;
    const { prompt, spent, strike } = result;
    actor.data = spent.data;
    actor.updatedAt = changedAt;
    combat.legendaryActionPrompts = (combat.legendaryActionPrompts ?? []).flatMap((candidate) => {
      if (candidate.actorId !== actor.id) return [candidate];
      if (prompt.atTurnEnd || !spent.remainingUses) return [];
      const { inLairUses: _pool, ...receipt } = candidate;
      return [{ ...receipt, spentOption: optionName, remainingUses: spent.remainingUses, maximumUses: spent.maximumUses, updatedAt: changedAt }];
    });
    combat.updatedAt = changedAt;
    const use = { id: createId("leguse"), actorId: actor.id, optionName, cost, round: prompt.round, afterTurnIndex: prompt.afterTurnIndex, remainingUses: spent.remainingUses, maximumUses: spent.maximumUses, usedAt: changedAt, usedByUserId: userId, ...(strike ? { strike } : {}) };
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.legendaryActionSpent", targetType: "combat", targetId: combat.id, before: { actorId: actor.id, promptId: prompt.id, remainingUses: prompt.remainingUses }, after: use });
    store.save();
    broadcastActorUpdated(broadcast, actor);
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
    return { actor: actorPayloadForUser(store, userId, actor), combat: combatPayloadForUser(store, userId, combat), use };
  });

  app.post<{ Params: { combatId: string }; Body: CombatEnvironmentMechanicBody }>("/api/v1/combats/:combatId/environment-mechanics", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const guard = requireCombatMechanicMutationGuard(request, reply, combat, request.body?.expectedUpdatedAt, "Creating an environment mechanic");
    if (guard !== true) return guard;
    const normalized = normalizeCombatEnvironmentMechanic(request.body, false);
    if (!normalized.ok) return badRequest(reply, normalized.message);
    const mechanic = createTimestamped("cmech", { ...normalized.value, triggerCount: 0 }) satisfies CombatEnvironmentMechanic;
    const changedAt = nextRevisionTimestamp(combat.updatedAt);
    mechanic.updatedAt = changedAt;
    combat.environmentMechanics = [...(combat.environmentMechanics ?? []), mechanic];
    combat.updatedAt = changedAt;
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.environmentMechanicCreated", targetType: "combat", targetId: combat.id, after: environmentMechanicAuditSummary(mechanic) });
    store.save();
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
    return combatPayloadForUser(store, userId, combat);
  });

  app.patch<{ Params: { combatId: string; mechanicId: string }; Body: CombatEnvironmentMechanicBody }>("/api/v1/combats/:combatId/environment-mechanics/:mechanicId", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const mechanic = combat.environmentMechanics?.find((item) => item.id === request.params.mechanicId);
    if (!mechanic) return notFound(reply, "Environment mechanic not found");
    const guard = requireCombatMechanicMutationGuard(request, reply, combat, request.body?.expectedUpdatedAt, "Updating an environment mechanic");
    if (guard !== true) return guard;
    const normalized = normalizeCombatEnvironmentMechanic(request.body, true, mechanic);
    if (!normalized.ok) return badRequest(reply, normalized.message);
    const before = environmentMechanicAuditSummary(mechanic);
    const changedAt = nextRevisionTimestamp(combat.updatedAt);
    Object.assign(mechanic, normalized.value, { updatedAt: changedAt });
    combat.updatedAt = changedAt;
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.environmentMechanicUpdated", targetType: "combat", targetId: combat.id, before, after: environmentMechanicAuditSummary(mechanic) });
    store.save();
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
    return combatPayloadForUser(store, userId, combat);
  });

  app.delete<{ Params: { combatId: string; mechanicId: string }; Querystring: { expectedUpdatedAt?: unknown } }>("/api/v1/combats/:combatId/environment-mechanics/:mechanicId", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const mechanic = combat.environmentMechanics?.find((item) => item.id === request.params.mechanicId);
    if (!mechanic) return notFound(reply, "Environment mechanic not found");
    const guard = requireCombatMechanicMutationGuard(request, reply, combat, request.query.expectedUpdatedAt, "Deleting an environment mechanic");
    if (guard !== true) return guard;
    combat.environmentMechanics = combat.environmentMechanics?.filter((item) => item.id !== mechanic.id);
    combat.updatedAt = nextRevisionTimestamp(combat.updatedAt);
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.environmentMechanicDeleted", targetType: "combat", targetId: combat.id, before: environmentMechanicAuditSummary(mechanic) });
    store.save();
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
    return combatPayloadForUser(store, userId, combat);
  });

  app.post<{ Params: { combatId: string; mechanicId: string }; Body: CombatEnvironmentMechanicTriggerBody }>("/api/v1/combats/:combatId/environment-mechanics/:mechanicId/trigger", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const mechanic = combat.environmentMechanics?.find((item) => item.id === request.params.mechanicId);
    if (!mechanic) return notFound(reply, "Environment mechanic not found");
    const guard = requireCombatMechanicMutationGuard(request, reply, combat, request.body?.expectedUpdatedAt, "Triggering an environment mechanic");
    if (guard !== true) return guard;
    if (!mechanic.enabled) return conflict(reply, "Enable the environment mechanic before triggering it");
    const optionId = normalizeNonEmptyString(request.body?.optionId);
    const option = optionId ? mechanic.options.find((item) => item.id === optionId) : undefined;
    if (optionId && !option) return badRequest(reply, "optionId must identify an option on this environment mechanic");
    const summary = normalizeNonEmptyString(request.body?.summary) ?? option?.description ?? mechanic.description;
    if (!summary || summary.length > 1000) return badRequest(reply, "summary must be 1-1000 characters");
    const changedAt = nextRevisionTimestamp(combat.updatedAt);
    const trigger = createTimestamped("cmetr", { mechanicId: mechanic.id, mechanicKind: mechanic.kind, mechanicName: mechanic.name, round: combat.round, turnIndex: combat.turnIndex, ...(option ? { optionId: option.id, optionName: option.name } : {}), ...(option?.damage ? { damage: { ...option.damage } } : {}), summary, visibility: mechanic.visibility, triggeredByUserId: userId });
    trigger.updatedAt = changedAt;
    mechanic.triggerCount += 1;
    mechanic.lastTriggeredRound = combat.round;
    mechanic.lastTriggeredAt = changedAt;
    mechanic.lastOptionId = option?.id;
    mechanic.updatedAt = changedAt;
    combat.environmentMechanicTriggers = [...(combat.environmentMechanicTriggers ?? []), trigger].slice(-100);
    combat.updatedAt = changedAt;
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.environmentMechanicTriggered", targetType: "combat", targetId: combat.id, after: { mechanicId: mechanic.id, kind: mechanic.kind, visibility: mechanic.visibility, round: combat.round, optionId: option?.id, scheduledDue: combatEnvironmentMechanicDue({ ...mechanic, lastTriggeredRound: undefined }, combat) } });
    store.save();
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
    return combatPayloadForUser(store, userId, combat);
  });

  app.post<{ Params: { combatId: string }; Body: CombatEffectScheduleBody }>("/api/v1/combats/:combatId/effects/preview", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "actor.readPrivate");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (request.body?.prepare !== undefined && typeof request.body.prepare !== "boolean") return badRequest(reply, "prepare must be true or false");
    if (request.body?.prepare === true) {
      const manageAllowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
      if (manageAllowed !== true) return manageAllowed;
      const actorAllowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "actor.update");
      if (actorAllowed !== true) return actorAllowed;
      if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Preparing scheduled effects requires an Idempotency-Key header");
    }
    const normalized = normalizeCombatEffectScheduleInput(request.body);
    if (!normalized.ok) return badRequest(reply, normalized.message);
    const actors = combatDndActors(store, combat);
    const evaluation = evaluateDnd5eSrdEffectSchedules(actors, combat, normalized.value);
    const payload = effectScheduleEvaluationPayload(evaluation, combat.updatedAt);
    if (request.body?.prepare !== true) return payload;
    const preparedPreviewKey = opaqueHeaderText(request.headers["idempotency-key"])!;
    return { ...payload, preparedPreviewKey, preparation: evaluation.canApply ? { preparedPreviewKey, combatId: combat.id, request: structuredClone(normalized.value), revisions: { combatUpdatedAt: combat.updatedAt, actorUpdatedAt: Object.fromEntries(actors.map((actor) => [actor.id, actor.updatedAt])) }, resolutionHash: hashStableJson({ events: evaluation.events, actorUpdates: evaluation.actorUpdates }) } : undefined };
  });

  app.post<{ Params: { combatId: string }; Body: CombatEffectScheduleBody }>("/api/v1/combats/:combatId/effects/advance", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const actorAllowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "actor.update");
    if (actorAllowed !== true) return actorAllowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Applying scheduled effects requires an Idempotency-Key header");
    const preparedPreviewKey = normalizeNonEmptyString(request.body?.preparedPreviewKey);
    if (!preparedPreviewKey) return badRequest(reply, "Scheduled effects must commit a preparedPreviewKey from a reviewed preview");
    const previewPath = `/api/v1/combats/${combat.id}/effects/preview`;
    const reviewed = readPreparedPreview(store, request.headers, { userId, key: preparedPreviewKey, path: previewPath });
    if ("reason" in reviewed) return conflict(reply, `Prepared scheduled effects are ${reviewed.reason}; review them again`);
    const storedPreview = reviewed.value;
    if (!isRecord(storedPreview) || storedPreview.canApply !== true || !isRecord(storedPreview.preparation)) return conflict(reply, "Prepared scheduled effects are not ready to apply");
    const preparation = storedPreview.preparation;
    if (preparation.preparedPreviewKey !== preparedPreviewKey || preparation.combatId !== combat.id || !isRecord(preparation.request) || !isRecord(preparation.revisions) || typeof preparation.revisions.combatUpdatedAt !== "string" || !isStringRecord(preparation.revisions.actorUpdatedAt) || typeof preparation.resolutionHash !== "string") {
      return conflict(reply, "Prepared scheduled effects are invalid; review them again");
    }
    if (request.body?.expectedUpdatedAt !== preparation.revisions.combatUpdatedAt) return conflict(reply, "The combat revision does not match the reviewed scheduled effects");
    const guard = requireCombatMechanicMutationGuard(request, reply, combat, preparation.revisions.combatUpdatedAt, "Advancing scheduled effects");
    if (guard !== true) return guard;
    if (!matchesCampaignRevisions(store.state.actors, combat.campaignId, preparation.revisions.actorUpdatedAt)) {
      return conflict(reply, "An actor changed after scheduled effects were reviewed; review them again");
    }
    const normalized = normalizeCombatEffectScheduleInput(preparation.request as CombatEffectScheduleBody);
    if (!normalized.ok) return badRequest(reply, normalized.message);
    const evaluation = evaluateDnd5eSrdEffectSchedules(combatDndActors(store, combat), combat, normalized.value);
    if (preparation.resolutionHash !== hashStableJson({ events: evaluation.events, actorUpdates: evaluation.actorUpdates })) return conflict(reply, "Scheduled-effect consequences changed after review; review them again");
    if (!evaluation.canApply) {
      return reply.code(422).send({ error: "effect_schedule_outcomes_required", message: "Resolve every due repeat save before applying scheduled effects.", ...effectScheduleEvaluationPayload(evaluation, combat.updatedAt) });
    }
    const combatBefore = structuredClone(combat);
    const actorRoots = evaluation.actorUpdates.flatMap((update) => {
      const actor = store.state.actors.find((candidate) => candidate.id === update.actorId && candidate.campaignId === combat.campaignId);
      return actor ? [{ actorId: actor.id, before: { data: structuredClone(actor.data), revision: actor.updatedAt }, afterRevision: "" }] : [];
    });
    const changedAt = nextRevisionTimestamp(combat.updatedAt);
    const updatedActors: Actor[] = [];
    for (const update of evaluation.actorUpdates) {
      const actor = store.state.actors.find((item) => item.id === update.actorId && item.campaignId === combat.campaignId);
      if (!actor) continue;
      const beforeConditions = actorConditionIdSet(update.before);
      const afterConditions = actorConditionIdSet(update.after);
      const removedConditionIds = [...beforeConditions].filter((conditionId) => !afterConditions.has(conditionId));
      actor.data = update.after;
      actor.updatedAt = changedAt;
      updatedActors.push(actor);
      const combatant = combat.combatants.find((item) => item.actorId === actor.id);
      if (combatant && removedConditionIds.length > 0) {
        combatant.conditions = (combatant.conditions ?? []).filter((condition) => !removedConditionIds.includes(normalizeConditionId(condition.split(":")[0] ?? "")));
      }
    }
    combat.effectScheduleEvents = [...(combat.effectScheduleEvents ?? []), ...evaluation.events.map((event) => ({ ...event, createdAt: changedAt, updatedAt: changedAt }))].slice(-100);
    combat.updatedAt = changedAt;
    for (const root of actorRoots) root.afterRevision = store.state.actors.find((candidate) => candidate.id === root.actorId)!.updatedAt;
    const rulesMutation = rememberRulesMutation(store.state, {
      campaignId: combat.campaignId, kind: "effect_schedule", preparedPreviewKey, committedByUserId: userId,
      roots: { actors: actorRoots, items: [], combat: { combatId: combat.id, before: combatBefore, afterRevision: combat.updatedAt } },
    });
    const rulesMutationId = rulesMutation.id;
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.effectScheduleAdvanced", targetType: "combat", targetId: combat.id, after: { phase: evaluation.phase, eventCount: evaluation.events.length, updatedActorIds: evaluation.actorUpdates.map((update) => update.actorId), statuses: countBy(evaluation.events, (event) => event.status), preparedPreviewKey, rulesMutationId } });
    store.save();
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
    for (const actor of updatedActors) broadcastActorUpdated(broadcast, actor);
    return { combat: combatPayloadForUser(store, userId, combat), evaluation: effectScheduleEvaluationPayload(evaluation, changedAt), rulesMutationId, undo: dndRulesMutationUndoDescriptor(rulesMutation) };
  });

  app.post<{ Params: { campaignId: string; systemId: string }; Body: Dnd5eSpellHelperPreviewBody }>("/api/v1/campaigns/:campaignId/systems/:systemId/spell-helper/preview", async (request, reply) => {
    if (request.params.systemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Specialized spell helpers currently support only dnd-5e-srd");
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const casterActorId = normalizeNonEmptyString(request.body?.casterActorId);
    const spellId = normalizeNonEmptyString(request.body?.spellId);
    if (!casterActorId || !spellId) return badRequest(reply, "casterActorId and spellId are required");
    const caster = store.state.actors.find((actor) => actor.id === casterActorId && actor.campaignId === request.params.campaignId && actor.systemId === DND_5E_SRD_SYSTEM_ID);
    if (!caster) return notFound(reply, "Caster actor not found");
    if (!canReadActorPrivateData(store, userId, request.params.campaignId, caster)) return forbidden(reply, "Missing permission: actor.readPrivate");
    const targetActorIds = Array.isArray(request.body?.targetActorIds) ? [...new Set(request.body.targetActorIds.filter((value): value is string => typeof value === "string" && value.trim().length > 0).map((value) => value.trim()))] : [];
    if (targetActorIds.length > 100) return badRequest(reply, "targetActorIds supports at most 100 actors");
    if (targetActorIds.some((actorId) => !store.state.actors.some((actor) => actor.id === actorId && actor.campaignId === request.params.campaignId))) {
      return badRequest(reply, "Every targetActorId must identify an actor in this campaign");
    }
    const slotLevel = typeof request.body?.slotLevel === "number" && Number.isInteger(request.body.slotLevel) && request.body.slotLevel >= 1 && request.body.slotLevel <= 9 ? request.body.slotLevel : undefined;
    if (!slotLevel) return badRequest(reply, "slotLevel must be an integer from 1 to 9");
    const spell = dnd5eSrdCompendiumEntry(spellId);
    if (spell?.type !== "spell") return notFound(reply, "SRD spell not found");
    const options = isRecord(request.body?.options) ? request.body.options : undefined;
    const activeCombat = store.state.combats.find((combat) => combat.campaignId === request.params.campaignId && combat.active);
    const preview = previewDnd5eSrdSpellHelper({ spell: { id: spell.id, name: spell.name, data: spell.data }, casterActorId: caster.id, targetActorIds, slotLevel, ...(activeCombat ? { currentRound: activeCombat.round } : {}), ...(options ? { options: normalizeSpellHelperOptions(options) } : {}) });
    return { preview, source: { id: `compendium:${DND_5E_SRD_SYSTEM_ID}:${spell.id}`, provenance: spell.provenance } };
  });

  app.post<{ Params: { combatId: string } }>("/api/v1/combats/:combatId/initiative/roll-npcs", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const campaign = store.state.campaigns.find((candidate) => candidate.id === combat.campaignId)!;
    const surpriseInitiativeEnabled = campaignSurpriseEnabled(campaign);
    const before = combatAuditSummary(combat);
    const rolls: DiceRoll[] = [];
    const chatMessages: ChatMessage[] = [];
    for (const combatant of combat.combatants) {
      const actor = combatant.actorId ? store.state.actors.find((item) => item.id === combatant.actorId && item.campaignId === combat.campaignId) : undefined;
      if (!actor || !isNpcInitiativeActor(actor)) continue;
      const token = store.state.tokens.find((row) => row.id === combatant.tokenId);
      const levels = token && store.state.scenes.find((scene) => scene.id === token.sceneId && scene.campaignId === combat.campaignId)?.levels;
      const { roll, message } = combatInitiativeResult(store, userId, actor, {
        name: combatant.name,
        surprised: surpriseInitiativeEnabled && combatant.surprised === true,
        privateRoll: combatant.hidden === true || isHiddenParticipant(token) || Boolean(levels),
      });
      combatant.initiative = roll.total;
      rolls.push(roll);
      chatMessages.push(message);
    }
    if (rolls.length === 0) return badRequest(reply, "No NPC combatants with linked actors were found");
    if (!combat.manualTurnOrder) {
      const activeCombatantId = combat.combatants[combat.turnIndex]?.id;
      combat.combatants = orderedCombatants(combat.combatants, false);
      combat.turnIndex = Math.max(0, combat.combatants.findIndex((combatant) => combatant.id === activeCombatantId));
    }
    combat.updatedAt = nowIso();
    store.state.rolls.push(...rolls);
    store.state.chat.push(...chatMessages);
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.initiativeRolled", targetType: "combat", targetId: combat.id, before, after: { ...combatAuditSummary(combat), rolledCombatantCount: rolls.length } });
    store.save();
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
    for (const roll of rolls) {
      broadcast(createEvent({ campaignId: roll.campaignId, type: "dice.roll.created", actorUserId: userId, targetId: roll.id, payload: roll }));
    }
    for (const message of chatMessages) {
      broadcast(createEvent({ campaignId: message.campaignId, type: "chat.message.created", actorUserId: userId, targetId: message.id, payload: message }));
    }
    return { combat: combatPayloadForUser(store, userId, combat), rolls, chatMessages };
  });

  app.patch<{ Params: { combatId: string; combatantId: string }; Body: CombatantPatchBody }>("/api/v1/combats/:combatId/combatants/:combatantId", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const idempotencyKey = opaqueHeaderText(request.headers["idempotency-key"]);
    if (!idempotencyKey) return badRequest(reply, "Combatant updates require an Idempotency-Key header");
    if (typeof request.body.expectedUpdatedAt !== "string" || !Number.isFinite(Date.parse(request.body.expectedUpdatedAt))) {
      return badRequest(reply, "expectedUpdatedAt must be a valid date-time");
    }
    if (request.body.expectedUpdatedAt !== combat.updatedAt) {
      return staleWriteConflict(reply, { resourceType: "combat", resourceId: combat.id, expectedUpdatedAt: request.body.expectedUpdatedAt, currentUpdatedAt: combat.updatedAt, current: combatPayloadForUser(store, userId, combat) });
    }
    const combatantIndex = combat.combatants.findIndex((combatant) => combatant.id === request.params.combatantId);
    if (combatantIndex < 0) return notFound(reply, "Combatant not found");
    const before = combatAuditSummary(combat);
    const current = combat.combatants[combatantIndex]!;
    const { syncActorSheet, expectedUpdatedAt: _expectedUpdatedAt, expectedActorUpdatedAt, ...combatantPatch } = request.body;
    const campaign = store.state.campaigns.find((candidate) => candidate.id === combat.campaignId)!;
    const surpriseValidation = validateCombatantSurpriseInputs(campaign, [{ ...current, ...combatantPatch }]);
    if (surpriseValidation) return badRequest(reply, surpriseValidation);
    const nextCombatant = applyCombatantRulesAutomation({ ...current, ...combatantPatch, id: current.id, tokenId: current.tokenId });
    if (nextCombatant.actorId !== current.actorId || nextCombatant.tokenId !== current.tokenId) {
      const currentActorId = actorForCombatant(store, campaign.id, current)?.id;
      const nextActor = actorForCombatant(store, campaign.id, nextCombatant);
      const approvalConflict = nextActor && nextActor.id !== currentActorId ? dndCharacterApprovalConflict(campaign, nextActor, actorItems(store, nextActor), "joining combat") : undefined;
      if (approvalConflict) return reply.code(409).send(approvalConflict);
    }
    const linkedActor = nextCombatant.actorId ? store.state.actors.find((actor) => actor.id === nextCombatant.actorId && actor.campaignId === combat.campaignId) : undefined;
    const touchesDndLifecycle = combatantPatch.defeated !== undefined
      || combatantPatch.conditions !== undefined
      || combatantPatch.deathSaveSuccesses !== undefined
      || combatantPatch.deathSaveFailures !== undefined
      || combatantPatch.deathSaveOutcome !== undefined;
    const forceDndActorSync = Boolean(linkedActor?.systemId === DND_5E_SRD_SYSTEM_ID && touchesDndLifecycle);
    const actorToSync = syncActorSheet === true || forceDndActorSync ? linkedActor : undefined;
    if ((syncActorSheet === true || forceDndActorSync) && !nextCombatant.actorId) return badRequest(reply, "Combatant is not linked to an actor");
    if ((syncActorSheet === true || forceDndActorSync) && !actorToSync) return notFound(reply, "Actor not found");
    if (actorToSync && !canUpdateActorForUser(store, userId, actorToSync)) return forbidden(reply, "Missing permission: actor.update");
    if (actorToSync) {
      if (typeof expectedActorUpdatedAt !== "string" || !Number.isFinite(Date.parse(expectedActorUpdatedAt))) {
        return badRequest(reply, "expectedActorUpdatedAt must be a valid date-time for actor-synchronized combatant updates");
      }
      if (actorToSync.updatedAt !== expectedActorUpdatedAt) {
        return staleWriteConflict(reply, { resourceType: "actor", resourceId: actorToSync.id, expectedUpdatedAt: expectedActorUpdatedAt, currentUpdatedAt: actorToSync.updatedAt, current: actorPayloadForUser(store, userId, actorToSync) });
      }
    }
    const combatBefore = structuredClone(combat);
    const actorBefore = actorToSync ? structuredClone(actorToSync) : undefined;
    const latestRevision = [combat.updatedAt, actorToSync?.updatedAt].filter((revision): revision is string => Boolean(revision)).sort().at(-1)!;
    const updatedAt = nextRevisionTimestamp(latestRevision);
    let synchronizedCombatant = nextCombatant;
    if (actorToSync) {
      const synchronization = syncCombatantToActorSheet(actorToSync, current, nextCombatant, updatedAt);
      if (synchronization.error) return badRequest(reply, synchronization.error);
      synchronizedCombatant = synchronization.combatant;
    }
    combat.combatants[combatantIndex] = { ...synchronizedCombatant };
    if (!combat.manualTurnOrder) {
      const activeCombatantId = combatBefore.combatants[combatBefore.turnIndex]?.id;
      combat.combatants = orderedCombatants(combat.combatants, false);
      const preservedTurnIndex = combat.combatants.findIndex((combatant) => combatant.id === activeCombatantId);
      combat.turnIndex = preservedTurnIndex >= 0 ? preservedTurnIndex : Math.max(0, Math.min(combat.turnIndex, Math.max(0, combat.combatants.length - 1)));
    }
    combat.updatedAt = updatedAt;
    let rulesMutation: DndRulesMutation | undefined;
    if (actorToSync?.systemId === DND_5E_SRD_SYSTEM_ID && actorBefore) {
      rulesMutation = rememberRulesMutation(store.state, {
        campaignId: combat.campaignId,
        kind: "combatant_sync",
        preparedPreviewKey: idempotencyKey,
        committedByUserId: userId,
        roots: {
          actors: [{ actorId: actorToSync.id, before: { data: actorBefore.data, revision: actorBefore.updatedAt }, afterRevision: actorToSync.updatedAt }],
          items: [],
          combat: { combatId: combat.id, before: combatBefore, afterRevision: combat.updatedAt },
        },
      }, updatedAt);
    }
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.combatantUpdated", targetType: "combatant", targetId: current.id, before, after: { ...combatAuditSummary(combat), ...(rulesMutation ? { rulesMutationId: rulesMutation.id } : {}) } });
    store.save();
    stageRequestEventsUntilDurableSave(request, () => {
      if (actorToSync) broadcastActorUpdated(broadcast, actorToSync);
      broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
    });
    if (rulesMutation && actorToSync) {
      return {
        combat: combatPayloadForUser(store, userId, combat),
        actor: actorPayloadForUser(store, userId, actorToSync),
        rulesMutationId: rulesMutation.id,
        undo: dndRulesMutationUndoDescriptor(rulesMutation),
      } satisfies Dnd5eSrdCombatantSyncMutationResult;
    }
    return combatPayloadForUser(store, userId, combat);
  });

  app.delete<{ Params: { combatId: string } }>("/api/v1/combats/:combatId", async (request, reply) => {
    const combat = store.state.combats.find((item) => item.id === request.params.combatId);
    if (!combat) return notFound(reply, "Combat not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, combat.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const before = combatAuditSummary(combat);
    combat.active = false;
    combat.updatedAt = nowIso();
    expireRuleModifiers({ store, broadcast }, combat);
    appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: "combat.ended", targetType: "combat", targetId: combat.id, before, after: combatAuditSummary(combat) });
    store.save();
    broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.ended", targetId: combat.id, payload: combat }));
    return combatPayloadForUser(store, userId, combat);
  });
}
