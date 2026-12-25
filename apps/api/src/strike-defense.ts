import type { StrikeDefense, StrikeDefenseInput } from "@open-tabletop/api-contracts";
import type { Actor, Combat, CombatAction } from "@open-tabletop/core";
import {
  abilityModifier, dnd5eSrdActorConditions, dnd5eSrdClassLevel, dnd5eSrdRuleReaction,
  resolveDnd5eSrdAction, type RulesActionResolutionResult,
} from "@open-tabletop/system-sdk";
import { dnd5eSrdResolutionWithConcentrationCleanups } from "./actor-action-resolution.js";
import { calculationOverrideContextForActor, systemActionOptions } from "./actor-runtime.js";
import { shieldFor } from "./area-spell-actions.js";
import { actorItems, canCampaign } from "./campaign-record-access.js";
import { dndCharacterIsApproved } from "./dnd-character-review.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import {
  createPendingCombatAction, dnd5eSrdCriticalOutcomesForCombatAction, strikeEquipmentRevision, type SystemRollEffectResult,
} from "./pending-combat-action.js";
import { reviewedRollConflict, verifyPreparedActorRoll } from "./prepared-actor-roll.js";
import { rollReviewedAction } from "./reviewed-action.js";
import { isRecord } from "./route-input.js";
import { mayProposeRuleAction, rulesReviewSeat } from "./rules-review-seat.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";
import { systemActionFormula, systemQuickRolls } from "./system-catalog.js";
import { planWeaponStrike } from "./weapon-strike.js";
import { planSavageAttack } from "./savage-attacker.js";
import { canThreaten, describeWeaponTargeting, pendingWeaponTargetConflict, resolveWeaponTargeting, type SightForRequest } from "./weapon-targeting.js";

type Resolution = RulesActionResolutionResult;
const changed = { error: "The strike, combatants or equipment changed. Review the attack again." };
const unavailable = { error: "That defense is no longer available." };

function participant(store: StateStore, campaignId: string, userId?: string) {
  const seat = userId && rulesReviewSeat(store, campaignId, userId);
  return seat ? [seat.id, seat.userId, seat.updatedAt, seat.role] : null;
}

function binding(store: StateStore, source: Actor, target: Actor, requestedBy: string) {
  return hashStableJson([
    source.id, source.updatedAt, source.ownerUserId, participant(store, source.campaignId, requestedBy),
    target.id, target.updatedAt, target.ownerUserId, participant(store, target.campaignId, target.ownerUserId),
  ]);
}

export function defenseParticipantsCurrent(store: StateStore, action: CombatAction) {
  if (!action.defense) return true;
  const source = store.state.actors.find(row => row.campaignId === action.campaignId && row.id === action.actorId);
  const target = store.state.actors.find(row => row.campaignId === action.campaignId && row.id === action.defense!.actorId);
  const campaign = store.state.campaigns.find(row => row.id === action.campaignId);
  return Boolean(source && target && campaign && action.targetActorIds.length === 1 && action.targetActorIds[0] === target.id &&
    dndCharacterIsApproved(campaign, target, actorItems(store, target)) &&
    (action.resolution as Resolution | undefined)?.action?.metadata?.defenseBinding === binding(store, source, target, action.requestedByUserId));
}

export function canAnswerDefense(store: StateStore, userId: string, action: CombatAction) {
  if (!action.defense || action.status !== "pending_gm") return false;
  const seat = rulesReviewSeat(store, action.campaignId, userId);
  const actor = store.state.actors.find(row => row.campaignId === action.campaignId && row.id === action.defense!.actorId);
  return Boolean(seat && actor && mayProposeRuleAction(store, seat, actor) &&
    (actor.ownerUserId === userId || canCampaign(store, userId, action.campaignId, "combat.manage")));
}

/** Offer only defenses that can be paid now. The reaction and its resource
 * live in the pending update until the same GM transaction applies the hit. */
export function offerStrikeDefense(
  store: StateStore, combat: Combat, source: Actor, target: Actor, requestedBy: string,
  resolution: Resolution, targetCanSeeSource?: boolean,
): StrikeDefense | undefined {
  const hitRoll = dnd5eSrdCriticalOutcomesForCombatAction(resolution.action.metadata.criticalOutcomes)
    .find(row => row.targetActorId === target.id);
  if (!hitRoll || (hitRoll.outcome !== "hit" && hitRoll.outcome !== "critical-hit") || !canThreaten(target) ||
      !combat.combatants.some(row => row.actorId === target.id && !row.defeated) ||
      dnd5eSrdRuleReaction(target, combat, combat.updatedAt).blocked) return;
  const campaign = store.state.campaigns.find(row => row.id === target.campaignId);
  const items = actorItems(store, target);
  if (!campaign || !dndCharacterIsApproved(campaign, target, items)) return;
  const hit = resolution.effects.find(effect => effect.targetActorId === target.id && effect.type === "damage");
  const shieldSlots = shieldFor(store, target, items, combat)?.slots ?? [];
  const uncannyDodge = dnd5eSrdClassLevel(target, "Rogue") >= 5 &&
    (targetCanSeeSource ?? !dnd5eSrdActorConditions(target).some(row => row.id === "blinded"));
  const monk = dnd5eSrdClassLevel(target, "Monk");
  const canDeflect = monk >= 13 || (monk >= 3 && ["piercing", "slashing", "bludgeoning"].includes(hit?.damageType ?? ""));
  if (!shieldSlots.length && !uncannyDodge && !canDeflect) return;
  const dexterity = isRecord(target.data.attributes) ? target.data.attributes.dexterity : undefined;
  const bonus = monk + abilityModifier(typeof dexterity === "number" ? dexterity : 10);
  // A close hit on a paralyzed target also counts as critical, but higher AC
  // can still turn that one into a miss. Keep the private dice off the card.
  const unavoidable = hitRoll.naturalD20 !== undefined && hitRoll.naturalD20 >= hitRoll.criticalMinimum;
  resolution.action.metadata.defenseBinding = binding(store, source, target, requestedBy);
  return {
    actorId: target.id, actorName: target.name, shieldSlots, uncannyDodge,
    ...(canDeflect && { deflectFormula: "1d10" + (bonus < 0 ? "" : "+") + bonus }),
    summary: (hitRoll.finalCritical ? "Critical hit" : "Hit") + " · " + (hit?.amount ?? 0) + " damage before your reaction" +
      (unavoidable && shieldSlots.length ? ". Shield cannot stop this hit, but can protect against later attacks." : ""),
  };
}

function readStrikeReview(store: StateStore, source: Actor, action: CombatAction) {
  const path = "/api/v1/campaigns/" + action.campaignId + "/systems/dnd-5e-srd/actors/" + source.id + "/roll";
  const key = action.preparedPreviewKey;
  if (!key) return;
  const record = store.state.idempotencyRecords.find(row =>
    row.method === "POST" && row.path === path && row.key === key && row.userId === action.requestedByUserId);
  if (!record?.actorReview) return;
  let proof: unknown;
  try { proof = JSON.parse(record.actorReview); } catch { return; }
  if (!isRecord(proof)) return;
  const result = verifyPreparedActorRoll(proof, {
    kind: "roll", actorId: source.id, preparedPreviewKey: key, expectedUpdatedAt: source.updatedAt,
  });
  if ("error" in result || !result.value.request.strike || result.value.request.rollId !== action.rollId) return;
  const { actorUpdatedAt, itemUpdatedAt } = result.value;
  if (reviewedRollConflict(store.state, source.campaignId, { actorUpdatedAt, itemUpdatedAt })) return;
  return result.value;
}

export function stageStrikeDefense(
  store: StateStore, combat: Combat, action: CombatAction, body: StrikeDefenseInput, now: string, sightForRequest: SightForRequest,
): { action: CombatAction } | { error: string } {
  const defense = action.defense;
  const original = action.resolution as Resolution;
  const source = store.state.actors.find(row => row.campaignId === combat.campaignId && row.id === action.actorId);
  const target = store.state.actors.find(row => row.campaignId === combat.campaignId && row.id === defense?.actorId);
  if (!source || !target || !defense || !action.preparedPreviewKey || !defenseParticipantsCurrent(store, action)) return changed;
  const equipment = strikeEquipmentRevision(store.state.items, combat.campaignId, action.actorId, action.targetActorIds);
  if (original.action.metadata.strikeEquipment !== equipment || pendingWeaponTargetConflict(store, action, sightForRequest)) return changed;
  if (body.choice === "pass") {
    return { action: { ...action, defense: { ...defense, choice: "pass", summary: "The original hit stands. No reaction spent." } } };
  }
  const review = readStrikeReview(store, source, action);
  if (!review) return changed;
  const request = review.request;
  const items = actorItems(store, source);
  const targetItems = actorItems(store, target);
  const context = calculationOverrideContextForActor(store, source, items);
  const rolls = systemQuickRolls(source, items, context);
  const definition = rolls.find(row => row.id === action.rollId);
  if (!definition) return changed;
  const options = systemActionOptions(request.spellSlotLevel, request.resourceAmount, request.useFreeResource, request);
  const roll = { ...definition, formula: systemActionFormula(source, items, definition.id, options, context) ?? definition.formula };
  const targeting = resolveWeaponTargeting({
    store, userId: action.requestedByUserId, actor: source, items, roll, targets: [target], input: request.weaponTargeting, sightForRequest,
  });
  if (targeting.error) return changed;
  const offer = offerStrikeDefense(store, combat, source, target, action.requestedByUserId, structuredClone(original), targeting.target?.targetCanSeeSource);
  // A wording change must not invalidate a saved decision. Every option and
  // its cost still has to match the offer approved by the server.
  if (!offer || hashStableJson({ ...offer, summary: defense.summary }) !== hashStableJson(defense)) return changed;

  const reaction = dnd5eSrdRuleReaction(target, combat, now);
  if (reaction.blocked) return unavailable;
  let staged = { ...target, data: reaction.data };
  let reduction: number | "half" | undefined;
  let evidence: Record<string, unknown> = {};
  let shieldRollId: string | undefined;
  if (body.choice === "shield") {
    const shield = shieldFor(store, target, targetItems, combat);
    if (!shield || !body.slot || !shield.slots.includes(body.slot)) return unavailable;
    const paid = shield.use(body.slot, now);
    staged = paid.actor;
    shieldRollId = shield.rollId;
    evidence = { cost: paid.cost };
  } else if (body.choice === "dodge" && offer.uncannyDodge) {
    reduction = "half";
  } else if (body.choice === "deflect" && offer.deflectFormula) {
    const result = rollFormulaWithFairness(offer.deflectFormula);
    reduction = Math.max(0, result.rolled.total);
    evidence = { formula: offer.deflectFormula, terms: result.rolled.terms, total: result.rolled.total, fairness: result.fairness };
  } else return unavailable;

  // Re-run the attack against the staged AC using the original d20 and timing.
  // This preserves natural 1s, crits, masteries, misses with Graze and ammo.
  const criticalHitsBecomeNormalHits = dnd5eSrdCriticalOutcomesForCombatAction(original.action.metadata.criticalOutcomes).some(row => row.criticalNegated);
  const input = {
    actor: source, items, combat, roll, now: review.preparedAt,
    targets: [{ actor: staged, items: targetItems, weaponTargeting: targeting.target, strikeReduction: reduction, criticalHitsBecomeNormalHits }],
    options: {
      ...options, consumeResources: action.consumeResources, commit: true, applyEffect: Boolean(request.applyEffect),
      reactionUse: request.reactionUse, sneakAttackEligible: request.sneakAttackEligible, lightExtraAttack: request.lightExtraAttack,
      weaponMastery: request.weaponMastery, rechargeCheck: request.rechargeCheck,
    },
  };
  const strike = planWeaponStrike(input, rolls, context);
  if ("error" in strike) return changed;
  const plan = resolveDnd5eSrdAction(input);
  if (plan.blocked) return changed;
  const savage = request.savageAttacker ? planSavageAttack(input, strike, action.id) : undefined;
  if (savage && "error" in savage) return changed;
  const rerun = rollReviewedAction(input, plan, review, strike, { reacting: true, savage });
  if ("error" in rerun || rerun.resolution.blocked || rerun.resolution.pendingChoice || rerun.resolution.pendingSaves.length) return changed;
  const result = rerun.resolution;
  describeWeaponTargeting(result, targeting);
  result.action.metadata.strikeEquipment = equipment;
  result.action.metadata.defenseBinding = original.action.metadata.defenseBinding;
  if (shieldRollId) result.action.metadata.defenseRollId = shieldRollId;
  const reason = "strike-defense-" + body.choice;
  const update = result.actorUpdates.find(row => row.actorId === target.id);
  if (update) {
    update.before = target.data;
    update.reason = reason + ". " + update.reason;
  } else result.actorUpdates.push({ actorId: target.id, before: target.data, after: staged.data, reason });
  const damage = (row: Resolution) => row.effects.reduce((sum, effect) =>
    effect.type === "damage" && effect.targetActorId === target.id ? sum + (effect.amount ?? 0) : sum, 0);
  const before = damage(original), after = damage(result);
  const missed = dnd5eSrdCriticalOutcomesForCombatAction(result.action.metadata.criticalOutcomes).some(row => row.outcome === "miss");
  const summary = (missed ? "Shield turned the hit into a miss. " : "") + before + " → " + after + " damage.";
  result.auditEvents.push({ code: "strike.defense", actorId: target.id, rollId: action.rollId, message: summary,
    data: { choice: body.choice, before, after, ...evidence } });
  const resolution = dnd5eSrdResolutionWithConcentrationCleanups(store, combat.campaignId, result);
  const revised = createPendingCombatAction({
    combat, actor: source, currentActors: store.state.actors, currentItems: store.state.items, userId: action.requestedByUserId,
    rollId: action.rollId, actionLabel: action.actionLabel, targetActorIds: action.targetActorIds,
    applyEffect: action.applyEffect, consumeResources: action.consumeResources, resolution, rolledResults: rerun.rolledResults,
    actorUpdates: resolution.actorUpdates, itemUpdates: resolution.itemUpdates, effects: resolution.effects as unknown as SystemRollEffectResult[],
    visibility: request.visibility ?? "public", preparedPreviewKey: action.preparedPreviewKey,
  });
  revised.id = action.id;
  revised.createdAt = action.createdAt;
  revised.defense = {
    ...defense, choice: body.choice, ...(body.slot && { slot: body.slot }), summary,
    ...(typeof reduction === "number" && { reduction }),
  };
  return { action: revised };
}
