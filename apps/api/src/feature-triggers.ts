import type { RuleBinding, StoredRuleReversal, StoredTableRuleEvent } from "@open-tabletop/api-contracts/table-rules";
import { createTimestamped, type Actor, type DndRulesMutation, type StoredTableRule, type StoredTableRules } from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, homebrewTriggers, type DndActorTrigger } from "@open-tabletop/system-sdk";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import type { RuleAction } from "./table-rule-actions.js";
import { findRuleActor, gamePlan, ruleCombat } from "./table-rule-characters.js";
import { prepareRuleBatch } from "./table-rule-effects.js";
import { applyRuleChanges, planRuleReversal, reverseReceipt } from "./table-rule-history.js";
import { recordRuleEvent, saveRules, type RuleRuntime } from "./table-rules.js";
import type { StateStore } from "./store.js";

// "When you hit…" and "at the start of your turn…" written into a class, trait
// or feat. They are part of the character, so pausing the table's own rules
// doesn't turn them off. Each result goes into the same history with an undo.

const prefix = "feature:";

export function hasFeatureTriggers(actor: Actor | undefined): boolean {
  return actor?.systemId === DND_5E_SRD_SYSTEM_ID && actor.type === "character" && homebrewTriggers(actor).length > 0;
}

interface Firing { trigger: DndActorTrigger; binding: RuleBinding; action: RuleAction; owner: Actor }

function firings(store: StateStore, campaignId: string, action: RuleAction): Firing[] {
  if (!action.eventId || action.campaignId !== campaignId) return [];
  const { sourceActorId, targetActorIds, rollId, itemId } = action;
  const used = { ...(rollId && { rollId }), ...(itemId && { itemId }) };
  const from = (id: string, received: boolean, targets: string[]) => {
    const owner = findRuleActor(store, campaignId, id);
    if (!owner || !hasFeatureTriggers(owner)) return [];
    return homebrewTriggers(owner).filter((row) => row.event === action.event && !!row.received === received)
      .map((trigger) => ({ trigger, action, owner, binding: { sourceActorId: id, targetActorIds: targets, ...used } }));
  };
  const targets = [...new Set(targetActorIds)];
  return [...from(sourceActorId, false, targets), ...targets.flatMap((id) => from(id, true, [sourceActorId]))];
}

/** Called once per finished command, never for a preview. Effects don't set off
 * further triggers, so two features can't feed each other. */
export function runFeatureTriggers(runtime: RuleRuntime, campaignId: string, actions: readonly RuleAction[]) {
  const { store } = runtime;
  const due = actions.flatMap((action) => firings(store, campaignId, action));
  if (!due.length) return;
  const board: StoredTableRules = store.state.tableRules.find((row) => row.campaignId === campaignId) ?? createTimestamped("rules", {
    campaignId, paused: false, rules: [], pending: [], history: [], receipts: [],
  });
  let changed = false;
  for (const { trigger, binding, action, owner } of due) {
    const { id, name, event, program } = trigger;
    const rule: StoredTableRule = {
      id: id.slice(0, 160), name: name.slice(0, 120), mode: "automatic", repeat: true, trigger: { kind: "game", event }, effects: { game: program },
      authorization: { userId: "", memberId: "", previewKey: "", uses: board.featureUses?.[id] },
    };
    const reason = (owner.name + " · " + name + " · " + action.label).slice(0, 1000);
    try {
      if (gamePlan(store, campaignId, rule, binding)?.plan.status !== "ready") continue;
      const batch = prepareRuleBatch(store, campaignId, rule, binding)!;
      const reversal: StoredRuleReversal | undefined = planRuleReversal(store, campaignId, binding, batch, action.eventId);
      if (reversal) applyRuleChanges(runtime, campaignId, reversal, "after");
      const spent = batch.uses.at(-1);
      if (spent) board.featureUses = { ...currentUses(store, campaignId, board), [id]: [...batch.uses.slice(0, -1), { ...spent, eventId: action.eventId }] };
      recordRuleEvent(board, rule, reason, "ran", "Class or species feature", {
        ...(batch.changes.length && { changes: batch.changes }), ...(batch.rolls.length && { rolls: batch.rolls }), ...(reversal && { reversal }),
      });
    } catch (error) {
      recordRuleEvent(board, rule, reason, "blocked", (error instanceof Error ? error.message : "Review this feature by hand.").slice(0, 1000));
    }
    changed = true;
  }
  if (changed) saveRules(runtime, board);
}

/** Limits only matter within the fight that is running. */
function currentUses(store: StateStore, campaignId: string, board: StoredTableRules) {
  const combatId = ruleCombat(store, campaignId)?.id;
  return Object.fromEntries(Object.entries(board.featureUses ?? {}).filter(([, uses]) => uses.some((use) => use.window.combatId === combatId)));
}

/** Undoing an attack also undoes what the character's own features added to it.
 * Whoever may undo the attack may do both. If that turns out to be impossible,
 * everything stays exactly as it was. */
export function withFeatureEffectsUndone<T>(runtime: RuleRuntime, mutation: DndRulesMutation, undo: () => T): T {
  const { store, broadcast } = runtime;
  const { campaignId } = mutation;
  const board = store.state.tableRules.find((row) => row.campaignId === campaignId);
  const linked = (board?.history ?? []).filter((row): row is StoredTableRuleEvent & { reversal: StoredRuleReversal } =>
    row.ruleId.startsWith(prefix) && row.reversal?.mutationId === mutation.id && row.reversal.next === "undo");
  const spent = Object.values(board?.featureUses ?? {}).some((uses) => uses.some((use) => use.eventId === mutation.id));
  if (!board || !linked.length && !spent) return undo();
  const actors = [...new Set(linked.flatMap((row) => row.reversal.actors.map((delta) => delta.actorId)))]
    .flatMap((id) => findRuleActor(store, campaignId, id) ?? []);
  const combat = ruleCombat(store, campaignId);
  const before = structuredClone({
    actors: actors.map(({ data, updatedAt }) => ({ data, updatedAt })), combat: combat && { combatants: combat.combatants, updatedAt: combat.updatedAt },
    tableEffects: mutation.tableEffects, history: board.history, featureUses: board.featureUses, updatedAt: board.updatedAt,
  });
  const restore = () => {
    actors.forEach((actor, index) => Object.assign(actor, before.actors[index]));
    if (combat && before.combat) Object.assign(combat, before.combat);
    board.history = before.history;
    board.featureUses = before.featureUses;
    if (before.tableEffects) mutation.tableEffects = before.tableEffects;
    else delete mutation.tableEffects;
    board.updatedAt = before.updatedAt;
  };
  let settled = false;
  try {
    // The replacement action may use the same once-per-turn feature again.
    if (spent) board.featureUses = Object.fromEntries(Object.entries(board.featureUses!).map(([id, uses]) => [id, uses.filter((use) => use.eventId !== mutation.id)]));
    // Newest first, the way they were stacked.
    for (const { reversal } of linked) if (!reverseReceipt({ store, broadcast: () => {} }, campaignId, board, reversal, "undo")) break;
    if (mutation.tableEffects?.outstanding) restore();
    else board.updatedAt = nextRevisionTimestamp(board.updatedAt);
    const result = undo();
    settled = mutation.status === "undone";
    if (settled) {
      const own = new Set(mutation.roots.actors.map((root) => root.actorId));
      for (const actor of actors) if (!own.has(actor.id)) broadcastActorUpdated(broadcast, actor);
      saveRules(runtime, board);
    }
    return result;
  } finally { if (!settled) restore(); }
}
