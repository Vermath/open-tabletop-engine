import { findSystemActor } from "./system-actor-access.js";
import { applySystemCondition, UnsupportedSystemCapabilityError } from "./system-catalog.js";
import { systemSheetForStore } from "./actor-runtime.js";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import { actorItems, canReadActorPrivateData, canUpdateActorForUser, actorPayloadForUser, itemPayloadForUser } from "./campaign-record-access.js";
import { forbidden, notFound } from "./route-errors.js";
import { staleWriteConflict } from "./resource-revision.js";
import { appendServerAuditLog, type ServerAuditLogInput } from "./server-audit.js";
import { createEvent, type Actor, type Item } from "@open-tabletop/core";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";
import type { PreparedPreviewReader } from "./prepared-preview.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";

export type ActorEditRoutes = Pick<AuthenticatedCampaignRoutes, "store" | "broadcast" | "requireUser">;
export interface ReviewedActorRoutes extends ActorEditRoutes {
  readPreparedPreview: PreparedPreviewReader;
}

export type SystemActorParams = { campaignId: string; systemId: string; actorId: string };

export interface ActorMutation {
  actor: Actor;
  userId: string;
}

export interface ActorEditor extends ActorMutation {
  privateDataVisible: boolean;
}

export function requireSystemActorEditor(
  { store, requireUser }: ActorEditRoutes,
  { params, headers }: Pick<FastifyRequest<{ Params: SystemActorParams }>, "headers" | "params">,
  reply: FastifyReply,
): ActorEditor | { response: FastifyReply } {
  const actor = findSystemActor(store, params.campaignId, params.systemId, params.actorId);
  if (!actor) return { response: notFound(reply, "System actor not found") };
  const userId = requireUser(store, reply, headers);
  if (typeof userId !== "string") return { response: userId };
  if (!canUpdateActorForUser(store, userId, actor)) return { response: forbidden(reply, "Missing permission: actor.update") };
  return { actor, userId, privateDataVisible: canReadActorPrivateData(store, userId, actor.campaignId, actor) };
}

export function staleActorRevision(store: StateStore, reply: FastifyReply, { actor, userId }: ActorMutation, expectedUpdatedAt: string) {
  return staleWriteConflict(reply, {
    resourceType: "actor",
    resourceId: actor.id,
    expectedUpdatedAt,
    currentUpdatedAt: actor.updatedAt,
    current: actorPayloadForUser(store, userId, actor),
  });
}

export function actorChangePayload(store: StateStore, { actor, userId, privateDataVisible }: ActorEditor, item?: Item) {
  return {
    actor: actorPayloadForUser(store, userId, actor),
    ...(item ? { item: itemPayloadForUser(store, userId, item) } : {}),
    ...(privateDataVisible ? { sheet: systemSheetForStore(store, actor, actorItems(store, actor)) } : {}),
  };
}

/** Both entry paths must consult active gear before changing any live actor data. */
export function prepareActorCondition(
  store: StateStore,
  actor: Actor,
  conditionId: string,
  changedAt: string,
  options: { level?: unknown; overrideReason?: string } = {},
): { data: Actor["data"] } | { error: string } {
  try {
    const data = applySystemCondition(actor, conditionId, changedAt, { ...options, items: actorItems(store, actor) });
    return { data };
  } catch (error) {
    if (error instanceof UnsupportedSystemCapabilityError) throw error;
    return { error: error instanceof Error ? error.message : "Condition application failed" };
  }
}

/** The actor revision and optional owned item are one write, followed by ordered events. */
export function saveActorChange(
  { store, broadcast }: Pick<ActorEditRoutes, "store" | "broadcast">,
  { actor, userId }: ActorMutation,
  audit: Pick<ServerAuditLogInput, "action" | "before" | "after">,
  change?: { item: Item; event: "item.created" | "item.updated" },
) {
  appendServerAuditLog(store, userId, {
    ...audit,
    campaignId: actor.campaignId,
    targetType: change ? "item" : "actor",
    targetId: change?.item.id ?? actor.id,
  });
  store.save();
  broadcastActorUpdated(broadcast, actor);
  if (change) {
    const { item, event } = change;
    broadcast(createEvent({ campaignId: item.campaignId, type: event, actorUserId: userId, targetId: item.id, payload: item }));
  }
}
