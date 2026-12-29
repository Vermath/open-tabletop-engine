/** Scene records, levels, edit history and fog presets. */
import { validSceneMix } from "@open-tabletop/api-contracts/audio-cue";
import {
  appendSceneActivationHistory, createEvent, createTimestamped, detachTokenReferences, TURN_MOVEMENT_KEY, type EngineEvent, type FogPreset, fogPresetFitsScene,
  type FogRegion, isSceneDaylight, isSceneWeather, type LightSource, nowIso, type PermissionName, type Scene,
  type SceneAnnotation, type SceneDuplicationRequest, type SceneDuplicationResult, type SceneLevelCommand, type Token,
  validSoundZones, validWallSight, type Wall,
} from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply } from "fastify";
import { AI_EDIT_SCENE_FOLDER } from "./ai-scene-drafts.js";
import { isPresentationImage } from "./ai-threads.js";
import {
  campaignIdForScene, canCampaign, canManageSceneSecrets, canReadActorPrivateData, canReadSceneRecord, readableScenesForUser,
} from "./campaign-record-access.js";
import { removeSceneRecords, sceneDeletionAuditSummary } from "./campaign-records.js";
import { removeChatMessages } from "./chat-routes.js";
import { doorManager, hasDoorAccess, validDoorAccess } from "./door-offers.js";
import { zonesError } from "./map-ambience.js";
import {
  currentUserId, requireCampaignActiveOrganization, requireCampaignPermission, requireCampaignPermissionForUser,
  requireScenePermission, requireUser,
} from "./request-access.js";
import { type EngineEventDispatchOptions, stageRequestEventsUntilDurableSave } from "./request-durability.js";
import {
  fogPresetRegionFromFog, normalizeAssetFolder, normalizeFogPresetName, normalizeSceneGridFields, normalizeScenePatch,
  type ScenePatchBody, sourceSceneForFogPreset, wallSightError,
} from "./request-patches.js";
import { advanceCampaignAggregateRevision, requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord, isStringRecord, opaqueHeaderText, stringFromRecord } from "./route-input.js";
import {
  commitPreparedSceneDuplication, prepareSceneDuplication, SceneDuplicationError, sceneDuplicationPreview,
} from "./scene-duplication.js";
import { reviewFogUndo } from "./scene-fog-undo.js";
import { foregroundFitsScene, prepareForegroundEdit } from "./scene-foreground.js";
import { applyLevelCommand, detachMapReferences } from "./scene-level-mutations.js";
import { fitsLevelArea } from "./scene-levels.js";
import { editMapPin } from "./scene-map-pins.js";
import { canManageMemory, configureMemory, resetChangedSurface } from "./scene-memory.js";
import { checkPhaseBudgets, phaseError, validPhases } from "./scene-phases.js";
import { canManageSceneMix, mixError, mixSourceError, sceneMixAvailable } from "./scene-mix.js";
import {
  activateSceneForCampaignSession, adjacentSceneMove, canManageLevels, canReadMapPinTarget, canSetSceneBackground, captureSceneEditSnapshot,
  compareScenesForDisplay, publicSceneEditHistory, requireSceneTacticalMutationGuard, resetSceneMapCalibration,
  SCENE_EDIT_HISTORY_LIMIT, SCENE_EDITABLE_PATCH_FIELDS, sceneAnnotationIsPublic, scenePayloadForUser, undoSceneEdit,
  withoutSceneEditHistory,
} from "./scene-payloads.js";
import {
  canManageForeground, rememberSceneSight, type TokenVisibilityCache, visibleTokensForUser, visionSnapshotForUser,
} from "./scene-sight.js";
import { exceedsSceneVisionBudget, MAX_SCENE_LIGHTS, MAX_SCENE_WALLS, SceneVisionBudgetError } from "./scene-vision-budget.js";
import { appendServerAuditLog } from "./server-audit.js";
import { cloneJsonValue, hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";
import { canManageTokenFaces } from "./token-faces.js";

export interface SceneRouteDependencies {
  store: StateStore;
  sendSceneRead: (reply: FastifyReply, userId: string, campaignId: string, read: (cache: TokenVisibilityCache) => object) => FastifyReply;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
}

export function registerSceneRoutes(
  app: FastifyInstance,
  { store, sendSceneRead, broadcast }: SceneRouteDependencies,
): void {
  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/scenes", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, request.params.campaignId);
    if (activeOrganization !== true) return activeOrganization;
    if (!canCampaign(store, userId, request.params.campaignId, "campaign.read")) return forbidden(reply, "Missing permission: campaign.read");
    return sendSceneRead(reply, userId, request.params.campaignId, (cache) =>
      readableScenesForUser(store, userId, request.params.campaignId).sort(compareScenesForDisplay)
        .map((scene) => scenePayloadForUser(store, userId, scene, cache)));
  });

  app.post<{ Params: { campaignId: string }; Body: Partial<Scene> }>("/api/v1/campaigns/:campaignId/scenes", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "scene.create");
    if (allowed !== true) return allowed;
    if (request.body.walls !== undefined && (!Array.isArray(request.body.walls) || request.body.walls.length > MAX_SCENE_WALLS || request.body.walls.some((wall) => !isRecord(wall)))) return badRequest(reply, `Scene walls must be an array of at most ${MAX_SCENE_WALLS} objects`);
    if (request.body.lights !== undefined && (!Array.isArray(request.body.lights) || request.body.lights.length > MAX_SCENE_LIGHTS || request.body.lights.some((light) => !isRecord(light)))) return badRequest(reply, `Scene lights must be an array of at most ${MAX_SCENE_LIGHTS} objects`);
    if (request.body.walls && !request.body.walls.every(validWallSight)) return badRequest(reply, wallSightError);
    if (exceedsSceneVisionBudget(request.body.walls ?? [], request.body.lights ?? [], [])) throw new SceneVisionBudgetError();
    if (request.body.weather !== undefined && !isSceneWeather(request.body.weather)) return badRequest(reply, "Scene weather needs a supported effect and intensity from 1 to 100");
    if (request.body.daylight !== undefined && !isSceneDaylight(request.body.daylight)) return badRequest(reply, "Scene daylight must be day, dusk or night");
    const gridFields = normalizeSceneGridFields(request.body);
    if (!gridFields.ok) return badRequest(reply, gridFields.error);
    const userId = currentUserId(store, request.headers);
    if (request.body.daylight !== undefined && !canManageSceneSecrets(store, userId!, request.params.campaignId)) return forbidden(reply, "Only a GM can change daylight.");
    if (request.body.scenePhases !== undefined) {
      const { campaignId } = request.params;
      if (!canManageSceneMix(store, userId!, campaignId)) return forbidden(reply, "Only a GM can prepare scene phases.");
      const { scenePhases, width = 1200, height = 800, fog = [], lights = [], walls = [] } = request.body;
      if (!validPhases(scenePhases, { width, height }) || !Array.isArray(fog) || !fog.every(isRecord)) return badRequest(reply, phaseError);
      if (!sceneMixAvailable(store, campaignId, scenePhases.flatMap((phase) => phase.mix))) return badRequest(reply, mixSourceError);
      checkPhaseBudgets({ fog, lights, walls }, scenePhases, []);
    }
    if (request.body.sceneMix !== undefined) {
      if (!canManageSceneMix(store, userId!, request.params.campaignId)) return forbidden(reply, "Only a GM can prepare a scene mix.");
      if (!validSceneMix(request.body.sceneMix)) return badRequest(reply, mixError);
      if (!sceneMixAvailable(store, request.params.campaignId, request.body.sceneMix)) return badRequest(reply, mixSourceError);
    }
    if (request.body.soundZones !== undefined) {
      if (!canManageSceneSecrets(store, userId!, request.params.campaignId)) return forbidden(reply, "Only a GM can place map sounds.");
      if (!validSoundZones(request.body.soundZones, { width: request.body.width ?? 1200, height: request.body.height ?? 800 })) {
        return badRequest(reply, zonesError);
      }
    }
    if (request.body.walls && hasDoorAccess(request.body)) {
      if (!doorManager(store, userId!, request.params.campaignId)) return forbidden(reply, "Only a GM can set door access.");
      if (!validDoorAccess(request.body.walls)) return badRequest(reply, "Invalid player door access.");
    }
    const worldId = typeof request.body.worldId === "string" ? request.body.worldId : undefined;
    if (worldId && !store.state.worlds.some((world) => world.id === worldId && world.campaignId === request.params.campaignId)) {
      return badRequest(reply, "Scene worldId must reference a world in the same campaign");
    }
    if (request.body.backgroundAssetId !== undefined && !canSetSceneBackground(store, userId!, request.params.campaignId, request.body.backgroundAssetId)) {
      return badRequest(reply, "Scene backgroundAssetId must reference an available image or uploaded video in the same campaign");
    }
    const campaignScenes = store.state.scenes.filter((scene) => scene.campaignId === request.params.campaignId);
    const shouldActivate = Boolean(request.body.active) || !campaignScenes.some((scene) => scene.active);
    if (shouldActivate && !canCampaign(store, userId!, request.params.campaignId, "scene.activate")) {
      return forbidden(reply, "Switching the table requires scene.activate");
    }
    const activatedAt = nowIso();
    const deactivatedSceneIds: string[] = [];
    if (shouldActivate) {
      for (const existingScene of campaignScenes) {
        if (existingScene.active) {
          deactivatedSceneIds.push(existingScene.id);
          existingScene.active = false;
          existingScene.updatedAt = activatedAt;
        }
      }
    }
    const scene = createTimestamped("scn", { campaignId: request.params.campaignId, worldId, name: request.body.name ?? "New Scene", width: request.body.width ?? 1200, height: request.body.height ?? 800, gridType: request.body.gridType ?? "square", gridSize: request.body.gridSize ?? 50, gridOrigin: gridFields.value.gridOrigin, visibilityMode: gridFields.value.visibilityMode, backgroundAssetId: request.body.backgroundAssetId, weather: request.body.weather, daylight: request.body.daylight, soundZones: request.body.soundZones?.length ? request.body.soundZones : undefined, sceneMix: request.body.sceneMix?.length ? request.body.sceneMix : undefined, scenePhases: request.body.scenePhases?.length ? request.body.scenePhases : undefined, folder: normalizeAssetFolder(request.body.folder), active: shouldActivate, sortOrder: request.body.sortOrder ?? campaignScenes.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1, fog: request.body.fog ?? [], fogHistory: [], walls: request.body.walls ?? [], lights: request.body.lights ?? [], annotations: request.body.annotations ?? [], difficultTerrain: request.body.difficultTerrain ?? [], coverOverrides: request.body.coverOverrides ?? [], metadata: request.body.metadata ?? {} }) satisfies Scene;
    if (scene.active) {
      appendSceneActivationHistory(scene, { activatedAt, activatedByUserId: userId, previousActiveSceneId: deactivatedSceneIds[0], deactivatedSceneIds, source: "create" });
    }
    store.state.scenes.push(scene);
    const campaign = advanceCampaignAggregateRevision(store, scene.campaignId);
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.created", targetId: scene.id, payload: scene }));
    if (campaign) broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    return { ...scene, campaignUpdatedAt: campaign?.updatedAt };
  });

  app.post<{ Params: { campaignId: string }; Body: unknown }>("/api/v1/campaigns/:campaignId/scene-duplications", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Scene duplication requires an Idempotency-Key header");
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "scene.create");
    if (allowed !== true) return allowed;
    const campaign = store.state.campaigns.find((candidate) => candidate.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    if (!isRecord(request.body)) return badRequest(reply, "Scene duplication payload must be an object");
    if (!Array.isArray(request.body.sources)) return badRequest(reply, "Scene duplication sources must be an array");
    if (request.body.dryRun !== undefined && typeof request.body.dryRun !== "boolean") return badRequest(reply, "Scene duplication dryRun must be a boolean");
    const sources: SceneDuplicationRequest["sources"] = [];
    for (const value of request.body.sources) {
      if (!isRecord(value) || typeof value.sceneId !== "string" || typeof value.expectedUpdatedAt !== "string" || (value.name !== undefined && typeof value.name !== "string")) {
        return badRequest(reply, "Each scene duplication source requires sceneId and expectedUpdatedAt, with an optional name");
      }
      const source = store.state.scenes.find((candidate) => candidate.id === value.sceneId && candidate.campaignId === campaign.id);
      if (!source) return notFound(reply, "Scene not found");
      if (source.foregroundTiles?.length && !canManageForeground(store, userId, campaign.id)) return forbidden(reply, "Duplicating scenes with foreground areas requires campaign.update and token.reveal");
      if (source.levels && !canManageLevels(store, userId, campaign.id)) return forbidden(reply, "Only the GM can copy linked floors");
      if (source.soundZones?.length && !canManageSceneSecrets(store, userId, campaign.id)) return forbidden(reply, "Only a GM can copy map sounds.");
      if ((source.sceneMix?.length || source.scenePhases?.length) && !canManageSceneMix(store, userId, campaign.id)) return forbidden(reply, "Only a GM can copy a prepared scene mix.");
      if (hasDoorAccess(source) && !doorManager(store, userId, campaign.id)) return forbidden(reply, "Only a GM can copy player door settings.");
      const readable = requireScenePermission(store, reply, request.headers, source, "scene.read");
      if (readable !== true) return readable;
      const revision = requireExpectedRevision(reply, { resourceType: "scene", resourceId: source.id, currentUpdatedAt: source.updatedAt, expectedUpdatedAt: value.expectedUpdatedAt, current: source, label: "Scene duplication source" });
      if (revision !== true) return revision;
      sources.push({ sceneId: source.id, expectedUpdatedAt: value.expectedUpdatedAt, ...(value.name !== undefined ? { name: value.name } : {}) });
    }
    const revision = requireExpectedRevision(reply, { resourceType: "campaign", resourceId: campaign.id, currentUpdatedAt: campaign.updatedAt, expectedUpdatedAt: request.body.expectedUpdatedAt, current: campaign, label: "Scene duplication" });
    if (revision !== true) return revision;
    if (typeof request.body.operationId !== "string") return badRequest(reply, "Scene duplication operationId is required");
    let prepared;
    try {
      prepared = prepareSceneDuplication(store.state, campaign.id, {
        operationId: request.body.operationId,
        expectedUpdatedAt: campaign.updatedAt,
        sources,
        dryRun: request.body.dryRun === true,
      });
    } catch (error) {
      if (error instanceof SceneDuplicationError) return reply.code(error.code === "scene_duplication_conflict" ? 409 : 400).send({ error: error.code, message: error.message });
      throw error;
    }
    const requiredPermissions: PermissionName[] = [
      ...(prepared.tokens.length > 0 ? ["token.read" as const, "token.create" as const] : []),
      ...(prepared.actors.length > 0 ? ["actor.read" as const, "actor.create" as const] : []),
      ...(prepared.items.length > 0 || prepared.calculationOverrides.length > 0 ? ["actor.update" as const] : []),
      ...(prepared.encounters.length > 0 ? ["combat.manage" as const] : []),
    ];
    for (const permission of requiredPermissions) {
      const permitted = requireCampaignPermissionForUser(store, reply, request.headers, userId, campaign.id, permission);
      if (permitted !== true) return permitted;
    }
    const sourceTokenIds = new Set(prepared.plan.copies.filter((copy) => copy.collection === "tokens").map((copy) => copy.sourceId));
    if (store.state.tokenFaceSets.some((set) => sourceTokenIds.has(set.tokenId)) && !canManageTokenFaces(store, userId, campaign.id)) {
      return forbidden(reply, "Ask a GM to copy scenes with private token art.");
    }
    const sourceTokens = store.state.tokens.filter((token) => sourceTokenIds.has(token.id));
    if (visibleTokensForUser(store, userId, campaign.id, sourceTokens).length !== sourceTokens.length) {
      return forbidden(reply, "Missing permission to read every token in the selected scene graph");
    }
    const sourceActorIds = new Set(prepared.plan.copies.filter((copy) => copy.collection === "actors").map((copy) => copy.sourceId));
    const hiddenActor = store.state.actors.find((actor) => sourceActorIds.has(actor.id) && !canReadActorPrivateData(store, userId, campaign.id, actor));
    if (hiddenActor) return forbidden(reply, `Missing actor.readPrivate permission for ${hiddenActor.name}`);
    if (request.body.dryRun === true) return sceneDuplicationPreview(prepared);

    let result: SceneDuplicationResult;
    try {
      result = commitPreparedSceneDuplication(store, prepared, userId);
    } catch (error) {
      if (error instanceof SceneDuplicationError) return reply.code(error.code === "scene_duplication_conflict" ? 409 : 400).send({ error: error.code, message: error.message });
      throw error;
    }
    stageRequestEventsUntilDurableSave(request, () => {
      for (const scene of result.scenes) broadcast(createEvent({ campaignId: campaign.id, type: "scene.created", actorUserId: userId, targetId: scene.id, payload: scene }));
      for (const token of result.tokens) broadcast(createEvent({ campaignId: campaign.id, type: "token.created", actorUserId: userId, targetId: token.id, payload: token }));
      for (const actor of result.actors) broadcast(createEvent({ campaignId: campaign.id, type: "actor.created", actorUserId: userId, targetId: actor.id, payload: actor }));
      for (const item of result.items) broadcast(createEvent({ campaignId: campaign.id, type: "item.created", actorUserId: userId, targetId: item.id, payload: item }));
      for (const encounter of result.encounters) broadcast(createEvent({ campaignId: campaign.id, type: "encounter.created", actorUserId: userId, targetId: encounter.id, payload: encounter }));
      if (result.campaign) broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: result.campaign }));
    });
    return reply.code(201).send(result);
  });

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/fog-presets", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "token.reveal");
    if (allowed !== true) return allowed;
    return store.state.fogPresets.filter((preset) => preset.campaignId === request.params.campaignId);
  });

  app.post<{ Params: { campaignId: string }; Body: { name?: string; description?: string; sceneId?: string; expectedSceneUpdatedAt?: string } }>("/api/v1/campaigns/:campaignId/fog-presets", async (request, reply) => {
    const body = request.body ?? {};
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "token.reveal");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Fog preset creation requires an Idempotency-Key header");
    const sourceScene = sourceSceneForFogPreset(store, request.params.campaignId, body.sceneId);
    if (!sourceScene) return notFound(reply, "Source scene not found");
    const sourceRevision = requireExpectedRevision(reply, { resourceType: "scene", resourceId: sourceScene.id, currentUpdatedAt: sourceScene.updatedAt, expectedUpdatedAt: body.expectedSceneUpdatedAt, current: sourceScene, label: "Source scene" });
    if (sourceRevision !== true) return sourceRevision;
    if ((body.name !== undefined && typeof body.name !== "string") || (body.description !== undefined && typeof body.description !== "string")) return badRequest(reply, "Fog preset details must be text");
    const visible = sourceScene.fog.filter((region) => !region.hidden);
    if (visible.length === 0) return badRequest(reply, "Cannot save an empty fog preset");
    if (!fogPresetFitsScene(sourceScene, visible)) return badRequest(reply, "Check the source fog regions and map bounds before saving");
    const regions = visible.map(fogPresetRegionFromFog);
    const preset = createTimestamped("fogp", { campaignId: request.params.campaignId, name: normalizeFogPresetName(body.name, sourceScene), description: body.description?.trim() || undefined, sourceSceneId: sourceScene.id, regions, metadata: { regionCount: regions.length } }) satisfies FogPreset;
    store.state.fogPresets.push(preset);
    appendServerAuditLog(store, userId, { campaignId: request.params.campaignId, action: "scene.fogPreset.create", targetType: "fogPreset", targetId: preset.id, after: { sourceSceneId: sourceScene.id, regionCount: regions.length } });
    store.save();
    broadcast(createEvent({ campaignId: preset.campaignId, type: "fogPresets.updated", targetId: preset.campaignId, payload: { refreshRequired: true } }));
    return preset;
  });

  app.delete<{ Params: { campaignId: string; presetId: string } }>("/api/v1/campaigns/:campaignId/fog-presets/:presetId", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "token.reveal");
    if (allowed !== true) return allowed;
    const index = store.state.fogPresets.findIndex((preset) => preset.id === request.params.presetId && preset.campaignId === request.params.campaignId);
    if (index < 0) return notFound(reply, "Fog preset not found");
    const deleted = store.state.fogPresets.splice(index, 1)[0]!;
    appendServerAuditLog(store, userId, { campaignId: request.params.campaignId, action: "scene.fogPreset.delete", targetType: "fogPreset", targetId: deleted.id, before: { name: deleted.name, regionCount: deleted.regions.length } });
    store.save();
    broadcast(createEvent({ campaignId: deleted.campaignId, type: "fogPresets.updated", targetId: deleted.campaignId, payload: { refreshRequired: true } }));
    return deleted;
  });

  app.get<{ Params: { sceneId: string } }>("/api/v1/scenes/:sceneId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, campaignId);
    if (activeOrganization !== true) return activeOrganization;
    if (!canReadSceneRecord(store, userId, scene)) return notFound(reply, "Scene not found");
    return sendSceneRead(reply, userId, campaignId, (cache) => scenePayloadForUser(store, userId, scene, cache));
  });

  app.post<{ Params: { sceneId: string }; Body: SceneLevelCommand }>("/api/v1/scenes/:sceneId/levels", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((record) => record.id === request.params.sceneId);
    if (!scene) return notFound(reply, "Scene not found");
    const { campaignId } = scene;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, campaignId, "scene.read");
    if (allowed !== true) return allowed;
    if (!canReadSceneRecord(store, userId, scene)) return notFound(reply, "Scene not found");
    const manager = canManageLevels(store, userId, campaignId);
    const command = request.body;
    if (!command || !["connect", "remove", "travel", "undo"].includes(command.action) ||
      (command.action === "travel" && !Array.isArray(command.tokens))) return badRequest(reply, "Choose a valid level command");
    if (!manager && command.action !== "travel") return forbidden(reply, "Only the GM can edit passages or undo a crossing");
    const activates = command.action === "travel" ? command.activate : command.action === "undo" && scene.levels?.undo?.activated;
    if (activates && (!manager || !canCampaign(store, userId, campaignId, "scene.activate"))) return forbidden(reply, "Switching the table requires scene.activate");
    if ((command.action === "travel" || command.action === "undo") &&
      (!canCampaign(store, userId, campaignId, "token.move") || !canCampaign(store, userId, campaignId, "token.read"))) {
      return forbidden(reply, "Moving between floors requires token.read and token.move");
    }
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Level commands require an Idempotency-Key header");
    const revision = requireExpectedRevision(reply, { resourceType: "scene", resourceId: scene.id, label: "Scene",
      expectedUpdatedAt: command.expectedUpdatedAt, currentUpdatedAt: scene.updatedAt, current: scenePayloadForUser(store, userId, scene) });
    if (revision !== true) return revision;
    const result = applyLevelCommand({
      state: store.state, scene, manager,
      offers: manager ? [] : visionSnapshotForUser(store, userId, campaignId, scene).levelOffers ?? [],
      activate: (floor, at) => activateSceneForCampaignSession(store, floor, userId, at),
      remember: (floor, travellers) => rememberSceneSight(store, floor, travellers),
    }, command);
    if ("status" in result) {
      if (result.status === 403) return forbidden(reply, result.message);
      return result.status === 409 ? conflict(reply, result.message) : badRequest(reply, result.message);
    }
    appendServerAuditLog(store, userId, { campaignId, action: `scene.levels.${command.action}`, targetType: "scene",
      targetId: scene.id, before: result.before, after: result.after });
    store.save();
    // Neither the other floor's ID nor the travellers belong in a campaign-wide payload.
    broadcast(createEvent({ campaignId, type: "scene.levels.changed", targetId: campaignId, payload: { refreshRequired: true } }));
    return result.result;
  });

  app.patch<{ Params: { sceneId: string }; Body: ScenePatchBody }>("/api/v1/scenes/:sceneId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = currentUserId(store, request.headers);
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    if (isRecord(request.body) && "move" in request.body) {
      const move = request.body.move;
      if (Object.keys(request.body).some((key) => key !== "move" && key !== "expectedUpdatedAt") ||
        !isRecord(move) || Object.keys(move).some(key => !["direction", "neighborId", "expectedNeighborUpdatedAt"].includes(key)) ||
        (move.direction !== "up" && move.direction !== "down") || typeof move.neighborId !== "string" || !move.neighborId) {
        return badRequest(reply, "Move one scene up or down separately from other edits");
      }
      const ordered = store.state.scenes.filter(item => item.campaignId === campaignId).sort(compareScenesForDisplay);
      const index = ordered.indexOf(scene);
      const target = index + (move.direction === "up" ? -1 : 1);
      const neighbor = ordered[target];
      if (!neighbor || neighbor.id !== move.neighborId) return conflict(reply, "Scene order changed. Refresh the list and retry.");
      const plan = adjacentSceneMove(ordered, Math.min(index, target))
        .filter(item => item.scene === scene || item.scene === neighbor || item.scene.sortOrder !== item.sortOrder);
      for (const item of plan) {
        const permission = requireScenePermission(store, reply, request.headers, item.scene, "scene.update");
        if (permission !== true) return permission;
      }
      for (const [record, revision] of [[scene, request.body.expectedUpdatedAt], [neighbor, move.expectedNeighborUpdatedAt]] as const) {
        const guarded = requireSceneTacticalMutationGuard(request, reply, record, revision, "Moving a scene");
        if (guarded !== true) return guarded;
      }
      for (const { scene: record, sortOrder } of plan) {
        appendServerAuditLog(store, userId!, { campaignId, action: "scene.reorder", targetType: "scene",
          targetId: record.id, before: { sortOrder: record.sortOrder }, after: { sortOrder } });
        record.sortOrder = sortOrder;
        record.updatedAt = nextRevisionTimestamp(record.updatedAt);
      }
      store.save();
      for (const { scene: record } of plan) {
        broadcast(createEvent({ campaignId, type: "scene.updated", actorUserId: userId, targetId: record.id, payload: record }));
      }
      return scenePayloadForUser(store, userId!, scene);
    }
    if (isRecord(request.body) && "mapMemory" in request.body) {
      if (!canManageMemory(store, userId!, campaignId)) return forbidden(reply, "Only a GM can configure map memory");
      if (Object.keys(request.body).some((key) => key !== "mapMemory" && key !== "expectedUpdatedAt")) return badRequest(reply, "Change map memory separately from other scene settings");
      const guarded = requireSceneTacticalMutationGuard(request, reply, scene, request.body.expectedUpdatedAt, "Editing map memory");
      if (guarded !== true) return guarded;
      const result = configureMemory(store.state, scene, request.body.mapMemory);
      if (result.error) return badRequest(reply, result.error);
      scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
      appendServerAuditLog(store, userId!, { campaignId, action: result.reset ? "scene.memory.reset" : "scene.memory.configure",
        targetType: "scene", targetId: scene.id, before: { mode: result.previous }, after: { mode: result.mode } });
      store.save();
      broadcast(createEvent({ campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
      return scene;
    }
    if (isRecord(request.body) && "foregroundTile" in request.body) {
      if (!canManageForeground(store, userId!, campaignId)) return forbidden(reply, "Managing foreground areas requires campaign.update and token.reveal");
      if (Object.keys(request.body).some((key) => key !== "foregroundTile" && key !== "expectedUpdatedAt")) return badRequest(reply, "Edit one foreground area per request");
      const guarded = requireSceneTacticalMutationGuard(request, reply, scene, request.body.expectedUpdatedAt, "Editing the foreground");
      if (guarded !== true) return guarded;
      const edit = prepareForegroundEdit(scene, request.body.foregroundTile, (id) => store.state.assets.some((asset) => asset.id === id && asset.campaignId === campaignId && isPresentationImage(asset)));
      if ("error" in edit) return badRequest(reply, edit.error);
      const action = `scene.foreground.${edit.action}`;
      captureSceneEditSnapshot(scene, userId, action);
      scene.foregroundTiles = edit.tiles;
      scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
      appendServerAuditLog(store, userId!, { campaignId, action, targetType: "scene", targetId: scene.id, after: { tileId: edit.tileId, updatedAt: scene.updatedAt } });
      store.save();
      broadcast(createEvent({ campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
      return scene;
    }
    if (isRecord(request.body) && "mapPin" in request.body) {
      if (!canCampaign(store, userId!, campaignId, "campaign.update") || !canCampaign(store, userId!, campaignId, "token.reveal")) return forbidden(reply, "Managing map pins requires campaign.update and token.reveal");
      if (Object.keys(request.body).some((field) => field !== "mapPin" && field !== "expectedUpdatedAt")) return badRequest(reply, "Edit one map pin per request");
      const guarded = requireSceneTacticalMutationGuard(request, reply, scene, request.body.expectedUpdatedAt, "Editing map pins");
      if (guarded !== true) return guarded;
      const error = editMapPin(scene, request.body.mapPin, (pin) => canReadMapPinTarget(store, userId!, campaignId, pin));
      if (error) return badRequest(reply, error);
      scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
      store.save();
      broadcast(createEvent({ campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
      return scene;
    }
    const normalizedBody = normalizeScenePatch(request.body);
    if (!normalizedBody.ok) return badRequest(reply, normalizedBody.error);
    const body = normalizedBody.value;
    if (body.active === true && !canCampaign(store, userId!, campaignId, "scene.activate")) {
      return forbidden(reply, "Switching the table requires scene.activate");
    }
    if ("daylight" in body || body.soundZones !== undefined) {
      const daylight = "daylight" in body;
      if (!canManageSceneSecrets(store, userId!, campaignId)) return forbidden(reply, daylight ? "Only a GM can change daylight." : "Only a GM can place map sounds.");
      const guarded = requireSceneTacticalMutationGuard(request, reply, scene, body.expectedUpdatedAt, daylight ? "Editing daylight" : "Editing map sounds");
      if (guarded !== true) return guarded;
    }
    if (body.sceneMix !== undefined) {
      if (!canManageSceneMix(store, userId!, campaignId)) return forbidden(reply, "Only a GM can prepare a scene mix.");
      const guarded = requireSceneTacticalMutationGuard(request, reply, scene, body.expectedUpdatedAt, "Editing a scene mix");
      if (guarded !== true) return guarded;
      if (!sceneMixAvailable(store, campaignId, body.sceneMix)) return badRequest(reply, mixSourceError);
    }
    if (body.scenePhases !== undefined) {
      if (!canManageSceneMix(store, userId!, campaignId)) return forbidden(reply, "Only a GM can prepare scene phases.");
      const guarded = requireSceneTacticalMutationGuard(request, reply, scene, body.expectedUpdatedAt, "Editing scene phases");
      if (guarded !== true) return guarded;
      const { width = scene.width, height = scene.height, fog = scene.fog, lights = scene.lights, walls = scene.walls } = body;
      if (!validPhases(body.scenePhases, { width, height })) return badRequest(reply, phaseError);
      if (!sceneMixAvailable(store, campaignId, body.scenePhases.flatMap((phase) => phase.mix))) return badRequest(reply, mixSourceError);
      checkPhaseBudgets({ fog, lights, walls }, body.scenePhases, store.state.tokens, scene.id);
    } else if ((body.width || body.height) && scene.scenePhases &&
        !validPhases(scene.scenePhases, { width: body.width ?? scene.width, height: body.height ?? scene.height })) {
      return badRequest(reply, "The new dimensions would crop prepared map features.");
    }
    const zones = body.soundZones ?? scene.soundZones;
    if (zones && !validSoundZones(zones, { width: body.width ?? scene.width, height: body.height ?? scene.height })) {
      return badRequest(reply, canManageSceneSecrets(store, userId!, campaignId) ? zonesError : "The new dimensions would crop prepared map features.");
    }
    if (body.walls && !body.walls.every(validWallSight)) return badRequest(reply, wallSightError);
    if (body.walls && (hasDoorAccess(body) || hasDoorAccess(scene))) {
      if (!doorManager(store, userId!, campaignId)) return forbidden(reply, "Only a GM can set door access.");
      if (!validDoorAccess(body.walls)) return badRequest(reply, "Invalid player door access.");
    }
    if ((body.width || body.height) && scene.foregroundTiles?.some((tile) => !foregroundFitsScene(tile, body.width ?? scene.width, body.height ?? scene.height))) return badRequest(reply, "Move foreground areas inside the new map bounds before resizing");
    if ((body.width || body.height) && scene.levels?.links.some((link) => !fitsLevelArea(link, body.width ?? scene.width, body.height ?? scene.height))) return badRequest(reply, "Move the landings inside the new map bounds first");
    if ((body.walls || body.lights) && exceedsSceneVisionBudget(body.walls ?? scene.walls, body.lights ?? scene.lights, store.state.tokens, scene.id)) throw new SceneVisionBudgetError();
    if (body.fog !== undefined && !canCampaign(store, userId!, campaignId, "token.reveal") &&
        JSON.stringify(body.fog) !== JSON.stringify(scene.fog)) return forbidden(reply, "Replacing fog requires token.reveal permission");
    if (body.annotations !== undefined && !canCampaign(store, userId!, campaignId, "token.reveal")) {
      if (body.annotations.some((annotation) => !sceneAnnotationIsPublic(annotation)) || scene.annotations.some((annotation) => !sceneAnnotationIsPublic(annotation))) return forbidden(reply, "Replacing GM annotations requires token.reveal permission");
    }
    if (Object.prototype.hasOwnProperty.call(body, "backgroundAssetId")) {
      const revision = requireExpectedRevision(reply, { resourceType: "scene", resourceId: scene.id, currentUpdatedAt: scene.updatedAt, expectedUpdatedAt: body.expectedUpdatedAt, current: withoutSceneEditHistory(scene), label: "Scene" });
      if (revision !== true) return revision;
    }
    if (body.active === false && scene.active) {
      return badRequest(reply, "Activate another scene before deactivating the current player scene");
    }
    const requestedWorldId = body.worldId === null ? undefined : body.worldId;
    if (requestedWorldId && !store.state.worlds.some((world) => world.id === requestedWorldId && world.campaignId === campaignId)) {
      return badRequest(reply, "Scene worldId must reference a world in the same campaign");
    }
    const requestedBackgroundAssetId = body.backgroundAssetId === null ? undefined : body.backgroundAssetId;
    if (requestedBackgroundAssetId && !canSetSceneBackground(store, userId!, campaignId, requestedBackgroundAssetId)) {
      return badRequest(reply, "Scene backgroundAssetId must reference an available image or uploaded video in the same campaign");
    }
    if (SCENE_EDITABLE_PATCH_FIELDS.some((field) => field in body)) captureSceneEditSnapshot(scene, userId, "scene.update", body.fog);
    const { worldId: _worldId, backgroundAssetId: _backgroundAssetId, folder: _folder, expectedUpdatedAt: _expectedUpdatedAt, ...sceneFields } = body;
    const patch: Partial<Scene> = { ...sceneFields };
    if (body.soundZones?.length === 0) patch.soundZones = undefined;
    if (body.scenePhases?.length === 0) patch.scenePhases = undefined;
    if (body.sceneMix?.length === 0) patch.sceneMix = undefined;
    if (Object.prototype.hasOwnProperty.call(body, "worldId")) patch.worldId = requestedWorldId;
    if (Object.prototype.hasOwnProperty.call(body, "backgroundAssetId")) patch.backgroundAssetId = requestedBackgroundAssetId;
    const activating = patch.active === true && !scene.active;
    const activatedAt = nextRevisionTimestamp(scene.updatedAt);
    const deactivatedSceneIds: string[] = [];
    if (patch.active === true) {
      for (const existingScene of store.state.scenes) {
        if (existingScene.campaignId === campaignId && existingScene.id !== scene.id && existingScene.active) {
          deactivatedSceneIds.push(existingScene.id);
          existingScene.active = false;
          existingScene.updatedAt = activatedAt;
        }
      }
    }
    const previousBackgroundAssetId = scene.backgroundAssetId;
    if (body.folder !== undefined) scene.folder = normalizeAssetFolder(body.folder);
    Object.assign(scene, patch, { updatedAt: activatedAt });
    resetChangedSurface(store.state, scene);
    if (Object.prototype.hasOwnProperty.call(body, "backgroundAssetId") && previousBackgroundAssetId !== requestedBackgroundAssetId) {
      resetSceneMapCalibration(scene);
    }
    if (activating) {
      appendSceneActivationHistory(scene, { activatedAt, activatedByUserId: userId, previousActiveSceneId: deactivatedSceneIds[0], deactivatedSceneIds, source: "activate" });
    }
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: activating ? "scene.activated" : "scene.updated", targetId: scene.id, payload: scene }));
    return scene;
  });

  app.get<{ Params: { sceneId: string } }>("/api/v1/scenes/:sceneId/edits", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    return { sceneId: scene.id, limit: SCENE_EDIT_HISTORY_LIMIT, entries: publicSceneEditHistory(scene) };
  });

  app.post<{ Params: { sceneId: string } }>("/api/v1/scenes/:sceneId/undo", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    const edit = scene.sceneEditHistory?.at(-1);
    if (!edit) return badRequest(reply, "No scene edits available to undo");
    const undoState = edit.state;
    if (!canCampaign(store, userId, campaignId, "token.reveal")) {
      if (edit.fogAfterHash) return forbidden(reply, "Undoing fog changes requires token.reveal permission");
      const previous = undoState.annotations;
      const privateState = (annotations: SceneAnnotation[]) => annotations.filter((annotation) => !sceneAnnotationIsPublic(annotation));
      if (JSON.stringify(privateState(scene.annotations)) !== JSON.stringify(privateState(previous))) return forbidden(reply, "Undoing GM annotation changes requires token.reveal permission");
    }
    if (undoState.daylight !== scene.daylight && !canManageSceneSecrets(store, userId, campaignId)) return forbidden(reply, "Only a GM can restore daylight.");
    if (JSON.stringify(undoState.scenePhases ?? []) !== JSON.stringify(scene.scenePhases ?? [])) {
      if (!canManageSceneMix(store, userId, campaignId)) return forbidden(reply, "Only a GM can restore scene phases.");
      if (undoState.scenePhases) {
        if (!sceneMixAvailable(store, campaignId, undoState.scenePhases.flatMap((phase) => phase.mix))) return conflict(reply, mixSourceError);
        checkPhaseBudgets(undoState, undoState.scenePhases, store.state.tokens, scene.id);
      }
    }
    if (JSON.stringify(undoState.sceneMix ?? []) !== JSON.stringify(scene.sceneMix ?? [])) {
      if (!canManageSceneMix(store, userId, campaignId)) return forbidden(reply, "Only a GM can restore a scene mix.");
      if (undoState.sceneMix && !sceneMixAvailable(store, campaignId, undoState.sceneMix)) return conflict(reply, mixSourceError);
    }
    if (!canManageSceneSecrets(store, userId, campaignId) &&
        JSON.stringify(undoState.soundZones ?? []) !== JSON.stringify(scene.soundZones ?? [])) return forbidden(reply, "Only a GM can restore map sounds.");
    if (!doorManager(store, userId, campaignId) && (hasDoorAccess(scene) || hasDoorAccess(undoState)) &&
        JSON.stringify(undoState.walls) !== JSON.stringify(scene.walls)) return forbidden(reply, "Only a GM can restore player door settings.");
    if (scene.levels?.links.some((link) => !fitsLevelArea(link, undoState.width, undoState.height))) return conflict(reply, "Move the landings inside the previous map bounds before undoing this edit");
    if (!canManageForeground(store, userId, campaignId) && JSON.stringify(scene.foregroundTiles ?? []) !== JSON.stringify(undoState.foregroundTiles ?? [])) return forbidden(reply, "Undoing foreground edits requires campaign.update and token.reveal");
    const fogUndo = reviewFogUndo(scene, edit);
    if ("error" in fogUndo) return conflict(reply, fogUndo.error);
    undoSceneEdit(scene, edit, store.state.tokens, fogUndo.restore);
    resetChangedSurface(store.state, scene);
    appendServerAuditLog(store, userId, { campaignId, action: "scene.edit.undo", targetType: "scene", targetId: scene.id, before: { snapshotId: edit.id, kind: edit.kind, at: edit.at } });
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.post<{ Params: { sceneId: string }; Body: { expectedUpdatedAt?: unknown; expectedTargetUpdatedAt?: unknown; expectedSourceTokenUpdatedAt?: unknown; expectedTargetTokenUpdatedAt?: unknown } }>("/api/v1/scenes/:sceneId/ai-edits/apply-to-target", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const aiEditScene = store.state.scenes.find((item) => item.id === request.params.sceneId);
    if (!aiEditScene) return notFound(reply, "Scene not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, aiEditScene.campaignId, "scene.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Applying an AI edit layer requires an Idempotency-Key header");
    if (typeof request.body?.expectedUpdatedAt !== "string" || !request.body.expectedUpdatedAt.trim()) return badRequest(reply, "expectedUpdatedAt is required for the AI edit layer");
    if (request.body.expectedUpdatedAt !== aiEditScene.updatedAt) {
      return reply.code(409).send({ error: "conflict", code: "stale_write", message: "The AI edit layer changed after it was reviewed. Review the current layer and retry.", resourceType: "scene", resourceId: aiEditScene.id, expectedUpdatedAt: request.body.expectedUpdatedAt, currentUpdatedAt: aiEditScene.updatedAt, current: { id: aiEditScene.id, updatedAt: aiEditScene.updatedAt } });
    }
    if (aiEditScene.folder !== AI_EDIT_SCENE_FOLDER) return badRequest(reply, "Scene is not an AI edit layer");
    const targetSceneId = stringFromRecord(aiEditScene.metadata, "targetSceneId");
    if (!targetSceneId) return badRequest(reply, "AI edit layer is missing targetSceneId");
    const targetScene = store.state.scenes.find((item) => item.id === targetSceneId && item.campaignId === aiEditScene.campaignId);
    if (!targetScene) return notFound(reply, "Target scene not found");
    if (typeof request.body?.expectedTargetUpdatedAt !== "string" || !request.body.expectedTargetUpdatedAt.trim()) return badRequest(reply, "expectedTargetUpdatedAt is required for the target scene");
    if (request.body.expectedTargetUpdatedAt !== targetScene.updatedAt) {
      return reply.code(409).send({ error: "conflict", code: "stale_write", message: "The target scene changed after the AI edit was reviewed. Review the current scene and retry.", resourceType: "scene", resourceId: targetScene.id, expectedUpdatedAt: request.body.expectedTargetUpdatedAt, currentUpdatedAt: targetScene.updatedAt, current: { id: targetScene.id, updatedAt: targetScene.updatedAt } });
    }
    const sourceTokens = store.state.tokens.filter((token) => token.sceneId === aiEditScene.id);
    const targetTokens = store.state.tokens.filter((token) => token.sceneId === targetScene.id && token.metadata.aiEditSourceSceneId === aiEditScene.id);
    if (!isStringRecord(request.body.expectedSourceTokenUpdatedAt) || !isStringRecord(request.body.expectedTargetTokenUpdatedAt)) {
      return badRequest(reply, "Exact source and target AI-edit token revisions are required");
    }
    const sourceTokenUpdatedAt = Object.fromEntries(sourceTokens.map((token) => [token.id, token.updatedAt]));
    const targetTokenUpdatedAt = Object.fromEntries(targetTokens.map((token) => [token.id, token.updatedAt]));
    if (hashStableJson(request.body.expectedSourceTokenUpdatedAt) !== hashStableJson(sourceTokenUpdatedAt)) {
      return reply.code(409).send({ error: "conflict", code: "stale_target_set", message: "The AI edit layer token set changed after it was reviewed. Review the current layer and retry.", resourceType: "token_set", resourceId: aiEditScene.id, expected: request.body.expectedSourceTokenUpdatedAt, current: sourceTokenUpdatedAt });
    }
    if (hashStableJson(request.body.expectedTargetTokenUpdatedAt) !== hashStableJson(targetTokenUpdatedAt)) {
      return reply.code(409).send({ error: "conflict", code: "stale_target_set", message: "Previously applied AI-edit tokens changed after the target scene was reviewed. Review the current scene and retry.", resourceType: "token_set", resourceId: targetScene.id, expected: request.body.expectedTargetTokenUpdatedAt, current: targetTokenUpdatedAt });
    }
    if (sourceTokens.length > 0) {
      const tokenAllowed = requireCampaignPermission(store, reply, request.headers, targetScene.campaignId, "token.create");
      if (tokenAllowed !== true) return tokenAllowed;
    }
    if (targetTokens.length) {
      const allowed = requireCampaignPermission(store, reply, request.headers, targetScene.campaignId, "token.delete");
      if (allowed !== true) return allowed;
    }
    const actors = new Set(store.state.actors.filter((actor) => actor.campaignId === targetScene.campaignId).map((actor) => actor.id));
    if (sourceTokens.some((token) => token.actorId !== undefined && !actors.has(token.actorId))) {
      return badRequest(reply, "Choose an actor in this campaign");
    }
    const retainedTokens = store.state.tokens.filter((token) => token.sceneId === targetScene.id && token.metadata.aiEditSourceSceneId !== aiEditScene.id);
    if (exceedsSceneVisionBudget(aiEditScene.walls.length ? aiEditScene.walls : targetScene.walls, aiEditScene.lights.length ? aiEditScene.lights : targetScene.lights, retainedTokens, targetScene.id, sourceTokens)) throw new SceneVisionBudgetError();
    const appliedAt = nowIso();
    const before = { backgroundAssetId: targetScene.backgroundAssetId, fogCount: targetScene.fog.length, wallCount: targetScene.walls.length, lightCount: targetScene.lights.length, annotationCount: targetScene.annotations?.length ?? 0, appliedTokenCount: targetTokens.length };
    if (aiEditScene.backgroundAssetId) targetScene.backgroundAssetId = aiEditScene.backgroundAssetId;
    resetChangedSurface(store.state, targetScene);
    if (aiEditScene.fog.length > 0) targetScene.fog = cloneJsonValue(aiEditScene.fog) as FogRegion[];
    if (aiEditScene.walls.length > 0) targetScene.walls = cloneJsonValue(aiEditScene.walls) as Wall[];
    if (aiEditScene.lights.length > 0) targetScene.lights = cloneJsonValue(aiEditScene.lights) as LightSource[];
    if ((aiEditScene.annotations?.length ?? 0) > 0) targetScene.annotations = cloneJsonValue(aiEditScene.annotations ?? []) as SceneAnnotation[];
    targetScene.metadata = { ...targetScene.metadata, aiEditAppliedSceneId: aiEditScene.id, aiEditAppliedAt: appliedAt };
    targetScene.updatedAt = appliedAt;

    const replacedTokenCount = targetTokens.length;
    const bySource = new Map(targetTokens.map((token) => [token.metadata.aiEditSourceTokenId, token]));
    const reused = new Set<string>();
    const copiedTokens = sourceTokens.map((source): Token => {
      const token: Token = createTimestamped("tok", {
        sceneId: targetScene.id, actorId: source.actorId, name: source.name,
        x: source.x, y: source.y, width: source.width, height: source.height, rotation: source.rotation,
        elevation: source.elevation, layer: source.layer, hidden: source.hidden, locked: source.locked,
        visionEnabled: source.visionEnabled, visionRadius: source.visionRadius, brightVisionRadius: source.brightVisionRadius,
        dimVisionRadius: source.dimVisionRadius, senses: structuredClone(source.senses ?? []),
        visionCone: source.visionCone && { ...source.visionCone }, lamp: source.lamp && { ...source.lamp },
        disposition: source.disposition, imageAssetId: source.imageAssetId, ownerUserIds: source.ownerUserIds?.slice(),
        notes: source.notes, conditions: structuredClone(source.conditions ?? []), auras: structuredClone(source.auras ?? []),
        targetedByUserIds: [], metadata: { ...source.metadata, aiEditSourceSceneId: aiEditScene.id, aiEditSourceTokenId: source.id },
      });
      const previous = bySource.get(source.id);
      delete token.metadata[TURN_MOVEMENT_KEY];
      if (previous && previous.actorId === source.actorId) {
        // Reapplying a placement should keep the same combatant, encounter
        // references, and movement already spent by that creature.
        reused.add(previous.id);
        token.id = previous.id;
        token.createdAt = previous.createdAt;
        token.updatedAt = nextRevisionTimestamp(previous.updatedAt);
        if (previous.metadata[TURN_MOVEMENT_KEY]) token.metadata[TURN_MOVEMENT_KEY] = previous.metadata[TURN_MOVEMENT_KEY];
      }
      return token;
    });
    const replacedTokens = targetTokens.filter((row) => !reused.has(row.id));
    const removed = new Set(replacedTokens.map((row) => row.id));
    if (removed.size) {
      detachTokenReferences(store.state, targetScene.campaignId, removed, appliedAt);
      detachMapReferences(targetScene, removed, appliedAt);
      if (targetScene.levels?.arrivals) targetScene.levels.arrivals = targetScene.levels.arrivals.filter((id) => !removed.has(id));
    }
    store.state.tokens = store.state.tokens.filter((row) => !removed.has(row.id) && !reused.has(row.id));
    store.state.tokens.push(...copiedTokens);
    appendServerAuditLog(store, userId, { campaignId: targetScene.campaignId, action: "ai.edit_layer.applied", targetType: "scene", targetId: targetScene.id, before, after: { aiEditSceneId: aiEditScene.id, backgroundAssetId: targetScene.backgroundAssetId, copiedTokenCount: copiedTokens.length, replacedTokenCount } });
    store.save();
    broadcast(createEvent({ campaignId: targetScene.campaignId, type: "scene.updated", targetId: targetScene.id, payload: targetScene }));
    for (const token of replacedTokens) {
      broadcast(createEvent({ campaignId: targetScene.campaignId, type: "token.deleted", targetId: token.id, payload: token }));
    }
    for (const token of copiedTokens) {
      broadcast(createEvent({ campaignId: targetScene.campaignId, type: reused.has(token.id) ? "token.updated" : "token.created", targetId: token.id, payload: token }));
    }
    return { aiEditSceneId: aiEditScene.id, targetSceneId: targetScene.id, backgroundAssetId: targetScene.backgroundAssetId, copiedTokenCount: copiedTokens.length, replacedTokenCount };
  });

  app.delete<{ Params: { sceneId: string } }>("/api/v1/scenes/:sceneId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "scene.delete");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const index = store.state.scenes.findIndex((item) => item.id === request.params.sceneId);
    if (index < 0) return notFound(reply, "Scene not found");
    const deleted = store.state.scenes[index]!;
    if (deleted.levels?.links.length) return conflict(reply, "Remove this floor's passages before deleting its map.");
    const auditSummary = sceneDeletionAuditSummary(store, deleted);
    const replacementScene = deleted.active ? store.state.scenes.filter((scene) => scene.campaignId === deleted.campaignId && scene.id !== deleted.id).sort((left, right) => left.sortOrder - right.sortOrder || left.createdAt.localeCompare(right.createdAt))[0] : undefined;
    if (replacementScene && !canCampaign(store, userId, campaignId, "scene.activate")) {
      return forbidden(reply, "Switching the table requires scene.activate");
    }
    if (replacementScene) activateSceneForCampaignSession(store, replacementScene, userId, nowIso());
    removeSceneRecords(store, deleted.id);
    const refreshFor = removeChatMessages(store, campaignId, (message) => message.sceneId === deleted.id);
    appendServerAuditLog(store, userId, { campaignId: deleted.campaignId, action: "scene.delete", targetType: "scene", targetId: deleted.id, before: auditSummary, after: replacementScene ? { deleted: true, activatedSceneId: replacementScene.id } : { deleted: true } });
    store.save();
    broadcast(createEvent({ campaignId: deleted.campaignId, type: "scene.deleted", targetId: deleted.id, payload: deleted }), { refreshFor });
    if (replacementScene) {
      broadcast(createEvent({ campaignId: replacementScene.campaignId, type: "scene.activated", actorUserId: userId, targetId: replacementScene.id, payload: replacementScene }));
    }
    return deleted;
  });
}
