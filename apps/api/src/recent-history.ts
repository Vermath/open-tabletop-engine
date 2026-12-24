import {
  createId,
  nowIso,
  type Combat,
  type CombatAction,
  type Dnd5eSrdPendingAdvancement,
  type DndRulesMutation,
  type DndRulesMutationUndoDescriptor,
  type EngineState,
  type IdempotencyRecord,
} from "@open-tabletop/core";

/** These collections are bounded by acceptance order, newest first. */
export const newestFirstCollections: ReadonlySet<keyof EngineState> = new Set<keyof EngineState>([
  "dndRulesMutations",
  "pendingAdvancements",
  "idempotencyRecords",
]);

// The last accepted write must remain replayable or undoable even when
// several requests share a millisecond, the clock moves back, or a revised
// draft retains its original creation time.
//
// Each scope keeps its own allowance. A busy table can't push another
// table's undo or replay receipts out early.
function prepend<T>(
  rows: readonly T[],
  latest: T,
  capacity: number,
  scope: (row: T) => string,
  replaces?: (row: T) => boolean,
): T[] {
  const current = scope(latest);
  let held = 1;
  return [latest, ...rows.filter((row) => {
    if (replaces?.(row)) return false;
    return scope(row) !== current || ++held <= capacity;
  })];
}

const undoCapacity = 250;
const advancementCapacity = 500;
const receiptCapacity = 500;

/** Requests without a campaign in their address share the account's allowance. */
function receiptScope({ path, userId }: IdempotencyRecord): string {
  const campaignId = /\/campaigns\/([^/?]+)/.exec(path)?.[1];
  return campaignId ? `campaign:${campaignId}` : `user:${userId ?? ""}`;
}

/** Keep only what undo has to put back. Copying the whole request list into
 * every undo point makes a long fight grow with the square of its length. */
function compactCombatRoot(state: EngineState, root: NonNullable<DndRulesMutation["roots"]["combat"]>) {
  const now = state.combats.find((combat) => combat.id === root.combatId);
  if (!now || root.addedActionIds) return root;
  const prior = new Map(root.before.actions?.map((action) => [action.id, action]));
  const current = new Map(now.actions?.map((action) => [action.id, action]));
  const { actions: _, ...before } = root.before;
  return {
    ...root,
    before: {
      ...before,
      ...(root.before.actions && { actions: root.before.actions.filter((action) => {
        const next = current.get(action.id);
        return !next || next.status !== action.status || next.updatedAt !== action.updatedAt;
      }) }),
    },
    addedActionIds: [...current.keys()].filter((id) => !prior.has(id)),
  };
}

/** The tracker as it was, with the requests this commit didn't touch. */
export function combatBeforeMutation(root: NonNullable<DndRulesMutation["roots"]["combat"]>, current: Combat): Combat {
  const restored = structuredClone(root.before);
  if (!root.addedActionIds) return restored;
  const added = new Set(root.addedActionIds);
  const changed = new Map(restored.actions?.map((action) => [action.id, action]));
  const actions = (current.actions ?? []).filter((action) => !added.has(action.id)).map((action) => {
    const prior = changed.get(action.id);
    changed.delete(action.id);
    return prior ?? structuredClone(action);
  });
  if (current.olderConfirmedActions) restored.olderConfirmedActions = current.olderConfirmedActions;
  if (restored.actions || actions.length) restored.actions = [...changed.values(), ...actions];
  return restored;
}

const settledActionCapacity = 25;
const settledDetailCapacity = 10;

/** A decided request keeps its rolls and result. The copied sheets inside it
 * were only needed to confirm it, and undo has its own copy. */
export function settleCombatActions(combat: Combat) {
  if (!combat.actions) return;
  let older = combat.actions.filter((action) => action.status !== "pending_gm").length;
  combat.actions = combat.actions.flatMap((action) => {
    if (action.status === "pending_gm") return [action];
    older -= 1;
    if (older < settledActionCapacity) return [settled(action, older < settledDetailCapacity)];
    if (action.status === "confirmed") combat.olderConfirmedActions = (combat.olderConfirmedActions ?? 0) + 1;
    return [];
  });
}

function settled(action: CombatAction, detailed: boolean): CombatAction {
  const { expectedActorUpdatedAt: _actors, expectedItemUpdatedAt: _items, expectedCombatUpdatedAt: _combat, ...row } = action;
  if (!detailed) delete row.resolution;
  else if (row.resolution && typeof row.resolution === "object") {
    const { usage: _usage, ...resolution } = row.resolution as Record<string, unknown>;
    row.resolution = { ...resolution, actorUpdates: [], itemUpdates: [] };
  }
  row.actorUpdates = row.actorUpdates.map(({ actorId }) => ({ actorId, before: {}, after: {} }));
  if (row.itemUpdates) row.itemUpdates = row.itemUpdates.map(({ itemId }) => ({ itemId, before: {}, after: {} }));
  return row;
}

export function rememberRulesMutation(
  state: EngineState,
  input: Pick<DndRulesMutation, "campaignId" | "kind" | "preparedPreviewKey" | "committedByUserId" | "roots" | "spentRiders">,
  createdAt = nowIso(),
): DndRulesMutation {
  const mutation: DndRulesMutation = {
    id: createId("drmut"),
    ...input,
    roots: input.roots.combat ? { ...input.roots, combat: compactCombatRoot(state, input.roots.combat) } : input.roots,
    status: "applied",
    createdAt,
    updatedAt: createdAt,
  };
  state.dndRulesMutations = prepend(state.dndRulesMutations, mutation, undoCapacity, (row) => row.campaignId);
  return mutation;
}

export function dndRulesMutationUndoDescriptor(mutation: DndRulesMutation): DndRulesMutationUndoDescriptor {
  const { actors, items, combat } = mutation.roots;
  return {
    mutationId: mutation.id,
    expectedActorUpdatedAt: Object.fromEntries(actors.map((root) => [root.actorId, root.afterRevision])),
    expectedItemUpdatedAt: Object.fromEntries(items.map((root) => [root.itemId, root.afterRevision])),
    ...(combat ? { expectedCombatUpdatedAt: combat.afterRevision } : {}),
  };
}

export function rememberAdvancement(state: EngineState, draft: Dnd5eSrdPendingAdvancement): void {
  state.pendingAdvancements = prepend(state.pendingAdvancements, draft, advancementCapacity, (row) => row.campaignId, (row) => row.actorId === draft.actorId);
}

export function rememberIdempotencyRecord(state: EngineState, record: IdempotencyRecord): void {
  state.idempotencyRecords = prepend(state.idempotencyRecords, record, receiptCapacity, receiptScope, (row) =>
    row.key === record.key && row.method === record.method && row.userId === record.userId,
  );
}
