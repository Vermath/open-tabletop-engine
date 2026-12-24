/** Moving a fight on to the next creature: who may do it, the saves that fall due, and the bookkeeping. */
import {
  type Actor, type Combat, createEvent, createTimestamped, type ChatMessage, type DiceRoll, type EngineEvent, nextCombatTurnPosition,
} from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID } from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import { calculationOverrideContextForActor } from "./actor-runtime.js";
import { isTokenOwnedByUser } from "./board-seat.js";
import { actorItems, campaignMemberUserIds, canCampaign } from "./campaign-record-access.js";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import { isHiddenParticipant } from "./combat-initiative.js";
import { combatAuditSummary, combatPayloadForUser } from "./combat-payloads.js";
import { type DndCombatTurnProgression, previewDndCombatTurnProgression } from "./combat-rules.js";
import { observeZoneTurnEnd, observeZoneTurnStart } from "./combat-zone-observation.js";
import { checkMonsterRecharge } from "./dnd-monster-recharge.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { requireCampaignActiveOrganization, requireUser } from "./request-access.js";
import type { EngineEventDispatchOptions } from "./request-durability.js";
import { opaqueHeaderText } from "./route-input.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { createTokenVisibilityCache, isTokenVisibleToUser } from "./scene-sight.js";
import { appendServerAuditLog } from "./server-audit.js";
import { stableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";
import { systemQuickRolls } from "./system-catalog.js";
import { dispatchRuleTurn } from "./table-rule-actions.js";
import { expireRuleModifiers } from "./table-rule-modifiers.js";
import { suspended } from "./table-rules.js";

interface TurnRuntime {
  store: StateStore;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
}

type SaveOutcomes = Record<string, "success" | "failure">;

function outcomesRequired(progression: DndCombatTurnProgression, combatUpdatedAt: string) {
  return {
    error: "combat_progression_outcomes_required", message: "Resolve every due repeat save before advancing combat.",
    phases: progression.results.map((result) => result.phase), events: progression.results.flatMap((result) => result.events),
    unresolvedEventIds: progression.results.flatMap((result) => result.unresolvedEventIds), canApply: false, combatUpdatedAt,
  };
}

/** Applies a checked combat change. Returns why it can't happen yet, having changed nothing. */
export function commitCombatChange(
  { store, broadcast }: TurnRuntime, userId: string, combat: Combat, nextCombat: Combat,
  change: { changedAt: string; forward: boolean; combatantsChanged?: boolean; saveOutcomes?: SaveOutcomes },
): ReturnType<typeof outcomesRequired> | undefined {
  const { changedAt, forward, combatantsChanged = false } = change;
  const before = combatAuditSummary(combat);
  const wasActive = combat.active;
  const previousRound = combat.round;
  const previousCombatant = combat.combatants[combat.turnIndex];
  const previousActorId = previousCombatant?.actorId;
  let rulesProgression: DndCombatTurnProgression | undefined;
  let notifyRecharges: ReturnType<typeof checkMonsterRecharge>;
  let updatedActors: Actor[] = [];
  if (forward) {
    rulesProgression = previewDndCombatTurnProgression(store, combat, nextCombat, changedAt, change.saveOutcomes);
    if (!rulesProgression.canApply) {
      return outcomesRequired(rulesProgression, combat.updatedAt);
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
  if (forward || combatantsChanged || !combat.active) expireRuleModifiers(
    { store, broadcast }, combat, forward ? { round: previousRound, actorId: previousActorId } : undefined,
  );
  if (forward) {
    observeZoneTurnEnd(store, combat, previousRound, previousCombatant);
    observeZoneTurnStart(store, combat);
  }
  dispatchRuleTurn({ store, broadcast }, combat, wasActive ? { round: previousRound, actorId: previousActorId, advanced: forward } : undefined);
  appendServerAuditLog(store, userId, { campaignId: combat.campaignId, action: combat.active ? (combat.round !== previousRound ? "combat.roundAdvanced" : "combat.updated") : "combat.ended", targetType: "combat", targetId: combat.id, before, after: { ...combatAuditSummary(combat), ...(rulesProgression ? { rulesProgression: { phases: rulesProgression.results.map((result) => result.phase), actorIds: updatedActors.map((actor) => actor.id), eventIds: rulesProgression.results.flatMap((result) => result.events.map((event) => event.id)) } } : {}) } });
  store.save();
  for (const actor of updatedActors) broadcastActorUpdated(broadcast, actor);
  notifyRecharges?.(broadcast);
  broadcast(createEvent({ campaignId: combat.campaignId, type: combat.active ? (combat.round !== previousRound ? "combat.roundAdvanced" : "combat.turnChanged") : "combat.ended", targetId: combat.id, payload: combat }));
}

/** Someone may end the turn of a creature they play. A GM may end anybody's. */
export function canEndTurn(store: StateStore, userId: string, combat: Combat): boolean {
  if (canCampaign(store, userId, combat.campaignId, "combat.manage") && canCampaign(store, userId, combat.campaignId, "actor.update")) return true;
  if (!canCampaign(store, userId, combat.campaignId, "token.move")) return false;
  const current = combat.combatants[combat.turnIndex];
  const token = current && store.state.tokens.find((row) => row.id === current.tokenId);
  return Boolean(token && !token.hidden && isTokenOwnedByUser(store, userId, token));
}

/** Chat and roll history reach everybody. Hidden creatures, the GM layer and floors somebody can't see don't. */
export function actsInSecret(store: StateStore, combat: Combat, actorId: string): boolean {
  if (combat.combatants.some((row) => row.actorId === actorId && row.hidden)) return true;
  const { campaignId } = combat;
  const cache = createTokenVisibilityCache();
  return store.state.tokens.some((token) => {
    if (token.actorId !== actorId) return false;
    if (isHiddenParticipant(token)) return true;
    if (!combat.combatants.some((row) => row.tokenId === token.id) || !store.state.scenes.find((scene) => scene.id === token.sceneId)?.levels) return false;
    return [...campaignMemberUserIds(store, campaignId)].some((userId) =>
      !canCampaign(store, userId, campaignId, "combat.manage") && !isTokenVisibleToUser(store, userId, campaignId, token, undefined, cache));
  });
}

/** Rolls the saving throws that fall due as turns change, the same dice their sheets would roll. */
function rollDueSaves(store: StateStore, userId: string, combat: Combat, events: DndCombatTurnProgression["results"][number]["events"]) {
  const { campaignId } = combat;
  const outcomes: SaveOutcomes = {};
  const rolls: DiceRoll[] = [];
  const messages: ChatMessage[] = [];
  for (const event of events) {
    if (event.status !== "save_required" || !event.saveAbility) continue;
    const actor = store.state.actors.find((row) => row.id === event.actorId && row.campaignId === campaignId);
    if (!actor || actor.systemId !== DND_5E_SRD_SYSTEM_ID || event.saveDc === undefined) continue;
    const items = actorItems(store, actor);
    const save = systemQuickRolls(actor, items, calculationOverrideContextForActor(store, actor, items)).find((row) => row.id === `save-${event.saveAbility}`);
    if (!save) continue;
    const { rolled, fairness } = rollFormulaWithFairness(save.formula);
    const passed = save.metadata?.automaticFailure !== true && rolled.total >= event.saveDc;
    outcomes[event.id] = passed ? "success" : "failure";
    const visibility = actsInSecret(store, combat, actor.id) ? "gm_only" as const : "public" as const;
    const label = `${save.label} against ${event.label} (DC ${event.saveDc})`;
    const roll = createTimestamped("roll", { campaignId, userId, actorId: actor.id, formula: save.formula, label, visibility, terms: rolled.terms, total: rolled.total, fairness }) satisfies DiceRoll;
    rolls.push(roll);
    messages.push(createTimestamped("msg", {
      campaignId, userId, type: "roll" as const, visibility, recipientUserIds: [], rollId: roll.id,
      body: `${actor.name} ${label}: ${save.formula} = ${roll.total}. ${passed ? "Saved" : "Failed"}`,
    }) satisfies ChatMessage);
  }
  return { outcomes, rolls, messages };
}

/** Ends the current turn, rolling any save that has to be settled first. */
export function endCurrentTurn(runtime: TurnRuntime, userId: string, combat: Combat): ReturnType<typeof outcomesRequired> | undefined {
  const { store, broadcast } = runtime;
  const changedAt = nextRevisionTimestamp(combat.updatedAt);
  const next = { ...combat, ...nextCombatTurnPosition(combat, 1), updatedAt: changedAt };
  if (next.turnIndex === combat.turnIndex && next.round === combat.round) return;
  let saveOutcomes: SaveOutcomes = {};
  const rolls: DiceRoll[] = [];
  const messages: ChatMessage[] = [];
  // Each phase only comes into view once the one before it is settled.
  for (let phase = 0; phase < 4; phase++) {
    const progression = previewDndCombatTurnProgression(store, combat, next, changedAt, saveOutcomes);
    if (progression.canApply) break;
    const due = rollDueSaves(store, userId, combat, progression.results.at(-1)?.events ?? []);
    if (!Object.keys(due.outcomes).length) return outcomesRequired(progression, combat.updatedAt);
    saveOutcomes = { ...saveOutcomes, ...due.outcomes };
    rolls.push(...due.rolls);
    messages.push(...due.messages);
  }
  const blocked = commitCombatChange(runtime, userId, combat, next, { changedAt, forward: true, saveOutcomes });
  if (blocked) return blocked;
  if (!rolls.length) return;
  store.state.rolls.push(...rolls);
  store.state.chat.push(...messages);
  store.save();
  for (const roll of rolls) broadcast(createEvent({ campaignId: combat.campaignId, type: "dice.roll.created", actorUserId: userId, targetId: roll.id, payload: roll }));
  for (const message of messages) broadcast(createEvent({ campaignId: combat.campaignId, type: "chat.message.created", actorUserId: userId, targetId: message.id, payload: message }));
}

export function registerCombatTurnRoutes(app: FastifyInstance, runtime: TurnRuntime): void {
  const { store } = runtime;
  app.post<{ Params: { combatId: string }; Body: { expectedCombatantId?: unknown } }>("/api/v1/combats/:combatId/end-turn", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const combat = store.state.combats.find((row) => row.id === request.params.combatId);
    if (!combat || !canCampaign(store, userId, combat.campaignId, "campaign.read")) return notFound(reply, "Combat not found");
    const workspace = requireCampaignActiveOrganization(store, reply, request.headers, userId, combat.campaignId);
    if (workspace !== true) return workspace;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Ending a turn requires an Idempotency-Key header");
    if (!combat.active) return conflict(reply, "This fight is over.");
    const current = combat.combatants[combat.turnIndex];
    const expected = request.body?.expectedCombatantId;
    if (typeof expected !== "string" || !expected) return badRequest(reply, "Say whose turn is ending.");
    // Health and conditions change all the time. Only a different turn makes this press stale.
    if (current?.id !== expected) return conflict(reply, "The turn already moved on.");
    if (!canEndTurn(store, userId, combat)) return forbidden(reply, "It isn’t your turn.");
    if (suspended(store, combat.campaignId)) return conflict(reply, "Play is paused. Resume the table first.");
    const blocked = endCurrentTurn(runtime, userId, combat);
    if (blocked) return reply.code(422).send(blocked);
    return combatPayloadForUser(store, userId, combat);
  });
}
