import {
  createId,
  nowIso,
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
function prepend<T>(
  rows: readonly T[],
  latest: T,
  capacity: number,
  replaces?: (row: T) => boolean,
): T[] {
  const retained = [latest];
  for (const row of rows) {
    if (retained.length === capacity) break;
    if (replaces?.(row)) continue;
    retained.push(row);
  }
  return retained;
}

export function rememberRulesMutation(
  state: EngineState,
  input: Pick<DndRulesMutation, "campaignId" | "kind" | "preparedPreviewKey" | "committedByUserId" | "roots">,
  createdAt = nowIso(),
): DndRulesMutation {
  const mutation: DndRulesMutation = {
    id: createId("drmut"),
    ...input,
    status: "applied",
    createdAt,
    updatedAt: createdAt,
  };
  state.dndRulesMutations = prepend(state.dndRulesMutations, mutation, 1_000);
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
  state.pendingAdvancements = prepend(state.pendingAdvancements, draft, 500, (row) => row.actorId === draft.actorId);
}

export function rememberIdempotencyRecord(state: EngineState, record: IdempotencyRecord): void {
  state.idempotencyRecords = prepend(state.idempotencyRecords, record, 1_000, (row) =>
    row.key === record.key && row.method === record.method && row.userId === record.userId,
  );
}
