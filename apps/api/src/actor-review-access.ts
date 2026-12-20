import { DND_5E_SRD_SYSTEM_ID } from "@open-tabletop/system-sdk";
import type { Combat, DndRulesMutationUndoResult } from "@open-tabletop/core";
import type { FastifyRequest } from "fastify";
import { canReadActorPrivateData, canUpdateActorForUser, itemPayloadForUser, redactedActorPayload, redactedItemPayload } from "./campaign-record-access.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";
import { campaignActorsById } from "./system-actor-access.js";

const actorPrefix = "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/";
const privateReviews = new Set(["rules-preview", "typed-damage/apply", "combat-vitals", "spell-preparation/preview", "spell-preparation/apply", "advance", "rest"]);

/** Ownership and per-actor grants can change while the seat's campaign grants stay the same. */
export function actorReviewReplayDenial(store: StateStore, request: FastifyRequest, userId: string): string | undefined {
  const path = request.routeOptions.url;
  if (!path?.startsWith(actorPrefix)) return;
  const operation = path.slice(actorPrefix.length);
  const { params, body } = request;
  if (!privateReviews.has(operation) || !isRecord(params) || params.systemId !== DND_5E_SRD_SYSTEM_ID) return;
  const { actorId, campaignId } = params;
  if (typeof actorId !== "string" || typeof campaignId !== "string" || !isRecord(body)) return "Missing permission: actor.readPrivate";

  // Idempotency has already matched the request body. Damage previews include
  // both targeting forms. A committed batch includes the exact target revisions.
  const actorIds = new Set([actorId]);
  if (operation === "rules-preview" && body.operation === "typed-damage") {
    if (Array.isArray(body.targetActorIds)) {
      for (const id of body.targetActorIds) if (typeof id === "string") actorIds.add(id.trim());
    }
    if (Array.isArray(body.targetDamages)) {
      for (const entry of body.targetDamages) if (isRecord(entry) && typeof entry.actorId === "string") actorIds.add(entry.actorId.trim());
    }
  } else if (operation === "typed-damage/apply" && isRecord(body.expectedActorUpdatedAt)) {
    for (const id of Object.keys(body.expectedActorUpdatedAt)) actorIds.add(id);
  }
  const write = operation !== "rules-preview" || body.prepare === true;
  const actors = campaignActorsById(store.state.actors, campaignId, actorIds);
  if (actors.size !== actorIds.size) return "Missing permission: actor.readPrivate";
  for (const actor of actors.values()) {
    if (actor.systemId !== params.systemId || !canReadActorPrivateData(store, userId, campaignId, actor)) return "Missing permission: actor.readPrivate";
    if (write && !canUpdateActorForUser(store, userId, actor)) return "Missing permission: actor.update";
  }
}

/** Undo restores exact server-owned data. Its receipt includes the same data
 * twice, as the restored rows and inside the mutation history. Project both
 * from the same visible rows, checking current shares even on a retry. */
export function dndUndoPayloadForUser(
  store: StateStore,
  userId: string,
  result: DndRulesMutationUndoResult,
  projectCombat: (store: StateStore, userId: string, combat: Combat) => Combat,
): DndRulesMutationUndoResult {
  const { campaignId, roots } = result.mutation;
  const sheets = campaignActorsById(store.state.actors, campaignId, new Set(result.actors.map((actor) => actor.id)));
  const actors = result.actors.map((actor) => {
    const current = sheets.get(actor.id);
    return current && canReadActorPrivateData(store, userId, campaignId, current) ? actor : redactedActorPayload(actor);
  });
  const owners = new Map<string, string>();
  if (result.items.length) {
    for (const item of store.state.items) {
      if (item.campaignId === campaignId && item.actorId) owners.set(item.id, item.actorId);
    }
  }
  const items = result.items.map((item) => {
    const ownerId = owners.get(item.id);
    if (!ownerId) return redactedItemPayload(item);
    return itemPayloadForUser(store, userId, item, ownerId === item.actorId ? [ownerId] : [item.actorId, ownerId]);
  });
  const sheetsById = new Map(actors.map((actor) => [actor.id, actor.data]));
  const itemsById = new Map(items.map((item) => [item.id, item.data]));
  return {
    undone: true,
    actors,
    items,
    ...(result.combat ? { combat: projectCombat(store, userId, result.combat) } : {}),
    mutation: {
      ...result.mutation,
      roots: {
        actors: roots.actors.map((root) => ({ ...root, before: { ...root.before, data: sheetsById.get(root.actorId) ?? {} } })),
        items: roots.items.map((root) => ({ ...root, before: { ...root.before, data: itemsById.get(root.itemId) ?? {} } })),
        ...(roots.combat ? { combat: { ...roots.combat, before: projectCombat(store, userId, roots.combat.before) } } : {}),
      },
    },
  };
}
