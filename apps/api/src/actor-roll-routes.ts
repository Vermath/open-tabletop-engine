/** Sheet action rolls. */
import {
  type Actor, type ChatMessage, createEvent, createTimestamped, type DiceRoll, type DndRulesMutation, type EngineEvent, type Item,
  nowIso,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_DEATH_SAVE_ROLL_ID, DND_5E_SRD_SYSTEM_ID, DND_5E_SRD_TACTICAL_MIND_ROLL_ID, dnd5eSrdActionItem, dnd5eSrdActionKind,
  dnd5eSrdDeathSaveChatSuffix, type Dnd5eSrdTacticalMindCheck, dndControlledCreatureActionHandoff,
  dndControlledCreatureHandoffWithPreparation, parseDnd5eSrdActorManagedData, parseDnd5eSrdItemManagedData, resolveDnd5eSrdAction,
  resolveDnd5eSrdConcentrationDamage, synchronizeDnd5eSrdActorCombatState, type SystemActionUseResult,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import {
  dnd5eSrdCommitInputMessage, dnd5eSrdResolutionWithConcentrationCleanups, dnd5eSrdRollModeLabelSuffix,
  normalizeSystemRollWeaponMasteryUse, systemRollTargetActorIds,
} from "./actor-action-resolution.js";
import { readableActorRoll } from "./actor-review-access.js";
import {
  calculationOverrideContextForActor, controlledCreatureSlotLevel, systemActionOptions, systemCastingRequestError,
  systemSheetForStore,
} from "./actor-runtime.js";
import { pendingResolution } from "./ai-threads.js";
import {
  actorItems, actorPayloadForUser, canCampaign, canReadActorPrivateData, canReadActorPrivateDataById, canUpdateActorForUser,
} from "./campaign-record-access.js";
import { broadcastActorUpdated, broadcastItemsUpdated } from "./campaign-record-write.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import { combatActionPayloadForUser, rulesResolutionPayloadForUser } from "./combat-action-projection.js";
import { syncCombatDefeatedFromActorIds, syncDnd5eSrdResolvedConditionToCombat } from "./combat-actor-sync.js";
import {
  applySystemRollEffect, syncDnd5eSrdRollConditionToCombat, systemRollEffectsPayloadForUser, systemRollEffectTotalForSave,
} from "./combat-rules.js";
import { declarativeRuntimeForActor, isDeclarativeSystem } from "./declarative-system-host.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { heldDice, heldDiceConflict, spendHeldDice } from "./held-dice.js";
import { actionMoment, momentViewers, type ShowMoment } from "./map-moments.js";
import {
  createPendingCombatAction, dnd5eSrdCriticalOutcomesForCombatAction, strikeEquipmentRevision, type SystemRollEffectResult,
} from "./pending-combat-action.js";
import { reviewedRollConflict, type SystemActorRollBody, type VerifiedActorRoll, verifyPreparedActorRoll } from "./prepared-actor-roll.js";
import { privateActorReviews } from "./prepared-preview.js";
import { dndRulesMutationUndoDescriptor, rememberRulesMutation } from "./recent-history.js";
import { requireCampaignPermission, requireUser } from "./request-access.js";
import { type EngineEventDispatchOptions, readPreparedPreview } from "./request-durability.js";
import { dndManagedDataBoundaryError } from "./request-patches.js";
import { staleWriteConflict } from "./resource-revision.js";
import { rollReviewedAction } from "./reviewed-action.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord, normalizeNonEmptyString, numberFromRecord, opaqueHeaderText } from "./route-input.js";
import type { RulesTokenVisibility } from "./rules-review-seat.js";
import { planSavageAttack } from "./savage-attacker.js";
import { createCreatureSight } from "./scene-sight.js";
import { appendServerAuditLog } from "./server-audit.js";
import { hashStableJson } from "./stable-json.js";
import { damageFormulasFor, softensCritical } from "./soft-criticals.js";
import { spendAttackRiders } from "./spell-aftermath.js";
import type { StateStore } from "./store.js";
import { offerStrikeDefense } from "./strike-defense.js";
import { campaignActorsInOrder, findSystemActor } from "./system-actor-access.js";
import { attackSummary, mayTargetActor, systemAttackOutcomes } from "./system-attack.js";
import { systemActionFormula, systemQuickRolls, useSystemAction } from "./system-catalog.js";
import { dispatchResolvedAction, dispatchRuleAction } from "./table-rule-actions.js";
import { planWeaponStrike } from "./weapon-strike.js";
import { describeWeaponTargeting, resolveWeaponTargeting } from "./weapon-targeting.js";

export interface ActorRollRouteDependencies {
  store: StateStore;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
  showMoment: ShowMoment;
  sightForRequest: () => { sight: ReturnType<typeof createCreatureSight>; visible: RulesTokenVisibility };
}

export function registerActorRollRoutes(
  app: FastifyInstance,
  { store, broadcast, showMoment, sightForRequest }: ActorRollRouteDependencies,
): void {
  app.post<{ Params: { campaignId: string; systemId: string; actorId: string }; Body: SystemActorRollBody }>("/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/roll", async (request, reply) => {
    const canReadActor = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
    if (canReadActor !== true) return canReadActor;
    const canRoll = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "dice.roll");
    if (canRoll !== true) return canRoll;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const actor = findSystemActor(store, request.params.campaignId, request.params.systemId, request.params.actorId);
    if (!actor) return notFound(reply, "System actor not found");
    if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
    if (actor.systemId !== DND_5E_SRD_SYSTEM_ID && (request.body?.weaponTargeting !== undefined || request.body?.strike !== undefined || request.body?.savageAttacker !== undefined)) {
      return badRequest(reply, "Map weapon checks and combined strikes require a D&D weapon attack");
    }
    const castingError = systemCastingRequestError(actor.systemId, request.body ?? {});
    if (castingError) return badRequest(reply, castingError);
    if (isDeclarativeSystem(store.state, actor.systemId)) {
      if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Declarative actions require an Idempotency-Key header");
      const canChat = requireCampaignPermission(store, reply, request.headers, actor.campaignId, "chat.write");
      if (canChat !== true) return canChat;
      const runtime = declarativeRuntimeForActor(store.state, actor);
      const plan = runtime.prepareAction(structuredClone(actor), request.body);
      if (plan.actorChanged && !canUpdateActorForUser(store, userId, actor)) return forbidden(reply, "Missing permission: actor.update");
      const fairRoll = rollFormulaWithFairness(plan.roll.formula);
      const roll = createTimestamped("roll", { campaignId: actor.campaignId, userId, actorId: actor.id, formula: plan.roll.formula, label: plan.roll.label, visibility: "public" as const, terms: fairRoll.rolled.terms, total: fairRoll.rolled.total, fairness: fairRoll.fairness }) satisfies DiceRoll;
      const message = createTimestamped("msg", { campaignId: actor.campaignId, userId, type: "roll" as const, body: `${actor.name} ${plan.roll.label}: ${plan.roll.formula} = ${roll.total}`, visibility: "public" as const, recipientUserIds: [], rollId: roll.id }) satisfies ChatMessage;
      if (plan.actorChanged) {
        actor.data = plan.actorData;
        actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
      }
      store.state.rolls.push(roll);
      store.state.chat.push(message);
      appendServerAuditLog(store, userId, { campaignId: actor.campaignId, action: "system.actor.roll", targetType: "actor", targetId: actor.id, after: { systemId: actor.systemId, actorId: actor.id, actorType: actor.type, system: plan.system, rollId: plan.roll.id, formula: plan.roll.formula, cost: plan.cost } });
      store.save();
      if (plan.actorChanged) broadcastActorUpdated(broadcast, actor);
      broadcast(createEvent({ campaignId: actor.campaignId, type: "dice.roll.created", actorUserId: userId, targetId: roll.id, payload: roll }));
      broadcast(createEvent({ campaignId: actor.campaignId, type: "chat.message.created", actorUserId: userId, targetId: message.id, payload: message }));
      return { roll, chat: message, actor: actorPayloadForUser(store, userId, actor), sheet: runtime.sheet(structuredClone(actor)), quickRoll: { ...plan.roll, available: true, issues: [], ...(plan.cost ? { cost: plan.cost } : {}) }, ...(plan.cost ? { cost: plan.cost } : {}) };
    }
    const submittedActionBody = request.body ?? {};
    let actionBody: SystemActorRollBody = submittedActionBody;
    let preparedAction: (VerifiedActorRoll & { preparedPreviewKey: string }) | undefined;
    if (actor.systemId === DND_5E_SRD_SYSTEM_ID && submittedActionBody.preparedPreviewKey !== undefined) {
      const preparedPreviewKey = normalizeNonEmptyString(submittedActionBody.preparedPreviewKey);
      if (!preparedPreviewKey) return badRequest(reply, "preparedPreviewKey must be a non-empty string");
      if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Committing a reviewed D&D action requires an Idempotency-Key header");
      const previewPath = `/api/v1/campaigns/${request.params.campaignId}/systems/${request.params.systemId}/actors/${request.params.actorId}/roll`;
      const reviewed = readPreparedPreview(store, request.headers, { userId, key: preparedPreviewKey, path: previewPath });
      if ("reason" in reviewed) return conflict(reply, `Prepared D&D action is ${reviewed.reason}; review the action again`);
      const storedPreview = reviewed.value;
      if (!isRecord(storedPreview) || storedPreview.status !== "ready" || !isRecord(storedPreview.preparation) || !isRecord(storedPreview.resolution)) return conflict(reply, "Prepared D&D action is not ready to commit");
      if (storedPreview.controlledCreatureHandoff !== undefined) return conflict(reply, "Prepared controlled-creature actions must be confirmed with the controlled-creature review");
      const verified = verifyPreparedActorRoll(storedPreview.preparation, {
        kind: "roll", actorId: actor.id, preparedPreviewKey, expectedUpdatedAt: submittedActionBody.expectedUpdatedAt,
      });
      if ("error" in verified) return conflict(reply, verified.error);
      preparedAction = { preparedPreviewKey, ...verified.value };
      actionBody = preparedAction.request;
    }
    if (actionBody.expectedUpdatedAt !== undefined && (typeof actionBody.expectedUpdatedAt !== "string" || !actionBody.expectedUpdatedAt.trim())) {
      return badRequest(reply, "expectedUpdatedAt must be a non-empty string");
    }
    if (actor.systemId === DND_5E_SRD_SYSTEM_ID && actionBody.rechargeCheck !== undefined) {
      if (!canCampaign(store, userId, actor.campaignId, "combat.manage") || !canUpdateActorForUser(store, userId, actor)) {
        return forbidden(reply, "A manual recharge check requires combat and actor management.");
      }
      if (!Number.isInteger(actionBody.rechargeCheck) || actionBody.rechargeCheck < 1 || actionBody.rechargeCheck > 6) {
        return badRequest(reply, "A manual recharge check must be a whole d6 result from 1 to 6.");
      }
    }
    if (actionBody.strike !== undefined && typeof actionBody.strike !== "boolean") return badRequest(reply, "strike must be a boolean");
    if (actionBody.savageAttacker !== undefined && typeof actionBody.savageAttacker !== "boolean") {
      return badRequest(reply, "savageAttacker must be a boolean");
    }
    if (actionBody.lightExtraAttack !== undefined && (typeof actionBody.lightExtraAttack !== "boolean" || actor.systemId !== DND_5E_SRD_SYSTEM_ID)) return badRequest(reply, "lightExtraAttack must be a D&D weapon attack option");
    if (actionBody.sneakAttackEligible !== undefined && typeof actionBody.sneakAttackEligible !== "boolean") return badRequest(reply, "sneakAttackEligible must be a boolean");
    if (actionBody.expectedUpdatedAt !== undefined && actionBody.expectedUpdatedAt !== actor.updatedAt) {
      return staleWriteConflict(reply, { resourceType: "actor", resourceId: actor.id, expectedUpdatedAt: actionBody.expectedUpdatedAt, currentUpdatedAt: actor.updatedAt, current: actorPayloadForUser(store, userId, actor) });
    }
    const items = actorItems(store, actor);
    if (actor.systemId === DND_5E_SRD_SYSTEM_ID) {
      const actorValidationError = dndManagedDataBoundaryError(parseDnd5eSrdActorManagedData(actor));
      if (actorValidationError) return badRequest(reply, actorValidationError);
      for (const item of items.filter((candidate) => candidate.systemId === DND_5E_SRD_SYSTEM_ID)) {
        const itemValidationError = dndManagedDataBoundaryError(parseDnd5eSrdItemManagedData(item));
        if (itemValidationError) return badRequest(reply, itemValidationError);
      }
    }
    const calculationContext = calculationOverrideContextForActor(store, actor, items);
    const quickRolls = systemQuickRolls(actor, items, calculationContext);
    if (actionBody.rollId !== undefined && (typeof actionBody.rollId !== "string" || !actionBody.rollId.trim())) {
      return badRequest(reply, "rollId must be a non-empty string");
    }
    const requestedRoll = actionBody.rollId ? quickRolls.find((item) => item.id === actionBody.rollId) : undefined;
    if (actionBody.rollId && !requestedRoll) return notFound(reply, "System roll is not available for this actor");
    const rollDefinition = requestedRoll ?? quickRolls.find((item) => item.id === `ability-${actionBody.ability}`) ?? quickRolls.find((item) => item.id === `aptitude-${actionBody.ability}`) ?? quickRolls[0];
    if (!rollDefinition) return notFound(reply, "No system roll is available for this actor");
    const spellSlotLevel = numberFromRecord(actionBody, "spellSlotLevel", 1, 9);
    const actionOptions = systemActionOptions(spellSlotLevel, actionBody.resourceAmount, actionBody.useFreeResource, actionBody);
    const baseResolvedFormula = systemActionFormula(actor, items, rollDefinition.id, actionOptions, calculationContext) ?? rollDefinition.formula;
    const resolvedRollDefinition = { ...rollDefinition, formula: baseResolvedFormula };
    let tacticalMindCheck: Dnd5eSrdTacticalMindCheck | undefined;
    if (actor.systemId === DND_5E_SRD_SYSTEM_ID && rollDefinition.id === DND_5E_SRD_TACTICAL_MIND_ROLL_ID) {
      if (actionBody.consumeResources !== true) return badRequest(reply, "Tactical Mind must be rolled as a reviewed Second Wind resource use");
      if (!canUpdateActorForUser(store, userId, actor)) return forbidden(reply, "Missing permission: actor.update");
      if (!isRecord(actionBody.tacticalMindCheck)) return badRequest(reply, "tacticalMindCheck must reference a failed ability check and reviewed DC");
      const failedCheckRollId = normalizeNonEmptyString(actionBody.tacticalMindCheck.failedCheckRollId);
      const dc = actionBody.tacticalMindCheck.dc;
      if (!failedCheckRollId) return badRequest(reply, "tacticalMindCheck.failedCheckRollId must be a non-empty string");
      if (typeof dc !== "number" || !Number.isInteger(dc) || dc < 1) return badRequest(reply, "tacticalMindCheck.dc must be a positive integer");
      const failedCheckRoll = readableActorRoll(store, userId, actor.campaignId, actor.id, failedCheckRollId);
      if (!failedCheckRoll) return badRequest(reply, "Tactical Mind failed ability check was not found for this actor");
      const checkLabels = quickRolls.filter((roll) => /^(?:ability|skill|tool)-/.test(roll.id)).map((roll) => roll.label);
      const isActorAbilityCheck = (roll: DiceRoll) => typeof roll.label === "string" && checkLabels.some((label) => roll.label === label || roll.label!.startsWith(`${label} [`));
      if (!isActorAbilityCheck(failedCheckRoll)) return badRequest(reply, "Tactical Mind can reference only a server-owned ability, skill, or tool check");
      const actorAbilityChecks = store.state.rolls.filter((roll) => roll.campaignId === actor.campaignId && roll.actorId === actor.id && isActorAbilityCheck(roll));
      if (actorAbilityChecks[actorAbilityChecks.length - 1]?.id !== failedCheckRoll.id) return conflict(reply, "Tactical Mind must reference this actor's most recent ability check");
      if (failedCheckRoll.total >= dc) return badRequest(reply, "Tactical Mind can augment only a failed ability check");
      tacticalMindCheck = { failedCheckRollId, total: failedCheckRoll.total, dc };
    }
    const weaponMasteryInput = normalizeSystemRollWeaponMasteryUse(actionBody.weaponMastery);
    if (weaponMasteryInput.error) return badRequest(reply, weaponMasteryInput.error);
    const weaponMastery = weaponMasteryInput.value;
    const masteryEffectRequested = weaponMastery?.use === true;
    const effectRequested = Boolean(actionBody.applyEffect || masteryEffectRequested || actionBody.strike);
    const masteryTargetIds = masteryEffectRequested ? [actionBody.targetActorId, ...(actionBody.targetActorIds ?? []), weaponMastery.secondaryTargetActorId].filter((value): value is string => typeof value === "string" && value.trim().length > 0) : undefined;
    const targetActorIdsForResolution = masteryTargetIds ? systemRollTargetActorIds(masteryTargetIds) : systemRollTargetActorIds(actionBody.targetActorIds, actionBody.targetActorId, actionBody.applyEffect ? actor.id : undefined);
    const targetActorsForResolution: Actor[] = [];
    for (const targetActorId of targetActorIdsForResolution) {
      const targetActor = store.state.actors.find((item) => item.id === targetActorId && item.campaignId === request.params.campaignId);
      if (!targetActor) return notFound(reply, "Target actor not found");
      if (actor.systemId === DND_5E_SRD_SYSTEM_ID && targetActor.systemId === DND_5E_SRD_SYSTEM_ID) {
        const targetValidationError = dndManagedDataBoundaryError(parseDnd5eSrdActorManagedData(targetActor));
        if (targetValidationError) return badRequest(reply, targetValidationError);
        for (const item of actorItems(store, targetActor).filter((candidate) => candidate.systemId === DND_5E_SRD_SYSTEM_ID)) {
          const itemValidationError = dndManagedDataBoundaryError(parseDnd5eSrdItemManagedData(item));
          if (itemValidationError) return badRequest(reply, itemValidationError);
        }
      }
      targetActorsForResolution.push(targetActor);
    }
    if (actionBody.consumeResources && !canUpdateActorForUser(store, userId, actor)) return forbidden(reply, "Missing permission: actor.update");
    const isDeathSaveRoll = actor.systemId === DND_5E_SRD_SYSTEM_ID && rollDefinition.id === DND_5E_SRD_DEATH_SAVE_ROLL_ID;
    const activeCombat = actor.systemId === DND_5E_SRD_SYSTEM_ID ? store.state.combats.find((combat) => combat.campaignId === request.params.campaignId && combat.active) : undefined;
    if (actor.systemId === DND_5E_SRD_SYSTEM_ID) {
      if (actionBody.controlledCreature !== undefined && !isRecord(actionBody.controlledCreature)) return badRequest(reply, "controlledCreature must be an object");
      const controlledCreatureContext = actionBody.controlledCreature;
      if (controlledCreatureContext?.sceneId !== undefined && (typeof controlledCreatureContext.sceneId !== "string" || !controlledCreatureContext.sceneId.trim())) return badRequest(reply, "controlledCreature.sceneId must be a non-empty string");
      if (controlledCreatureContext?.token !== undefined && !isRecord(controlledCreatureContext.token)) return badRequest(reply, "controlledCreature.token must be an object");
      const resolutionNow = preparedAction?.preparedAt ?? nowIso();
      const handoffSlotLevel = controlledCreatureSlotLevel(actor, actionOptions);
      // Existing spell-only ritual clients do not request a token. A reviewed
      // placement is explicit, including an empty context for the GM to fill in.
      const descriptor = resolvedRollDefinition.metadata?.controlledCreature;
      const spellOnly = !controlledCreatureContext && isRecord(descriptor) && descriptor.profile === "familiar";
      const baseControlledCreatureHandoff = spellOnly ? undefined : dndControlledCreatureActionHandoff({
        actor,
        items,
        roll: resolvedRollDefinition,
        now: resolutionNow,
        ...(activeCombat ? { combat: activeCombat } : {}),
        ...(controlledCreatureContext?.sceneId ? { sceneId: controlledCreatureContext.sceneId } : {}),
        ...(controlledCreatureContext?.token ? { token: controlledCreatureContext.token } : {}),
        controllerUserId: userId,
        ...(handoffSlotLevel ? { spellSlotLevel: handoffSlotLevel } : {}),
      });
      if (baseControlledCreatureHandoff?.forms && actor.ownerUserId && actor.ownerUserId !== userId &&
          canCampaign(store, userId, actor.campaignId, "campaign.update") &&
          activeCampaignSeat(store.state, actor.campaignId, actor.ownerUserId)) {
        // A GM placing a reviewed companion for a player keeps the caster’s seat in control.
        baseControlledCreatureHandoff.prefill.controllerUserId = actor.ownerUserId;
        baseControlledCreatureHandoff.prefill.ownerUserId = actor.ownerUserId;
      }
      const actionKind = dnd5eSrdActionKind(resolvedRollDefinition);
      const continuationActivation = typeof resolvedRollDefinition.metadata?.activation === "string" ? resolvedRollDefinition.metadata.activation.toLowerCase() : "";
      const guardedContinuation = Boolean(activeCombat && (continuationActivation === "on-hit" || continuationActivation === "follow-up" && (resolvedRollDefinition.id.toLowerCase().endsWith("-damage") || /\bdamage\b/i.test(resolvedRollDefinition.label))));
      if (activeCombat && (actionKind !== "free" || guardedContinuation) && !canUpdateActorForUser(store, userId, actor)) return forbidden(reply, "Missing permission: actor.update");
      // A Death Saving Throw resolves in exactly one commit: the roll and its
      // state transition are inseparable, so a prepare/review step would let a
      // player preview the die and abandon a bad result.
      if (isDeathSaveRoll && (actionBody.prepare === true || actionBody.consumeResources || actionBody.applyEffect)) {
        return badRequest(reply, "A Death Saving Throw resolves in one step; roll it without prepare, resource, or effect options");
      }
      const consequential = Boolean(actionBody.consumeResources || effectRequested || baseControlledCreatureHandoff || (activeCombat && (actionKind !== "free" || guardedContinuation)));
      const commitRequested = actionBody.commit ?? (actionBody.preview !== true);
      // Unlike an ordinary quick roll, a committed Death Saving Throw always
      // mutates its source actor. Reject before dice are generated so a caller
      // without actor-update authority cannot probe and abandon outcomes.
      if (isDeathSaveRoll && commitRequested && !canUpdateActorForUser(store, userId, actor)) {
        return forbidden(reply, "Missing permission: actor.update");
      }
      if (actionBody.prepare === true) {
        if (!consequential) return badRequest(reply, "Only a D&D action that changes actor, item, effect, or resource state needs a prepared review");
        if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Preparing a consequential D&D action requires an Idempotency-Key header");
      } else if (consequential && commitRequested && !preparedAction) {
        return conflict(reply, "Consequential D&D actions must be prepared and reviewed before commit");
      }
      if (preparedAction) {
        const mismatch = reviewedRollConflict(store.state, actor.campaignId, preparedAction, activeCombat);
        const spent = mismatch ?? heldDiceConflict(store, actor.campaignId, userId, preparedAction.preparedPreviewKey);
        if (spent) return conflict(reply, spent);
      }
      const resolutionOptions = {
        ...actionOptions,
        consumeResources: Boolean(actionBody.consumeResources),
        applyEffect: Boolean(actionBody.applyEffect),
        commit: actionBody.prepare === true || preparedAction ? true : commitRequested,
        effectChoice: actionBody.effectChoice,
        saveOutcomes: actionBody.saveOutcomes,
        reactionUse: actionBody.reactionUse,
        sneakAttackEligible: actionBody.sneakAttackEligible,
        lightExtraAttack: actionBody.lightExtraAttack,
        // For combined strikes the feat belongs to the subsequent damage step.
        ...(actionBody.savageAttacker && !actionBody.strike && { savageAttacker: true }),
        rechargeCheck: actionBody.rechargeCheck,
        continuationId: actionBody.continuationId,
        ...(tacticalMindCheck ? { tacticalMindCheck } : {}),
        weaponMastery,
      };
      const targeting = resolveWeaponTargeting({
        store, userId, actor, items, roll: resolvedRollDefinition, targets: targetActorsForResolution,
        input: actionBody.weaponTargeting, sightForRequest,
      });
      if (targeting.error) {
        if (targeting.status === 403) return forbidden(reply, targeting.error);
        if (targeting.status === 409) return conflict(reply, targeting.error);
        return badRequest(reply, targeting.error);
      }
      const resolutionInput = {
        actor, items, roll: resolvedRollDefinition, combat: activeCombat, options: resolutionOptions, now: resolutionNow,
        targets: targetActorsForResolution.map((target, index) => ({
          actor: target, items: actorItems(store, target), saveOutcome: actionBody.saveOutcomes?.[target.id],
          ...(index === 0 && targeting.target && { weaponTargeting: targeting.target }),
          ...(softensCritical(store, activeCombat, actor, target, damageFormulasFor(rollDefinition.id, quickRolls)) && { criticalHitsBecomeNormalHits: true }),
        })),
      };
      const strike = actionBody.strike ? planWeaponStrike(resolutionInput, quickRolls, calculationContext) : undefined;
      if (strike && "error" in strike) return badRequest(reply, strike.error);
      const savage = actionBody.savageAttacker ? planSavageAttack(resolutionInput, strike) : undefined;
      if (savage && "error" in savage) return savage.status === 409 ? conflict(reply, savage.error) : badRequest(reply, savage.error);
      let resolution = resolveDnd5eSrdAction(resolutionInput);
      describeWeaponTargeting(resolution, targeting);
      if (resolution.commitMode === "preview") {
        return { quickRoll: { ...resolvedRollDefinition, formula: resolution.rolls[0]?.formula ?? resolvedRollDefinition.formula }, resolution: rulesResolutionPayloadForUser(store, userId, actor.campaignId, resolution), ...(baseControlledCreatureHandoff ? { controlledCreatureHandoff: baseControlledCreatureHandoff } : {}), actor, sheet: systemSheetForStore(store, actor, actorItems(store, actor)) };
      }
      if (resolution.blocked) return conflict(reply, resolution.blocked.reason);
      const pendingMessage = dnd5eSrdCommitInputMessage(resolution, effectRequested);
      if (pendingMessage) return pendingResolution(reply, pendingMessage, rulesResolutionPayloadForUser(store, userId, actor.campaignId, resolution), actor, systemSheetForStore(store, actor, actorItems(store, actor)));

      const dice = actionBody.prepare === true ? heldDice(store, { actor, purpose: "action" }) : undefined;
      const outcome = rollReviewedAction(resolutionInput, resolution, preparedAction, strike, { savage, ...(dice && { roll: dice.roll }) });
      if ("error" in outcome) return conflict(reply, outcome.error);
      const { rolledResults, proof } = outcome;
      resolution = outcome.resolution;
      describeWeaponTargeting(resolution, targeting);
      if (resolution.blocked) return conflict(reply, resolution.blocked.reason);
      const finalPendingMessage = dnd5eSrdCommitInputMessage(resolution, effectRequested);
      if (finalPendingMessage) return pendingResolution(reply, finalPendingMessage, rulesResolutionPayloadForUser(store, userId, actor.campaignId, resolution), actor, systemSheetForStore(store, actor, actorItems(store, actor)));
      resolution = dnd5eSrdResolutionWithConcentrationCleanups(store, request.params.campaignId, resolution);
      const strikeEquipment = strike ? strikeEquipmentRevision(store.state.items, actor.campaignId, actor.id, targetActorIdsForResolution) : undefined;
      if (strikeEquipment) resolution.action.metadata.strikeEquipment = strikeEquipment;
      const resolutionHash = hashStableJson({ ...(targeting.revision && { weaponTargeting: targeting.revision }), ...(strikeEquipment && { strikeEquipment }), actorUpdates: resolution.actorUpdates, itemUpdates: resolution.itemUpdates.map((item) => ({ id: item.id, data: item.data })), effects: resolution.effects, conditions: resolution.conditions, resourceConsumption: resolution.resourceConsumption, usage: resolution.usage, ...(resolution.tacticalMind ? { tacticalMind: resolution.tacticalMind } : {}), weaponMastery: resolution.weaponMastery, concentrationCleanups: resolution.concentrationCleanups, auditEvents: resolution.auditEvents });
      if (preparedAction && preparedAction.resolutionHash !== resolutionHash) return conflict(reply, "D&D action consequences changed after review; review the action again");
      if (actionBody.prepare === true) {
        const preparedPreviewKey = opaqueHeaderText(request.headers["idempotency-key"])!;
        const involvedActorIds = new Set([actor.id, ...targetActorIdsForResolution, ...resolution.actorUpdates.map((update) => update.actorId)]);
        const actorUpdatedAt = Object.fromEntries(store.state.actors.filter((candidate) => candidate.campaignId === actor.campaignId && involvedActorIds.has(candidate.id)).map((candidate) => [candidate.id, candidate.updatedAt]));
        const itemUpdatedAt = Object.fromEntries(store.state.items.filter((candidate) => candidate.campaignId === actor.campaignId && (Boolean(candidate.actorId && involvedActorIds.has(candidate.actorId)) || resolution.itemUpdates.some((updatedItem) => updatedItem.id === candidate.id))).map((candidate) => [candidate.id, candidate.updatedAt]));
        const { prepare: _prepare, preparedPreviewKey: _preparedPreviewKey, ...reviewedRequest } = actionBody;
        const controlledCreatureHandoff = baseControlledCreatureHandoff
          ? dndControlledCreatureHandoffWithPreparation(baseControlledCreatureHandoff, { actorId: actor.id, rollId: rollDefinition.id, label: rollDefinition.label, preparedPreviewKey, resolutionHash })
          : undefined;
        if (controlledCreatureHandoff?.forms) {
          controlledCreatureHandoff.action.payment = actionBody.ritualCast ? "Ritual without a spell slot"
            : resolution.usage?.consumed.map(({ amount, label }) => amount + " × " + label).join(", ") || "No tracked slot or feature use";
        }
        const preparation = {
          preparedPreviewKey, sourceActorId: actor.id, preparedAt: resolutionNow,
          request: { ...structuredClone(reviewedRequest), commit: true, preview: false, expectedUpdatedAt: actor.updatedAt },
          revisions: { actorUpdatedAt, itemUpdatedAt, ...(activeCombat ? { combatUpdatedAt: activeCombat.updatedAt } : {}) },
          rolledResults: proof, resolutionHash,
        };
        const readableActors = new Set([...involvedActorIds].filter((id) => canReadActorPrivateDataById(store, userId, actor.campaignId, id)));
        const privateProof = Boolean(strike || savage || targeting.target || readableActors.size !== involvedActorIds.size);
        if (privateProof) privateActorReviews.set(request, JSON.stringify(preparation));
        const held = dice?.keep(userId, preparedPreviewKey, rollDefinition.label);
        if (held) store.save();
        return {
          status: "ready", quickRoll: { ...resolvedRollDefinition, formula: resolution.rolls[0]?.formula ?? resolvedRollDefinition.formula },
          ...(held && held.reviewCount > 1 && { heldDice: { reviews: held.reviewCount } }),
          rolls: rolledResults.map(({ resolutionRoll, rolled }) => ({
            formula: resolutionRoll.formula, targetActorId: resolutionRoll.targetActorId, total: rolled.total, terms: rolled.terms,
          })),
          resolution: rulesResolutionPayloadForUser(store, userId, actor.campaignId, resolution),
          ...(controlledCreatureHandoff ? { controlledCreatureHandoff } : {}),
          actor: actorPayloadForUser(store, userId, actor), sheet: systemSheetForStore(store, actor, items),
          preparation: privateProof ? {
            ...preparation,
            revisions: {
              actorUpdatedAt: Object.fromEntries(Object.entries(actorUpdatedAt).filter(([id]) => readableActors.has(id))),
              itemUpdatedAt: Object.fromEntries(store.state.items
                .filter((item) => item.campaignId === actor.campaignId && item.actorId && readableActors.has(item.actorId) && item.id in itemUpdatedAt)
                .map((item) => [item.id, item.updatedAt])),
              combatUpdatedAt: activeCombat?.updatedAt,
            },
            rolledResults: rolledResults.map(({ rolled, fairness, resolutionRoll: { rollId, label, formula, targetActorId } }) =>
              ({ rolled, fairness, resolutionRoll: { rollId, label, formula, targetActorId } })),
          } : preparation,
        };
      }
      const unauthorizedActorUpdate = resolution.actorUpdates
        .map((actorUpdate) => store.state.actors.find((item) => item.id === actorUpdate.actorId && item.campaignId === request.params.campaignId))
        .filter((updateActor): updateActor is Actor => Boolean(updateActor))
        .find((updateActor) => !canUpdateActorForUser(store, userId, updateActor));
      const defense = strike && activeCombat && targetActorsForResolution[0]
        ? offerStrikeDefense(store, activeCombat, actor, targetActorsForResolution[0], userId, resolution, targeting.target?.targetCanSeeSource)
        : undefined;
      if ((unauthorizedActorUpdate || defense) && activeCombat && effectRequested) {
        const combatBefore = structuredClone(activeCombat);
        const action = createPendingCombatAction({ combat: activeCombat, actor, currentActors: store.state.actors.filter((candidate) => candidate.campaignId === actor.campaignId), currentItems: store.state.items.filter((candidate) => candidate.campaignId === actor.campaignId), userId, rollId: rollDefinition.id, actionLabel: rollDefinition.label, consumeResources: Boolean(actionBody.consumeResources), applyEffect: effectRequested, targetActorIds: targetActorIdsForResolution, resolution, rolledResults, actorUpdates: resolution.actorUpdates, itemUpdates: resolution.itemUpdates, effects: resolution.effects as unknown as SystemRollEffectResult[], visibility: actionBody.visibility ?? "public", preparedPreviewKey: preparedAction!.preparedPreviewKey });
        if (defense) action.defense = defense;
        if (preparedAction) spendHeldDice(store, actor.campaignId, userId, preparedAction.preparedPreviewKey);
        activeCombat.actions = [...(activeCombat.actions ?? []), action];
        activeCombat.updatedAt = nextRevisionTimestamp(activeCombat.updatedAt);
        action.expectedCombatUpdatedAt = activeCombat.updatedAt;
        const rulesMutation = rememberRulesMutation(store.state, {
          campaignId: actor.campaignId, kind: "action", preparedPreviewKey: preparedAction?.preparedPreviewKey ?? "", committedByUserId: userId,
          roots: { actors: [], items: [], combat: { combatId: activeCombat.id, before: combatBefore, afterRevision: activeCombat.updatedAt } },
        });
        const rulesMutationId = rulesMutation.id;
        appendServerAuditLog(store, userId, { campaignId: activeCombat.campaignId, action: "combat.actionPending", targetType: "combat", targetId: activeCombat.id, after: { actionId: action.id, actorId: action.actorId, rollId: action.rollId, targetActorIds: action.targetActorIds, blockedByPermission: unauthorizedActorUpdate?.id, preparedPreviewKey: preparedAction?.preparedPreviewKey, rulesMutationId, ...(action.continuationId ? { continuationId: action.continuationId } : {}), ...(action.criticalOutcomes?.length ? { criticalOutcomes: action.criticalOutcomes } : {}) } });
        store.save();
        broadcast(createEvent({ campaignId: activeCombat.campaignId, type: "combat.turnChanged", targetId: activeCombat.id, payload: activeCombat }));
        return { combatAction: combatActionPayloadForUser(store, userId, activeCombat.campaignId, action), rulesMutationId, undo: dndRulesMutationUndoDescriptor(rulesMutation), resolution: rulesResolutionPayloadForUser(store, userId, actor.campaignId, resolution), actor, sheet: systemSheetForStore(store, actor, actorItems(store, actor)) };
      }
      for (const actorUpdate of resolution.actorUpdates) {
        const updateActor = store.state.actors.find((item) => item.id === actorUpdate.actorId && item.campaignId === request.params.campaignId);
        if (!updateActor) return notFound(reply, "Actor update target not found");
        if (!canUpdateActorForUser(store, userId, updateActor)) return forbidden(reply, "Missing permission: actor.update");
      }

      const undoActorRoots = resolution.actorUpdates.map((actorUpdate) => {
        const storedActor = store.state.actors.find((item) => item.id === actorUpdate.actorId && item.campaignId === request.params.campaignId)!;
        return { actorId: storedActor.id, before: { data: structuredClone(storedActor.data), revision: storedActor.updatedAt }, afterRevision: "" };
      });
      const undoItemRoots = resolution.itemUpdates.map((updatedItem) => {
        const storedItem = store.state.items.find((item) => item.id === updatedItem.id && item.campaignId === request.params.campaignId)!;
        return { itemId: storedItem.id, before: { data: structuredClone(storedItem.data), revision: storedItem.updatedAt }, afterRevision: "" };
      });
      const undoCombatBefore = activeCombat ? structuredClone(activeCombat) : undefined;
      const actorDataUpdates = new Map<string, Record<string, unknown>>();
      for (const actorUpdate of resolution.actorUpdates) actorDataUpdates.set(actorUpdate.actorId, actorUpdate.after);
      const itemUpdates = resolution.itemUpdates;
      const effects = resolution.effects as unknown as SystemRollEffectResult[];
      const effect = effects[0];
      let combatUpdated = false;
      if (effectRequested && activeCombat) {
        for (const condition of resolution.conditions) {
          combatUpdated = syncDnd5eSrdResolvedConditionToCombat(activeCombat, condition) || combatUpdated;
        }
      }
      const actorsToBroadcast = new Set<string>();
      if (actorDataUpdates.size > 0 || itemUpdates.length > 0) {
        for (const [actorId, data] of actorDataUpdates) {
          const storedActor = store.state.actors.find((item) => item.id === actorId && item.campaignId === request.params.campaignId);
          if (storedActor) {
            storedActor.data = data;
            storedActor.updatedAt = nextRevisionTimestamp(storedActor.updatedAt);
            actorsToBroadcast.add(storedActor.id);
          }
        }
        for (const updatedItem of itemUpdates) {
          const storedItem = store.state.items.find((item) => item.id === updatedItem.id && item.campaignId === actor.campaignId);
          if (storedItem) {
            storedItem.data = updatedItem.data;
            storedItem.updatedAt = nextRevisionTimestamp(storedItem.updatedAt);
            updatedItem.updatedAt = storedItem.updatedAt;
          }
        }
        if (activeCombat) {
          combatUpdated = syncCombatDefeatedFromActorIds(activeCombat, store.state.actors, [...actorDataUpdates.keys()]) || combatUpdated;
        }
        if (resolution.deathSave && activeCombat) {
          // Death saves need the full canonical lifecycle bridge: counters and
          // outcome must reach the combatant, and a dying-but-not-dead
          // character must not stay marked defeated by the coarse 0-HP sync.
          const updatedSource = store.state.actors.find((item) => item.id === actor.id && item.campaignId === request.params.campaignId);
          const combatantIndex = updatedSource ? activeCombat.combatants.findIndex((combatant) => combatant.actorId === updatedSource.id) : -1;
          if (updatedSource && combatantIndex >= 0) {
            const synchronization = synchronizeDnd5eSrdActorCombatState(updatedSource, activeCombat.combatants[combatantIndex]);
            if (synchronization.combatantUpdate) {
              activeCombat.combatants[combatantIndex] = synchronization.combatantUpdate.after;
              combatUpdated = true;
            }
          }
        }
      }
      // The outcome rides on the roll label so the chat card and roll history
      // show the Death Saving Throw consequence, not just a bare d20 result.
      const deathSaveSuffix = resolution.deathSave ? ` — ${dnd5eSrdDeathSaveChatSuffix(resolution.deathSave)}` : "";
      const rolls = rolledResults.map(({ resolutionRoll, rolled, fairness }) => createTimestamped("roll", { campaignId: request.params.campaignId, userId, actorId: actor.id, formula: resolutionRoll.formula, label: `${strike ? resolutionRoll.label : resolutionRoll.targetActorId && rolledResults.length > 1 ? `${rollDefinition.label} (${targetActorsForResolution.find((targetActor) => targetActor.id === resolutionRoll.targetActorId)?.name ?? resolutionRoll.targetActorId})` : rollDefinition.label}${dnd5eSrdRollModeLabelSuffix(resolutionRoll)}${deathSaveSuffix}`, visibility: actionBody.visibility ?? "public", terms: rolled.terms, total: rolled.total, fairness }) satisfies DiceRoll);
      const chatMessages = rolls.map((roll) => createTimestamped("msg", { campaignId: request.params.campaignId, userId, type: "roll" as const, body: `${actor.name} ${roll.label}: ${roll.formula} = ${roll.total}`, visibility: roll.visibility, recipientUserIds: [], rollId: roll.id }) satisfies ChatMessage);
      if (preparedAction) spendHeldDice(store, actor.campaignId, userId, preparedAction.preparedPreviewKey);
      store.state.rolls.push(...rolls);
      store.state.chat.push(...chatMessages);
      if (combatUpdated && activeCombat) activeCombat.updatedAt = nextRevisionTimestamp(activeCombat.updatedAt);
      const riders = spendAttackRiders(store, actor.campaignId, resolution.action.metadata, targetActorIdsForResolution);
      for (const target of riders.actors) actorsToBroadcast.add(target.id);
      let rulesMutation: DndRulesMutation | undefined;
      if (undoActorRoots.length > 0 || undoItemRoots.length > 0 || riders.spent.length > 0 || (combatUpdated && activeCombat && undoCombatBefore)) {
        for (const root of undoActorRoots) root.afterRevision = store.state.actors.find((candidate) => candidate.id === root.actorId)!.updatedAt;
        for (const root of undoItemRoots) root.afterRevision = store.state.items.find((candidate) => candidate.id === root.itemId)!.updatedAt;
        rulesMutation = rememberRulesMutation(store.state, {
          campaignId: actor.campaignId, kind: "action", preparedPreviewKey: preparedAction?.preparedPreviewKey ?? "", committedByUserId: userId,
          roots: { actors: undoActorRoots, items: undoItemRoots, ...(combatUpdated && activeCombat && undoCombatBefore ? { combat: { combatId: activeCombat.id, before: undoCombatBefore, afterRevision: activeCombat.updatedAt } } : {}) },
          ...(riders.spent.length > 0 && { spentRiders: riders.spent }),
        });
      }
      const rulesMutationId = rulesMutation?.id;
      const calculationOverrideAudit = resolution.auditEvents.find((event) => event.code === "calculation.override.applied");
      const resolutionContinuationId = normalizeNonEmptyString(resolution.action.metadata.continuationId);
      const resolutionCriticalOutcomes = dnd5eSrdCriticalOutcomesForCombatAction(resolution.action.metadata.criticalOutcomes);
      store.state.auditLogs.push(createTimestamped("audit", { campaignId: request.params.campaignId, actorUserId: userId, actorType: "user" as const, action: "system.actor.roll", targetType: "actor", targetId: actor.id, after: { systemId: actor.systemId, actorId: actor.id, rollId: rollDefinition.id, label: rollDefinition.label, actorType: actor.type, consumeResources: Boolean(actionBody.consumeResources), applyEffect: effectRequested, hasUsage: Boolean(resolution.usage), hasEffect: Boolean(effect), hasResolution: true, commitMode: resolution.commitMode, targetActorIds: targetActorIdsForResolution, ...(strike ? { strike: true } : {}), ...(actionBody.sneakAttackEligible !== undefined ? { sneakAttackEligible: actionBody.sneakAttackEligible } : {}), ...(resolutionContinuationId ? { continuationId: resolutionContinuationId } : {}), ...(resolutionCriticalOutcomes.length > 0 ? { criticalOutcomes: resolutionCriticalOutcomes } : {}), ...(resolution.tacticalMind ? { tacticalMind: resolution.tacticalMind } : {}), ...(resolution.weaponMastery ? { weaponMastery: resolution.weaponMastery } : {}), ...(resolution.deathSave ? { deathSave: resolution.deathSave } : {}), ...(calculationOverrideAudit ? { calculationOverride: calculationOverrideAudit.data } : {}), ...(isRecord(actionBody.saveOutcomes) && Object.keys(actionBody.saveOutcomes).length > 0 ? { manualSaves: actionBody.saveOutcomes } : {}), ...(actionBody.rechargeCheck !== undefined ? { manualRecharge: actionBody.rechargeCheck } : {}), ...(preparedAction ? { preparedPreviewKey: preparedAction.preparedPreviewKey } : {}), ...(rulesMutationId ? { rulesMutationId } : {}) } }));
      if (preparedAction) showMoment(actionMoment(store, {
        campaignId: actor.campaignId, source: actor, targetActorIds: targetActorIdsForResolution, resolution,
        item: dnd5eSrdActionItem(actor, items, resolution.rollId),
        sourceTokenId: actionBody.weaponTargeting?.sourceTokenId, targetTokenId: actionBody.weaponTargeting?.targetTokenId,
        viewers: momentViewers(store, actor.campaignId, userId, actionBody.visibility),
      }));
      if (preparedAction && rolls[0]) dispatchResolvedAction({ store, broadcast }, {
        source: actor, eventId: rulesMutationId ?? rolls[0].id, targetActorIds: targetActorIdsForResolution, resolution,
      });
      store.save();
      const updatedActors = campaignActorsInOrder(store.state.actors, request.params.campaignId, actorsToBroadcast);
      for (const updatedActor of updatedActors) broadcastActorUpdated(broadcast, updatedActor);
      broadcastItemsUpdated(broadcast, userId, itemUpdates);
      if (combatUpdated && activeCombat) {
        broadcast(createEvent({ campaignId: activeCombat.campaignId, type: "combat.turnChanged", targetId: activeCombat.id, payload: activeCombat }));
      }
      for (const roll of rolls) {
        broadcast(createEvent({ campaignId: roll.campaignId, type: "dice.roll.created", actorUserId: userId, targetId: roll.id, payload: roll }));
      }
      for (const message of chatMessages) {
        broadcast(createEvent({ campaignId: message.campaignId, type: "chat.message.created", actorUserId: userId, targetId: message.id, payload: message }));
      }
      const responseActor = store.state.actors.find((item) => item.id === actor.id && item.campaignId === request.params.campaignId) ?? actor;
      const responseResolution = rulesResolutionPayloadForUser(store, userId, actor.campaignId, resolution);
      const responseEffects = responseResolution?.effects ?? [];
      return { roll: rolls[0], rolls, chat: chatMessages[0], chatMessages, quickRoll: { ...rollDefinition, formula: resolution.rolls[0]?.formula ?? resolvedRollDefinition.formula }, usage: resolution.usage, effect: responseEffects[0], effects: responseEffects, resolution: responseResolution, actor: responseActor, updatedActors: updatedActors.map((updatedActor) => actorPayloadForUser(store, userId, updatedActor)), ...(rulesMutation ? { rulesMutationId: rulesMutation.id, undo: dndRulesMutationUndoDescriptor(rulesMutation) } : {}), sheet: systemSheetForStore(store, responseActor, actorItems(store, responseActor)) };
    }
    const resolvedFormula = baseResolvedFormula;
    const contested = rollDefinition.metadata?.against === "defense" ? targetActorsForResolution.filter((target) => target.systemId === actor.systemId && target.id !== actor.id) : [];
    if (contested.length > 0) {
      const { visible } = sightForRequest();
      if (!contested.every((target) => mayTargetActor(store, userId, target, visible))) return notFound(reply, "Target actor not found");
    }
    let usage: SystemActionUseResult | undefined;
    const actorDataUpdates = new Map<string, Record<string, unknown>>();
    let itemUpdates: Item[] = [];
    if (actionBody.consumeResources) {
      try {
        usage = useSystemAction(actor, items, rollDefinition.id, actionOptions);
      } catch (error) {
        return conflict(reply, error instanceof Error ? error.message : "System action resources are unavailable");
      }
      if (usage.consumed.length > 0 || usage.items.length > 0) {
        actorDataUpdates.set(actor.id, usage.data);
        itemUpdates = usage.items;
      }
    }
    const fairRoll = rollFormulaWithFairness(resolvedFormula);
    const rolled = fairRoll.rolled;
    const attack = systemAttackOutcomes(store, contested, rolled);
    let effect: SystemRollEffectResult | undefined;
    const effects: SystemRollEffectResult[] = [];
    let combatUpdated = false;
    if (actionBody.applyEffect) {
      const effectTargetActorIds = systemRollTargetActorIds(actionBody.targetActorIds, actionBody.targetActorId, actor.id);
      for (const targetActorId of effectTargetActorIds) {
        const targetActor = store.state.actors.find((item) => item.id === targetActorId && item.campaignId === request.params.campaignId);
        if (!targetActor) return notFound(reply, "Target actor not found");
        if (!canUpdateActorForUser(store, userId, targetActor)) return forbidden(reply, "Missing permission: actor.update");
        if (attack.some((outcome) => outcome.targetActorId === targetActor.id && !outcome.hit)) continue;
        const saveOutcome = actionBody.saveOutcomes?.[targetActor.id];
        const adjustedTotal = systemRollEffectTotalForSave(resolvedRollDefinition, rolled.total, saveOutcome);
        if (adjustedTotal === undefined) continue;
        const targetForEffect = { ...targetActor, data: actorDataUpdates.get(targetActor.id) ?? targetActor.data };
        const applied = applySystemRollEffect(targetForEffect, rollDefinition, adjustedTotal, { allowConditionEffects: true });
        if ("error" in applied) return badRequest(reply, applied.message);
        let appliedData = applied.data;
        if (targetActor.systemId === DND_5E_SRD_SYSTEM_ID && applied.effect.type === "damage" && applied.effect.amount > 0) {
          const concentrationOutcome = actionBody.saveOutcomes?.[`${targetActor.id}:concentration`];
          const concentration = resolveDnd5eSrdConcentrationDamage({ ...targetActor, data: appliedData }, applied.effect.amount, concentrationOutcome, nowIso(), rollDefinition.id);
          appliedData = concentration.data;
        }
        if (targetActor.systemId === DND_5E_SRD_SYSTEM_ID && activeCombat && applied.effect.type === "condition") {
          combatUpdated = syncDnd5eSrdRollConditionToCombat(activeCombat, targetActor.id, rollDefinition) || combatUpdated;
        }
        actorDataUpdates.set(targetActor.id, appliedData);
        effects.push(...(applied.effects ?? [applied.effect]));
      }
      effect = effects[0];
    }
    const actorsToBroadcast = new Set<string>();
    if (actorDataUpdates.size > 0 || itemUpdates.length > 0) {
      const updatedAt = nowIso();
      for (const [actorId, data] of actorDataUpdates) {
        const storedActor = store.state.actors.find((item) => item.id === actorId && item.campaignId === request.params.campaignId);
        if (storedActor) {
          storedActor.data = data;
          storedActor.updatedAt = updatedAt;
          actorsToBroadcast.add(storedActor.id);
        }
      }
      for (const updatedItem of itemUpdates) {
        const storedItem = store.state.items.find((item) => item.id === updatedItem.id && item.campaignId === actor.campaignId);
        if (storedItem) {
          storedItem.data = updatedItem.data;
          storedItem.updatedAt = updatedAt;
        }
      }
    }
    const roll = createTimestamped("roll", { campaignId: request.params.campaignId, userId, actorId: actor.id, formula: resolvedFormula, label: rollDefinition.label, visibility: actionBody.visibility ?? "public", terms: rolled.terms, total: rolled.total, fairness: fairRoll.fairness }) satisfies DiceRoll;
    const message = createTimestamped("msg", { campaignId: request.params.campaignId, userId, type: "roll" as const, body: `${actor.name} ${rollDefinition.label}: ${resolvedFormula} = ${roll.total}${attackSummary(store, attack)}`, visibility: roll.visibility, recipientUserIds: [], rollId: roll.id }) satisfies ChatMessage;
    store.state.rolls.push(roll);
    store.state.chat.push(message);
    store.state.auditLogs.push(createTimestamped("audit", { campaignId: request.params.campaignId, actorUserId: userId, actorType: "user" as const, action: "system.actor.roll", targetType: "actor", targetId: actor.id, after: { systemId: actor.systemId, actorId: actor.id, rollId: rollDefinition.id, label: rollDefinition.label, actorType: actor.type, consumeResources: Boolean(actionBody.consumeResources), applyEffect: Boolean(actionBody.applyEffect), hasUsage: Boolean(usage), hasEffect: Boolean(effect), hasResolution: false, targetActorIds: actionBody.targetActorIds } }));
    if (combatUpdated && activeCombat) activeCombat.updatedAt = nowIso();
    if (actionBody.consumeResources || effectRequested) dispatchRuleAction({ store, broadcast }, {
      campaignId: actor.campaignId, sourceActorId: actor.id, targetActorIds: targetActorIdsForResolution,
      eventId: roll.id, event: "actionUsed", rollId: rollDefinition.id, label: rollDefinition.label,
    });
    if (attack.length || effects.length) showMoment(actionMoment(store, {
      campaignId: actor.campaignId, source: actor, targetActorIds: targetActorIdsForResolution, item: dnd5eSrdActionItem(actor, items, rollDefinition.id),
      resolution: {
        effects,
        action: { label: rollDefinition.label, kind: "action", metadata: {
          ...rollDefinition.metadata,
          ...(attack.length > 0 && { effectKind: "attack", criticalOutcomes: attack.map(({ targetActorId, hit }) => ({ targetActorId, outcome: hit ? "hit" : "miss" })) }),
        } },
      },
      viewers: momentViewers(store, actor.campaignId, userId, actionBody.visibility),
    }));
    store.save();
    for (const actorId of actorsToBroadcast) {
      const updatedActor = store.state.actors.find((item) => item.id === actorId && item.campaignId === request.params.campaignId);
      if (updatedActor) broadcastActorUpdated(broadcast, updatedActor);
    }
    if (combatUpdated && activeCombat) {
      broadcast(createEvent({ campaignId: activeCombat.campaignId, type: "combat.turnChanged", targetId: activeCombat.id, payload: activeCombat }));
    }
    broadcast(createEvent({ campaignId: roll.campaignId, type: "dice.roll.created", actorUserId: userId, targetId: roll.id, payload: roll }));
    broadcast(createEvent({ campaignId: message.campaignId, type: "chat.message.created", actorUserId: userId, targetId: message.id, payload: message }));
    const responseActor = store.state.actors.find((item) => item.id === actor.id && item.campaignId === request.params.campaignId) ?? actor;
    const updatedActors = campaignActorsInOrder(store.state.actors, request.params.campaignId, actorsToBroadcast);
    const responseEffects = systemRollEffectsPayloadForUser(store, userId, request.params.campaignId, effects);
    return { roll, chat: message, quickRoll: { ...rollDefinition, formula: resolvedFormula }, ...(attack.length > 0 && { attack }), usage, effect: responseEffects[0], effects: responseEffects, actor: responseActor, updatedActors: updatedActors.map((updatedActor) => actorPayloadForUser(store, userId, updatedActor)), sheet: systemSheetForStore(store, responseActor, actorItems(store, responseActor)) };
  });
}
