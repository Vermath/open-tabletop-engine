/** Sight, terrain, cover, fog, walls, lights and annotations on a scene. */
import {
  canonicalSceneLight, createEvent, createId, type DifficultTerrainRegion, type EngineEvent, type FogMode, fogPresetFitsScene,
  type FogRegion, type FogShape, type LightSource, MAX_SCENE_FOG_REGIONS, measureScenePath, nowIso, type PermissionName,
  type SceneCoverOverride, type ScenePathMeasurement, validWallSight, type VisionPoint, type VisionPointSample,
  type VisionSnapshot, type Wall, type WallKind,
} from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply } from "fastify";
import { isPresentationImage } from "./ai-threads.js";
import { campaignIdForScene, canCampaign, canManageSceneSecrets, canReadSceneRecord } from "./campaign-record-access.js";
import { interactWithDoor, parseDoorInteraction } from "./door-interaction.js";
import { doorManager, validDoorAccess, withoutDoorActions } from "./door-offers.js";
import { appendRenderingAuthoringFailureAudit, sceneRenderingDiagnostics } from "./rendering-operations.js";
import {
  currentUserId, requireCampaignActiveOrganization, requireCampaignPermission, requireCampaignPermissionForUser,
  requireScenePermission, requireUser,
} from "./request-access.js";
import type { EngineEventDispatchOptions } from "./request-durability.js";
import {
  appendFogHistoryEntry, clampLightIntensity, cloneFogPresetRegion, cloneFogRegion, latestUndoableFogHistoryEntry,
  normalizeCoverOverrideInput, normalizeDifficultTerrainInput, normalizeFogRegion, normalizeLightSourcePatch,
  normalizeTacticalPoints, normalizeWallPatch, type TerrainInput, wallDefaultsForKind, type WallEditInput, wallSightError,
} from "./request-patches.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord, opaqueHeaderText } from "./route-input.js";
import {
  annotationsWithNewMark, appendSceneAnnotationHistory, canEditAnnotationGroup, ensureSceneAnnotations,
  normalizeSceneAnnotationInput, normalizeSceneAnnotationKind, normalizeSceneAnnotationPatch, prepareAnnotationGroup,
  refreshTemplateTargets, sceneAnnotationAuditSummary, type SceneAnnotationChange, type SceneAnnotationInput,
} from "./scene-annotations.js";
import { canManageMemory, memoryForScene } from "./scene-memory.js";
import { canManageLevels, captureSceneEditSnapshot, requireSceneTacticalMutationGuard, scenePayloadForUser } from "./scene-payloads.js";
import {
  canManageForeground, createTokenVisibilityCache, normalizeVisionSamplePoint, type TokenVisibilityCache, visibleTokensForUser,
  visionPointSampleForUser, visionSnapshotForUser,
} from "./scene-sight.js";
import { exceedsSceneVisionBudget, MAX_SCENE_LIGHTS, MAX_SCENE_WALLS, SceneVisionBudgetError } from "./scene-vision-budget.js";
import { projectSecretDoors } from "./secret-doors.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

export interface SceneTacticalRouteDependencies {
  store: StateStore;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
}

export function registerSceneTacticalRoutes(
  app: FastifyInstance,
  { store, broadcast }: SceneTacticalRouteDependencies,
): void {
  app.get<{ Params: { sceneId: string }; Querystring: { previewUserId?: string; includeTokens?: boolean } }>("/api/v1/scenes/:sceneId/vision", async (request, reply): Promise<VisionSnapshot | FastifyReply> => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, campaignId);
    if (activeOrganization !== true) return activeOrganization;
    if (!canReadSceneRecord(store, userId, scene)) return notFound(reply, "Scene not found");
    const previewUserId = request.query.previewUserId?.trim();
    let viewerId = userId;
    if (previewUserId && previewUserId !== userId) {
      const previewAllowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, campaignId, "scene.update");
      if (previewAllowed !== true) return previewAllowed;
      if (!store.state.members.some((member) => member.campaignId === campaignId && member.userId === previewUserId)) {
        return badRequest(reply, "Player vision preview user must be a campaign member");
      }
      if (!canReadSceneRecord(store, previewUserId, scene)) return forbidden(reply, "Preview user cannot read this scene");
      if (scene.foregroundTiles?.length && !canManageForeground(store, userId, campaignId)) return forbidden(reply, "Previewing another seat's foreground requires campaign.update and token.reveal");
      if (scene.levels && !canManageLevels(store, userId, campaignId)) return forbidden(reply, "Only the GM can preview a linked floor");
      if (scene.soundZones?.length && !canManageSceneSecrets(store, userId, campaignId)) return forbidden(reply, "Only a GM can preview another seat's map audio.");
      if (memoryForScene(store.state, scene) && !canManageMemory(store, userId, campaignId)) return forbidden(reply, "Only a GM can preview player discoveries");
      viewerId = previewUserId;
    }
    const view = (cache?: TokenVisibilityCache) => {
      const vision = visionSnapshotForUser(store, viewerId, campaignId, scene, cache);
      return viewerId === userId ? vision : withoutDoorActions(vision);
    };
    if (!request.query.includeTokens) return { ...view(), sceneUpdatedAt: scene.updatedAt };
    if (!canCampaign(store, userId, campaignId, "token.read") || !canCampaign(store, viewerId, campaignId, "token.read")) return forbidden(reply, "Token read permission required");
    const cache = createTokenVisibilityCache();
    const visibleTokens = visibleTokensForUser(store, viewerId, campaignId, { sceneId: scene.id }, cache);
    const imageIds = new Set(visibleTokens.flatMap((token) => token.imageAssetId ? [token.imageAssetId] : []));
    const foregroundImages = new Set(scene.foregroundTiles?.flatMap((tile) => tile.kind === "image" && tile.imageAssetId && (tile.audience === "players" || canManageForeground(store, viewerId, campaignId)) ? [tile.imageAssetId] : []));
    return {
      ...view(cache),
      sceneUpdatedAt: scene.updatedAt,
      visibleTokens,
      ...(foregroundImages.size ? { visibleForegroundAssets: store.state.assets.filter((asset) => asset.campaignId === campaignId && foregroundImages.has(asset.id) && isPresentationImage(asset)) } : {}),
      visibleTokenAssets: imageIds.size && canCampaign(store, viewerId, campaignId, "scene.read")
        ? store.state.assets.filter((asset) => asset.campaignId === campaignId && imageIds.has(asset.id))
        : [],
    };
  });

  app.get<{ Params: { sceneId: string }; Querystring: { x?: string; y?: string } }>("/api/v1/scenes/:sceneId/vision/sample", async (request, reply): Promise<VisionPointSample | FastifyReply> => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, campaignId);
    if (activeOrganization !== true) return activeOrganization;
    if (!canReadSceneRecord(store, userId, scene)) return notFound(reply, "Scene not found");
    const point = normalizeVisionSamplePoint(scene, request.query.x, request.query.y);
    if (!point) return badRequest(reply, "x and y must be finite scene coordinates");
    return visionPointSampleForUser(store, userId, campaignId, scene, point);
  });

  app.post<{ Params: { sceneId: string }; Body: { points?: unknown } }>("/api/v1/scenes/:sceneId/path-measurement", async (request, reply): Promise<ScenePathMeasurement | FastifyReply> => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, campaignId);
    if (activeOrganization !== true) return activeOrganization;
    if (!canReadSceneRecord(store, userId, scene)) return notFound(reply, "Scene not found");
    const points = normalizeTacticalPoints(request.body?.points, scene, 2);
    if (!points.ok) return badRequest(reply, points.error);
    return measureScenePath(points.value, scene.difficultTerrain ?? [], scene.gridType === "gridless" ? { sceneId: scene.id } : { sceneId: scene.id, gridType: scene.gridType, gridOrigin: scene.gridOrigin, gridSize: scene.gridSize, distancePerGrid: 5 });
  });

  app.post<{ Params: { sceneId: string }; Body: TerrainInput }>("/api/v1/scenes/:sceneId/difficult-terrain", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    const guarded = requireSceneTacticalMutationGuard(request, reply, scene, request.body?.expectedUpdatedAt, "Creating difficult terrain");
    if (guarded !== true) return guarded;
    const normalized = normalizeDifficultTerrainInput(request.body ?? {}, scene);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const changedAt = nextRevisionTimestamp(scene.updatedAt);
    const region = { id: createId("terrain"), sceneId: scene.id, ...normalized.value, createdByUserId: userId, createdAt: changedAt, updatedAt: changedAt } satisfies DifficultTerrainRegion;
    captureSceneEditSnapshot(scene, userId, "scene.difficultTerrain.create");
    scene.difficultTerrain = [...(scene.difficultTerrain ?? []), region];
    scene.updatedAt = changedAt;
    appendServerAuditLog(store, userId, { campaignId, action: "scene.difficultTerrain.create", targetType: "difficultTerrain", targetId: region.id, after: { sceneId: scene.id, region } });
    store.save();
    broadcast(createEvent({ campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.patch<{ Params: { sceneId: string; regionId: string }; Body: TerrainInput }>("/api/v1/scenes/:sceneId/difficult-terrain/:regionId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    const guarded = requireSceneTacticalMutationGuard(request, reply, scene, request.body?.expectedUpdatedAt, "Updating difficult terrain");
    if (guarded !== true) return guarded;
    const region = (scene.difficultTerrain ?? []).find((item) => item.id === request.params.regionId);
    if (!region) return notFound(reply, "Difficult terrain region not found");
    const normalized = normalizeDifficultTerrainInput(request.body ?? {}, scene, region);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const before = structuredClone(region);
    captureSceneEditSnapshot(scene, userId, "scene.difficultTerrain.update");
    const changedAt = nextRevisionTimestamp(scene.updatedAt);
    Object.assign(region, normalized.value, { updatedAt: changedAt });
    scene.updatedAt = changedAt;
    appendServerAuditLog(store, userId, { campaignId, action: "scene.difficultTerrain.update", targetType: "difficultTerrain", targetId: region.id, before: { sceneId: scene.id, region: before }, after: { sceneId: scene.id, region } });
    store.save();
    broadcast(createEvent({ campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.delete<{ Params: { sceneId: string; regionId: string }; Querystring: { expectedUpdatedAt?: string } }>("/api/v1/scenes/:sceneId/difficult-terrain/:regionId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    const guarded = requireSceneTacticalMutationGuard(request, reply, scene, request.query.expectedUpdatedAt, "Deleting difficult terrain");
    if (guarded !== true) return guarded;
    const index = (scene.difficultTerrain ?? []).findIndex((item) => item.id === request.params.regionId);
    if (index < 0) return notFound(reply, "Difficult terrain region not found");
    captureSceneEditSnapshot(scene, userId, "scene.difficultTerrain.delete");
    const deleted = scene.difficultTerrain!.splice(index, 1)[0]!;
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    appendServerAuditLog(store, userId, { campaignId, action: "scene.difficultTerrain.delete", targetType: "difficultTerrain", targetId: deleted.id, before: { sceneId: scene.id, region: deleted } });
    store.save();
    broadcast(createEvent({ campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.post<{ Params: { sceneId: string }; Body: { sourceTokenId?: unknown; targetTokenId?: unknown; level?: unknown; note?: unknown; expectedUpdatedAt?: unknown } }>("/api/v1/scenes/:sceneId/cover-overrides", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    const guarded = requireSceneTacticalMutationGuard(request, reply, scene, request.body?.expectedUpdatedAt, "Saving a cover ruling");
    if (guarded !== true) return guarded;
    const normalized = normalizeCoverOverrideInput(store, scene, request.body ?? {});
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const existing = (scene.coverOverrides ?? []).find((item) => item.sourceTokenId === normalized.value.sourceTokenId && item.targetTokenId === normalized.value.targetTokenId);
    captureSceneEditSnapshot(scene, userId, existing ? "scene.coverOverride.update" : "scene.coverOverride.create");
    const before = existing ? structuredClone(existing) : undefined;
    const changedAt = nextRevisionTimestamp(scene.updatedAt);
    let coverOverride: SceneCoverOverride;
    if (existing) {
      Object.assign(existing, normalized.value, { updatedAt: changedAt });
      if (request.body.note !== undefined && !normalized.value.note) delete existing.note;
      coverOverride = existing;
    } else {
      coverOverride = { id: createId("cover"), sceneId: scene.id, ...normalized.value, createdByUserId: userId, createdAt: changedAt, updatedAt: changedAt };
      scene.coverOverrides = [...(scene.coverOverrides ?? []), coverOverride];
    }
    scene.updatedAt = changedAt;
    appendServerAuditLog(store, userId, { campaignId, action: existing ? "scene.coverOverride.update" : "scene.coverOverride.create", targetType: "coverOverride", targetId: coverOverride.id, ...(before ? { before: { sceneId: scene.id, coverOverride: before } } : {}), after: { sceneId: scene.id, coverOverride } });
    store.save();
    broadcast(createEvent({ campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.delete<{ Params: { sceneId: string; overrideId: string }; Querystring: { expectedUpdatedAt?: string } }>("/api/v1/scenes/:sceneId/cover-overrides/:overrideId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    const guarded = requireSceneTacticalMutationGuard(request, reply, scene, request.query.expectedUpdatedAt, "Deleting a cover ruling");
    if (guarded !== true) return guarded;
    const index = (scene.coverOverrides ?? []).findIndex((item) => item.id === request.params.overrideId);
    if (index < 0) return notFound(reply, "Cover override not found");
    captureSceneEditSnapshot(scene, userId, "scene.coverOverride.delete");
    const deleted = scene.coverOverrides!.splice(index, 1)[0]!;
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    appendServerAuditLog(store, userId, { campaignId, action: "scene.coverOverride.delete", targetType: "coverOverride", targetId: deleted.id, before: { sceneId: scene.id, coverOverride: deleted } });
    store.save();
    broadcast(createEvent({ campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.get<{ Params: { sceneId: string } }>("/api/v1/scenes/:sceneId/rendering/diagnostics", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    const manager = doorManager(store, currentUserId(store, request.headers)!, campaignId);
    return sceneRenderingDiagnostics(store, manager ? scene : projectSecretDoors(scene));
  });

  app.post<{ Params: { sceneId: string }; Body: SceneAnnotationInput }>("/api/v1/scenes/:sceneId/annotations", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const body = request.body ?? {};
    const kind = normalizeSceneAnnotationKind(body.kind);
    if (!kind) return badRequest(reply, "Annotation kind must be ping, ruler, template, or drawing");
    const requiredPermission: PermissionName = kind === "ping" || kind === "ruler" ? "scene.read" : "scene.update";
    const allowed = requiredPermission === "scene.update" ? requireScenePermission(store, reply, request.headers, scene, "scene.update") : requireCampaignPermissionForUser(store, reply, request.headers, userId, campaignId, requiredPermission);
    if (allowed !== true) return allowed;
    if (requiredPermission === "scene.read" && !canReadSceneRecord(store, userId, scene)) return notFound(reply, "Scene not found");
    if (body.visibility === "gm" && !canCampaign(store, userId, campaignId, "token.reveal")) return forbidden(reply, "GM annotations require token.reveal permission");
    const normalized = normalizeSceneAnnotationInput(scene, userId, body, kind);
    if ("error" in normalized) return badRequest(reply, normalized.error);
    const annotations = annotationsWithNewMark(scene, normalized.annotation);
    if (!annotations) return conflict(reply, "The annotation layer is full. Ask the GM to remove an unused mark.");
    refreshTemplateTargets(store, scene, normalized.annotation);
    if (requiredPermission === "scene.update") captureSceneEditSnapshot(scene, userId, "scene.annotation.create");
    scene.annotations = annotations;
    appendSceneAnnotationHistory(scene, userId, "create", normalized.annotation);
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    appendServerAuditLog(store, userId, { campaignId, action: `scene.annotation.${kind}`, targetType: "sceneAnnotation", targetId: normalized.annotation.id, after: sceneAnnotationAuditSummary(normalized.annotation) });
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scenePayloadForUser(store, userId, scene);
  });

  app.patch<{ Params: { sceneId: string } }>("/api/v1/scenes/:sceneId/annotations", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId);
    if (!scene || !canReadSceneRecord(store, userId, scene)) return notFound(reply, "Scene not found");
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    if (!canEditAnnotationGroup(store, userId, scene)) return forbidden(reply, "Active campaign membership required");
    const plan = prepareAnnotationGroup(store, userId, scene, request.body);
    if ("error" in plan) {
      if (plan.error === "invalid") return badRequest(reply, "Choose 1–100 unique annotation IDs and a move, recolor or delete action");
      if (plan.error === "edge") return conflict(reply, "The group cannot move farther in this direction");
      return notFound(reply, "Annotation group unavailable. Review the current map.");
    }
    captureSceneEditSnapshot(scene, userId, "scene.annotation.group." + plan.action);
    scene.annotations = plan.annotations;
    scene.updatedAt = plan.updatedAt;
    for (const mark of plan.edited) appendSceneAnnotationHistory(scene, userId, plan.action === "delete" ? "delete" : "update", mark);
    const { campaignId } = scene;
    appendServerAuditLog(store, userId, { campaignId, action: "scene.annotation.group." + plan.action,
      targetType: "scene", targetId: scene.id, after: { count: plan.edited.length } });
    store.save();
    broadcast(createEvent({ campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scenePayloadForUser(store, userId, scene);
  });

  app.patch<{ Params: { sceneId: string; annotationId: string }; Body: SceneAnnotationChange }>("/api/v1/scenes/:sceneId/annotations/:annotationId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    const annotations = ensureSceneAnnotations(scene);
    const annotation = annotations.find((item) => item.id === request.params.annotationId);
    if (!annotation || (annotation.visibility === "gm" && !canCampaign(store, userId, campaignId, "token.reveal"))) return notFound(reply, "Annotation not found");
    if (request.body?.visibility === "gm" && !canCampaign(store, userId, campaignId, "token.reveal")) return forbidden(reply, "GM annotations require token.reveal permission");
    const normalized = normalizeSceneAnnotationPatch(scene, annotation, request.body ?? {});
    if ("error" in normalized) return badRequest(reply, normalized.error);
    const before = { ...annotation, points: annotation.points.map((point) => ({ ...point })) };
    captureSceneEditSnapshot(scene, userId, "scene.annotation.update");
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    Object.assign(annotation, normalized.patch, { updatedAt: scene.updatedAt });
    refreshTemplateTargets(store, scene, annotation);
    appendSceneAnnotationHistory(scene, userId, "update", annotation);
    appendServerAuditLog(store, userId, { campaignId, action: "scene.annotation.update", targetType: "sceneAnnotation", targetId: annotation.id, before: sceneAnnotationAuditSummary(before), after: sceneAnnotationAuditSummary(annotation) });
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scenePayloadForUser(store, userId, scene);
  });

  app.delete<{ Params: { sceneId: string; annotationId: string } }>("/api/v1/scenes/:sceneId/annotations/:annotationId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    const annotations = ensureSceneAnnotations(scene);
    const index = annotations.findIndex((annotation) => annotation.id === request.params.annotationId);
    if (index < 0 || (annotations[index]!.visibility === "gm" && !canCampaign(store, userId, campaignId, "token.reveal"))) return notFound(reply, "Annotation not found");
    captureSceneEditSnapshot(scene, userId, "scene.annotation.delete");
    const deleted = annotations.splice(index, 1)[0]!;
    appendSceneAnnotationHistory(scene, userId, "delete", deleted);
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    appendServerAuditLog(store, userId, { campaignId, action: "scene.annotation.delete", targetType: "sceneAnnotation", targetId: deleted.id, before: sceneAnnotationAuditSummary(deleted) });
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scenePayloadForUser(store, userId, scene);
  });

  app.post<{ Params: { sceneId: string }; Body: { x?: number; y?: number; radius?: number; brushRadius?: number; hidden?: boolean; shape?: FogShape | "brush"; mode?: FogMode; points?: VisionPoint[] } }>("/api/v1/scenes/:sceneId/fog", async (request, reply) => {
    const body = request.body ?? {};
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, campaignId, "token.reveal");
    if (allowed !== true) return allowed;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    if (scene.fog.length >= MAX_SCENE_FOG_REGIONS) return badRequest(reply, "Remove fog regions before drawing more");
    const fogRegion = normalizeFogRegion(body, scene);
    if (!fogRegion) {
      appendRenderingAuthoringFailureAudit(store, userId, { campaignId, sceneId: scene.id, attemptedAction: "scene.fog.create", targetType: "fog", reason: "invalid_fog_region", message: "Invalid fog region" });
      store.save();
      return badRequest(reply, "Invalid fog region");
    }
    const region: FogRegion = { id: createId("fog"), ...fogRegion };
    scene.fog.push(region);
    appendFogHistoryEntry(scene, { sceneId: scene.id, action: "create", fogId: region.id, actorUserId: userId, region });
    appendServerAuditLog(store, userId, { campaignId, action: "scene.fog.create", targetType: "fog", targetId: region.id, after: { sceneId: scene.id, region } });
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.get<{ Params: { sceneId: string } }>("/api/v1/scenes/:sceneId/fog/history", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "token.reveal");
    if (allowed !== true) return allowed;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    return scene.fogHistory ?? [];
  });

  app.post<{ Params: { sceneId: string } }>("/api/v1/scenes/:sceneId/fog/undo", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, campaignId, "token.reveal");
    if (allowed !== true) return allowed;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const target = latestUndoableFogHistoryEntry(scene);
    if (!target) return badRequest(reply, "No fog history to undo");

    let before: FogRegion | undefined;
    let after: FogRegion | undefined;
    if (target.action === "create") {
      const index = scene.fog.findIndex((region) => region.id === target.fogId);
      if (index < 0) return badRequest(reply, "Fog history entry is no longer undoable");
      before = cloneFogRegion(scene.fog[index]!);
      scene.fog.splice(index, 1);
    } else if (target.region) {
      if (scene.fog.some((region) => region.id === target.fogId)) return badRequest(reply, "Fog history entry is no longer undoable");
      after = cloneFogRegion(target.region);
      scene.fog.push(after);
    } else {
      return badRequest(reply, "Fog history entry is missing its region snapshot");
    }

    const undoEntry = appendFogHistoryEntry(scene, { sceneId: scene.id, action: "undo", fogId: target.fogId, actorUserId: userId, region: before ?? after, targetHistoryId: target.id });
    appendServerAuditLog(store, userId, { campaignId, action: "scene.fog.undo", targetType: "fog", targetId: target.fogId, before, after: { sceneId: scene.id, restored: after, targetHistoryId: target.id, undoHistoryId: undoEntry.id } });
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.post<{ Params: { sceneId: string }; Body: { presetId?: string; expectedPresetUpdatedAt?: string; mode?: "append" | "replace" } }>("/api/v1/scenes/:sceneId/fog/apply-preset", async (request, reply) => {
    const body = request.body ?? {};
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, campaignId, "token.reveal");
    if (allowed !== true) return allowed;
    const preset = store.state.fogPresets.find((item) => item.id === body.presetId && item.campaignId === campaignId);
    if (!preset) return notFound(reply, "Fog preset not found");
    if (body.expectedPresetUpdatedAt !== undefined) {
      const revision = requireExpectedRevision(reply, { resourceType: "fog_preset", resourceId: preset.id, currentUpdatedAt: preset.updatedAt,
        expectedUpdatedAt: body.expectedPresetUpdatedAt, current: preset, label: "Fog preset" });
      if (revision !== true) return revision;
    }
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    if (!fogPresetFitsScene(scene, preset.regions)) return badRequest(reply, "The saved fog regions do not fit this map");
    if (body.mode !== undefined && body.mode !== "replace" && body.mode !== "append") return badRequest(reply, "Choose append or replace");
    const mode = body.mode ?? "append";
    if (mode === "append" && scene.fog.length + preset.regions.length > MAX_SCENE_FOG_REGIONS) return badRequest(reply, "Appending this preset would exceed the map's fog limit");
    captureSceneEditSnapshot(scene, userId, "scene.fogPreset.apply", mode === "replace" ? preset.regions : [...scene.fog, ...preset.regions]);
    const removedRegions = mode === "replace" ? scene.fog.map(cloneFogRegion) : [];
    if (mode === "replace") {
      for (const region of removedRegions) {
        appendFogHistoryEntry(scene, { sceneId: scene.id, action: "delete", fogId: region.id, actorUserId: userId, region });
      }
      scene.fog = [];
    }
    const appliedRegions = preset.regions.map((region) => ({ ...cloneFogPresetRegion(region), id: createId("fog") }) satisfies FogRegion);
    for (const region of appliedRegions) {
      scene.fog.push(region);
      appendFogHistoryEntry(scene, { sceneId: scene.id, action: "create", fogId: region.id, actorUserId: userId, region });
    }
    appendServerAuditLog(store, userId, { campaignId, action: "scene.fogPreset.apply", targetType: "fogPreset", targetId: preset.id, before: { sceneId: scene.id, removedRegionCount: removedRegions.length }, after: { sceneId: scene.id, mode, appliedRegionCount: appliedRegions.length, presetName: preset.name } });
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.patch<{ Params: { sceneId: string; fogId: string }; Body: Partial<Pick<FogRegion, "x" | "y" | "radius" | "hidden" | "shape" | "mode" | "points">> & { brushRadius?: number } }>("/api/v1/scenes/:sceneId/fog/:fogId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, campaignId, "token.reveal");
    if (allowed !== true) return allowed;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const fogRegion = scene.fog.find((region) => region.id === request.params.fogId);
    if (!fogRegion) return notFound(reply, "Fog region not found");
    const normalized = normalizeFogRegion({ ...fogRegion, ...(request.body ?? {}) }, scene);
    if (!normalized) {
      appendRenderingAuthoringFailureAudit(store, userId, { campaignId, sceneId: scene.id, attemptedAction: "scene.fog.update", targetType: "fog", targetId: fogRegion.id, reason: "invalid_fog_region", message: "Invalid fog region" });
      store.save();
      return badRequest(reply, "Invalid fog region");
    }
    const before = cloneFogRegion(fogRegion);
    Object.assign(fogRegion, normalized);
    appendServerAuditLog(store, userId, { campaignId, action: "scene.fog.update", targetType: "fog", targetId: fogRegion.id, before: { sceneId: scene.id, region: before }, after: { sceneId: scene.id, region: cloneFogRegion(fogRegion) } });
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.delete<{ Params: { sceneId: string; fogId: string } }>("/api/v1/scenes/:sceneId/fog/:fogId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, campaignId, "token.reveal");
    if (allowed !== true) return allowed;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const index = scene.fog.findIndex((region) => region.id === request.params.fogId);
    if (index < 0) return notFound(reply, "Fog region not found");
    const deleted = scene.fog.splice(index, 1)[0]!;
    appendFogHistoryEntry(scene, { sceneId: scene.id, action: "delete", fogId: deleted.id, actorUserId: userId, region: deleted });
    appendServerAuditLog(store, userId, { campaignId, action: "scene.fog.delete", targetType: "fog", targetId: deleted.id, before: { sceneId: scene.id, region: deleted } });
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.post<{ Params: { sceneId: string }; Body: WallEditInput }>("/api/v1/scenes/:sceneId/walls", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    if (scene.walls.length >= MAX_SCENE_WALLS) return badRequest(reply, `Scene walls are limited to ${MAX_SCENE_WALLS}`);
    if (request.body?.interaction !== undefined) return badRequest(reply, "Use an existing door or window.");
    if ((request.body?.playerAccess !== undefined || request.body?.concealed !== undefined) && !doorManager(store, userId, campaignId)) return forbidden(reply, "Only a GM can set door access.");
    const normalized = normalizeWallPatch(request.body ?? {});
    if ("error" in normalized) return badRequest(reply, normalized.error);
    if (normalized.patch.x1 === undefined || normalized.patch.y1 === undefined || normalized.patch.x2 === undefined || normalized.patch.y2 === undefined) {
      return badRequest(reply, "Wall endpoints are required");
    }
    const kind: WallKind = normalized.patch.kind ?? "wall";
    const defaults = wallDefaultsForKind(kind);
    const wall: Wall = {
      id: createId("wall"), x1: normalized.patch.x1, y1: normalized.patch.y1, x2: normalized.patch.x2, y2: normalized.patch.y2,
      blocksVision: normalized.patch.blocksVision ?? defaults.blocksVision,
      ...(normalized.patch.blocksVisionFrom && { blocksVisionFrom: normalized.patch.blocksVisionFrom }),
      blocksMovement: normalized.patch.blocksMovement ?? defaults.blocksMovement, kind,
      ...(kind === "door" || kind === "window" ? { open: normalized.patch.open ?? false } : {}),
      ...(normalized.patch.locked === undefined ? {} : { locked: normalized.patch.locked }),
      ...(normalized.patch.concealed && { concealed: true }),
      ...(normalized.patch.playerAccess ? { playerAccess: normalized.patch.playerAccess } : {}),
    };
    if (!validWallSight(wall)) return badRequest(reply, wallSightError);
    if (!validDoorAccess([wall])) return badRequest(reply, "Invalid player door access.");
    if (exceedsSceneVisionBudget([...scene.walls, wall], scene.lights, store.state.tokens, scene.id)) throw new SceneVisionBudgetError();
    captureSceneEditSnapshot(scene, userId, "scene.wall.create");
    scene.walls.push(wall);
    scene.updatedAt = nowIso();
    appendServerAuditLog(store, userId, { campaignId, action: "scene.wall.create", targetType: "wall", targetId: wall.id, after: { sceneId: scene.id, wall: { ...wall } } });
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.patch<{ Params: { sceneId: string; wallId: string }; Body: WallEditInput }>("/api/v1/scenes/:sceneId/walls/:wallId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const interaction = parseDoorInteraction(request.body);
    if (request.body?.interaction !== undefined && !interaction) return badRequest(reply, "Use one door action without other edits.");
    const review = interaction?.action === "approve" || interaction?.action === "decline";
    const allowed = !interaction || review ? requireScenePermission(store, reply, request.headers, scene, "scene.update")
      : requireCampaignPermission(store, reply, request.headers, campaignId, "token.move");
    if (allowed !== true) return allowed;
    const manager = doorManager(store, userId, campaignId);
    if ((review || request.body?.playerAccess !== undefined || request.body?.concealed !== undefined) && !manager) return forbidden(reply, "Only a GM can set door access.");
    if (interaction && !canReadSceneRecord(store, userId, scene)) return notFound(reply, "Scene not found");
    const wall = scene.walls.find((item) => item.id === request.params.wallId);
    if (!wall || (wall.concealed && !manager)) return notFound(reply, "Wall not found");
    if (!interaction && wall.playerAccess !== undefined && !manager) return forbidden(reply, "Only a GM can edit a player door.");
    let changes = request.body ?? {};
    if (interaction) {
      if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Door actions require an Idempotency-Key header.");
      const revision = requireExpectedRevision(reply, { resourceType: "scene", resourceId: scene.id, current: { id: scene.id, updatedAt: scene.updatedAt },
        currentUpdatedAt: scene.updatedAt, expectedUpdatedAt: request.body.expectedUpdatedAt, label: "Door action" });
      if (revision !== true) return revision;
      const result = interactWithDoor({
        store, scene, userId, wall, command: interaction,
        offers: (player) => visionSnapshotForUser(store, player, campaignId, scene).doorOffers,
      });
      if ("error" in result) return conflict(reply, result.error);
      if ("queued" in result) {
        appendServerAuditLog(store, userId, { campaignId, action: "scene.door." + interaction.action, targetType: "wall", targetId: wall.id, after: { sceneId: scene.id } });
        store.save();
        broadcast(createEvent({ campaignId, type: "scene.doors.changed", targetId: campaignId, payload: { refreshRequired: true } }));
        return scenePayloadForUser(store, userId, scene);
      }
      changes = result.patch;
    }
    const normalized = normalizeWallPatch(changes, wall);
    if ("error" in normalized) {
      appendRenderingAuthoringFailureAudit(store, userId, { campaignId, sceneId: scene.id, attemptedAction: "scene.wall.update", targetType: "wall", targetId: wall.id, reason: "invalid_wall_update", message: normalized.error });
      store.save();
      return badRequest(reply, normalized.error);
    }
    // Older UVTT imports recorded the open state in both closed-door flags.
    // Repair those on a GM close or lock, before checking the vision budget.
    const uvtt = scene.metadata?.universalVtt;
    if (isRecord(uvtt) && !("settings" in uvtt) && wall.kind === "door" && wall.open &&
        wall.blocksVision === false && wall.blocksMovement === false && normalized.patch.open === false) {
      normalized.patch.blocksVision ??= true;
      normalized.patch.blocksMovement ??= true;
    }
    const candidate = { ...wall, ...normalized.patch };
    if (!validWallSight(candidate)) return badRequest(reply, wallSightError);
    if (!validDoorAccess([candidate])) return badRequest(reply, "Invalid player door access.");
    if (Math.hypot(candidate.x2 - candidate.x1, candidate.y2 - candidate.y1) < 0.001) {
      appendRenderingAuthoringFailureAudit(store, userId, { campaignId, sceneId: scene.id, attemptedAction: "scene.wall.update", targetType: "wall", targetId: wall.id, reason: "invalid_wall_update", message: "Wall endpoints must not be identical" });
      store.save();
      return badRequest(reply, "Wall endpoints must not be identical");
    }
    const before = { ...wall };
    if (exceedsSceneVisionBudget(scene.walls.map((item) => item === wall ? candidate : item), scene.lights, store.state.tokens, scene.id)) throw new SceneVisionBudgetError();
    captureSceneEditSnapshot(scene, userId, "scene.wall.update");
    Object.assign(wall, normalized.patch);
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    if (store.state.doorRequests.some((request) => request.sceneId === scene.id)) {
      store.state.doorRequests = store.state.doorRequests.filter((request) => request.sceneId !== scene.id);
      broadcast(createEvent({ campaignId, type: "scene.doors.changed", targetId: campaignId, payload: { refreshRequired: true } }));
    }
    appendServerAuditLog(store, userId, { campaignId, action: "scene.wall.update", targetType: "wall", targetId: wall.id, before: { sceneId: scene.id, wall: before }, after: { sceneId: scene.id, wall: { ...wall } } });
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return interaction ? scenePayloadForUser(store, userId, scene) : scene;
  });

  app.delete<{ Params: { sceneId: string; wallId: string } }>("/api/v1/scenes/:sceneId/walls/:wallId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    const index = scene.walls.findIndex((item) => item.id === request.params.wallId);
    if (index < 0 || (scene.walls[index]?.concealed && !doorManager(store, userId, campaignId))) return notFound(reply, "Wall not found");
    if (scene.walls[index]?.playerAccess !== undefined && !doorManager(store, userId, campaignId)) return forbidden(reply, "Only a GM can remove a player door.");
    captureSceneEditSnapshot(scene, userId, "scene.wall.delete");
    const deleted = scene.walls.splice(index, 1)[0]!;
    scene.updatedAt = nowIso();
    appendServerAuditLog(store, userId, { campaignId, action: "scene.wall.delete", targetType: "wall", targetId: deleted.id, before: { sceneId: scene.id, wall: deleted } });
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.post<{ Params: { sceneId: string }; Body: { x: number; y: number; radius?: number; brightRadius?: number; dimRadius?: number; color?: string; intensity?: number; kind?: LightSource["kind"]; magical?: boolean; animation?: LightSource["animation"] } }>("/api/v1/scenes/:sceneId/lights", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    if (scene.lights.length >= MAX_SCENE_LIGHTS) return badRequest(reply, `Scene lights are limited to ${MAX_SCENE_LIGHTS}`);
    const light = { id: createId("light"), x: request.body.x, y: request.body.y, radius: request.body.radius ?? 180, brightRadius: request.body.brightRadius, dimRadius: request.body.dimRadius, color: request.body.color ?? (request.body.kind === "darkness" ? "#111827" : "#facc15"), intensity: clampLightIntensity(request.body.intensity ?? (request.body.kind === "darkness" ? 0.82 : 0.28)), kind: request.body.kind ?? "light", magical: Boolean(request.body.magical), animation: request.body.animation };
    const normalized = normalizeLightSourcePatch(light);
    if ("error" in normalized) return badRequest(reply, normalized.error);
    Object.assign(light, normalized.patch);
    if (exceedsSceneVisionBudget(scene.walls, [...scene.lights, light], store.state.tokens, scene.id)) throw new SceneVisionBudgetError();
    captureSceneEditSnapshot(scene, userId, "scene.light.create");
    scene.lights.push(light);
    scene.updatedAt = nowIso();
    appendServerAuditLog(store, userId, { campaignId, action: "scene.light.create", targetType: "light", targetId: light.id, after: { sceneId: scene.id, light: { ...light } } });
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.patch<{ Params: { sceneId: string; lightId: string }; Body: Partial<Pick<LightSource, "x" | "y" | "radius" | "brightRadius" | "dimRadius" | "color" | "intensity" | "kind" | "magical" | "animation">> }>("/api/v1/scenes/:sceneId/lights/:lightId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    const index = scene.lights.findIndex((item) => item.id === request.params.lightId);
    const before = scene.lights[index];
    if (!before) return notFound(reply, "Light source not found");
    const light = canonicalSceneLight(before);
    const normalized = normalizeLightSourcePatch(request.body ?? {}, light);
    if ("error" in normalized) {
      appendRenderingAuthoringFailureAudit(store, userId, { campaignId, sceneId: scene.id, attemptedAction: "scene.light.update", targetType: "light", targetId: light.id, reason: "invalid_light_update", message: normalized.error });
      store.save();
      return badRequest(reply, normalized.error);
    }
    const updated = { ...light, ...normalized.patch };
    if (exceedsSceneVisionBudget(scene.walls, scene.lights.map((item) => item === before ? updated : item), store.state.tokens, scene.id)) throw new SceneVisionBudgetError();
    captureSceneEditSnapshot(scene, userId, "scene.light.update");
    scene.lights[index] = updated;
    scene.updatedAt = nowIso();
    appendServerAuditLog(store, userId, { campaignId, action: "scene.light.update", targetType: "light", targetId: light.id, before: { sceneId: scene.id, light: before }, after: { sceneId: scene.id, light: { ...updated } } });
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });

  app.delete<{ Params: { sceneId: string; lightId: string } }>("/api/v1/scenes/:sceneId/lights/:lightId", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId)!;
    const allowed = requireScenePermission(store, reply, request.headers, scene, "scene.update");
    if (allowed !== true) return allowed;
    const index = scene.lights.findIndex((item) => item.id === request.params.lightId);
    if (index < 0) return notFound(reply, "Light source not found");
    captureSceneEditSnapshot(scene, userId, "scene.light.delete");
    const deleted = scene.lights.splice(index, 1)[0]!;
    scene.updatedAt = nowIso();
    appendServerAuditLog(store, userId, { campaignId, action: "scene.light.delete", targetType: "light", targetId: deleted.id, before: { sceneId: scene.id, light: deleted } });
    store.save();
    broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return scene;
  });
}
