import { tableRuleHistoryLimit } from "@open-tabletop/api-contracts/table-rules";
import type {
  RuleBinding, RuleRevisionPoint, StoredRuleReversal, StoredTableRuleEvent, TableRuleEvent,
} from "@open-tabletop/api-contracts/table-rules";
import { createEvent, type Actor, type CampaignMember, type DndRulesMutation, type StoredTableRules } from "@open-tabletop/core";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { appendServerAuditLog } from "./server-audit.js";
import { stableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";
import { canManageGameRules, findRuleActor, gameCheckpoint, ruleCombat } from "./table-rule-characters.js";
import type { RuleBatch } from "./table-rule-effects.js";
import { ruleConflict, TableRuleError } from "./table-rules-validation.js";
import type { RuleRuntime } from "./table-rules.js";

const roots = ["hp", "temporaryHitPoints", "temporaryHp", "tempHp", "deathSaves", "lifeState", "defeated", "conditions", "rulesEngine", "resources"];
const project = (data: Actor["data"], keys: string[]) => Object.fromEntries(keys.filter((key) => Object.hasOwn(data, key) && data[key] !== undefined)
  .map((key) => [key, structuredClone(data[key])]));
const missing = "A participant or the active combat changed. Review current sheets instead.";

/** Store only modified roots. Never copy an entire sheet, inventory, pending actions or the whole campaign into history. */
export function planRuleReversal(store: StateStore, campaignId: string, binding: RuleBinding, batch: RuleBatch, sourceId?: string): StoredRuleReversal | undefined {
  const actors = batch.actors.flatMap((next) => {
    const actor = findRuleActor(store, campaignId, next.id);
    if (!actor) throw new Error(missing);
    const keys = roots.filter((key) => (actor.data[key] === undefined) !== (next.data[key] === undefined) ||
      stableJson(actor.data[key]) !== stableJson(next.data[key]));
    return keys.length ? [{ actorId: actor.id, before: project(actor.data, keys), after: project(next.data, keys) }] : [];
  });
  const current = ruleCombat(store, campaignId);
  const combat = current && batch.combat && current.id === batch.combat.id &&
    stableJson(current.combatants) !== stableJson(batch.combat.combatants) ?
    { id: current.id, before: structuredClone(current.combatants), after: structuredClone(batch.combat.combatants) } : undefined;
  if (!actors.length && !combat) return;
  const parent = ruleParent(store, campaignId, sourceId);
  const receipt: StoredRuleReversal = { next: "undo", revision: "", actors, binding,
    ...(parent && { mutationId: parent.id }), ...(combat && { combat }) };
  if (actors.length > 64 || Buffer.byteLength(JSON.stringify(receipt)) > 128 * 1024) {
    throw new Error("This effect would change too much to undo as one rule. Use a smaller group.");
  }
  return receipt;
}

function checkpoint(store: StateStore, campaignId: string, receipt: StoredRuleReversal, versions?: "separate" | "current" | RuleRevisionPoint) {
  return gameCheckpoint(store, campaignId, receipt.binding, receipt.actors.map((row) => row.actorId), versions);
}

function ruleParent(store: StateStore, campaignId: string, mutationId?: string) {
  return mutationId ? store.state.dndRulesMutations.find((row) => row.campaignId === campaignId && row.id === mutationId) : undefined;
}

function canReverse(store: StateStore, campaignId: string, receipt: StoredRuleReversal) {
  if (receipt.mutationId && ruleParent(store, campaignId, receipt.mutationId)?.status !== "applied") return false;
  const current = checkpoint(store, campaignId, receipt, receipt.expected ? "separate" : "current");
  return receipt.revision === current.revision && (!receipt.expected || stableJson(receipt.expected) === stableJson(current.point));
}

/** The original client descriptor stays immutable. Only a proven inverse may
 * bind the original action to the new revision of its exact restored data. */
function trackParent(mutation: DndRulesMutation, receipt: StoredRuleReversal, now: RuleRevisionPoint) {
  const guard = mutation.tableEffects ?? { outstanding: 0, actors: [] };
  mutation.tableEffects = guard;
  const undo = receipt.next === "replay";
  guard.outstanding += undo ? -1 : 1;
  if (!undo || !receipt.returnPoint) return;
  for (const { actorId, updatedAt } of receipt.returnPoint.actors) {
    const root = mutation.roots.actors.find((row) => row.actorId === actorId);
    if (!root) continue;
    const index = guard.actors.findIndex((row) => row.actorId === actorId);
    if ((guard.actors[index]?.updatedAt ?? root.afterRevision) !== updatedAt) continue;
    const restored = now.actors.find((row) => row.actorId === actorId);
    if (restored) guard.actors.splice(index < 0 ? guard.actors.length : index, index < 0 ? 0 : 1, restored);
  }
  const combat = mutation.roots.combat;
  if (combat && now.combat && receipt.returnPoint.combat?.id === combat.combatId &&
      (guard.combatUpdatedAt ?? combat.afterRevision) === receipt.returnPoint.combat.updatedAt) {
    guard.combatUpdatedAt = now.combat.updatedAt;
  }
}

/** No caller supplies replacement data. Apply or reverse exactly the batch the host computed. */
export function applyRuleChanges(runtime: RuleRuntime, campaignId: string, receipt: StoredRuleReversal, direction: "before" | "after") {
  const { store, broadcast } = runtime;
  const changed = receipt.actors.map((delta) => {
    const actor = findRuleActor(store, campaignId, delta.actorId) ?? ruleConflict(missing);
    const data = { ...actor.data };
    const patch = delta[direction];
    for (const key of roots) {
      if (Object.hasOwn(patch, key)) data[key] = structuredClone(patch[key]);
      else if (Object.hasOwn(delta.before, key) || Object.hasOwn(delta.after, key)) delete data[key];
    }
    return { actor, data };
  });
  const combat = receipt.combat && ruleCombat(store, campaignId);
  if (receipt.combat && (!combat || combat.id !== receipt.combat.id)) ruleConflict(missing);
  const point = (): RuleRevisionPoint => ({
    actors: changed.map(({ actor }) => ({ actorId: actor.id, updatedAt: actor.updatedAt })),
    ...(combat && { combat: { id: combat.id, updatedAt: combat.updatedAt } }),
  });
  const prior = point();
  for (const { actor, data } of changed) {
    actor.data = data;
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
  }
  if (combat && receipt.combat) {
    combat.combatants = structuredClone(receipt.combat[direction]);
    combat.updatedAt = nextRevisionTimestamp(combat.updatedAt);
  }
  receipt.next = direction === "after" ? "undo" : "replay";
  const current = checkpoint(store, campaignId, receipt);
  receipt.revision = current.revision;
  receipt.expected = current.point;
  const parent = ruleParent(store, campaignId, receipt.mutationId);
  if (parent) trackParent(parent, receipt, current.point);
  receipt.returnPoint = prior;
  for (const { actor } of changed) broadcastActorUpdated(broadcast, actor);
  if (combat) broadcast(createEvent({ campaignId, type: "combat.turnChanged", targetId: combat.id, payload: combat }));
  return current.point;
}

/** Carry forward only versions proven equivalent by this inverse. Other
 * participants may still be waiting for their own effects to unwind. */
function rebindRestored(expected: RuleRevisionPoint, restored: RuleRevisionPoint, now: RuleRevisionPoint) {
  for (const row of restored.actors) {
    const prior = expected.actors.find((actor) => actor.actorId === row.actorId);
    const current = now.actors.find((actor) => actor.actorId === row.actorId);
    if (prior && current && prior.updatedAt === row.updatedAt) prior.updatedAt = current.updatedAt;
  }
  if (restored.combat && expected.combat?.id === restored.combat.id && now.combat?.id === restored.combat.id &&
      expected.combat.updatedAt === restored.combat.updatedAt) expected.combat.updatedAt = now.combat.updatedAt;
}

/** Older histories sealed timestamps in a single revision. Walk the inverses
 * in order before their return points are replaced. Accept inferred versions
 * only if the whole original revision matches. The normal guards still check
 * each participant against the live sheet before allowing a reversal. */
function recoverCheckpoints(store: StateStore, campaignId: string, board: StoredTableRules, command: "undo" | "replay") {
  const stack = board.history.flatMap(({ reversal }) => reversal?.next === command ? [reversal] : []);
  if (!stack.some((receipt) => !receipt.expected)) return;
  if (command === "replay") stack.reverse();
  const restored: RuleRevisionPoint = { actors: [] };
  for (const receipt of stack) {
    if (!receipt.expected) {
      const prior = checkpoint(store, campaignId, receipt, restored);
      if (prior.revision === receipt.revision) {
        receipt.expected = prior.point;
        receipt.revision = checkpoint(store, campaignId, receipt).revision;
      }
    }
    if (!receipt.returnPoint) continue;
    restored.actors.unshift(...receipt.returnPoint.actors);
    if (receipt.returnPoint.combat) restored.combat = receipt.returnPoint.combat;
  }
}

/** The caller has already decided who may do this. False means the sheets have moved on. */
export function reverseReceipt(runtime: RuleRuntime, campaignId: string, board: StoredTableRules, receipt: StoredRuleReversal, command: "undo" | "replay"): boolean {
  const { store } = runtime;
  if (!canReverse(store, campaignId, receipt)) return false;
  recoverCheckpoints(store, campaignId, board, command);
  const restored = receipt.returnPoint;
  const now = applyRuleChanges(runtime, campaignId, receipt, command === "undo" ? "before" : "after");
  if (restored) for (const { reversal: other } of board.history) {
    if (other?.next === command && other.expected) rebindRestored(other.expected, restored, now);
  }
  return true;
}

export function reverseRuleEvent(runtime: RuleRuntime, member: CampaignMember, board: StoredTableRules,
  eventId: string, command: "undo" | "replay") {
  if (!canManageGameRules(runtime.store, member)) throw new TableRuleError("Only a GM with sheet access may reverse effects.", 403);
  const entry = board.history.find((row) => row.id === eventId);
  const receipt = entry?.reversal;
  if (!entry || !receipt || receipt.next !== command) return ruleConflict("This action is unavailable. Check the latest history.");
  if (!reverseReceipt(runtime, member.campaignId, board, receipt, command)) ruleConflict(missing);
  appendServerAuditLog(runtime.store, member.userId, { campaignId: member.campaignId, action: "tableRule.effects." + command,
    targetType: "table_rule", targetId: entry.ruleId, after: { eventId, count: receipt.actors.length } });
}

export function visibleRuleHistory(store: StateStore, member: CampaignMember, events: StoredTableRuleEvent[]): TableRuleEvent[] {
  const permitted = canManageGameRules(store, member);
  return events.slice(0, tableRuleHistoryLimit).flatMap(({ game, reversal, ...entry }) => {
    if (game && !permitted) return [];
    if (!reversal || !permitted) return [entry];
    const problem = canReverse(store, member.campaignId, reversal) ? undefined : missing;
    return [{ ...entry, reversal: { next: reversal.next, ...(problem && { problem }) } }];
  });
}
