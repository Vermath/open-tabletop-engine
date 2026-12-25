import type { Actor, Item } from "@open-tabletop/core";
import { actorItems } from "./campaign-record-access.js";
import { groupBy } from "./collection-counts.js";
import type { StateStore } from "./store.js";

// Keep these lookups within one synchronous phase. Validation, application
// and revision recording can observe different objects at the same ID.
export function combatRecordLookup<T extends { id: string }>(
  rows: readonly T[], lookups: number, inScope?: (row: T) => boolean,
): (id: string) => T | undefined {
  // Short .find() scans generally beat constructing a Map for a small batch.
  if (lookups < 16) return (id) => rows.find((row) => row.id === id && (!inScope || inScope(row)));
  const first = new Map<string, T>();
  for (const row of rows) {
    if ((!inScope || inScope(row)) && !first.has(row.id)) first.set(row.id, row);
  }
  return (id) => first.get(id);
}

export function combatStartInventory(store: StateStore, campaignId: string, participants: number) {
  // Filtering an inventory always traverses the full list. Group it once
  // for larger rosters, and only if a participant has a linked actor.
  if (participants < 6) return (actor: Actor) => actorItems(store, actor);
  let inventory: Map<string | undefined, Item[]> | undefined;
  return (actor: Actor) => {
    inventory ??= groupBy(store.state.items.filter((item) => item.campaignId === campaignId), (item) => item.actorId);
    return inventory.get(actor.id) ?? [];
  };
}
