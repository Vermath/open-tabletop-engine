import type { GameRuleEvent, RuleBinding } from "@open-tabletop/api-contracts/table-rules";
import { createId, nowIso, type Actor, type Combat, type StoredTableRules, type StoredTableRulePrompt } from "@open-tabletop/core";
import { dnd5eSrdActionItem, gameRuleMatches, type RulesActionResolutionResult } from "@open-tabletop/system-sdk";
import { actorItems } from "./campaign-record-access.js";
import { hasFeatureTriggers, runFeatureTriggers } from "./feature-triggers.js";
import { isRecord } from "./route-input.js";
import { findRuleActor } from "./table-rule-characters.js";
import { deliverRuleTriggers, suspended, type RuleRuntime } from "./table-rules.js";

export interface RuleAction extends RuleBinding {
  campaignId: string;
  event: GameRuleEvent;
  sourceActorId: string;
  eventId: string;
  label: string;
}

function promptsForAction(runtime: RuleRuntime, board: StoredTableRules, action: RuleAction): StoredTableRulePrompt[] {
  const { store } = runtime;
  const { campaignId, sourceActorId, event, rollId, eventId } = action;
  if (campaignId !== board.campaignId || !eventId) return [];
  const source = findRuleActor(store, campaignId, sourceActorId);
  if (!source) return [];
  const targetActorIds = [...new Set(action.targetActorIds)];
  if (targetActorIds.some((id) => !findRuleActor(store, campaignId, id))) return [];
  const itemId = action.itemId ?? (rollId ? dnd5eSrdActionItem(source, actorItems(store, source), rollId)?.id : undefined);
  const binding: RuleBinding = { sourceActorId, targetActorIds, ...(rollId && { rollId }), ...(itemId && { itemId }) };
  return board.rules.flatMap((rule) => {
    if (!rule.authorization || rule.trigger.kind !== "game" || !gameRuleMatches(rule.trigger, event, binding)) return [];
    return [{
      id: createId("rule_prompt"), ruleId: rule.id, occurredAt: nowIso(), sourceId: eventId, binding,
      reason: (source.name + " · " + action.label).slice(0, 1000),
    }];
  });
}

/** Deliver all signals from one durable command together. Never call for a preview, replay or another rule. */
export function dispatchRuleAction(runtime: RuleRuntime, ...actions: RuleAction[]) {
  const campaignId = actions[0]?.campaignId;
  if (!campaignId) return;
  if (suspended(runtime.store, campaignId)) return;
  const board = runtime.store.state.tableRules.find((row) => row.campaignId === campaignId);
  if (board && !board.paused) deliverRuleTriggers(runtime, board, actions.flatMap((action) => promptsForAction(runtime, board, action)));
  runFeatureTriggers(runtime, campaignId, actions);
}

/** Reaction spells share the parent mutation ID so a rule caused by the
 * defense can be reversed before undoing the triggering attack or spell. */
export function reactionSpellEvents(
  campaignId: string, eventId: string, sourceActorId: string, targetActorId: string,
  label: "Counterspell" | "Shield", rollId?: string,
): RuleAction[] {
  if (!rollId) return [];
  return (["spellCast", "actionUsed"] as const).map((event) => ({
    campaignId, sourceActorId, targetActorIds: [targetActorId], eventId, event, rollId, label,
  }));
}

/** Emit once per blast, with a separate, narrower set of creatures actually
 * damaged. Later pulses of a persistent zone are damage, not another cast. */
export function dispatchAreaImpact(runtime: RuleRuntime, input: Omit<RuleAction, "event" | "targetActorIds"> & {
  impacts: readonly { actorId: string; damage: number }[];
  strikes?: readonly { actorId: string; outcome: "hit" | "miss" | "critical-hit" | "shielded" | "immune" | "skipped" }[];
  cast?: boolean;
  /** A class ability shaped like a spell. */
  ability?: boolean;
}, preceding: RuleAction[] = []) {
  const events = [...preceding];
  const { impacts, strikes, cast, ability, ...action } = input;
  // A creature can be hit by several rays, missed by another, and immune to
  // the resulting damage. Bind it once for each applicable trigger.
  const attempts = (strikes ?? []).filter((row) => row.outcome !== "skipped");
  const targetActorIds = [...new Set([...attempts, ...impacts].map((row) => row.actorId))];
  const send = (event: GameRuleEvent, rows: readonly { actorId: string }[]) => {
    if (rows.length) events.push({
      ...action, targetActorIds: [...new Set(rows.map((row) => row.actorId))], event,
    });
  };
  if (cast) {
    if (!ability) events.push({ ...action, targetActorIds, event: "spellCast" });
    send("hit", attempts.filter((row) => row.outcome === "hit" || row.outcome === "critical-hit"));
    send("criticalHit", attempts.filter((row) => row.outcome === "critical-hit"));
    send("attackMiss", attempts.filter((row) => row.outcome === "miss" || row.outcome === "shielded"));
  }
  send("damaged", impacts.filter((row) => row.damage > 0));
  if (cast) events.push({ ...action, targetActorIds, event: "actionUsed" });
  dispatchRuleAction(runtime, ...events);
}

interface ResolvedAction {
  source: Actor;
  eventId: string;
  targetActorIds: string[];
  resolution: Pick<RulesActionResolutionResult, "action" | "rollId" | "effects">;
}

/** Consume server-produced metadata only. Damage follow-ups inherit critical evidence
 * from their predecessor but are not a second hit or a second casting. */
export function dispatchResolvedAction(runtime: RuleRuntime, { source, eventId, targetActorIds, resolution }: ResolvedAction, preceding: RuleAction[] = []) {
  const { store } = runtime;
  const campaignId = source.campaignId;
  if (!store.state.tableRules.some((row) => row.campaignId === campaignId && !row.paused &&
    row.rules.some((rule) => rule.authorization && rule.trigger.kind === "game")) &&
    ![source.id, ...targetActorIds].some((id) => hasFeatureTriggers(findRuleActor(store, campaignId, id)))) return;
  const { rollId, action: { metadata, label }, effects } = resolution;
  const item = dnd5eSrdActionItem(source, actorItems(store, source), rollId);
  const events = [...preceding];
  const emit = (event: GameRuleEvent, ids: string[], description = label) => events.push({
    campaignId, sourceActorId: source.id, targetActorIds: ids, eventId, event, rollId, label: description, itemId: item?.id,
  });
  if (metadata.effectKind === "attack" && Array.isArray(metadata.criticalOutcomes)) {
    const outcomes = metadata.criticalOutcomes.filter(isRecord).filter((row) =>
      typeof row.targetActorId === "string" && targetActorIds.includes(row.targetActorId));
    const hits = outcomes.filter((row) => row.outcome === "hit" || row.outcome === "critical-hit").map((row) => String(row.targetActorId));
    const misses = outcomes.filter((row) => row.outcome === "miss").map((row) => String(row.targetActorId));
    const criticals = outcomes.filter((row) => row.finalCritical === true).map((row) => String(row.targetActorId));
    if (hits.length && metadata.attackType === "weapon") emit("weaponHit", hits, label + " hit");
    if (hits.length) emit("hit", hits, label + " hit");
    if (criticals.length) emit("criticalHit", criticals, label + " critical hit");
    if (misses.length) emit("attackMiss", misses, label + " missed");
  }
  // A class ability runs like a spell, but using it isn't casting one.
  if (item?.type === "spell" && !item.data.homebrewAbility && !["follow-up", "on-hit"].includes(String(metadata.activation))) emit("spellCast", targetActorIds);
  // Temporary HP can absorb real damage. Healing amounts, however, include
  // overhealing and temporary HP grants, so only count actual HP gained.
  const damaged = effects.filter(row => row.type === "damage" && (row.amount ?? 0) > 0);
  const healed = effects.filter(row => row.type === "healing" && row.pool === "hp" &&
    typeof row.before === "number" && typeof row.after === "number" && row.after > row.before);
  if (damaged.length) emit("damaged", damaged.map(row => row.targetActorId));
  if (healed.length) emit("healed", healed.map(row => row.targetActorId));
  emit("actionUsed", targetActorIds);
  dispatchRuleAction(runtime, ...events);
}

/** The combat route has already validated a genuine turn advance. Reordering the tracker is not a new turn. */
export function dispatchRuleTurn(runtime: RuleRuntime, combat: Combat, before?: { round: number; actorId?: string; advanced: boolean }) {
  if (!combat.active) return;
  const { campaignId } = combat;
  if (suspended(runtime.store, campaignId)) return;
  const turns: RuleAction[] = [];
  const turn = (event: "turnStart" | "turnEnd", actorId?: string) => {
    if (actorId) turns.push({ event, campaignId, sourceActorId: actorId, targetActorIds: [actorId],
      eventId: combat.id, label: event === "turnStart" ? "Turn began" : "Turn ended" });
  };
  if (before?.advanced) turn("turnEnd", before.actorId);
  if (!before || before.advanced) turn("turnStart", combat.combatants[combat.turnIndex]?.actorId);
  deliverTurnRules(runtime, combat, before, turns);
  runFeatureTriggers(runtime, campaignId, turns);
}

function deliverTurnRules(runtime: RuleRuntime, combat: Combat, before: Parameters<typeof dispatchRuleTurn>[2], turns: RuleAction[]) {
  const { campaignId } = combat;
  const board = runtime.store.state.tableRules.find((row) => row.campaignId === campaignId);
  if (!board || board.paused) return;
  const prompts: StoredTableRulePrompt[] = [];
  const send = (event: "turnStart" | "turnEnd") => prompts.push(...turns.filter((row) => row.event === event).flatMap((row) => promptsForAction(runtime, board, row)));
  send("turnEnd");
  if (before?.round !== combat.round) {
    for (const rule of board.rules) {
      if (!rule.authorization || rule.trigger.kind !== "round" || rule.trigger.round !== combat.round) continue;
      prompts.push({
        id: createId("rule_prompt"), ruleId: rule.id, occurredAt: nowIso(), sourceId: combat.id, reason: "Round " + combat.round + " began",
      });
    }
  }
  send("turnStart");
  deliverRuleTriggers(runtime, board, prompts);
}
