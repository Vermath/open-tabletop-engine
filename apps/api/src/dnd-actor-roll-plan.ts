import { type Actor, type Combat, type Item, nowIso } from "@open-tabletop/core";
import {
  DND_5E_SRD_DEATH_SAVE_ROLL_ID, dnd5eSrdActionKind, type Dnd5eSrdActionResolutionInput,
  type Dnd5eSrdCalculationOverrideContext, type Dnd5eSrdTacticalMindCheck, type Dnd5eSrdWeaponMasteryUse,
  dndControlledCreatureActionHandoff, type QuickRoll, resolveDnd5eSrdAction, type RulesActionResolutionResult,
  type SystemActionUseOptions,
} from "@open-tabletop/system-sdk";
import { controlledCreatureSlotLevel } from "./actor-runtime.js";
import { actorItems, canCampaign, canUpdateActorForUser } from "./campaign-record-access.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import { heldDiceConflict } from "./held-dice.js";
import { reviewedRollConflict, type SystemActorRollBody, type VerifiedActorRoll } from "./prepared-actor-roll.js";
import { isRecord, opaqueHeaderText } from "./route-input.js";
import { planSavageAttack, type SavageAttack } from "./savage-attacker.js";
import type { StateStore } from "./store.js";
import { planWeaponStrike, type StrikeDamage } from "./weapon-strike.js";
import { describeWeaponTargeting, resolveWeaponTargeting, type SightForRequest } from "./weapon-targeting.js";

interface DndActorRollInput {
  store: StateStore;
  userId: string;
  sightForRequest: SightForRequest;
  actor: Actor;
  items: Item[];
  targetActorsForResolution: Actor[];
  activeCombat?: Combat;
  quickRolls: QuickRoll[];
  resolvedRollDefinition: QuickRoll;
  calculationContext?: Dnd5eSrdCalculationOverrideContext;
  actionBody: SystemActorRollBody;
  actionOptions: SystemActionUseOptions;
  weaponMastery?: Dnd5eSrdWeaponMasteryUse;
  effectRequested: boolean;
  tacticalMindCheck?: Dnd5eSrdTacticalMindCheck;
  preparedAction?: VerifiedActorRoll & { preparedPreviewKey: string };
  idempotencyKey?: string | string[];
}

interface DndActorRollPlan {
  resolutionNow: string;
  baseControlledCreatureHandoff: ReturnType<typeof dndControlledCreatureActionHandoff>;
  targeting: ReturnType<typeof resolveWeaponTargeting>;
  strike?: StrikeDamage;
  savage?: SavageAttack;
  resolutionInput: Dnd5eSrdActionResolutionInput;
  resolution: RulesActionResolutionResult;
}

function reject(status: 400 | 403 | 409, error: string) {
  return { status, error };
}

// Use the current seat and reviewed state to plan the action. The route owns
// dice, prepared reviews, state changes, persistence and event publication.
export function planDndActorRoll({
  store, userId, sightForRequest, actor, items, targetActorsForResolution, activeCombat, quickRolls,
  resolvedRollDefinition, calculationContext, actionBody, actionOptions, weaponMastery, effectRequested,
  tacticalMindCheck, preparedAction, idempotencyKey,
}: DndActorRollInput): DndActorRollPlan | ReturnType<typeof reject> {
  const isDeathSaveRoll = resolvedRollDefinition.id === DND_5E_SRD_DEATH_SAVE_ROLL_ID;
  if (actionBody.controlledCreature !== undefined && !isRecord(actionBody.controlledCreature)) return reject(400, "controlledCreature must be an object");
  const controlledCreatureContext = actionBody.controlledCreature;
  if (controlledCreatureContext?.sceneId !== undefined && (typeof controlledCreatureContext.sceneId !== "string" || !controlledCreatureContext.sceneId.trim())) return reject(400, "controlledCreature.sceneId must be a non-empty string");
  if (controlledCreatureContext?.token !== undefined && !isRecord(controlledCreatureContext.token)) return reject(400, "controlledCreature.token must be an object");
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
  if (activeCombat && (actionKind !== "free" || guardedContinuation) && !canUpdateActorForUser(store, userId, actor)) return reject(403, "Missing permission: actor.update");
  // A Death Saving Throw resolves in exactly one commit: the roll and its
  // state transition are inseparable, so a prepare/review step would let a
  // player preview the die and abandon a bad result.
  if (isDeathSaveRoll && (actionBody.prepare === true || actionBody.consumeResources || actionBody.applyEffect)) {
    return reject(400, "A Death Saving Throw resolves in one step; roll it without prepare, resource, or effect options");
  }
  const consequential = Boolean(actionBody.consumeResources || effectRequested || baseControlledCreatureHandoff || (activeCombat && (actionKind !== "free" || guardedContinuation)));
  const commitRequested = actionBody.commit ?? (actionBody.preview !== true);
  // Unlike an ordinary quick roll, a committed Death Saving Throw always
  // mutates its source actor. Reject before dice are generated so a caller
  // without actor-update authority cannot probe and abandon outcomes.
  if (isDeathSaveRoll && commitRequested && !canUpdateActorForUser(store, userId, actor)) {
    return reject(403, "Missing permission: actor.update");
  }
  if (actionBody.prepare === true) {
    if (!consequential) return reject(400, "Only a D&D action that changes actor, item, effect, or resource state needs a prepared review");
    if (!opaqueHeaderText(idempotencyKey)) return reject(400, "Preparing a consequential D&D action requires an Idempotency-Key header");
  } else if (consequential && commitRequested && !preparedAction) {
    return reject(409, "Consequential D&D actions must be prepared and reviewed before commit");
  }
  if (preparedAction) {
    const mismatch = reviewedRollConflict(store.state, actor.campaignId, preparedAction, activeCombat);
    const spent = mismatch ?? heldDiceConflict(store, actor.campaignId, userId, preparedAction.preparedPreviewKey);
    if (spent) return reject(409, spent);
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
  if (targeting.error) return reject(targeting.status ?? 400, targeting.error);
  const resolutionInput = {
    actor, items, roll: resolvedRollDefinition, combat: activeCombat, options: resolutionOptions, now: resolutionNow,
    targets: targetActorsForResolution.map((target, index) => ({
      actor: target, items: actorItems(store, target), saveOutcome: actionBody.saveOutcomes?.[target.id],
      ...(index === 0 && targeting.target && { weaponTargeting: targeting.target }),
    })),
  };
  const strike = actionBody.strike ? planWeaponStrike(resolutionInput, quickRolls, calculationContext) : undefined;
  if (strike && "error" in strike) return reject(400, strike.error);
  const savage = actionBody.savageAttacker ? planSavageAttack(resolutionInput, strike) : undefined;
  if (savage && "error" in savage) return reject(savage.status, savage.error);
  const resolution = resolveDnd5eSrdAction(resolutionInput);
  describeWeaponTargeting(resolution, targeting);
  return { resolutionNow, baseControlledCreatureHandoff, targeting, strike, savage, resolutionInput, resolution };
}
