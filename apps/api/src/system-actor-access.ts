import { normalizeNonEmptyString } from "./route-input.js";
import type { Actor } from "@open-tabletop/core";
import type { StateStore } from "./store.js";

export function findSystemActor(store: StateStore, campaignId: string, systemId: string, actorId: string): Actor | undefined {
  return store.state.actors.find((actor) => actor.id === actorId && actor.campaignId === campaignId && actor.systemId === systemId);
}

export function campaignActorOwnerUserId(
  store: StateStore,
  campaignId: string,
  requestedOwnerUserId: unknown,
  fallbackOwnerUserId?: string,
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  const ownerUserId = requestedOwnerUserId === undefined ? fallbackOwnerUserId : normalizeNonEmptyString(requestedOwnerUserId);
  if (requestedOwnerUserId !== undefined && !ownerUserId) return { ok: false, error: "Actor ownerUserId must be a non-empty string" };
  if (ownerUserId && !store.state.members.some((member) => member.campaignId === campaignId && member.userId === ownerUserId)) {
    return { ok: false, error: "Actor ownerUserId must reference a member of the same campaign" };
  }
  return { ok: true, value: ownerUserId };
}

/** Resolve a batch once, retaining the first in-campaign record for each actor. */
export function campaignActorsById(actors: readonly Actor[], campaignId: string, ids: ReadonlySet<string>): Map<string, Actor> {
  const selected = new Map<string, Actor>();
  if (!ids.size) return selected;
  for (const actor of actors) {
    if (actor.campaignId !== campaignId || !ids.has(actor.id) || selected.has(actor.id)) continue;
    selected.set(actor.id, actor);
    if (selected.size === ids.size) break;
  }
  return selected;
}

export function campaignActorsInOrder(actors: readonly Actor[], campaignId: string, ids: ReadonlySet<string>): Actor[] {
  const selected = campaignActorsById(actors, campaignId, ids);
  return [...ids].map((id) => selected.get(id)).filter((actor): actor is Actor => actor !== undefined);
}
