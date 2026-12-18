import { DND_5E_SRD_SYSTEM_ID } from "@open-tabletop/system-sdk";
import type { FastifyRequest } from "fastify";
import { canReadActorPrivateData, canUpdateActorForUser } from "./campaign-record-access.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";
import { campaignActorsById } from "./system-actor-access.js";

const actorPrefix = "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/";
const privateReviews = new Set(["rules-preview", "typed-damage/apply", "spell-preparation/preview", "spell-preparation/apply", "advance", "rest"]);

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
