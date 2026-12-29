import {
  appendSceneActivationHistory, type CampaignArchive, createId, type FogPresetRegion, isMapVideoMetadata, isMapVideoMimeType,
  mapVideoLimits, nowIso, type Scene, type SceneAnnotation, type SceneEditableState, type SceneEditSnapshot, type Token,
} from "@open-tabletop/core";
import type { FastifyReply, FastifyRequest } from "fastify";
import { archiveActivationIssue, archiveCombatIssue, archiveLevelIssue } from "./archive-validation.js";
import { isAssetDeliverable } from "./asset-operations.js";
import { canReadAssetRecord, validTokenArt } from "./asset-records.js";
import { isTokenOwnedByUser } from "./board-seat.js";
import {
  canAccessPreparedScenes, canCampaign, canManageSceneSecrets, canReadHandout, canReadJournalEntry, canReadSceneRecord,
  journalLinkTargetVisibleToUser,
} from "./campaign-record-access.js";
import { hasDoorAccess } from "./door-offers.js";
import { editsTokenLinks } from "./request-patches.js";
import { staleWriteConflict } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, forbidden } from "./route-errors.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { annotationWithTargets, canEditAnnotationGroup } from "./scene-annotations.js";
import { sharedSnapshot } from "./scene-history-storage.js";
import { changedFogHash } from "./scene-fog-undo.js";
import { containsForegroundData, projectForegroundTiles } from "./scene-foreground.js";
import { seatFloors } from "./scene-levels.js";
import { projectMapPins } from "./scene-map-pins.js";
import { resetChangedSurface } from "./scene-memory.js";
import { archiveHasSceneMix, canManageSceneMix, mixSourceError, reviewSceneMixImport } from "./scene-mix.js";
import { canManageForeground, isTokenVisibleToUser, type TokenVisibilityCache, visibleTokensForUser } from "./scene-sight.js";
import { assertSceneVisionBudgetForChanges, exceedsSceneVisionBudget, SceneVisionBudgetError } from "./scene-vision-budget.js";
import { projectSecretDoors } from "./secret-doors.js";
import type { StateStore } from "./store.js";
import { canExportTableRules } from "./table-rules-preview.js";
import { canManageTokenFaces } from "./token-faces.js";
import { canUseLamp, isLampPatch } from "./token-lamp.js";

export const SCENE_EDIT_HISTORY_LIMIT = 50;

export const SCENE_EDITABLE_PATCH_FIELDS: Array<keyof Scene> = ["worldId", "name", "width", "height", "gridType", "gridSize", "gridOrigin", "visibilityMode", "backgroundAssetId", "weather", "daylight", "soundZones", "sceneMix", "scenePhases", "folder", "fog", "walls", "lights", "annotations", "difficultTerrain", "coverOverrides", "metadata"];

export function refersToMapVideo(store: StateStore, campaignId: string, assetId: unknown): boolean {
  return typeof assetId === "string" && store.state.assets.some((asset) =>
    asset.campaignId === campaignId && asset.id === assetId && isMapVideoMimeType(asset.mimeType));
}

export function canSetSceneBackground(store: StateStore, userId: string, campaignId: string, assetId: string): boolean {
  const asset = store.state.assets.find((candidate) => candidate.id === assetId && candidate.campaignId === campaignId);
  if (!asset || !isAssetDeliverable(asset) || !canReadAssetRecord(store, userId, asset)) return false;
  if (asset.mimeType.startsWith("image/")) return true;
  return isMapVideoMimeType(asset.mimeType) && isMapVideoMetadata(asset.video) && Boolean(asset.storage)
    && asset.sizeBytes > 0 && asset.sizeBytes <= mapVideoLimits.bytes && asset.url === `/api/v1/assets/${asset.id}/blob`;
}

export function assignSceneBackgroundAsset(store: StateStore, scene: Scene, backgroundAssetId: string): boolean {
  if (scene.backgroundAssetId === backgroundAssetId) return false;
  scene.backgroundAssetId = backgroundAssetId;
  resetSceneMapCalibration(scene);
  resetChangedSurface(store.state, scene);
  return true;
}

export function resetSceneMapCalibration(scene: Scene): void {
  scene.metadata = {
    ...scene.metadata,
    mapCalibrationComplete: scene.gridType === "gridless" && Boolean(scene.backgroundAssetId),
    mapCalibrationCompletedAt: null,
  };
}

function cloneSceneEditableState(scene: Scene): SceneEditableState {
  return structuredClone({ worldId: scene.worldId, name: scene.name, width: scene.width, height: scene.height, gridType: scene.gridType, gridSize: scene.gridSize, gridOrigin: scene.gridOrigin, visibilityMode: scene.visibilityMode, backgroundAssetId: scene.backgroundAssetId, weather: scene.weather, daylight: scene.daylight, soundZones: scene.soundZones, sceneMix: scene.sceneMix, scenePhases: scene.scenePhases, folder: scene.folder, fog: scene.fog, walls: scene.walls, lights: scene.lights, annotations: scene.annotations, foregroundTiles: scene.foregroundTiles, difficultTerrain: scene.difficultTerrain ?? [], coverOverrides: scene.coverOverrides ?? [], metadata: scene.metadata });
}

/** Snapshots the scene's editable state before a mutation so a GM can undo the last N scene edits. */
export function captureSceneEditSnapshot(scene: Scene, userId: string | undefined, kind: string, nextFog?: FogPresetRegion[]): void {
  const snapshot: SceneEditSnapshot = { id: createId("sedit"), at: nowIso(), kind, state: sharedSnapshot(cloneSceneEditableState(scene), scene.sceneEditHistory?.at(-1)?.state), ...(userId ? { byUserId: userId } : {}) };
  const hash = changedFogHash(scene.fog, nextFog);
  if (hash) snapshot.fogAfterHash = hash;
  scene.sceneEditHistory = [...(scene.sceneEditHistory ?? []), snapshot].slice(-SCENE_EDIT_HISTORY_LIMIT);
}

export function undoSceneEdit(scene: Scene, last: SceneEditSnapshot, tokens: Token[], restoreFog: boolean): void {
  if (exceedsSceneVisionBudget(last.state.walls, last.state.lights, tokens, scene.id)) throw new SceneVisionBudgetError();
  scene.sceneEditHistory = scene.sceneEditHistory?.slice(0, -1);
  const restored = structuredClone(last.state);
  scene.worldId = restored.worldId;
  scene.name = restored.name;
  scene.width = restored.width;
  scene.height = restored.height;
  scene.gridType = restored.gridType;
  scene.gridSize = restored.gridSize;
  scene.gridOrigin = restored.gridOrigin;
  scene.visibilityMode = restored.visibilityMode;
  scene.backgroundAssetId = restored.backgroundAssetId;
  scene.weather = restored.weather;
  scene.daylight = restored.daylight;
  scene.soundZones = restored.soundZones;
  scene.sceneMix = restored.sceneMix;
  scene.scenePhases = restored.scenePhases;
  scene.folder = restored.folder;
  if (restoreFog) scene.fog = restored.fog;
  scene.walls = restored.walls;
  scene.lights = restored.lights;
  // An older snapshot can predate a crossing, deletion or token replacement.
  const present = new Set(tokens.filter((token) => token.sceneId === scene.id).map((token) => token.id));
  scene.annotations = restored.annotations.map((annotation) => annotation.affectedTokenIds ?
    annotationWithTargets(annotation, annotation.affectedTokenIds.filter((id) => present.has(id))) : annotation);
  scene.foregroundTiles = restored.foregroundTiles;
  scene.difficultTerrain = restored.difficultTerrain ?? [];
  scene.coverOverrides = (restored.coverOverrides ?? []).filter((cover) => present.has(cover.sourceTokenId) && present.has(cover.targetTokenId));
  scene.metadata = restored.metadata;
  scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
}

export function publicSceneEditHistory(scene: Scene): Array<Pick<SceneEditSnapshot, "id" | "at" | "byUserId" | "kind">> {
  return (scene.sceneEditHistory ?? []).map(({ id, at, byUserId, kind }) => ({ id, at, byUserId, kind }));
}

/** Drops the (potentially large) undo history from a scene before it is broadcast or listed; the full log is served by GET /scenes/:id/edits. */
export function withoutSceneEditHistory(scene: Scene): Scene {
  if (!scene.sceneEditHistory) return scene;
  const { sceneEditHistory: _history, ...rest } = scene;
  return rest;
}

export function sceneAnnotationIsPublic(annotation: Pick<SceneAnnotation, "visibility">): boolean {
  return annotation.visibility === undefined || annotation.visibility === "public";
}

export function canManageLevels(store: StateStore, userId: string, campaignId: string): boolean {
  return canManageForeground(store, userId, campaignId) && canCampaign(store, userId, campaignId, "scene.update");
}

export function reviewArchiveScenes(store: StateStore, reply: FastifyReply, userId: string, archive: CampaignArchive): true | FastifyReply {
  const levelIssue = archiveLevelIssue(archive.data, { state: store.state, canManage: (id) => canManageLevels(store, userId, id) });
  if (levelIssue === "forbidden") return forbidden(reply, "Ask a GM to restore linked floors.");
  if (levelIssue) return badRequest(reply, levelIssue + ". Restore the connected floors and travellers together or import a separate copy.");
  const activationIssue = archiveActivationIssue(archive.data.scenes, store.state.scenes) ??
    archiveCombatIssue(archive.data.combats, store.state.combats);
  if (activationIssue) return badRequest(reply, activationIssue);
  const mixIssue = reviewSceneMixImport(store, userId, archive);
  if (mixIssue === "forbidden") return forbidden(reply, "Ask a GM to restore prepared scene mixes.");
  if (mixIssue) return badRequest(reply, mixSourceError);
  assertSceneVisionBudgetForChanges(store.state, archive.data.scenes, archive.data.tokens);
  return true;
}

export function canExportLinkedSceneContent(store: StateStore, userId: string, archive: CampaignArchive): boolean {
  const campaignId = archive.manifest.campaignId;
  if (!canManageSceneMix(store, userId, campaignId) && archiveHasSceneMix(archive)) return false;
  if (archive.data.tokenFaceSets.length && !canManageTokenFaces(store, userId, campaignId)) return false;
  if (!canExportTableRules(store, campaignId, userId, archive.data.tableRules)) return false;
  const privateSetup = (value: unknown) => hasDoorAccess(value) || (isRecord(value) && value.soundZones !== undefined);
  if (!canManageSceneSecrets(store, userId, campaignId) && (archive.data.scenes.some((scene) =>
    privateSetup(scene) || scene.sceneEditHistory?.some((entry) => privateSetup(entry.state))) ||
    archive.data.proposals.some((proposal) => [...proposal.changesJson, ...(proposal.inverseChangesJson ?? [])].some(
      (change) => change.entity === "scene" && privateSetup(change.data)) ||
      proposal.revertGuardsJson?.some((guard) => guard.entity === "scene" && privateSetup(guard.expected))))) return false;
  if (!canManageLevels(store, userId, campaignId) && (archive.data.scenes.some((scene) => scene.levels) ||
    archive.data.proposals.some((proposal) => [...proposal.changesJson, ...(proposal.inverseChangesJson ?? [])].some(
      (change) => change.entity === "scene" && "levels" in change.data) ||
      proposal.revertGuardsJson?.some((guard) => guard.entity === "scene" && guard.expected && "levels" in guard.expected)))) return false;
  const canReveal = canCampaign(store, userId, campaignId, "token.reveal");
  if (!canManageForeground(store, userId, campaignId) && (
    archive.data.scenes.some((scene) => scene.foregroundTiles?.length) ||
    archive.data.proposals.some((proposal) => [...proposal.changesJson, ...(proposal.inverseChangesJson ?? [])].some((change) =>
      change.entity === "scene" && containsForegroundData(change.data)) ||
      proposal.revertGuardsJson?.some((guard) => guard.entity === "scene" && containsForegroundData(guard.expected)))
  )) return false;
  if (archive.data.journals.some((entry) => !canReadJournalEntry(store, userId, entry)) ||
      archive.data.handouts.some((entry) => !canReadHandout(store, userId, entry))) return false;
  if (archive.data.scenes.some((scene) => scene.mapPins?.some((pin) =>
    !canReadSceneRecord(store, userId, scene) || (pin.audience === "gm" && !canReveal) || !canReadMapPinTarget(store, userId, campaignId, pin)))) return false;
  // Inverses and guards can contain past pin locations and deleted records.
  const hasHistoricalPins = archive.data.proposals.some((proposal) =>
    [...proposal.changesJson, ...(proposal.inverseChangesJson ?? [])].some((change) => change.entity === "scene" && "mapPins" in change.data) ||
    proposal.revertGuardsJson?.some((guard) => guard.entity === "scene" && guard.expected && "mapPins" in guard.expected));
  return !hasHistoricalPins || (canReveal && canCampaign(store, userId, campaignId, "journal.readSecret") && canCampaign(store, userId, campaignId, "handout.readSecret"));
}

export function canReadMapPinTarget(store: StateStore, userId: string, campaignId: string, pin: NonNullable<Scene["mapPins"]>[number]): boolean {
  if (pin.targetType === "journal" && store.state.journals.some((entry) => entry.id === pin.targetId && entry.campaignId === campaignId && entry.kind === "folder")) return false;
  return journalLinkTargetVisibleToUser(store, userId, campaignId, pin.targetType, pin.targetId);
}

export function scenePayloadForUser(store: StateStore, userId: string, scene: Scene, visibilityCache?: TokenVisibilityCache): Scene {
  const stripped = withoutSceneEditHistory(scene);
  let result = stripped;
  const reveal = canCampaign(store, userId, scene.campaignId, "token.reveal");
  const hasArt = scene.mapPins !== undefined || scene.foregroundTiles !== undefined;
  const protectSetup = (scene.walls?.length || scene.soundZones !== undefined) && !canManageSceneSecrets(store, userId, scene.campaignId);
  const publicWalls = scene.walls?.length && protectSetup;
  const stored = hasArt || publicWalls || (!reveal && (scene.annotations?.length || scene.annotationHistory?.length || scene.coverOverrides?.length))
    ? store.state.scenes.find((item) => item.id === scene.id && item.campaignId === scene.campaignId) : undefined;
  if (hasArt) {
    const current = stored && canReadSceneRecord(store, userId, stored) ? stored : undefined;
    result = projectMapPins(stripped, current, reveal, (pin) => canReadMapPinTarget(store, userId, scene.campaignId, pin));
    if (scene.foregroundTiles !== undefined) result = { ...result, foregroundTiles: projectForegroundTiles(scene, current, canManageForeground(store, userId, scene.campaignId)) };
  }
  if (result.levels && !canManageLevels(store, userId, scene.campaignId)) {
    const { levels: _levels, activationHistory: _activations, ...visible } = result;
    const occupied = !scene.active && seatFloors(store.state, scene.campaignId, userId)?.has(scene.id);
    result = occupied ? { ...visible, occupiedLevel: true } : visible;
  } else if (result.activationHistory && !canAccessPreparedScenes(store, userId, scene.campaignId)) {
    // Even an unlinked map can name inaccessible floors in its activation log.
    const { activationHistory: _activations, ...visible } = result;
    result = visible;
  }
  if (protectSetup && result.soundZones !== undefined) {
    const { soundZones: _zones, ...visible } = result;
    result = visible;
  }
  // The AI's notes on a map name hiding places and where enemies start.
  if (isRecord(result.metadata) && "mapReading" in result.metadata && !canManageSceneSecrets(store, userId, scene.campaignId)) {
    const { mapReading: _reading, ...metadata } = result.metadata;
    result = { ...result, metadata };
  }
  if ((result.sceneMix !== undefined || result.scenePhases !== undefined) && !canManageSceneMix(store, userId, scene.campaignId)) {
    const { sceneMix: _mix, scenePhases: _phases, ...visible } = result;
    result = visible;
  }
  if (publicWalls) {
    result = projectSecretDoors(result, stored);
    if (hasDoorAccess(result)) result = { ...result, walls: result.walls.map(({ playerAccess: _access, concealed: _secret, ...wall }) => wall) };
  }
  if (reveal) return result;
  // Fog history records hidden and since-removed fog geometry; it is GM data, like GET /fog/history.
  const { fogHistory: _fogHistory, ...playerScene } = result;
  // An old public event can outlive an edit to GM-only visibility. For a
  // removed mark its last history entry carries the final audience. Undo
  // may restore the annotation, in which case the live record wins.
  const publicIds = new Map<string, boolean>();
  const current = stored ?? scene;
  for (const entry of current.annotationHistory ?? []) if (entry.annotationId) publicIds.set(entry.annotationId, sceneAnnotationIsPublic(entry));
  for (const mark of current.annotations ?? []) if (mark.id) publicIds.set(mark.id, sceneAnnotationIsPublic(mark));
  // An older receipt may refer to a deletion since evicted from history.
  // Only a current scene or a proposed change can introduce new IDs.
  const canIntroduce = !scene.updatedAt || scene.updatedAt >= current.updatedAt;
  // A pair may have become visible after the GM cleared a private ruling.
  // A replay of the previous revision must not resurrect the old note.
  const liveCovers = !canIntroduce && scene.coverOverrides?.length
    ? new Map(current.coverOverrides?.map((cover) => [cover.id, cover.updatedAt])) : undefined;
  const allowed = (id: string) => publicIds.get(id) ?? canIntroduce;
  // A proposal can include new, unnumbered annotations. Evaluate their
  // audiences independently, even if there are several without IDs.
  for (const mark of scene.annotations ?? []) if (mark.id && !sceneAnnotationIsPublic(mark)) publicIds.set(mark.id, false);
  const publicAnnotations = (scene.annotations ?? []).filter((mark) => sceneAnnotationIsPublic(mark) && allowed(mark.id));
  const history = scene.annotationHistory?.filter((entry) => sceneAnnotationIsPublic(entry) && allowed(entry.annotationId));
  const visibleTokenIds = scene.coverOverrides?.length || publicAnnotations.some((mark) => mark.affectedTokenIds?.length) || history?.some((entry) => entry.affectedTokenIds?.length)
    ? new Set(visibleTokensForUser(store, userId, scene.campaignId, { sceneId: scene.id }, visibilityCache).map((token) => token.id))
    : new Set<string>();
  return {
    ...playerScene,
    ...(scene.coverOverrides ? { coverOverrides: scene.coverOverrides.filter((cover) =>
      (!liveCovers || liveCovers.get(cover.id) === cover.updatedAt) &&
      visibleTokenIds.has(cover.sourceTokenId) && visibleTokenIds.has(cover.targetTokenId)) } : {}),
    annotations: publicAnnotations.map((annotation) => {
      if (!annotation.affectedTokenIds && annotation.kind !== "template") return annotation;
      return annotationWithTargets(annotation, annotation.affectedTokenIds?.filter((id) => visibleTokenIds.has(id)));
    }),
    ...(history && { annotationHistory: history.map((entry) => entry.affectedTokenIds
      ? { ...entry, affectedTokenIds: entry.affectedTokenIds.filter((id) => visibleTokenIds.has(id)) } : entry) }),
  };
}

export function projectSceneResponseForUser(store: StateStore, userId: string, payload: unknown, campaignId?: string, readCache?: TokenVisibilityCache): unknown {
  if (Array.isArray(payload)) return payload.map((entry) => projectSceneResponseForUser(store, userId, entry, campaignId, readCache));
  if (!isRecord(payload)) return payload;
  const payloadCampaignId = typeof payload.campaignId === "string" ? payload.campaignId : campaignId;
  if (payload.entity === "scene" && isRecord(payload.data)) {
    const data = payload.data;
    const sceneId = typeof payload.id === "string" ? payload.id : typeof data.id === "string" ? data.id : undefined;
    const existing = store.state.scenes.find((scene) => scene.id === sceneId);
    const sceneCampaignId = campaignId ?? existing?.campaignId ?? (typeof data.campaignId === "string" ? data.campaignId : undefined);
    const projectedData = { ...data };
    delete projectedData.foregroundTile;
    // Proposal changes contain partial scenes without identity fields. Supply
    // their authoritative context for projection, while keeping the wire patch partial.
    const annotationRecords = (value: unknown) => Array.isArray(value) ? value.filter(isRecord).map((annotation) => ({
      ...annotation,
      ...(annotation.affectedTokenIds !== undefined ? { affectedTokenIds: Array.isArray(annotation.affectedTokenIds) ? annotation.affectedTokenIds.filter((id) => typeof id === "string") : [] } : {}),
    })) : [];
    const projected = sceneCampaignId ? scenePayloadForUser(store, userId, {
      ...data, id: sceneId ?? "", campaignId: sceneCampaignId,
      ...(data.walls !== undefined ? { walls: Array.isArray(data.walls) ? data.walls.filter(isRecord) : [] } : {}),
      ...(data.coverOverrides !== undefined ? { coverOverrides: Array.isArray(data.coverOverrides) ? data.coverOverrides.filter(isRecord) : [] } : {}),
      annotations: annotationRecords(data.annotations),
      ...(data.annotationHistory !== undefined ? { annotationHistory: annotationRecords(data.annotationHistory) } : {}),
    } as unknown as Scene) : undefined;
    for (const key of ["walls", "levels", "soundZones", "sceneMix", "scenePhases", "foregroundTiles", "mapPins", "annotations", "annotationHistory", "coverOverrides", "sceneEditHistory", "fogHistory", "activationHistory"] as const) {
      if (data[key] === undefined) continue;
      if (projected && key in projected) projectedData[key] = projected[key];
      else delete projectedData[key];
    }
    return { ...payload, data: projectedData };
  }
  if (typeof payload.id === "string" && typeof payload.campaignId === "string" && (Array.isArray(payload.activationHistory) || Array.isArray(payload.annotations) || Array.isArray(payload.coverOverrides) || Array.isArray(payload.fogHistory) || Array.isArray(payload.foregroundTiles) || isRecord(payload.levels) || Array.isArray(payload.walls) || payload.soundZones !== undefined || payload.sceneMix !== undefined || payload.scenePhases !== undefined)) return scenePayloadForUser(store, userId, payload as unknown as Scene, readCache);
  // Include proposal wrappers and rollback guards: their expected scenes are
  // authoritative internally, but must use the same caller projection on the wire.
  let result = payload;
  for (const key of ["scene", "current", "scenes", "proposal", "proposals", "changesJson", "inverseChangesJson", "revertGuardsJson", "expected"]) {
    if (payload[key] === undefined) continue;
    const projected = projectSceneResponseForUser(store, userId, payload[key], payloadCampaignId, readCache);
    if (projected !== payload[key]) result = { ...result, [key]: projected };
  }
  return result;
}

/** A membership hash cannot encode changes of floor, token control or sight.
 * Level acknowledgements contain no map data and remain safe after a crossing. */
export function sceneReplayAllowed(store: StateStore, request: FastifyRequest, userId: string): boolean {
  const route = request.routeOptions.url;
  if (!route || !isRecord(request.params)) return true;
  if (route.startsWith("/api/v1/scenes/:sceneId") && route !== "/api/v1/scenes/:sceneId/levels") {
    const { sceneId } = request.params;
    const scene = store.state.scenes.find((floor) => floor.id === sceneId);
    if (request.method === "PATCH" && route.endsWith("/annotations")) return !!scene && canEditAnnotationGroup(store, userId, scene);
    if (isRecord(request.body) && (request.body.sceneMix !== undefined || request.body.scenePhases !== undefined)) return !!scene &&
      canManageSceneMix(store, userId, scene.campaignId) && canReadSceneRecord(store, userId, scene);
    if (route.endsWith("/tokens/art")) return !!scene && canReadSceneRecord(store, userId, scene) &&
      canCampaign(store, userId, scene.campaignId, "token.create") && isRecord(request.body) &&
      typeof request.body.imageAssetId === "string" && validTokenArt(store, userId, scene.campaignId, request.body.imageAssetId);
    return !scene || canReadSceneRecord(store, userId, scene);
  }
  if (route.startsWith("/api/v1/tokens/:tokenId")) {
    const { tokenId } = request.params;
    const token = store.state.tokens.find((piece) => piece.id === tokenId);
    const scene = token && store.state.scenes.find((floor) => floor.id === token.sceneId);
    if (isRecord(request.body) && request.body.faceChange !== undefined) return Boolean(scene && token &&
      canManageTokenFaces(store, userId, scene.campaignId) && canReadSceneRecord(store, userId, scene) &&
      isTokenVisibleToUser(store, userId, scene.campaignId, token));
    if (isLampPatch(request.body)) return Boolean(scene && token && canReadSceneRecord(store, userId, scene) &&
      isTokenVisibleToUser(store, userId, scene.campaignId, token) &&
      canUseLamp(store, userId, scene.campaignId, token, request.body, isTokenOwnedByUser(store, userId, token)));
    if (scene?.levels || (request.method === "PATCH" && editsTokenLinks(request.body))) {
      return !!scene && !!token && canReadSceneRecord(store, userId, scene) && isTokenVisibleToUser(store, userId, scene.campaignId, token);
    }
  }
  return true;
}

/** Keep the actual ranks across gaps. Older archives can also have duplicate
 * ranks. Split just the tied block, preserving the order of all other rows. */
export function adjacentSceneMove(ordered: Scene[], first: number): Array<{ scene: Scene; sortOrder: number }> {
  const low = ordered[first]!;
  const high = ordered[first + 1]!;
  const swapped = ordered.slice();
  swapped[first] = high;
  swapped[first + 1] = low;
  let start = first, end = first + 2;
  while (start && ordered[start - 1]!.sortOrder === low.sortOrder) start--;
  while (end < ordered.length && ordered[end]!.sortOrder === high.sortOrder) end++;
  if (start === first && end === first + 2 && low.sortOrder !== high.sortOrder) {
    return [{ scene: high, sortOrder: low.sortOrder }, { scene: low, sortOrder: high.sortOrder }];
  }
  const next = ordered[end]?.sortOrder ?? high.sortOrder + end - start;
  const step = (next - low.sortOrder) / (end - start);
  const plan = swapped.slice(start, end).map((scene, i) => ({ scene, sortOrder: low.sortOrder + step * i }));
  // Adjacent floating point values may leave no representable rank in between.
  if (plan.some(({ sortOrder }, i) => !Number.isFinite(sortOrder) || sortOrder >= next || (i > 0 && sortOrder <= plan[i - 1]!.sortOrder))) {
    return swapped.map((scene, i) => ({ scene, sortOrder: i + 1 }));
  }
  return plan;
}

export function compareScenesForDisplay(left: Scene, right: Scene): number {
  return left.sortOrder - right.sortOrder || left.createdAt.localeCompare(right.createdAt) || left.name.localeCompare(right.name);
}

export function activateSceneForCampaignSession(store: StateStore, scene: Scene, userId: string, activatedAt: string): void {
  const deactivatedSceneIds: string[] = [];
  for (const existing of store.state.scenes) {
    if (existing.campaignId !== scene.campaignId || existing.id === scene.id || !existing.active) continue;
    existing.active = false;
    existing.updatedAt = activatedAt;
    deactivatedSceneIds.push(existing.id);
  }
  scene.active = true;
  scene.updatedAt = activatedAt;
  appendSceneActivationHistory(scene, { activatedAt, activatedByUserId: userId, previousActiveSceneId: deactivatedSceneIds[0], deactivatedSceneIds, source: "activate" });
}

export function requireSceneTacticalMutationGuard(request: FastifyRequest, reply: FastifyReply, scene: Scene, expectedUpdatedAtValue: unknown, operation: string): true | FastifyReply {
  const idempotencyKey = opaqueHeaderText(request.headers["idempotency-key"]);
  if (!idempotencyKey) return badRequest(reply, `${operation} requires an Idempotency-Key header`);
  const expectedUpdatedAt = normalizeNonEmptyString(expectedUpdatedAtValue);
  if (!expectedUpdatedAt) return badRequest(reply, "expectedUpdatedAt must be a non-empty string");
  if (!Number.isFinite(Date.parse(expectedUpdatedAt))) return badRequest(reply, "expectedUpdatedAt must be a valid date-time");
  if (expectedUpdatedAt !== scene.updatedAt) {
    return staleWriteConflict(reply, { resourceType: "scene", resourceId: scene.id, expectedUpdatedAt, currentUpdatedAt: scene.updatedAt, current: withoutSceneEditHistory(scene) });
  }
  return true;
}
