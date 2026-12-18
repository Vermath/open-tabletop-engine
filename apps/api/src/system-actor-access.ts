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
