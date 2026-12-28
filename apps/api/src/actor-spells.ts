import { canonicalDndSpellId } from "@open-tabletop/api-contracts/dnd-spells";
import { actorItems } from "./campaign-record-access.js";
import { normalizeNonEmptyString } from "./route-input.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import type { Actor, Item } from "@open-tabletop/core";
import type { StateStore } from "./store.js";

export function actorSpellItems(store: StateStore, actor: Actor): Item[] {
  return actorItems(store, actor).filter((item) => item.type === "spell");
}

export function spellCompendiumId(item?: Item): string | undefined {
  const id = normalizeNonEmptyString(item?.data.compendiumId ?? item?.data.compendiumEntryId);
  return id && item?.systemId === "dnd-5e-srd" ? canonicalDndSpellId(id) : id;
}

/** Advance actor and spell records together, even when an owned spell changed more recently. */
export function nextSpellRevision(actor: Actor, spells: readonly Item[]): string {
  let latest = actor.updatedAt;
  for (const spell of spells) {
    if (spell.updatedAt > latest) latest = spell.updatedAt;
  }
  return nextRevisionTimestamp(latest);
}
