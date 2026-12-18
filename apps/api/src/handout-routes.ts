import { campaignMemberUserIds, canReadHandout, handoutPayloadForUser } from "./campaign-record-access.js";
import { isRecord, normalizeBoundedText, normalizedStringIds } from "./route-input.js";
import { badRequest, notFound, conflict } from "./route-errors.js";
import { advanceCampaignAggregateRevision } from "./resource-revision.js";
import { saveCampaignRecord } from "./campaign-record-write.js";
import { appendServerAuditLog } from "./server-audit.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { createEvent, createTimestamped, normalizeHandout, type Handout, type Visibility } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";
import { detachMapPins } from "./scene-map-pins.js";
import type { ContentRouteDependencies } from "./campaign-route-types.js";

export function registerHandoutRoutes(app: FastifyInstance, dependencies: ContentRouteDependencies) {
  const { store, broadcast, requireCampaignPermission, currentUserId, requireUser, requireCampaignActiveOrganization } = dependencies;

  function readHandout(handoutId: string, headers: FastifyRequest["headers"], reply: FastifyReply) {
    const index = store.state.handouts.findIndex((item) => item.id === handoutId);
    const existing = store.state.handouts[index];
    if (!existing) return notFound(reply, "Handout not found");
    const userId = requireUser(store, reply, headers);
    if (typeof userId !== "string") return userId;
    const activeOrganization = requireCampaignActiveOrganization(store, reply, headers, userId, existing.campaignId);
    if (activeOrganization !== true) return activeOrganization;
    if (!canReadHandout(store, userId, existing)) return notFound(reply, "Handout not found");
    return { index, handout: normalizeHandout(existing), userId };
  }

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/handouts", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "handout.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    return store.state.handouts.filter((handout) => handout.campaignId === request.params.campaignId && canReadHandout(store, userId, handout)).map((handout) => handoutPayloadForUser(store, userId, handout));
  });

  app.post<{ Params: { campaignId: string }; Body: Partial<Handout> }>("/api/v1/campaigns/:campaignId/handouts", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "handout.create");
    if (allowed !== true) return allowed;
    const normalized = normalizeHandoutPatch(store, request.params.campaignId, request.body ?? {});
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const userId = currentUserId(store, request.headers)!;
    const value = normalized.value;
    const handout = normalizeHandout(createTimestamped("hnd", {
      campaignId: request.params.campaignId,
      title: value.title!, body: value.body!, visibility: value.visibility!, worldId: value.worldId,
      visibleToUserIds: value.visibleToUserIds ?? [], visibleToActorIds: value.visibleToActorIds ?? [],
      assetIds: value.assetIds ?? [], tags: value.tags ?? [], readByUserIds: [],
      createdBy: userId, updatedBy: userId
    }) satisfies Handout);
    store.state.handouts.push(handout);
    const campaign = advanceCampaignAggregateRevision(store, handout.campaignId);
    saveCampaignRecord(dependencies, userId, handout, {
      action: "handout.create", targetType: "handout", event: "handout.created",
      after: handout
    });
    if (campaign) broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    return handout;
  });

  app.get<{ Params: { handoutId: string } }>("/api/v1/handouts/:handoutId", async (request, reply) => {
    const reader = readHandout(request.params.handoutId, request.headers, reply);
    return "handout" in reader ? handoutPayloadForUser(store, reader.userId, reader.handout) : reader;
  });

  app.patch<{ Params: { handoutId: string }; Body: HandoutPatchBody }>("/api/v1/handouts/:handoutId", async (request, reply) => {
    const index = store.state.handouts.findIndex((item) => item.id === request.params.handoutId);
    const existing = store.state.handouts[index];
    if (!existing) return notFound(reply, "Handout not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, existing.campaignId, "handout.update");
    if (allowed !== true) return allowed;
    if (request.body.expectedUpdatedAt !== undefined && request.body.expectedUpdatedAt !== existing.updatedAt) {
      return conflict(reply, "Handout changed after this edit was opened. Reload it before saving.");
    }
    const normalized = normalizeHandoutPatch(store, existing.campaignId, request.body ?? {}, existing);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const userId = currentUserId(store, request.headers)!;
    const before = normalizeHandout(existing);
    const updated = normalizeHandout({ ...existing, ...normalized.value, updatedBy: userId, updatedAt: nextRevisionTimestamp(existing.updatedAt) });
    // A different edition needs a fresh open. Filing and tag edits alone do
    // not make readers acknowledge the same content twice.
    const changed = before.title !== updated.title || before.body !== updated.body
      || before.assetIds.length !== updated.assetIds.length || before.assetIds.some((id, i) => id !== updated.assetIds[i]);
    updated.readByUserIds = changed ? [] : before.readByUserIds.filter((reader) => canReadHandout(store, reader, updated));
    store.state.handouts[index] = updated;
    saveCampaignRecord(dependencies, userId, updated, {
      action: "handout.update", targetType: "handout", event: "handout.updated",
      refreshFor: (reader) => canReadHandout(store, reader, before) && !canReadHandout(store, reader, updated),
      before, after: updated
    });
    return handoutPayloadForUser(store, userId, updated);
  });

  app.post<{ Params: { handoutId: string }; Body: { expectedUpdatedAt?: string } }>("/api/v1/handouts/:handoutId/read", async (request, reply) => {
    const reader = readHandout(request.params.handoutId, request.headers, reply);
    if (!("handout" in reader)) return reader;
    const { index, handout, userId } = reader;
    if (request.body !== undefined && (!isRecord(request.body) || Object.keys(request.body).some((key) => key !== "expectedUpdatedAt"))) {
      return badRequest(reply, "Only the opened handout revision can be supplied");
    }
    const expected = request.body?.expectedUpdatedAt;
    if (expected !== undefined) {
      if (typeof expected !== "string" || !Number.isFinite(Date.parse(expected))) return badRequest(reply, "Invalid handout revision");
      if (expected !== handout.updatedAt) return conflict(reply, "The handout changed. Open the latest edition before marking it read.");
    }
    if (!handout.readByUserIds.includes(userId)) {
      handout.readByUserIds.push(userId);
      store.state.handouts[index] = handout;
      store.save();
      broadcast(createEvent({ campaignId: handout.campaignId, type: "handout.updated", targetId: handout.id, payload: handout }));
    }
    return handoutPayloadForUser(store, userId, handout);
  });

  app.delete<{ Params: { handoutId: string } }>("/api/v1/handouts/:handoutId", async (request, reply) => {
    const index = store.state.handouts.findIndex((item) => item.id === request.params.handoutId);
    const existing = store.state.handouts[index];
    if (!existing) return notFound(reply, "Handout not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, existing.campaignId, "handout.delete");
    if (allowed !== true) return allowed;
    const handout = normalizeHandout(existing);
    const userId = currentUserId(store, request.headers)!;
    store.state.handouts.splice(index, 1);
    const pinScenes = detachMapPins(store.state, handout.campaignId, "handout", handout.id, nextRevisionTimestamp);
    appendServerAuditLog(store, userId, { campaignId: handout.campaignId, action: "handout.delete", targetType: "handout", targetId: handout.id, before: handout, after: { deleted: true } });
    store.save();
    for (const scene of pinScenes) broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", targetId: scene.id, payload: scene }));
    broadcast(createEvent({ campaignId: handout.campaignId, type: "handout.deleted", actorUserId: userId, targetId: handout.id, payload: handout }));
    return handoutPayloadForUser(store, userId, handout);
  });
}

type HandoutPatchBody = Partial<Pick<Handout, "title" | "body" | "visibility" | "visibleToUserIds" | "visibleToActorIds" | "assetIds" | "tags">> & { worldId?: string | null; expectedUpdatedAt?: string };

const VISIBILITIES = ["gm_only", "public", "specific_players", "specific_characters"] as const satisfies readonly Visibility[];

function normalizeHandoutPatch(store: StateStore, campaignId: string, rawBody: unknown, current?: Handout): { ok: true; value: Partial<Handout> } | { ok: false; error: string } {
  const create = !current;
  if (!isRecord(rawBody)) return { ok: false, error: "Handout body must be a JSON object" };
  const patch: Partial<Handout> = {};
  if (create || "title" in rawBody) {
    const title = normalizeBoundedText(rawBody.title ?? "New Handout", 200);
    if (!title) return { ok: false, error: "Handout title must be 1-200 characters" };
    patch.title = title;
  }
  if (create || "body" in rawBody) {
    const body = normalizeBoundedText(rawBody.body ?? "", 100_000);
    if (body === undefined) return { ok: false, error: "Handout body must be no longer than 100000 characters" };
    patch.body = body;
  }
  if (create || "visibility" in rawBody) {
    const visibility = rawBody.visibility ?? "gm_only";
    if (!VISIBILITIES.includes(visibility as Visibility)) return { ok: false, error: "Handout visibility is invalid" };
    patch.visibility = visibility as Visibility;
  }
  if ("worldId" in rawBody) {
    if (rawBody.worldId !== null && rawBody.worldId !== undefined && (typeof rawBody.worldId !== "string" || !store.state.worlds.some((world) => world.id === rawBody.worldId && world.campaignId === campaignId))) {
      return { ok: false, error: "Handout worldId must reference a world in the same campaign" };
    }
    patch.worldId = typeof rawBody.worldId === "string" ? rawBody.worldId : undefined;
  }
  for (const [field, maxItems] of [
    ["visibleToUserIds", 200],
    ["visibleToActorIds", 200],
    ["assetIds", 200],
    ["tags", 100],
  ] as const) {
    if (!create && !(field in rawBody)) continue;
    const ids = normalizedStringIds(rawBody[field], maxItems);
    if (!ids) return { ok: false, error: `${field} must be an array of non-empty strings` };
    (patch[field] as string[] | undefined) = ids;
  }
  const campaignUsers = campaignMemberUserIds(store, campaignId);
  if (patch.visibleToUserIds?.some((id) => !campaignUsers.has(id))) {
    return { ok: false, error: "Handout user IDs must reference campaign members" };
  }
  if (patch.visibleToActorIds?.some((id) => !store.state.actors.some((actor) => actor.id === id && actor.campaignId === campaignId))) {
    return { ok: false, error: "Handout actor IDs must reference actors in the same campaign" };
  }
  if (patch.assetIds?.some((id) => !store.state.assets.some((asset) => asset.id === id && asset.campaignId === campaignId))) {
    return { ok: false, error: "Handout asset IDs must reference assets in the same campaign" };
  }
  const visibility = patch.visibility ?? current?.visibility;
  const users = patch.visibleToUserIds ?? (current?.visibility === "specific_players" ? current.visibleToUserIds : undefined);
  const actors = patch.visibleToActorIds ?? (current?.visibility === "specific_characters" ? current.visibleToActorIds : undefined);
  if (visibility !== "specific_players") patch.visibleToUserIds = [];
  else if (!users?.length) {
    return { ok: false, error: "Specific-player handouts require at least one visible player" };
  }
  if (visibility !== "specific_characters") patch.visibleToActorIds = [];
  else if (!actors?.length) {
    return { ok: false, error: "Specific-character handouts require at least one visible character" };
  }
  return { ok: true, value: patch };
}
