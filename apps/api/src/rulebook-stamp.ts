import type { RulebookStamp } from "@open-tabletop/api-contracts";
import type { Item } from "@open-tabletop/core";
import { isRecord } from "./route-input.js";

/** Which saved book a library entry came from. */
export function rulebookStamp(data: Record<string, unknown>): (RulebookStamp & { removed?: true }) | undefined {
  const stamp = data.rulebook;
  if (!isRecord(stamp) || ![stamp.bookId, stamp.bookName, stamp.entryId, stamp.entryUpdatedAt].every((value) => typeof value === "string")) return;
  return stamp as unknown as RulebookStamp;
}

/** Keep the link when a GM edits one entry here, and remember that it's theirs now. */
export function editedStamp(item: Item): { rulebook?: RulebookStamp } {
  const stamp = rulebookStamp(item.data);
  return stamp ? { rulebook: { ...stamp, edited: true } } : {};
}

/** A deleted book entry stays as a hidden marker, so the next update doesn't bring it back. */
export function markRemoved(item: Item): boolean {
  const stamp = rulebookStamp(item.data);
  if (!stamp) return false;
  const { customContentKind, builderSchemaVersion, compendiumProvenance } = item.data;
  item.data = { customContentKind, builderSchemaVersion, compendiumProvenance, rulebook: { ...stamp, removed: true } };
  return true;
}
