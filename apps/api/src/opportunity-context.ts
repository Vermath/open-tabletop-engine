import type { OpportunityOption, OpportunityReview } from "@open-tabletop/api-contracts";
import type { Actor, CampaignMember, Item, Scene, StoredOpportunityAttack, Token } from "@open-tabletop/core";
import { dnd5eSrdActorConditions, dnd5eSrdRuleReaction, parseDnd5eSrdActorManagedData, parseDnd5eSrdItemManagedData } from "@open-tabletop/system-sdk";
import { canReadSceneRecord } from "./campaign-record-access.js";
import type { CreatureSight } from "./creature-sight.js";
import { dndCharacterIsApproved } from "./dnd-character-review.js";
import { firstOpportunity, meleeStrikes, type Strike } from "./opportunity-strikes.js";
import { isRecord } from "./route-input.js";
import { mayProposeRuleAction, rulesReviewSeat, type RulesTokenVisibility } from "./rules-review-seat.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";
import { prepareTokenMoveBatchCommand } from "./token-move-command.js";
import type { MovementContext } from "./token-movement-plan.js";

export interface OpportunityChecks {
  store: StateStore;
  sight: CreatureSight;
  visible: RulesTokenVisibility;
  canMoveToken: RulesTokenVisibility;
  movementContextForUser(store: StateStore, userId: string, scene: Scene): MovementContext;
}

export class OpportunityError extends Error {
  constructor(message: string, readonly status: 400 | 403 | 409 = 400) { super(message); }
}
export const changedOpportunity = () => new OpportunityError(
  "The route, turn, character or review changed. Dismiss this review and check the route again.", 409);

export type OpportunityContext = ReturnType<typeof opportunityContext>;
export function shortName(name: string) {
  return name.replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, " ").trim().slice(0, 160) || "Unnamed";
}

function living(actor: Actor) {
  return isRecord(actor.data.hp) && typeof actor.data.hp.current === "number" && actor.data.hp.current > 0 &&
    !["dead", "defeated", "unconscious"].includes(String(actor.data.lifeState)) &&
    !dnd5eSrdActorConditions(actor).some(row => ["dead", "unconscious", "incapacitated", "stunned", "paralyzed", "petrified"].includes(row.id));
}

interface Candidate {
  actor: Actor;
  option: OpportunityOption;
  strike: Strike;
}

/** Validate the actual proposed route against the mover's seat. Keep the
 * subsequent combatant scan entirely private, including the empty case. */
export function opportunityContext(
  checks: OpportunityChecks, author: CampaignMember, request: StoredOpportunityAttack["request"], firstStep: number, now: string,
) {
  const { store, visible, canMoveToken, movementContextForUser, sight } = checks;
  const { campaignId, userId } = author;
  const { state } = store;
  const scene = state.scenes.find(row => row.id === request.sceneId && row.campaignId === campaignId);
  if (!scene || !canReadSceneRecord(store, userId, scene)) throw new OpportunityError("This map is unavailable.", 403);
  const { move } = request;
  if (scene.gridType === "gridless" || !move.movementPlan || move.movementPlan.group || move.changes.length !== 1) {
    throw new OpportunityError("Plan one creature's movement on a grid.");
  }
  const prepared = prepareTokenMoveBatchCommand({
    scene, request: move, tokens: state.tokens,
    canReadToken: token => visible(store, userId, campaignId, token),
    canMoveToken: token => canMoveToken(store, userId, campaignId, token),
    movementContext: () => movementContextForUser(store, userId, scene),
  });
  if (!prepared.ok || !prepared.value.checkedPlan) throw changedOpportunity();
  const { token: mover } = prepared.value.changes[0]!;
  const { route } = prepared.value.checkedPlan;
  const active = state.combats.filter(row => row.campaignId === campaignId && row.active);
  const combat = active[0];
  const current = combat?.combatants[combat.turnIndex];
  if (active.length !== 1 || !combat || request.expectedCombatUpdatedAt !== combat.updatedAt || current?.tokenId !== mover.id ||
      current.actorId !== mover.actorId || current.defeated) throw changedOpportunity();
  const actors = new Map(state.actors.filter(a => a.campaignId === campaignId && a.systemId === "dnd-5e-srd").map(a => [a.id, a]));
  const target = mover.actorId && actors.get(mover.actorId);
  if (!target || !mayProposeRuleAction(store, author, target)) throw new OpportunityError("Choose a D&D combatant you can play.", 403);
  if (!living(target)) throw new OpportunityError("Review that creature's ability to move first.", 409);
  const inventory = new Map<string, Item[]>();
  for (const item of state.items) {
    if (item.campaignId !== campaignId || !item.actorId || !actors.has(item.actorId) || item.systemId !== "dnd-5e-srd") continue;
    const items = inventory.get(item.actorId) ?? [];
    items.push(item);
    inventory.set(item.actorId, items);
  }
  const campaign = state.campaigns.find(row => row.id === campaignId)!;
  function ready(actor: Actor, items: Item[]) {
    return dndCharacterIsApproved(campaign, actor, items) && parseDnd5eSrdActorManagedData(actor).ok &&
      items.every(item => parseDnd5eSrdItemManagedData(item).ok);
  }
  if (!ready(target, inventory.get(target.id) ?? [])) throw new OpportunityError("Review the moving character's validation and GM approval first.", 409);

  const tokens = new Map(state.tokens.filter(token => token.sceneId === scene.id && token.layer !== "map").map(t => [t.id, t]));
  const choices: Candidate[] = [];
  const review: OpportunityReview = { mover: shortName(mover.name), route, options: [] };
  const owners: Array<[string, string]> = [];
  const watched = combat.combatants.filter(row => row.actorId && !row.defeated && row.actorId !== target.id && tokens.has(row.tokenId));
  if (mover.disposition === "neutral") review.manualReason = "Review neutral creatures at the table.";
  if (watched.length > 48) review.manualReason = "Review large groups at the table.";
  if (!review.manualReason) for (const participant of watched) {
    const observer = tokens.get(participant.tokenId)!;
    const actor = actors.get(participant.actorId!);
    if (!actor || actor.id !== observer.actorId || observer.disposition === "neutral" || observer.disposition === mover.disposition ||
        !living(actor) || dnd5eSrdRuleReaction(actor, combat, now).blocked) continue;
    const items = inventory.get(actor.id) ?? [];
    if (!ready(actor, items)) continue;
    const owner = actor.ownerUserId && rulesReviewSeat(store, campaignId, actor.ownerUserId);
    if (actor.ownerUserId && !owner) continue;
    const player = !!owner && owner.role === "player";
    if (player) {
      if (!mayProposeRuleAction(store, owner, actor) || !canReadSceneRecord(store, owner.userId, scene) ||
          !visible(store, owner.userId, campaignId, mover) || !visible(store, owner.userId, campaignId, observer)) continue;
      owners.push([owner.id, owner.updatedAt]);
    }
    const steps = new Map<number, number | undefined>();
    for (const strike of meleeStrikes(store, actor, items)) {
      const { reach, weapon, attack, damage, damageType, extra } = strike;
      if (!steps.has(reach)) steps.set(reach, firstOpportunity(scene, mover, observer, route, firstStep, reach, sight));
      const step = steps.get(reach);
      if (!step) continue;
      choices.push({ actor, strike, option: {
        tokenId: observer.id, name: shortName(observer.name), player, step, reach,
        weapon: shortName(weapon), formula: attack.formula, damage, damageType, ...(extra && { extra }),
      } });
    }
  }
  if (choices.length > 96) {
    choices.length = 0;
    review.manualReason = "Review this many weapon options at the table.";
  }
  choices.sort((a, b) => a.option.step - b.option.step);
  review.options = choices.map(({ option }) => option);
  // A broken concentration effect can reach characters away from the board.
  const affected = new Set([target.id, ...choices.map(row => row.actor.id)]);
  const rules = target.data.rulesEngine;
  const linked = isRecord(rules) && isRecord(rules.concentration) ? rules.concentration.targetActorIds : undefined;
  if (Array.isArray(linked)) for (const id of linked) if (typeof id === "string") affected.add(id);
  const revision = hashStableJson({
    review, owners, combat: [combat.id, combat.updatedAt, combat.round, combat.turnIndex],
    sources: choices.map(({ strike, option }) => [strike.attack.id, tokens.get(option.tokenId)?.updatedAt]),
    sheets: [...affected].sort().map(id => [id, actors.get(id)?.updatedAt, actors.get(id)?.ownerUserId,
      (inventory.get(id) ?? []).map(item => [item.id, item.updatedAt]).sort()]),
  });
  return { mover, target, combat, actors, inventory, choices, review, revision };
}
