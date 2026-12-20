import { createEvent, createTimestamped, nowIso, type Actor, type Encounter, type PermissionName } from "@open-tabletop/core";
import type { EncounterThreatSelection, SystemManifest } from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import { campaignIdForScene, canReadEncounter, encounterPayloadForUser, visibleEncountersForUser } from "./campaign-record-access.js";
import { saveCampaignRecord } from "./campaign-record-write.js";
import type { ContentRouteDependencies } from "./campaign-route-types.js";
import { normalizedEncounterThreatSelections } from "./encounter-selections.js";
import { findRegisteredSystem } from "./registries.js";
import { advanceCampaignAggregateRevision, requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, notFound } from "./route-errors.js";
import { isRecord, normalizeBoundedText, normalizedStringIds, opaqueHeaderText } from "./route-input.js";
import type { StateStore } from "./store.js";
import { encounterPlanForSystem, encounterThreatsForSystem, hasSystemRuntimeCapability } from "./system-catalog.js";

type NormalizedEncounterPatch = Partial<Pick<Encounter,
  "name" | "summary" | "tokenIds" | "difficulty" | "worldId" | "systemId" | "partyActorIds" | "threats"
>>;
type EncounterPatchBody = Omit<NormalizedEncounterPatch, "worldId"> & { worldId?: string | null };

export function registerEncounterRoutes(app: FastifyInstance, dependencies: ContentRouteDependencies) {
  const { store, broadcast, requireCampaignPermission, currentUserId, requireUser, requireCampaignActiveOrganization } = dependencies;

  function saveNewEncounter(campaignId: string, userId: string, value: NormalizedEncounterPatch) {
    const encounter = createTimestamped("enc", {
      campaignId, worldId: value.worldId, systemId: value.systemId,
      name: value.name!, summary: value.summary!, tokenIds: value.tokenIds ?? [],
      difficulty: value.difficulty, partyActorIds: value.partyActorIds, threats: value.threats
    }) satisfies Encounter;
    store.state.encounters.push(encounter);
    const campaign = advanceCampaignAggregateRevision(store, campaignId);
    saveCampaignRecord(dependencies, userId, encounter, {
      action: "encounter.create", targetType: "encounter", event: "encounter.created", after: encounter
    });
    if (campaign) broadcast(createEvent({ campaignId, type: "campaign.updated", actorUserId: userId, targetId: campaignId, payload: campaign }));
    return encounter;
  }

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/encounters", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    return visibleEncountersForUser(store, userId, request.params.campaignId);
  });

  app.post<{ Params: { campaignId: string }; Body: Partial<Encounter> }>("/api/v1/campaigns/:campaignId/encounters", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const normalized = normalizeEncounterPatch(store, request.params.campaignId, request.body ?? {}, true);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const userId = currentUserId(store, request.headers)!;
    const encounter = saveNewEncounter(request.params.campaignId, userId, normalized.value);
    return encounterPayloadForUser(store, userId, encounter);
  });

  app.get<{ Params: { encounterId: string } }>("/api/v1/encounters/:encounterId", async (request, reply) => {
    const encounter = store.state.encounters.find((item) => item.id === request.params.encounterId);
    if (!encounter) return notFound(reply, "Encounter not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, encounter.campaignId);
    if (activeOrganization !== true) return activeOrganization;
    if (!canReadEncounter(store, userId, encounter)) return notFound(reply, "Encounter not found");
    return encounterPayloadForUser(store, userId, encounter);
  });

  app.patch<{ Params: { encounterId: string }; Body: EncounterPatchBody }>("/api/v1/encounters/:encounterId", async (request, reply) => {
    const encounter = store.state.encounters.find((item) => item.id === request.params.encounterId);
    if (!encounter) return notFound(reply, "Encounter not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, encounter.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const normalized = normalizeEncounterPatch(store, encounter.campaignId, request.body ?? {}, false, encounter);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const userId = currentUserId(store, request.headers)!;
    const before = {
      ...encounter, tokenIds: [...encounter.tokenIds],
      partyActorIds: encounter.partyActorIds?.slice(), threats: encounter.threats?.map((threat) => ({ ...threat }))
    };
    Object.assign(encounter, normalized.value, { updatedAt: nextRevisionTimestamp(encounter.updatedAt) });
    saveCampaignRecord(dependencies, userId, encounter, {
      action: "encounter.update", targetType: "encounter", event: "encounter.updated", before, after: encounter
    });
    return encounter;
  });

  app.delete<{ Params: { encounterId: string } }>("/api/v1/encounters/:encounterId", async (request, reply) => {
    const index = store.state.encounters.findIndex((item) => item.id === request.params.encounterId);
    const encounter = store.state.encounters[index];
    if (!encounter) return notFound(reply, "Encounter not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, encounter.campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const changedAt = nowIso();
    store.state.encounters.splice(index, 1);
    const updatedCombats = store.state.combats.filter((combat) => combat.campaignId === encounter.campaignId && combat.encounterId === encounter.id);
    const previouslyActive = updatedCombats.some((combat) => combat.active);
    for (const combat of updatedCombats) {
      combat.encounterId = undefined;
      combat.updatedAt = changedAt;
    }
    const updatedSessions = store.state.campaignSessions.filter((session) => session.campaignId === encounter.campaignId && session.encounterIds.includes(encounter.id));
    for (const session of updatedSessions) {
      session.encounterIds = session.encounterIds.filter((id) => id !== encounter.id);
      session.updatedAt = changedAt;
      session.updatedBy = userId;
    }
    saveCampaignRecord(dependencies, userId, encounter, {
      action: "encounter.delete", targetType: "encounter", event: "encounter.deleted",
      before: encounter, after: { deleted: true }, payload: { ...encounter, previouslyActive }
    });
    for (const combat of updatedCombats) {
      broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
    }
    for (const session of updatedSessions) {
      broadcast(createEvent({ campaignId: session.campaignId, type: "campaign.session.updated", actorUserId: userId, targetId: session.id, payload: session }));
    }
    return encounter;
  });

  app.get<{ Params: { campaignId: string; systemId: string } }>("/api/v1/campaigns/:campaignId/systems/:systemId/encounter-threats", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const system = findRegisteredSystem(store.state, request.params.systemId);
    if (!system) return notFound(reply, "System not found");
    return encounterThreatsForSystem(system.id);
  });

  app.post<{ Params: { campaignId: string; systemId: string }; Body: unknown }>("/api/v1/campaigns/:campaignId/systems/:systemId/encounter-plan", async (request, reply) => {
    const rawBody = request.body ?? {};
    const createEncounter = isRecord(rawBody) && rawBody.createEncounter === true;
    const permission: PermissionName = createEncounter ? "combat.manage" : "campaign.read";
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, permission);
    if (allowed !== true) return allowed;
    if (createEncounter) {
      if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Encounter creation requires an Idempotency-Key header");
      const campaign = store.state.campaigns.find((candidate) => candidate.id === request.params.campaignId);
      if (!campaign) return notFound(reply, "Campaign not found");
      const revision = requireExpectedRevision(reply, {
        resourceType: "campaign", resourceId: campaign.id, currentUpdatedAt: campaign.updatedAt,
        expectedUpdatedAt: isRecord(rawBody) ? rawBody.expectedUpdatedAt : undefined, current: campaign, label: "Campaign"
      });
      if (revision !== true) return revision;
    }
    const system = findRegisteredSystem(store.state, request.params.systemId);
    if (!system) return notFound(reply, "System not found");
    const normalizedBody = normalizeSystemEncounterPlanBody(store, request.params.campaignId, system, rawBody);
    if (!normalizedBody.ok) return badRequest(reply, normalizedBody.error);
    const body = normalizedBody.value;
    const party = partyActorsForSystem(store, request.params.campaignId, system.id, body.partyActorIds);
    const plan = encounterPlanForSystem(system.id, party, body.threats);
    if (!body.createEncounter) return { plan };
    const difficulty = plan.difficulty.charAt(0).toUpperCase() + plan.difficulty.slice(1);
    const normalized = normalizeEncounterPatch(store, request.params.campaignId, {
      name: body.name?.trim() || `${system.name} ${difficulty} Encounter`,
      summary: plan.summary, tokenIds: [], difficulty: plan.difficulty, systemId: system.id,
      partyActorIds: party.map((actor) => actor.id),
      threats: plan.threats.map(({ id, count }) => ({ id, count }))
    }, true);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const userId = currentUserId(store, request.headers)!;
    const encounter = saveNewEncounter(request.params.campaignId, userId, normalized.value);
    return { plan, encounter };
  });
}

function normalizeEncounterPatch(store: StateStore, campaignId: string, rawBody: unknown, create = false, existing?: Encounter): { ok: true; value: NormalizedEncounterPatch } | { ok: false; error: string } {
  if (!isRecord(rawBody)) return { ok: false, error: "Encounter body must be a JSON object" };
  const patch: NormalizedEncounterPatch = {};
  if (create || "name" in rawBody) {
    const name = normalizeBoundedText(rawBody.name ?? "New Encounter", 200);
    if (!name) return { ok: false, error: "Encounter name must be 1-200 characters" };
    patch.name = name;
  }
  if (create || "summary" in rawBody) {
    const summary = normalizeBoundedText(rawBody.summary ?? "", 20_000);
    if (summary === undefined) return { ok: false, error: "Encounter summary must be no longer than 20000 characters" };
    patch.summary = summary;
  }
  if ("difficulty" in rawBody) {
    if (rawBody.difficulty !== undefined && rawBody.difficulty !== null && typeof rawBody.difficulty !== "string") return { ok: false, error: "Encounter difficulty must be a string" };
    patch.difficulty = typeof rawBody.difficulty === "string" ? rawBody.difficulty.trim() || undefined : undefined;
  }
  if (create || "tokenIds" in rawBody) {
    const tokenIds = normalizedStringIds(rawBody.tokenIds, 500);
    if (!tokenIds) return { ok: false, error: "Encounter tokenIds must be an array of non-empty strings" };
    if (tokenIds.some((id) => {
      const token = store.state.tokens.find((item) => item.id === id);
      return !token || campaignIdForScene(store, token.sceneId) !== campaignId;
    })) {
      return { ok: false, error: "Encounter tokenIds must reference tokens in the same campaign" };
    }
    patch.tokenIds = tokenIds;
  }
  if ("worldId" in rawBody) {
    if (rawBody.worldId !== null && rawBody.worldId !== undefined && (typeof rawBody.worldId !== "string" || !store.state.worlds.some((world) => world.id === rawBody.worldId && world.campaignId === campaignId))) {
      return { ok: false, error: "Encounter worldId must reference a world in the same campaign" };
    }
    patch.worldId = typeof rawBody.worldId === "string" ? rawBody.worldId : undefined;
  }
  if ("systemId" in rawBody) {
    if (typeof rawBody.systemId !== "string" || rawBody.systemId.trim().length === 0) return { ok: false, error: "Encounter systemId must be a non-empty string" };
    const systemId = rawBody.systemId.trim();
    if (!findRegisteredSystem(store.state, systemId)) return { ok: false, error: "Encounter systemId must reference a registered system" };
    if (!hasSystemRuntimeCapability(systemId, "encounter-builder")) return { ok: false, error: "Encounter systemId must support encounter building" };
    patch.systemId = systemId;
  }
  const nextSystemId = patch.systemId ?? existing?.systemId;
  if ("partyActorIds" in rawBody) {
    if (!nextSystemId) return { ok: false, error: "Encounter partyActorIds require systemId" };
    const partyActorIds = normalizedEncounterPartyActorIds(store, campaignId, nextSystemId, rawBody.partyActorIds);
    if (!partyActorIds.ok) return partyActorIds;
    patch.partyActorIds = partyActorIds.value;
  }
  if ("threats" in rawBody) {
    if (!nextSystemId) return { ok: false, error: "Encounter threats require systemId" };
    const threats = normalizedEncounterThreatSelections(rawBody.threats, nextSystemId);
    if (!threats.ok) return threats;
    patch.threats = threats.value;
  }
  if (patch.systemId && existing?.systemId && patch.systemId !== existing.systemId) {
    const retainedParty = patch.partyActorIds ?? existing.partyActorIds;
    if (retainedParty) {
      const normalized = normalizedEncounterPartyActorIds(store, campaignId, patch.systemId, retainedParty);
      if (!normalized.ok) return normalized;
    }
    const retainedThreats = patch.threats ?? existing.threats;
    if (retainedThreats) {
      const normalized = normalizedEncounterThreatSelections(retainedThreats, patch.systemId);
      if (!normalized.ok) return normalized;
    }
  }
  return { ok: true, value: patch };
}

function normalizeSystemEncounterPlanBody(store: StateStore, campaignId: string, system: SystemManifest, rawBody: unknown): { ok: true; value: { partyActorIds?: string[]; threats: EncounterThreatSelection[]; createEncounter: boolean; name?: string } } | { ok: false; error: string } {
  if (!isRecord(rawBody)) return { ok: false, error: "Encounter plan body must be a JSON object" };
  if (rawBody.createEncounter !== undefined && typeof rawBody.createEncounter !== "boolean") return { ok: false, error: "createEncounter must be a boolean" };
  if (rawBody.name !== undefined && typeof rawBody.name !== "string") return { ok: false, error: "Encounter name must be a string" };
  const name = typeof rawBody.name === "string" ? normalizeBoundedText(rawBody.name, 200) : undefined;
  if (typeof rawBody.name === "string" && name === undefined) return { ok: false, error: "Encounter name must be no longer than 200 characters" };
  let partyActorIds: string[] | undefined;
  if (rawBody.partyActorIds !== undefined) {
    const normalized = normalizedEncounterPartyActorIds(store, campaignId, system.id, rawBody.partyActorIds);
    if (!normalized.ok) return normalized;
    partyActorIds = normalized.value;
  }
  const threats = normalizedEncounterThreatSelections(rawBody.threats, system.id);
  if (!threats.ok) return threats;
  return { ok: true, value: { partyActorIds, threats: threats.value, createEncounter: rawBody.createEncounter === true, name } };
}

function normalizedEncounterPartyActorIds(store: StateStore, campaignId: string, systemId: string, value: unknown): { ok: true; value: string[] } | { ok: false; error: string } {
  const actorIds = normalizedStringIds(value, 100);
  if (!actorIds) return { ok: false, error: "Encounter partyActorIds must be an array of non-empty strings" };
  if (actorIds.some((id) => !store.state.actors.some((actor) => actor.id === id && actor.campaignId === campaignId && actor.systemId === systemId && actor.type === "character"))) {
    return { ok: false, error: "Encounter partyActorIds must reference character actors from the same campaign and system" };
  }
  return { ok: true, value: actorIds };
}

function partyActorsForSystem(store: StateStore, campaignId: string, systemId: string, actorIds?: string[]): Actor[] {
  const selectedIds = actorIds === undefined ? undefined : new Set(actorIds);
  return store.state.actors.filter((actor) => actor.campaignId === campaignId && actor.systemId === systemId && actor.type === "character" && (!selectedIds || selectedIds.has(actor.id)));
}
