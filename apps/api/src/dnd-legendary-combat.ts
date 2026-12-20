import type { Actor, Combat, CombatLegendaryActionPrompt, Dnd5eSrdLegendaryActionSpendRequest, DndLegendaryTarget } from "@open-tabletop/core";
import {
  closingLegendaryActionPrompt, dnd5eSrdArmorClass, dnd5eSrdArmorClassSheetData, dnd5eSrdCriticalHitsBecomeNormalHits,
  dndLegendaryStrikes, resolveDndLegendaryStrike, spendDnd5eSrdLegendaryAction,
} from "@open-tabletop/system-sdk";
import type { FastifyReply } from "fastify";
import { actorItems, canCampaign } from "./campaign-record-access.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

function actorFor(store: StateStore, combat: Combat, actorId: string) {
  return store.state.actors.find((row) => row.id === actorId && row.campaignId === combat.campaignId && row.systemId === "dnd-5e-srd");
}

function canResolveStrike(store: StateStore, userId: string, campaignId: string) {
  return canCampaign(store, userId, campaignId, "actor.readPrivate") && canCampaign(store, userId, campaignId, "dice.roll");
}

/** Compute only for combat managers. An opportunity before a reset is a live
 * projection, never a new row on every GET and never part of player preview. */
export function legendaryView(store: StateStore, userId: string, combat: Combat, next?: Combat["combatants"][number]) {
  function enrich(prompt: CombatLegendaryActionPrompt, actor: Actor): CombatLegendaryActionPrompt {
    const { strikes: _oldRolls, ...current } = prompt;
    const strikes = !prompt.spentOption && canResolveStrike(store, userId, combat.campaignId)
      ? dndLegendaryStrikes(actor, prompt.options) : [];
    return { ...current, options: [...prompt.options], ...(strikes.length ? { strikes } : {}) };
  }
  const prompts = combat.active ? combat.legendaryActionPrompts?.flatMap((prompt) => {
    if (prompt.atTurnEnd || prompt.afterTurnIndex === combat.turnIndex && prompt.round === combat.round) return [];
    const seat = combat.combatants.find((row) => row.id === prompt.combatantId && row.actorId === prompt.actorId);
    if (!seat || seat.defeated || seat.actorId === combat.combatants[combat.turnIndex]?.actorId) return [];
    const actor = actorFor(store, combat, prompt.actorId);
    return actor ? [enrich(prompt, actor)] : [];
  }) : undefined;
  const monster = combat.active && next?.actorId && actorFor(store, combat, next.actorId);
  const due = monster && next && closingLegendaryActionPrompt(monster, combat, next);
  return { prompts, closing: due && monster ? enrich(due, monster) : undefined };
}

function validTarget(value: unknown): value is DndLegendaryTarget {
  return isRecord(value) && Object.keys(value).length === 4 && typeof value.name === "string" &&
    typeof value.targetActorId === "string" && typeof value.expectedTargetUpdatedAt === "string" &&
    (value.mode === "normal" || value.mode === "advantage" || value.mode === "disadvantage");
}

export type LegendaryInput = Partial<Dnd5eSrdLegendaryActionSpendRequest>;

/** Check the same opportunity the GM saw. Both the ledger and the attack
 * stay provisional until all revisions, permissions and choices pass. */
export function planLegendaryUse(
  store: StateStore, userId: string, combat: Combat, next: Combat["combatants"][number] | undefined, actor: Actor,
  input: LegendaryInput & { promptId: string; optionName: string; cost: number }, changedAt: string, reply: FastifyReply,
) {
  const { promptId, optionName, cost, inLair, strike } = input;
  if (inLair !== undefined && typeof inLair !== "boolean") return { response: badRequest(reply, "Choose whether the monster is in its lair.") };
  const { prompts, closing } = legendaryView(store, userId, combat, next);
  const prompt = closing?.id === promptId ? closing : prompts?.find((candidate) => candidate.id === promptId);
  if (!prompt || prompt.actorId !== actor.id || prompt.spentOption) {
    return { response: conflict(reply, "Legendary-action opportunity was used or is no longer available.") };
  }
  if (!prompt.options.includes(optionName)) return { response: badRequest(reply, "Choose an available legendary action.") };
  const spent = spendDnd5eSrdLegendaryAction(actor, {
    id: combat.id, round: prompt.round, turnIndex: prompt.afterTurnIndex, combatants: combat.combatants,
  }, { optionName, cost, usedAt: changedAt, inLair, atTurnEnd: prompt.atTurnEnd });
  if (!spent.ok) {
    const status = spent.code === "legendary_action_exhausted" || spent.code === "legendary_action_already_spent" ? 409 : 400;
    return { response: reply.code(status).send({ error: spent.code, message: spent.reason }) };
  }
  if (strike === undefined) return { prompt, spent };
  if (!canResolveStrike(store, userId, combat.campaignId)) {
    return { response: forbidden(reply, "Rolling the attack requires permission to see private sheets and roll dice.") };
  }
  if (!validTarget(strike)) return { response: badRequest(reply, "Choose a strike, target and roll mode.") };
  const attack = prompt.strikes?.find((row) => row.name === strike.name && row.optionName === optionName);
  if (!attack || cost !== 1) return { response: badRequest(reply, "Choose a listed one-use attack for this option.") };
  const target = actorFor(store, combat, strike.targetActorId);
  if (!target || target.id === actor.id || !combat.combatants.some((row) => row.actorId === target.id && !row.defeated)) {
    return { response: notFound(reply, "Choose another active D&D combatant as the attack target.") };
  }
  const revision = requireExpectedRevision(reply, {
    resourceType: "actor", resourceId: target.id, label: "Target", expectedUpdatedAt: strike.expectedTargetUpdatedAt,
    currentUpdatedAt: target.updatedAt, current: { id: target.id, updatedAt: target.updatedAt },
  });
  if (revision !== true) return { response: revision };
  const items = actorItems(store, target);
  const { armorClass } = dnd5eSrdArmorClassSheetData(target, dnd5eSrdArmorClass(target, items));
  return {
    prompt, spent,
    strike: resolveDndLegendaryStrike(attack, strike, armorClass, dnd5eSrdCriticalHitsBecomeNormalHits(target, items),
      (formula) => rollFormulaWithFairness(formula).rolled.total),
  };
}
