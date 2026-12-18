import { normalizeBoundedText, opaqueHeaderText } from "./route-input.js";
import { badRequest, notFound, conflict } from "./route-errors.js";
import { requireExpectedRevision, advanceCampaignAggregateRevision } from "./resource-revision.js";
import { appendServerAuditLog } from "./server-audit.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { createEvent, createId, createTimestamped, nowIso, type World, type WorldRecord, type WorldRelation } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import {
  applyWorldRecordLifecycleTimestamps,
  normalizeWorldRecordLifecycle,
  normalizeWorldRecordMutation,
  normalizeWorldRelationMutation,
  type WorldRecordMutationBody,
  type WorldRelationMutationBody
} from "./world-graph-domain.js";
import { canCampaign } from "./campaign-record-access.js";
import type { CampaignRouteDependencies, CurrentUserId } from "./campaign-route-types.js";

interface WorldRoutes extends CampaignRouteDependencies {
  currentUserId: CurrentUserId;
}

export function registerCampaignWorldRoutes(app: FastifyInstance, dependencies: WorldRoutes) {
  const { store, broadcast, requireCampaignPermission, currentUserId } = dependencies;

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/worlds", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "world.read");
    if (allowed !== true) return allowed;
    return store.state.worlds.filter((world) => world.campaignId === request.params.campaignId);
  });

  app.post<{ Params: { campaignId: string }; Body: Partial<Pick<World, "name" | "description">> }>("/api/v1/campaigns/:campaignId/worlds", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "world.create");
    if (allowed !== true) return allowed;
    const name = normalizeBoundedText(request.body?.name ?? "New World", 160);
    const description = normalizeBoundedText(request.body?.description ?? "", 20_000);
    if (!name) return badRequest(reply, "World name must be 1-160 characters");
    if (description === undefined) return badRequest(reply, "World description must be no longer than 20000 characters");
    const userId = currentUserId(store, request.headers)!;
    const world = createTimestamped("world", { campaignId: request.params.campaignId, name, description }) satisfies World;
    store.state.worlds.push(world);
    const campaign = advanceCampaignAggregateRevision(store, world.campaignId);
    appendServerAuditLog(store, userId, { campaignId: world.campaignId, action: "world.create", targetType: "world", targetId: world.id, after: world });
    store.save();
    broadcast(createEvent({ campaignId: world.campaignId, type: "world.created", actorUserId: userId, targetId: world.id, payload: world }));
    if (campaign) broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    return world;
  });

  app.get<{ Params: { worldId: string } }>("/api/v1/worlds/:worldId", async (request, reply) => {
    const world = store.state.worlds.find((item) => item.id === request.params.worldId);
    if (!world) return notFound(reply, "World not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, world.campaignId, "world.read");
    if (allowed !== true) return allowed;
    return world;
  });

  app.patch<{ Params: { worldId: string }; Body: Partial<Pick<World, "name" | "description">> }>("/api/v1/worlds/:worldId", async (request, reply) => {
    const world = store.state.worlds.find((item) => item.id === request.params.worldId);
    if (!world) return notFound(reply, "World not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, world.campaignId, "world.update");
    if (allowed !== true) return allowed;
    const before = { name: world.name, description: world.description };
    if (request.body?.name !== undefined) {
      const name = normalizeBoundedText(request.body.name, 160);
      if (!name) return badRequest(reply, "World name must be 1-160 characters");
      world.name = name;
    }
    if (request.body?.description !== undefined) {
      const description = normalizeBoundedText(request.body.description, 20_000);
      if (description === undefined) return badRequest(reply, "World description must be no longer than 20000 characters");
      world.description = description;
    }
    world.updatedAt = nextRevisionTimestamp(world.updatedAt);
    const userId = currentUserId(store, request.headers)!;
    appendServerAuditLog(store, userId, { campaignId: world.campaignId, action: "world.update", targetType: "world", targetId: world.id, before, after: { name: world.name, description: world.description } });
    store.save();
    broadcast(createEvent({ campaignId: world.campaignId, type: "world.updated", actorUserId: userId, targetId: world.id, payload: world }));
    return world;
  });

  app.delete<{ Params: { worldId: string } }>("/api/v1/worlds/:worldId", async (request, reply) => {
    const index = store.state.worlds.findIndex((item) => item.id === request.params.worldId);
    const world = store.state.worlds[index];
    if (!world) return notFound(reply, "World not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, world.campaignId, "world.delete");
    if (allowed !== true) return allowed;
    const affected: Record<string, number> = {};
    for (const collection of ["worldRecords", "worldRelations", "scenes", "actors", "items", "journals", "handouts", "encounters", "aiMemory"] as const) {
      let count = 0;
      for (const record of store.state[collection]) {
        if (record.campaignId !== world.campaignId || record.worldId !== world.id) continue;
        record.worldId = undefined;
        record.updatedAt = nowIso();
        count += 1;
      }
      affected[collection] = count;
    }
    store.state.worlds.splice(index, 1);
    const userId = currentUserId(store, request.headers)!;
    appendServerAuditLog(store, userId, { campaignId: world.campaignId, action: "world.delete", targetType: "world", targetId: world.id, before: world, after: { deleted: true, detachedRecords: affected } });
    store.save();
    broadcast(createEvent({ campaignId: world.campaignId, type: "world.deleted", actorUserId: userId, targetId: world.id, payload: world }));
    return { ...world, detachedRecords: affected };
  });

  app.get<{ Params: { campaignId: string }; Querystring: { worldId?: string; kind?: string; lifecycle?: string } }>("/api/v1/campaigns/:campaignId/world-records", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "world.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const canManage = canCampaign(store, userId, request.params.campaignId, "world.update");
    return store.state.worldRecords
      .filter((record) => record.campaignId === request.params.campaignId)
      .filter((record) => canManage || record.visibility === "public")
      .filter((record) => !request.query.worldId || record.worldId === request.query.worldId)
      .filter((record) => !request.query.kind || record.kind === request.query.kind)
      .filter((record) => !request.query.lifecycle || record.lifecycle === request.query.lifecycle)
      .sort((left, right) => left.kind.localeCompare(right.kind) || left.name.localeCompare(right.name));
  });

  app.post<{ Params: { campaignId: string }; Body: WorldRecordMutationBody }>("/api/v1/campaigns/:campaignId/world-records", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "world.create");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "World record creation requires an Idempotency-Key header");
    const campaign = store.state.campaigns.find((candidate) => candidate.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const revision = requireExpectedRevision(reply, { resourceType: "campaign", resourceId: campaign.id, currentUpdatedAt: campaign.updatedAt, expectedUpdatedAt: request.body?.expectedCampaignUpdatedAt, current: campaign, label: "Campaign" });
    if (revision !== true) return revision;
    const normalized = normalizeWorldRecordMutation(store, request.params.campaignId, request.body ?? {}, true);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const userId = currentUserId(store, request.headers)!;
    const changedAt = nextRevisionTimestamp(campaign.updatedAt);
    const record: WorldRecord = { id: createId("wrec"), campaignId: campaign.id, ...normalized.value, createdByUserId: userId, updatedByUserId: userId, createdAt: changedAt, updatedAt: changedAt };
    applyWorldRecordLifecycleTimestamps(record, record.lifecycle, changedAt);
    store.state.worldRecords.push(record);
    campaign.updatedAt = changedAt;
    appendServerAuditLog(store, userId, { campaignId: campaign.id, action: "world.record.create", targetType: "world_record", targetId: record.id, after: record });
    store.save();
    broadcast(createEvent({ campaignId: campaign.id, type: "world.updated", actorUserId: userId, targetId: record.id, payload: record }));
    broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    return reply.code(201).send(record);
  });

  app.patch<{ Params: { recordId: string }; Body: WorldRecordMutationBody }>("/api/v1/world-records/:recordId", async (request, reply) => {
    const record = store.state.worldRecords.find((candidate) => candidate.id === request.params.recordId);
    if (!record) return notFound(reply, "World record not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, record.campaignId, "world.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "World record updates require an Idempotency-Key header");
    const revision = requireExpectedRevision(reply, { resourceType: "world_record", resourceId: record.id, currentUpdatedAt: record.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: record, label: "World record" });
    if (revision !== true) return revision;
    const normalized = normalizeWorldRecordMutation(store, record.campaignId, request.body ?? {}, false);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    if (Object.keys(normalized.value).length === 0) return badRequest(reply, "At least one world record field must be updated");
    const before = structuredClone(record);
    const changedAt = nextRevisionTimestamp(record.updatedAt);
    Object.assign(record, normalized.value, { updatedByUserId: currentUserId(store, request.headers)!, updatedAt: changedAt });
    if (normalized.value.lifecycle) applyWorldRecordLifecycleTimestamps(record, normalized.value.lifecycle, changedAt);
    appendServerAuditLog(store, record.updatedByUserId, { campaignId: record.campaignId, action: "world.record.update", targetType: "world_record", targetId: record.id, before, after: record });
    store.save();
    broadcast(createEvent({ campaignId: record.campaignId, type: "world.updated", actorUserId: record.updatedByUserId, targetId: record.id, payload: record }));
    return record;
  });

  app.post<{ Params: { recordId: string }; Body: { lifecycle?: unknown; expectedUpdatedAt?: unknown } }>("/api/v1/world-records/:recordId/lifecycle", async (request, reply) => {
    const record = store.state.worldRecords.find((candidate) => candidate.id === request.params.recordId);
    if (!record) return notFound(reply, "World record not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, record.campaignId, "world.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "World record lifecycle changes require an Idempotency-Key header");
    const revision = requireExpectedRevision(reply, { resourceType: "world_record", resourceId: record.id, currentUpdatedAt: record.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: record, label: "World record" });
    if (revision !== true) return revision;
    const lifecycle = normalizeWorldRecordLifecycle(request.body?.lifecycle);
    if (!lifecycle) return badRequest(reply, "World record lifecycle must be draft, active, inactive, resolved, or archived");
    const before = structuredClone(record);
    const changedAt = nextRevisionTimestamp(record.updatedAt);
    record.lifecycle = lifecycle;
    record.updatedAt = changedAt;
    record.updatedByUserId = currentUserId(store, request.headers)!;
    applyWorldRecordLifecycleTimestamps(record, lifecycle, changedAt);
    appendServerAuditLog(store, record.updatedByUserId, { campaignId: record.campaignId, action: "world.record.lifecycle", targetType: "world_record", targetId: record.id, before, after: record });
    store.save();
    broadcast(createEvent({ campaignId: record.campaignId, type: "world.updated", actorUserId: record.updatedByUserId, targetId: record.id, payload: record }));
    return record;
  });

  app.delete<{ Params: { recordId: string }; Querystring: { expectedUpdatedAt?: string } }>("/api/v1/world-records/:recordId", async (request, reply) => {
    const index = store.state.worldRecords.findIndex((candidate) => candidate.id === request.params.recordId);
    const record = store.state.worldRecords[index];
    if (!record) return notFound(reply, "World record not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, record.campaignId, "world.delete");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "World record deletion requires an Idempotency-Key header");
    const revision = requireExpectedRevision(reply, { resourceType: "world_record", resourceId: record.id, currentUpdatedAt: record.updatedAt, expectedUpdatedAt: request.query.expectedUpdatedAt, current: record, label: "World record" });
    if (revision !== true) return revision;
    const relations = store.state.worldRelations.filter((relation) => relation.sourceRecordId === record.id || relation.targetRecordId === record.id);
    store.state.worldRecords.splice(index, 1);
    store.state.worldRelations = store.state.worldRelations.filter((relation) => !relations.includes(relation));
    const userId = currentUserId(store, request.headers)!;
    appendServerAuditLog(store, userId, { campaignId: record.campaignId, action: "world.record.delete", targetType: "world_record", targetId: record.id, before: record, after: { deleted: true, deletedRelationIds: relations.map((relation) => relation.id) } });
    store.save();
    broadcast(createEvent({ campaignId: record.campaignId, type: "world.deleted", actorUserId: userId, targetId: record.id, payload: { record, deletedRelationIds: relations.map((relation) => relation.id) } }));
    return { record, deletedRelationIds: relations.map((relation) => relation.id) };
  });

  app.get<{ Params: { campaignId: string }; Querystring: { recordId?: string; worldId?: string } }>("/api/v1/campaigns/:campaignId/world-relations", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "world.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const canManage = canCampaign(store, userId, request.params.campaignId, "world.update");
    const readableRecordIds = new Set(store.state.worldRecords.filter((record) => record.campaignId === request.params.campaignId && (canManage || record.visibility === "public")).map((record) => record.id));
    return store.state.worldRelations
      .filter((relation) => relation.campaignId === request.params.campaignId)
      .filter((relation) => canManage || relation.visibility === "public")
      .filter((relation) => readableRecordIds.has(relation.sourceRecordId) && readableRecordIds.has(relation.targetRecordId))
      .filter((relation) => !request.query.recordId || relation.sourceRecordId === request.query.recordId || relation.targetRecordId === request.query.recordId)
      .filter((relation) => !request.query.worldId || relation.worldId === request.query.worldId)
      .sort((left, right) => left.type.localeCompare(right.type) || left.id.localeCompare(right.id));
  });

  app.post<{ Params: { campaignId: string }; Body: WorldRelationMutationBody }>("/api/v1/campaigns/:campaignId/world-relations", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "world.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "World relation creation requires an Idempotency-Key header");
    const campaign = store.state.campaigns.find((candidate) => candidate.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const revision = requireExpectedRevision(reply, { resourceType: "campaign", resourceId: campaign.id, currentUpdatedAt: campaign.updatedAt, expectedUpdatedAt: request.body?.expectedCampaignUpdatedAt, current: campaign, label: "Campaign" });
    if (revision !== true) return revision;
    const normalized = normalizeWorldRelationMutation(store, campaign.id, request.body ?? {}, true);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    if (store.state.worldRelations.some((candidate) => candidate.campaignId === campaign.id && candidate.sourceRecordId === normalized.value.sourceRecordId && candidate.targetRecordId === normalized.value.targetRecordId && candidate.type === normalized.value.type)) return conflict(reply, "This typed world relation already exists");
    const userId = currentUserId(store, request.headers)!;
    const changedAt = nextRevisionTimestamp(campaign.updatedAt);
    const relation: WorldRelation = { id: createId("wrel"), campaignId: campaign.id, ...normalized.value, createdByUserId: userId, updatedByUserId: userId, createdAt: changedAt, updatedAt: changedAt };
    store.state.worldRelations.push(relation);
    campaign.updatedAt = changedAt;
    appendServerAuditLog(store, userId, { campaignId: campaign.id, action: "world.relation.create", targetType: "world_relation", targetId: relation.id, after: relation });
    store.save();
    broadcast(createEvent({ campaignId: campaign.id, type: "world.updated", actorUserId: userId, targetId: relation.id, payload: relation }));
    broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    return reply.code(201).send(relation);
  });

  app.patch<{ Params: { relationId: string }; Body: WorldRelationMutationBody }>("/api/v1/world-relations/:relationId", async (request, reply) => {
    const relation = store.state.worldRelations.find((candidate) => candidate.id === request.params.relationId);
    if (!relation) return notFound(reply, "World relation not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, relation.campaignId, "world.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "World relation updates require an Idempotency-Key header");
    const revision = requireExpectedRevision(reply, { resourceType: "world_relation", resourceId: relation.id, currentUpdatedAt: relation.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: relation, label: "World relation" });
    if (revision !== true) return revision;
    const normalized = normalizeWorldRelationMutation(store, relation.campaignId, request.body ?? {}, false, relation);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    if (Object.keys(normalized.value).length === 0) return badRequest(reply, "At least one world relation field must be updated");
    const merged = { ...relation, ...normalized.value };
    if (store.state.worldRelations.some((candidate) => candidate.id !== relation.id && candidate.campaignId === relation.campaignId && candidate.sourceRecordId === merged.sourceRecordId && candidate.targetRecordId === merged.targetRecordId && candidate.type === merged.type)) {
      return conflict(reply, "This typed world relation already exists");
    }
    const before = structuredClone(relation);
    Object.assign(relation, normalized.value, { updatedByUserId: currentUserId(store, request.headers)!, updatedAt: nextRevisionTimestamp(relation.updatedAt) });
    appendServerAuditLog(store, relation.updatedByUserId, { campaignId: relation.campaignId, action: "world.relation.update", targetType: "world_relation", targetId: relation.id, before, after: relation });
    store.save();
    broadcast(createEvent({ campaignId: relation.campaignId, type: "world.updated", actorUserId: relation.updatedByUserId, targetId: relation.id, payload: relation }));
    return relation;
  });

  app.delete<{ Params: { relationId: string }; Querystring: { expectedUpdatedAt?: string } }>("/api/v1/world-relations/:relationId", async (request, reply) => {
    const index = store.state.worldRelations.findIndex((candidate) => candidate.id === request.params.relationId);
    const relation = store.state.worldRelations[index];
    if (!relation) return notFound(reply, "World relation not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, relation.campaignId, "world.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "World relation deletion requires an Idempotency-Key header");
    const revision = requireExpectedRevision(reply, { resourceType: "world_relation", resourceId: relation.id, currentUpdatedAt: relation.updatedAt, expectedUpdatedAt: request.query.expectedUpdatedAt, current: relation, label: "World relation" });
    if (revision !== true) return revision;
    store.state.worldRelations.splice(index, 1);
    const userId = currentUserId(store, request.headers)!;
    appendServerAuditLog(store, userId, { campaignId: relation.campaignId, action: "world.relation.delete", targetType: "world_relation", targetId: relation.id, before: relation, after: { deleted: true } });
    store.save();
    broadcast(createEvent({ campaignId: relation.campaignId, type: "world.deleted", actorUserId: userId, targetId: relation.id, payload: relation }));
    return relation;
  });
}
