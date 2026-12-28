/** Actor records, claims and transfers. */
import { dndSpellEffects } from "@open-tabletop/api-contracts/dnd-spell-effects";
import {
  type Actor, type CharacterTransfer, createEvent, createTimestamped, type Dnd5eLootData, type EngineEvent, nowIso,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID, DND5E_LOOT_DATA_KEY, dnd5eLootData, endDnd5eSrdConcentration, endDnd5eSrdPotionEffects,
  dnd5eSrdMonsterDefenseUpdate, parseDnd5eSrdActorManagedData,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import type { Dnd5eSrdConcentrationEndBody } from "./ai-threads.js";
import { changedRecordRoots } from "./app-values.js";
import {
  actorPayloadForUser, canCampaign, canReadActorPrivateData, canUpdateActorForUser, characterAudienceChange,
} from "./campaign-record-access.js";
import { broadcastActorUpdated } from "./campaign-record-write.js";
import {
  characterOfferIsAuthorized, type CharacterTransferCreateBody, type CharacterTransferResolutionBody, characterTransfersForReader,
  isCharacterClaimManager, resolveCharacterTransferRequest,
} from "./campaign-snapshot.js";
import { campaignCharacterClaimRoster, characterClaimOption } from "./character-claims.js";
import { syncDnd5eSrdEffectLifecycleToCombat } from "./combat-actor-sync.js";
import { combatPayloadForUser } from "./combat-payloads.js";
import { activeDndLifecycleReferencesActor, combatActionReferencesActor } from "./combat-rules.js";
import { isDeclarativeSystem } from "./declarative-system-host.js";
import { assertDeclarativeSystemRecord, resolvePinnedDeclarativeSystem } from "./declarative-system-state.js";
import { migrateDnd5eSrdStoredArmorClassIntent } from "./dnd-armor-class-intent.js";
import { DND_CHARACTER_REVIEW_DATA_KEY } from "./dnd-character-review.js";
import { dndControlledCreatureEntries } from "./dnd-controlled-creatures.js";
import { clearPotionMarkers, potionTrackerRevision } from "./potion-tracker.js";
import { dndRulesMutationUndoDescriptor, rememberRulesMutation } from "./recent-history.js";
import { findRegisteredSystem } from "./registries.js";
import {
  currentUserId, requireCampaignActiveOrganization, requireCampaignPermission, requireCampaignPermissionForUser, requireUser,
} from "./request-access.js";
import { type EngineEventDispatchOptions, readPreparedPreview, stageRequestEventsUntilDurableSave } from "./request-durability.js";
import {
  type ActorPatchBody, actorPatchFromBody, DND_RAW_ACTOR_MANAGED_DATA_ROOTS, dndManagedDataBoundaryError,
  dndRawActorCombatVitalsRoots, rawPatchManualOverrideReason,
} from "./request-patches.js";
import { advanceCampaignAggregateRevision, requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord, isStringRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { refersToMapVideo } from "./scene-payloads.js";
import { appendServerAuditLog } from "./server-audit.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";
import { campaignActorOwnerUserId } from "./system-actor-access.js";
import { DEFAULT_SYSTEM_ID } from "./system-catalog.js";
import { isDisabledUser } from "./user-profile.js";

export interface ActorRouteDependencies {
  store: StateStore;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
}

export function registerActorRoutes(
  app: FastifyInstance,
  { store, broadcast }: ActorRouteDependencies,
): void {
  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/actors", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    return store.state.actors.filter((item) => item.campaignId === request.params.campaignId).map((actor) => actorPayloadForUser(store, userId, actor));
  });

  app.post<{ Params: { campaignId: string }; Body: Partial<Actor> }>("/api/v1/campaigns/:campaignId/actors", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.create");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const worldId = typeof request.body.worldId === "string" ? request.body.worldId : undefined;
    if (worldId && !store.state.worlds.some((world) => world.id === worldId && world.campaignId === request.params.campaignId)) {
      return badRequest(reply, "Actor worldId must reference a world in the same campaign");
    }
    const ownerUserId = campaignActorOwnerUserId(store, request.params.campaignId, request.body.ownerUserId);
    if (!ownerUserId.ok) return badRequest(reply, ownerUserId.error);
    if (refersToMapVideo(store, request.params.campaignId, request.body.imageAssetId)) return badRequest(reply, "Choose an image for actor art");
    if (request.body.data !== undefined && !isRecord(request.body.data)) return badRequest(reply, "Actor data must be an object");
    const systemId = request.body.systemId ?? store.state.campaigns.find((campaign) => campaign.id === request.params.campaignId)?.defaultSystemId ?? DEFAULT_SYSTEM_ID;
    if (!findRegisteredSystem(store.state, systemId)) return badRequest(reply, "Actor systemId must reference an installed system");
    const definition = isDeclarativeSystem(store.state, systemId) ? resolvePinnedDeclarativeSystem(store.state, request.params.campaignId, systemId).manifest.definition : undefined;
    const actor = createTimestamped("act", { campaignId: request.params.campaignId, worldId, systemId, ownerUserId: ownerUserId.value, type: request.body.type ?? definition?.actorTypes[0] ?? "character", name: request.body.name ?? "New Actor", imageAssetId: request.body.imageAssetId, data: request.body.data ?? structuredClone(definition?.actorDefaults ?? { hp: { current: 10, max: 10 }, attributes: {} }), permissions: request.body.permissions ?? {} }) satisfies Actor;
    assertDeclarativeSystemRecord(store.state, "actors", actor);
    if (actor.systemId === DND_5E_SRD_SYSTEM_ID) {
      const validationError = dndManagedDataBoundaryError(parseDnd5eSrdActorManagedData(actor));
      if (validationError) return badRequest(reply, validationError);
    }
    store.state.actors.push(actor);
    migrateDnd5eSrdStoredArmorClassIntent(store.state, { actorIds: [actor.id], initiatedByUserId: userId });
    const campaign = advanceCampaignAggregateRevision(store, actor.campaignId);
    store.save();
    broadcast(createEvent({ campaignId: actor.campaignId, type: "actor.created", targetId: actor.id, payload: actor }));
    if (campaign) broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    return actorPayloadForUser(store, userId, actor);
  });

  app.get<{ Params: { actorId: string } }>("/api/v1/actors/:actorId", async (request, reply) => {
    const actor = store.state.actors.find((item) => item.id === request.params.actorId);
    if (!actor) return notFound(reply, "Actor not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, actor.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    return actorPayloadForUser(store, currentUserId(store, request.headers)!, actor);
  });

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/character-claims", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "actor.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const canManage = isCharacterClaimManager(store, campaignId, userId);
    const roster = campaignCharacterClaimRoster(store.state, campaignId, canManage ? userId : undefined);
    if (!canManage && (!store.state.members.some((member) => member.campaignId === campaignId && member.userId === userId && member.role === "player")
      || !canCampaign(store, userId, campaignId, "actor.updateOwned") || !canCampaign(store, userId, campaignId, "scene.read") || !canCampaign(store, userId, campaignId, "token.read")
      || roster.some(({ actor }) => actor.ownerUserId === userId))) return [];
    return roster.filter(({ actor, eligible }) => canManage
      ? (eligible || actor.characterClaimOffered) && canReadActorPrivateData(store, userId, campaignId, actor)
      : eligible && characterOfferIsAuthorized(store, actor))
      .map(({ actor }) => characterClaimOption(actor));
  });

  app.post<{ Params: { campaignId: string; actorId: string }; Body: { expectedUpdatedAt: string; offered: boolean } }>("/api/v1/campaigns/:campaignId/actors/:actorId/claim-offer", async (request, reply) => {
    const { campaignId, actorId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "actor.update");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    if (!isCharacterClaimManager(store, campaignId, userId)) return forbidden(reply, "Only a GM who manages actors and tokens can offer a character");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Character offers require an Idempotency-Key header");
    const entry = campaignCharacterClaimRoster(store.state, campaignId, userId).find(({ actor }) => actor.id === actorId);
    if (!entry) return notFound(reply, "Character not found");
    const { actor, eligible } = entry;
    if (!canReadActorPrivateData(store, userId, campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
    const revision = requireExpectedRevision(reply, { resourceType: "actor", resourceId: actor.id, currentUpdatedAt: actor.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: characterClaimOption(actor), label: "Character" });
    if (revision !== true) return revision;
    if (typeof request.body?.offered !== "boolean") return badRequest(reply, "Choose whether to offer the character");
    if (request.body.offered && !eligible) return conflict(reply, "Choose an unassigned character or one you own, with an available token on the active scene and no pending transfer");
    actor.characterClaimOffered = request.body.offered;
    if (request.body.offered) actor.characterClaimOfferedByUserId = userId;
    else delete actor.characterClaimOfferedByUserId;
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
    appendServerAuditLog(store, userId, { campaignId, action: "actor.claim.offer", targetType: "actor", targetId: actor.id, after: { offered: actor.characterClaimOffered } });
    store.save();
    stageRequestEventsUntilDurableSave(request, () => broadcastActorUpdated(broadcast, actor));
    return characterClaimOption(actor);
  });

  app.post<{ Params: { campaignId: string; actorId: string }; Body: { expectedUpdatedAt: string } }>("/api/v1/campaigns/:campaignId/actors/:actorId/claim", async (request, reply) => {
    const { campaignId, actorId } = request.params;
    for (const permission of ["actor.read", "actor.updateOwned", "scene.read", "token.read"] as const) {
      const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, permission);
      if (allowed !== true) return allowed;
    }
    const userId = currentUserId(store, request.headers)!;
    if (!store.state.members.some((member) => member.campaignId === campaignId && member.userId === userId && member.role === "player")) return forbidden(reply, "Only a campaign player can claim a character");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Claiming a character requires an Idempotency-Key header");
    const roster = campaignCharacterClaimRoster(store.state, campaignId);
    const entry = roster.find(({ actor }) => actor.id === actorId);
    if (!entry?.eligible || !entry.landingToken || !characterOfferIsAuthorized(store, entry.actor)) return conflict(reply, "This character is no longer available to claim");
    if (roster.some(({ actor }) => actor.ownerUserId === userId)) return conflict(reply, "You already own a character in this campaign");
    const { actor, tokens, landingToken } = entry;
    const revision = requireExpectedRevision(reply, { resourceType: "actor", resourceId: actor.id, currentUpdatedAt: actor.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: characterClaimOption(actor), label: "Character" });
    if (revision !== true) return revision;

    const audienceChange = characterAudienceChange(store, actor, userId);
    actor.ownerUserId = userId;
    delete actor.characterClaimOffered;
    delete actor.characterClaimOfferedByUserId;
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
    for (const token of tokens) {
      token.ownerUserIds = [userId];
      token.updatedAt = nextRevisionTimestamp(token.updatedAt);
    }
    appendServerAuditLog(store, userId, { campaignId, action: "actor.claim", targetType: "actor", targetId: actor.id, after: { ownerUserId: userId, tokenIds: tokens.map((token) => token.id) } });
    store.save();
    stageRequestEventsUntilDurableSave(request, () => {
      broadcast(createEvent({ campaignId, type: "actor.updated", targetId: actor.id, payload: actor }), audienceChange);
      for (const token of tokens) broadcast(createEvent({ campaignId, type: "token.updated", actorUserId: userId, targetId: token.id, payload: token }));
    });
    return { actorId, sceneId: landingToken.sceneId, tokenId: landingToken.id };
  });

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/character-transfers", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    return characterTransfersForReader(store, userId, request.params.campaignId);
  });

  app.post<{ Params: { campaignId: string; actorId: string }; Body: CharacterTransferCreateBody }>("/api/v1/campaigns/:campaignId/actors/:actorId/transfers", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Character transfer creation requires an Idempotency-Key header");
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, request.params.campaignId);
    if (activeOrganization !== true) return activeOrganization;
    const actor = store.state.actors.find((item) => item.id === request.params.actorId && item.campaignId === request.params.campaignId);
    if (!actor) return notFound(reply, "Actor not found");
    const canManage = canCampaign(store, userId, actor.campaignId, "actor.update");
    const canTransferOwned = actor.ownerUserId === userId && canCampaign(store, userId, actor.campaignId, "actor.updateOwned");
    if (!canManage && !canTransferOwned) return forbidden(reply, "Only the current character owner or a campaign actor manager can initiate a transfer");
    const revision = requireExpectedRevision(reply, { resourceType: "actor", resourceId: actor.id, currentUpdatedAt: actor.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: actorPayloadForUser(store, userId, actor), label: "Actor" });
    if (revision !== true) return revision;
    const toUserId = normalizeNonEmptyString(request.body?.toUserId);
    if (!toUserId) return badRequest(reply, "Character transfer toUserId must be a non-empty string");
    if (toUserId === actor.ownerUserId) return badRequest(reply, "Character transfer recipient already owns this actor");
    const recipient = store.state.members.find((member) => member.campaignId === actor.campaignId && member.userId === toUserId && member.role !== "plugin" && member.role !== "ai_assistant");
    const recipientUser = store.state.users.find((candidate) => candidate.id === toUserId && !isDisabledUser(candidate));
    if (!recipient || !recipientUser) return badRequest(reply, "Character transfer recipient must be an active member of the same campaign");
    if (store.state.characterTransfers.some((transfer) => transfer.actorId === actor.id && transfer.status === "pending")) {
      return conflict(reply, "This actor already has a pending character transfer");
    }
    const transfer = createTimestamped("charxfer", { campaignId: actor.campaignId, actorId: actor.id, fromUserId: actor.ownerUserId, toUserId, initiatedByUserId: userId, actorUpdatedAt: actor.updatedAt, status: "pending" as const }) satisfies CharacterTransfer;
    store.state.characterTransfers.push(transfer);
    appendServerAuditLog(store, userId, { campaignId: actor.campaignId, action: "actor.transfer.request", targetType: "character_transfer", targetId: transfer.id, after: { actorId: actor.id, fromUserId: actor.ownerUserId, toUserId, actorUpdatedAt: actor.updatedAt } });
    store.save();
    broadcast(createEvent({ campaignId: actor.campaignId, type: "character.transfer.created", actorUserId: userId, targetId: transfer.id, payload: transfer }));
    return reply.code(201).send({ transfer });
  });

  app.post<{ Params: { campaignId: string; transferId: string }; Body: CharacterTransferResolutionBody }>("/api/v1/campaigns/:campaignId/character-transfers/:transferId/accept", async (request, reply) => resolveCharacterTransferRequest(store, broadcast, request, reply, "accepted"));

  app.post<{ Params: { campaignId: string; transferId: string }; Body: CharacterTransferResolutionBody }>("/api/v1/campaigns/:campaignId/character-transfers/:transferId/decline", async (request, reply) => resolveCharacterTransferRequest(store, broadcast, request, reply, "declined"));

  app.post<{ Params: { campaignId: string; transferId: string }; Body: CharacterTransferResolutionBody }>("/api/v1/campaigns/:campaignId/character-transfers/:transferId/cancel", async (request, reply) => resolveCharacterTransferRequest(store, broadcast, request, reply, "cancelled"));

  app.patch<{ Params: { actorId: string }; Body: ActorPatchBody }>("/api/v1/actors/:actorId", async (request, reply) => {
    const actor = store.state.actors.find((item) => item.id === request.params.actorId);
    if (!actor) return notFound(reply, "Actor not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, actor.campaignId);
    if (activeOrganization !== true) return activeOrganization;
    const canUpdate = canCampaign(store, userId, actor.campaignId, "actor.update");
    const canUpdateOwned = actor.ownerUserId === userId && canCampaign(store, userId, actor.campaignId, "actor.updateOwned");
    if (!canUpdate && !canUpdateOwned) return forbidden(reply, "Missing permission: actor.update");
    const actorRevision = requireExpectedRevision(reply, { resourceType: "actor", resourceId: actor.id, currentUpdatedAt: actor.updatedAt, expectedUpdatedAt: request.body.expectedUpdatedAt, current: actorPayloadForUser(store, userId, actor), label: "Actor" });
    if (actorRevision !== true) return actorRevision;
    const manualOverrideReason = rawPatchManualOverrideReason(request.body.manualOverrideReason);
    if (!manualOverrideReason.ok) return badRequest(reply, manualOverrideReason.error);
    const updatesAccessControl = request.body.ownerUserId !== undefined || request.body.permissions !== undefined;
    if (refersToMapVideo(store, actor.campaignId, request.body.imageAssetId)) return badRequest(reply, "Choose an image for actor art");
    if (updatesAccessControl && !canUpdate) return forbidden(reply, "Only a campaign actor manager can change actor access control");
    if (updatesAccessControl && !canReadActorPrivateData(store, userId, actor.campaignId, actor)) {
      return forbidden(reply, "Missing permission: actor.readPrivate");
    }
    const requestedWorldId = request.body.worldId === null ? undefined : request.body.worldId;
    if (requestedWorldId && !store.state.worlds.some((world) => world.id === requestedWorldId && world.campaignId === actor.campaignId)) {
      return badRequest(reply, "Actor worldId must reference a world in the same campaign");
    }
    if (request.body.data !== undefined && !isRecord(request.body.data)) return badRequest(reply, "Actor data must be an object");
    const changedDataRoots = request.body.data === undefined ? [] : changedRecordRoots(actor.data, request.body.data);
    const armorClassRoots = changedDataRoots.filter((root) => root === "armorClass" || root === "armorClassIntent" || root === "armorClassReview");
    const resultingActorType = request.body.type ?? actor.type;
    if ((actor.systemId === DND_5E_SRD_SYSTEM_ID || request.body.systemId === DND_5E_SRD_SYSTEM_ID) && resultingActorType !== "monster" && armorClassRoots.length > 0) {
      return reply.code(409).send({ error: "conflict", code: "calculation_override_route_required", message: "Character Armor Class is derived. Create or clear a reasoned armor-class calculation override instead of patching stored Armor Class data.", resourceType: "actor", resourceId: actor.id, managedRoots: armorClassRoots });
    }
    if (changedDataRoots.includes(DND_CHARACTER_REVIEW_DATA_KEY)) {
      return reply.code(409).send({ error: "conflict", code: "character_review_route_required", message: "D&D character review state can only be changed through the character review routes", resourceType: "actor", resourceId: actor.id, managedRoots: [DND_CHARACTER_REVIEW_DATA_KEY] });
    }
    const combatVitalsRoots = (actor.systemId === DND_5E_SRD_SYSTEM_ID || request.body.systemId === DND_5E_SRD_SYSTEM_ID) && request.body.data !== undefined
      ? dndRawActorCombatVitalsRoots(actor.data, request.body.data)
      : [];
    if (combatVitalsRoots.length > 0) {
      return reply.code(409).send({
        error: "conflict",
        code: "combat_vitals_route_required",
        message: "D&D Hit Points, death saves, and lifecycle state can only be changed through an authoritative rules mutation route",
        resourceType: "actor",
        resourceId: actor.id,
        managedRoots: combatVitalsRoots,
      });
    }
    const dndManagedRoots = actor.systemId === DND_5E_SRD_SYSTEM_ID || request.body.systemId === DND_5E_SRD_SYSTEM_ID ? [...(request.body.systemId !== undefined && request.body.systemId !== actor.systemId ? ["systemId"] : []), ...(request.body.type !== undefined && request.body.type !== actor.type ? ["type"] : []), ...changedDataRoots.filter((root) => DND_RAW_ACTOR_MANAGED_DATA_ROOTS.has(root))] : [];
    const uniqueDndManagedRoots = [...new Set(dndManagedRoots)].sort();
    if (uniqueDndManagedRoots.length > 0) {
      if (!manualOverrideReason.value) {
        return reply.code(409).send({ error: "conflict", code: "rules_managed_patch_requires_review", message: `Rules-managed D&D actor fields require a reviewed mutation route or a campaign-manager manual override: ${uniqueDndManagedRoots.join(", ")}`, resourceType: "actor", resourceId: actor.id, managedRoots: uniqueDndManagedRoots });
      }
      if (!canUpdate) return forbidden(reply, "Only a campaign actor manager can manually override rules-managed D&D actor fields");
    }
    const patch = actorPatchFromBody(request.body);
    const defenseRequest = request.body.refreshMonsterDefenses;
    if (defenseRequest !== undefined) {
      if (!canUpdate || !canReadActorPrivateData(store, userId, actor.campaignId, actor)) {
        return forbidden(reply, "Updating monster defenses requires actor.update and access to the sheet.");
      }
      if (!opaqueHeaderText(request.headers["idempotency-key"]) ||
          Object.keys(request.body).some(key => key !== "expectedUpdatedAt" && key !== "refreshMonsterDefenses") ||
          !isRecord(defenseRequest) || defenseRequest.confirm !== true ||
          Object.keys(defenseRequest).some(key => key !== "expectedUserId" && key !== "confirm")) {
        return badRequest(reply, "Confirm the defense update with a separate keyed request.");
      }
      if (defenseRequest.expectedUserId !== userId) return forbidden(reply, "The active account changed. Review the sheet again.");
      const update = dnd5eSrdMonsterDefenseUpdate(actor);
      const monster = actor.data.monster;
      if (!update || !isRecord(monster) || !isRecord(monster.statBlock)) {
        return conflict(reply, "No matching SRD defense update is available. Review the sheet again.");
      }
      patch.data = { ...actor.data, monster: { ...monster, statBlock: { ...monster.statBlock, ...update } } };
    }
    const ending = request.body.endPotionEffect;
    if (ending !== undefined) {
      if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
      if (actor.systemId !== DND_5E_SRD_SYSTEM_ID || !opaqueHeaderText(request.headers["idempotency-key"]) ||
          Object.keys(request.body).some(key => key !== "expectedUpdatedAt" && key !== "endPotionEffect") ||
          !isRecord(ending) || ending.confirm !== true || typeof ending.id !== "string" || !ending.id || ending.id.length > 4096 ||
          (ending.expectedCombatUpdatedAt !== undefined && (typeof ending.expectedCombatUpdatedAt !== "string" || !Number.isFinite(Date.parse(ending.expectedCombatUpdatedAt)))) ||
          Object.keys(ending).some(key => !["id", "confirm", "expectedUserId", "expectedCombatUpdatedAt"].includes(key))) {
        return badRequest(reply, "Confirm one D&D potion or spell effect with a separate keyed request.");
      }
      if (ending.expectedUserId !== userId) return forbidden(reply, "The active account changed. Review the sheet again.");
      const result = endDnd5eSrdPotionEffects(actor.data, { id: ending.id });
      if (!result.ended.length) return conflict(reply, "That effect is no longer active. Check the sheet again.");
      const trackerRevision = potionTrackerRevision(store, actor, result.data);
      if (trackerRevision && trackerRevision !== ending.expectedCombatUpdatedAt) return conflict(reply, "Combat changed. Refresh and review the potion effect again.");
      patch.data = result.data;
    }
    if (request.body.ownerUserId !== undefined) {
      const ownerUserId = campaignActorOwnerUserId(store, actor.campaignId, request.body.ownerUserId);
      if (!ownerUserId.ok) return badRequest(reply, ownerUserId.error);
      patch.ownerUserId = ownerUserId.value;
    }
    const candidateActor = { ...structuredClone(actor), ...patch } as Actor;
    if (patch.systemId !== undefined && !findRegisteredSystem(store.state, candidateActor.systemId)) return badRequest(reply, "Actor systemId must reference an installed system");
    assertDeclarativeSystemRecord(store.state, "actors", candidateActor);
    if ((patch.data !== undefined || request.body.systemId === DND_5E_SRD_SYSTEM_ID) && candidateActor.systemId === DND_5E_SRD_SYSTEM_ID) {
      const validationError = dndManagedDataBoundaryError(parseDnd5eSrdActorManagedData(candidateActor), Boolean(manualOverrideReason.value));
      if (validationError) return badRequest(reply, validationError);
    }
    const previousUpdatedAt = actor.updatedAt;
    const audienceChange = characterAudienceChange(store, actor, candidateActor.ownerUserId, patch.permissions);
    const updatedAt = nextRevisionTimestamp(actor.updatedAt);
    const endedSpell = ending !== undefined && dndSpellEffects(actor.data).some(effect => effect.id === ending.id);
    const publishTracker = ending === undefined ? undefined : clearPotionMarkers({ store, broadcast }, userId, [{ actor, data: candidateActor.data }]);
    Object.assign(actor, patch, { updatedAt });
    if (defenseRequest !== undefined) appendServerAuditLog(store, userId, {
      campaignId: actor.campaignId, action: "actor.monsterDefensesUpdated", targetType: "actor", targetId: actor.id,
      before: { updatedAt: previousUpdatedAt }, after: { updatedAt },
    });
    if (ending !== undefined) appendServerAuditLog(store, userId, {
      campaignId: actor.campaignId, action: endedSpell ? "actor.spellEnded" : "actor.potionEnded", targetType: "actor", targetId: actor.id,
      before: { updatedAt: previousUpdatedAt }, after: { updatedAt },
    });
    if (uniqueDndManagedRoots.length > 0) {
      appendServerAuditLog(store, userId, { campaignId: actor.campaignId, action: "actor.dndManualOverride", targetType: "actor", targetId: actor.id, before: { updatedAt: previousUpdatedAt, managedRoots: uniqueDndManagedRoots }, after: { updatedAt, managedRoots: uniqueDndManagedRoots, reason: manualOverrideReason.value } });
    }
    store.save();
    publishTracker?.();
    broadcast(createEvent({ campaignId: actor.campaignId, type: "actor.updated", targetId: actor.id, payload: actor }), audienceChange);
    return actorPayloadForUser(store, userId, actor);
  });

  app.post<{ Params: { actorId: string }; Body: Dnd5eSrdConcentrationEndBody }>("/api/v1/actors/:actorId/concentration/end", async (request, reply) => {
    const actor = store.state.actors.find((item) => item.id === request.params.actorId);
    if (!actor) return notFound(reply, "Actor not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, actor.campaignId);
    if (activeOrganization !== true) return activeOrganization;
    if (!canUpdateActorForUser(store, userId, actor)) return forbidden(reply, "Missing permission: actor.update");
    if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
    if (actor.systemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Concentration lifecycle is only available for D&D 5e SRD actors");
    const body = request.body ?? {};
    if (body.prepare !== undefined && typeof body.prepare !== "boolean") return badRequest(reply, "prepare must be true or false");
    if (body.reason !== undefined && (typeof body.reason !== "string" || body.reason.trim().length > 500)) return badRequest(reply, "reason must be a string of 500 characters or fewer");
    const idempotencyKey = opaqueHeaderText(request.headers["idempotency-key"]);
    if (!idempotencyKey) return badRequest(reply, `${body.prepare === true ? "Preparing" : "Ending"} concentration requires an Idempotency-Key header`);

    const linkedControlledCreatures = dndControlledCreatureEntries(store.state, actor.campaignId).filter(({ record }) => record.status === "active" && record.concentration?.sourceActorId === actor.id);
    if (linkedControlledCreatures.length > 0) {
      return conflict(reply, "End this concentration through the controlled-creature concentration workflow so every linked actor and token is cleaned up atomically");
    }

    const campaignActors = store.state.actors.filter((candidate) => candidate.campaignId === actor.campaignId && candidate.systemId === DND_5E_SRD_SYSTEM_ID);
    const lifecycle = endDnd5eSrdConcentration(campaignActors, actor.id);
    if (!lifecycle.ended) return conflict(reply, "Actor is not concentrating");

    const affectedActors = lifecycle.actorUpdates.flatMap((update) => {
      const affected = store.state.actors.find((candidate) => candidate.id === update.actorId && candidate.campaignId === actor.campaignId);
      return affected ? [affected] : [];
    });
    if (affectedActors.length !== lifecycle.actorUpdates.length) return conflict(reply, "A concentration-linked actor no longer exists");
    for (const affected of affectedActors) {
      if (!canUpdateActorForUser(store, userId, affected)) return forbidden(reply, "A linked character requires actor.update permission. Ask the GM to end concentration.");
      if (!canReadActorPrivateData(store, userId, affected.campaignId, affected)) return forbidden(reply, "A linked character requires actor.readPrivate permission. Ask the GM to end concentration.");
    }
    const affectedCombats = store.state.combats
      .filter((combat) => combat.campaignId === actor.campaignId && combat.active)
      .flatMap((combat) => {
        const after = structuredClone(combat);
        return syncDnd5eSrdEffectLifecycleToCombat(after, lifecycle) ? [{ combat, after }] : [];
      });
    if (affectedCombats.length > 1) return conflict(reply, "Concentration cleanup found multiple active combats; end the extra combat before reviewing this change");
    if (affectedCombats.length > 0 && !canCampaign(store, userId, actor.campaignId, "combat.manage")) return forbidden(reply, "Missing permission: combat.manage");

    const reason = body.reason?.trim() || "voluntary";
    const actorUpdatedAt = Object.fromEntries(affectedActors.map((affected) => [affected.id, affected.updatedAt]));
    const combatUpdatedAt = Object.fromEntries(affectedCombats.map(({ combat }) => [combat.id, combat.updatedAt]));
    const resolutionHash = hashStableJson({ actorUpdates: lifecycle.actorUpdates, combats: affectedCombats.map(({ after }) => after) });
    if (body.prepare === true) {
      return { status: "ready", actor: actorPayloadForUser(store, userId, actor), concentrationEnded: true, review: { reason, actorUpdates: lifecycle.actorUpdates, combatUpdates: affectedCombats.map(({ combat, after }) => ({ combatId: combat.id, before: combatPayloadForUser(store, userId, combat), after: combatPayloadForUser(store, userId, after) })), changes: lifecycle.changes }, preparation: { preparedPreviewKey: idempotencyKey, actorId: actor.id, request: { reason }, revisions: { actorUpdatedAt, combatUpdatedAt }, resolutionHash } };
    }

    const preparedPreviewKey = normalizeNonEmptyString(body.preparedPreviewKey);
    if (!preparedPreviewKey) return badRequest(reply, "Concentration cleanup must commit a preparedPreviewKey from a reviewed preview");
    if (!isStringRecord(body.expectedActorUpdatedAt) || !isStringRecord(body.expectedCombatUpdatedAt)) return badRequest(reply, "Exact actor and combat revisions are required");
    const previewPath = `/api/v1/actors/${actor.id}/concentration/end`;
    const reviewed = readPreparedPreview(store, request.headers, { userId, key: preparedPreviewKey, path: previewPath });
    if ("reason" in reviewed) return conflict(reply, `Prepared concentration cleanup is ${reviewed.reason}; review it again`);
    const storedPreview = reviewed.value;
    if (!isRecord(storedPreview) || storedPreview.status !== "ready" || !isRecord(storedPreview.preparation)) return conflict(reply, "Prepared concentration cleanup is not ready to apply");
    const preparation = storedPreview.preparation;
    if (preparation.preparedPreviewKey !== preparedPreviewKey || preparation.actorId !== actor.id || !isRecord(preparation.request) || !isRecord(preparation.revisions) || !isStringRecord(preparation.revisions.actorUpdatedAt) || !isStringRecord(preparation.revisions.combatUpdatedAt) || typeof preparation.resolutionHash !== "string") return conflict(reply, "Prepared concentration cleanup is invalid; review it again");
    if (hashStableJson(body.expectedActorUpdatedAt) !== hashStableJson(preparation.revisions.actorUpdatedAt) || hashStableJson(body.expectedCombatUpdatedAt) !== hashStableJson(preparation.revisions.combatUpdatedAt)) return conflict(reply, "Concentration cleanup revisions do not match the reviewed preview");
    if (reason !== normalizeNonEmptyString(preparation.request.reason)) return conflict(reply, "Concentration cleanup reason changed after review; review it again");
    if (hashStableJson(actorUpdatedAt) !== hashStableJson(preparation.revisions.actorUpdatedAt) || hashStableJson(combatUpdatedAt) !== hashStableJson(preparation.revisions.combatUpdatedAt)) {
      return conflict(reply, "Concentration state changed after review; review it again");
    }
    if (resolutionHash !== preparation.resolutionHash) return conflict(reply, "Concentration consequences changed after review; review them again");

    const actorRoots = affectedActors.map((affected) => ({ actorId: affected.id, before: { data: structuredClone(affected.data), revision: affected.updatedAt }, afterRevision: "" }));
    const combatRoot = affectedCombats[0] ? { combatId: affectedCombats[0].combat.id, before: structuredClone(affectedCombats[0].combat), afterRevision: "" } : undefined;
    const updatedActors: Actor[] = [];
    for (const update of lifecycle.actorUpdates) {
      const updatedActor = store.state.actors.find((candidate) => candidate.id === update.actorId && candidate.campaignId === actor.campaignId)!;
      updatedActor.data = update.after;
      updatedActor.updatedAt = nextRevisionTimestamp(updatedActor.updatedAt);
      updatedActors.push(updatedActor);
    }
    const updatedCombats = affectedCombats.map(({ combat, after }) => {
      const priorRevision = combat.updatedAt;
      Object.assign(combat, after);
      combat.updatedAt = nextRevisionTimestamp(priorRevision);
      return combat;
    });
    for (const root of actorRoots) root.afterRevision = store.state.actors.find((candidate) => candidate.id === root.actorId)!.updatedAt;
    if (combatRoot) combatRoot.afterRevision = affectedCombats[0]!.combat.updatedAt;
    const mutation = rememberRulesMutation(store.state, {
      campaignId: actor.campaignId, kind: "concentration", preparedPreviewKey, committedByUserId: userId,
      roots: { actors: actorRoots, items: [], ...(combatRoot ? { combat: combatRoot } : {}) },
    });
    appendServerAuditLog(store, userId, { campaignId: actor.campaignId, action: "actor.concentrationEnded", targetType: "actor", targetId: actor.id, before: { actorUpdatedAt, combatUpdatedAt }, after: { reason, updatedActorCount: lifecycle.actorUpdates.length, removedEffectCount: lifecycle.changes.reduce((total, change) => total + change.removedEffectIds.length, 0), removedConditionCount: lifecycle.changes.reduce((total, change) => total + change.removedConditionIds.length, 0), preparedPreviewKey, rulesMutationId: mutation.id } });
    appendServerAuditLog(store, userId, { campaignId: actor.campaignId, action: "dnd.rulesMutationCommitted", targetType: "actor", targetId: actor.id, after: { rulesMutationId: mutation.id, preparedPreviewKey, kind: mutation.kind } });
    store.save();
    stageRequestEventsUntilDurableSave(request, () => {
      for (const updatedActor of updatedActors) broadcastActorUpdated(broadcast, updatedActor);
      for (const combat of updatedCombats) {
        broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
      }
    });
    return { actor: actorPayloadForUser(store, userId, actor), concentrationEnded: true, updatedActors: updatedActors.map((updatedActor) => actorPayloadForUser(store, userId, updatedActor)), updatedCombats: updatedCombats.map((combat) => combatPayloadForUser(store, userId, combat)), rulesMutationId: mutation.id, undo: dndRulesMutationUndoDescriptor(mutation) };
  });

  app.delete<{ Params: { actorId: string } }>("/api/v1/actors/:actorId", async (request, reply) => {
    const index = store.state.actors.findIndex((item) => item.id === request.params.actorId);
    const actor = store.state.actors[index];
    if (!actor) return notFound(reply, "Actor not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, actor.campaignId, "actor.delete");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const controlledCreatureDependency = dndControlledCreatureEntries(store.state, actor.campaignId).find(({ actor: dependentActor, record }) => dependentActor.id !== actor.id && record.status === "active" && (
      record.source.actorId === actor.id
      || record.controllerActorId === actor.id
      || record.linkedActorId === actor.id
      || record.concentration?.sourceActorId === actor.id
      || (record.initiative.mode === "shared" && record.initiative.sourceActorId === actor.id)
    ));
    if (controlledCreatureDependency) {
      return conflict(reply, `Actor is required by active controlled creature ${controlledCreatureDependency.actor.name}; end that lifecycle before deleting this actor`);
    }
    const effectDependency = store.state.actors.find((candidate) => candidate.id !== actor.id && candidate.campaignId === actor.campaignId && activeDndLifecycleReferencesActor(candidate, actor.id));
    if (effectDependency) {
      return conflict(reply, `Actor is required by an active effect or concentration on ${effectDependency.name}; end that lifecycle before deleting this actor`);
    }
    const changedAt = nowIso();
    const audienceChange = characterAudienceChange(store, actor);
    store.state.actors.splice(index, 1);
    let tokenCount = 0;
    let itemCount = 0;
    let combatantCount = 0;
    let combatActionCount = 0;
    let releasedLootClaimCount = 0;
    const detachedItemIds = new Set<string>();
    const changedCombatIds = new Set<string>();
    for (const token of store.state.tokens) {
      if (token.actorId !== actor.id) continue;
      token.actorId = undefined;
      token.updatedAt = changedAt;
      tokenCount += 1;
    }
    for (const item of store.state.items) {
      let itemChanged = false;
      if (item.actorId === actor.id) {
        item.actorId = undefined;
        detachedItemIds.add(item.id);
        itemCount += 1;
        itemChanged = true;
      }
      const loot = dnd5eLootData(item);
      if (loot?.status === "claimed" && loot.claimedForActorId === actor.id) {
        item.data = { ...item.data, [DND5E_LOOT_DATA_KEY]: { version: 1, combatId: loot.combatId, rewardId: loot.rewardId, status: "available" } satisfies Dnd5eLootData };
        releasedLootClaimCount += 1;
        itemChanged = true;
      }
      if (itemChanged) item.updatedAt = changedAt;
    }
    const removedCharacterTransfers = store.state.characterTransfers.filter((transfer) => transfer.actorId === actor.id).length;
    store.state.characterTransfers = store.state.characterTransfers.filter((transfer) => transfer.actorId !== actor.id);
    const removedCalculationOverrides = store.state.calculationOverrides.filter((override) => override.actorId === actor.id).length;
    store.state.calculationOverrides = store.state.calculationOverrides.filter((override) => override.actorId !== actor.id);
    const removedPendingAdvancements = store.state.pendingAdvancements.filter((advancement) => advancement.actorId === actor.id).length;
    store.state.pendingAdvancements = store.state.pendingAdvancements.filter((advancement) => advancement.actorId !== actor.id);
    store.state.characterHistories = store.state.characterHistories.filter((row) => row.actorId !== actor.id);
    store.state.detectionChecks = store.state.detectionChecks.filter((row) => row.actorId !== actor.id);
    for (const combat of store.state.combats) {
      let combatChanged = false;
      for (const combatant of combat.combatants) {
        if (combatant.actorId !== actor.id) continue;
        combatant.actorId = undefined;
        combatantCount += 1;
        combatChanged = true;
      }
      if (combat.actions) {
        const retainedActions = combat.actions.filter((action) => !combatActionReferencesActor(action, actor.id));
        const removedActions = combat.actions.length - retainedActions.length;
        if (removedActions > 0) {
          combat.actions = retainedActions;
          combatActionCount += removedActions;
          combatChanged = true;
        }
      }
      if (combatChanged) {
        combat.updatedAt = changedAt;
        changedCombatIds.add(combat.id);
      }
    }
    const removedDndRulesMutations = store.state.dndRulesMutations.filter((mutation) => mutation.status === "applied" && (
      mutation.roots.actors.some((root) => root.actorId === actor.id)
      || mutation.roots.items.some((root) => detachedItemIds.has(root.itemId))
      || Boolean(mutation.roots.combat && changedCombatIds.has(mutation.roots.combat.combatId))
    )).length;
    store.state.dndRulesMutations = store.state.dndRulesMutations.filter((mutation) => mutation.status !== "applied" || (
      !mutation.roots.actors.some((root) => root.actorId === actor.id)
      && !mutation.roots.items.some((root) => detachedItemIds.has(root.itemId))
      && !(mutation.roots.combat && changedCombatIds.has(mutation.roots.combat.combatId))
    ));
    const updatedJournals = store.state.journals.filter((journal) => {
      if (journal.campaignId !== actor.campaignId) return false;
      const visibleToActorIds = journal.visibleToActorIds.filter((id) => id !== actor.id);
      const links = (journal.links ?? []).filter((link) => link.targetType !== "actor" || link.targetId !== actor.id);
      if (visibleToActorIds.length === journal.visibleToActorIds.length && links.length === (journal.links ?? []).length) return false;
      journal.visibleToActorIds = visibleToActorIds;
      journal.links = links;
      journal.updatedBy = userId;
      journal.updatedAt = changedAt;
      return true;
    });
    const updatedHandouts = store.state.handouts.filter((handout) => {
      if (handout.campaignId !== actor.campaignId) return false;
      const visibleToActorIds = (handout.visibleToActorIds ?? []).filter((id) => id !== actor.id);
      if (visibleToActorIds.length === (handout.visibleToActorIds ?? []).length) return false;
      handout.visibleToActorIds = visibleToActorIds;
      handout.updatedBy = userId;
      handout.updatedAt = changedAt;
      return true;
    });
    const updatedEncounters = store.state.encounters.filter((encounter) => encounter.campaignId === actor.campaignId && encounter.partyActorIds?.includes(actor.id));
    for (const encounter of updatedEncounters) {
      encounter.partyActorIds = encounter.partyActorIds?.filter((id) => id !== actor.id);
      encounter.updatedAt = changedAt;
    }
    appendServerAuditLog(store, userId, { campaignId: actor.campaignId, action: "actor.delete", targetType: "actor", targetId: actor.id, before: actor, after: { deleted: true, detachedTokens: tokenCount, detachedItems: itemCount, detachedCombatants: combatantCount, removedCombatActions: combatActionCount, releasedLootClaims: releasedLootClaimCount, removedCharacterTransfers, removedCalculationOverrides, removedPendingAdvancements, removedDndRulesMutations, updatedJournals: updatedJournals.length, updatedHandouts: updatedHandouts.length, updatedEncounters: updatedEncounters.length } });
    store.save();
    broadcast(createEvent({ campaignId: actor.campaignId, type: "actor.deleted", actorUserId: userId, targetId: actor.id, payload: actor }), audienceChange);
    for (const encounter of updatedEncounters) {
      broadcast(createEvent({ campaignId: encounter.campaignId, type: "encounter.updated", actorUserId: userId, targetId: encounter.id, payload: encounter }));
    }
    for (const journal of updatedJournals) {
      broadcast(createEvent({ campaignId: journal.campaignId, type: "journal.updated", actorUserId: userId, targetId: journal.id, payload: journal }));
    }
    for (const handout of updatedHandouts) {
      broadcast(createEvent({ campaignId: handout.campaignId, type: "handout.updated", actorUserId: userId, targetId: handout.id, payload: handout }));
    }
    return actor;
  });
}
