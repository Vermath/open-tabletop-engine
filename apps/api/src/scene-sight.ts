import {
  castFitsScene, computeFogRevealPolygon, computeSceneLightPolygons, computeTokenVisionPolygons, type FogRegion,
  isPathVisibleInSceneVision, isPointInsideVisionPolygon, isPointVisibleInSceneVision, type MapSignal, type Scene,
  type StoredSceneMemory, type Token, tokenCenter as centerOfToken, type VisionPoint, type VisionPointSample,
  type VisionPointSamplePolygon, type VisionPolygon, type VisionSnapshot, wallBlocksSightFrom,
} from "@open-tabletop/core";
import { lineSegmentIntersection, roundDistance, roundVisionPoint } from "./app-values.js";
import { boardPlayerSeat, isTokenOwnedByUser } from "./board-seat.js";
import { canAccessPreparedScenes, canCampaign, canReadSceneRecord, readableScenesForUser } from "./campaign-record-access.js";
import { creatureSight } from "./creature-sight.js";
import { doorManager, doorOffers, doorPrompts } from "./door-offers.js";
import { mapAmbienceForUser } from "./map-ambience.js";
import { tokenLayer, tokenVisionOuterRadius } from "./request-patches.js";
import { foregroundContains, type ResolvedForeground, resolveForeground } from "./scene-foreground.js";
import { levelOffers } from "./scene-levels.js";
import { memoryForScene, projectMemory, rememberSight } from "./scene-memory.js";
import { exceedsSceneVisionBudget, SceneVisionBudgetError } from "./scene-vision-budget.js";
import { projectSecretDoors } from "./secret-doors.js";
import type { StateStore } from "./store.js";
import { lampFrames, visibleLamps } from "./token-lamp.js";
import type { PreparedTokenMoveBatchCommand } from "./token-move-command.js";

export interface TokenVisibilityCache {
  scenes: Map<string, CachedSceneVisibility | { key: string; overBudget: true }>;
  levelAccess?: Map<string, Set<string>>;
  /** Limited to the synchronous scene or campaign read that created the cache. */
  snapshot?: { userId: string; campaignId: string; visible: WeakMap<Token, boolean> };
}

interface CachedSceneVisibility {
  key: string;
  sightScene: Scene;
  projectedTokens?: Token[];
  memory?: StoredSceneMemory;
  activeFog: FogRegion[];
  fogPolygons: VisionPolygon[];
  lightPolygons: VisionPolygon[];
  darknessPolygons: VisionPolygon[];
  carried: VisionPolygon[][];
  lightsByUser?: Map<string, VisionPolygon[]>;
  foregroundByUser?: Map<string, ResolvedForeground>;
  ownedVisionByStoreTokens: Map<string, VisionPolygon[]>;
  ownedVisionByProvidedTokens: WeakMap<Token[], Map<string, VisionPolygon[]>>;
}

export function createTokenVisibilityCache(): TokenVisibilityCache {
  return { scenes: new Map() };
}

export function createCreatureSight(store: StateStore, cache = createTokenVisibilityCache()) {
  return creatureSight(store, (scene, owner) => {
    const visibility = sceneVisibilityForCache(store, scene, cache);
    if ("overBudget" in visibility) return;
    const covered = owner && foregroundForUser(store, owner, scene, visibility)?.covered || [];
    const lights = owner ? lightsForUser(store, owner, scene, visibility, covered)
      : [...visibility.lightPolygons, ...visibleLamps(visibility.carried)];
    return { map: visibility.sightScene, covered, fogActive: visibility.activeFog.length > 0 || !!visibility.memory,
      polygons: [...visibility.fogPolygons, ...lights] };
  });
}

export function createSceneReadCache(userId: string, campaignId: string): TokenVisibilityCache {
  return { ...createTokenVisibilityCache(), snapshot: { userId, campaignId, visible: new WeakMap() } };
}

// Only a full scene read may share the store's sight polygons. Ad hoc sets
// (copies, previews and tools) must still cast from their own supplied pieces.
type TokenSource = Token[] | { sceneId: string } | { sceneIds: ReadonlySet<string> };

export function visibleTokensForUser(store: StateStore, userId: string, campaignId: string, source: TokenSource, cache?: TokenVisibilityCache): Token[] {
  const tokens = Array.isArray(source) ? source : "sceneId" in source
    ? store.state.tokens.filter((token) => token.sceneId === source.sceneId)
    : store.state.tokens.filter((token) => source.sceneIds.has(token.sceneId));
  const canReveal = canReadHiddenTokens(store, userId, campaignId);
  if (canReveal && canAccessPreparedScenes(store, userId, campaignId)) return tokens;
  const visibilityCache = cache ?? createTokenVisibilityCache();
  const provided = Array.isArray(source) ? source : undefined;
  const snapshot = !provided && visibilityCache.snapshot;
  const decisions = snapshot && snapshot.userId === userId && snapshot.campaignId === campaignId ? snapshot.visible : undefined;
  return tokens.filter((token) => {
    const previous = decisions?.get(token);
    if (previous !== undefined) return previous;
    const visible = isTokenVisibleToUser(store, userId, campaignId, token, provided, visibilityCache, canReveal);
    decisions?.set(token, visible);
    return visible;
  });
}

export function rememberSceneSight(store: StateStore, scene: Scene, travellers: Token[], checked?: PreparedTokenMoveBatchCommand["checkedPlan"]) {
  if (!store.state.sceneMemories.length) return;
  const present = scene.active ? travellers : travellers.filter((token) => scene.levels?.arrivals?.includes(token.id));
  if (!present.length) return;
  const cache = createTokenVisibilityCache();
  rememberSight(store.state, scene, present,
    (userId) => !canReadHiddenTokens(store, userId, scene.campaignId) && Boolean(boardPlayerSeat(store, userId, scene)),
    (userId, token) => isTokenOwnedByUser(store, userId, token),
    (projectedTokens) => {
      const base = sceneVisibilityForCache(store, scene, cache);
      if ("overBudget" in base) return;
      // Reuse static walls, lights and fog. Source-dependent caches must
      // never refer back to a different point in the journey.
      const visibility: CachedSceneVisibility = projectedTokens ? {
        ...base, projectedTokens, carried: lampFrames(base.sightScene, projectedTokens),
        lightsByUser: undefined, foregroundByUser: undefined,
        ownedVisionByStoreTokens: new Map(), ownedVisionByProvidedTokens: new WeakMap(),
      } : base;
      return (userId, tokens) => {
        const covered = foregroundForUser(store, userId, scene, visibility)?.covered ?? [];
        return { covered, polygons: liveSight("memory", store, userId, scene, visibility, covered, tokens).polygons };
      };
    }, checked);
}

// Test the same seat projection that a real reveal would produce, including
// the light or vision the revealed piece may itself contribute.
export function detectionOwnerSight(store: StateStore, token: Token, campaignId: string) {
  const shown = { ...token, hidden: false };
  const projected = { ...store, state: { ...store.state, tokens: store.state.tokens.map(row => row.id === token.id ? shown : row) } };
  const cache = createTokenVisibilityCache();
  return (userId: string) => isTokenVisibleToUser(projected, userId, campaignId, shown, undefined, cache);
}

export function canReadHiddenTokens(store: StateStore, userId: string, campaignId: string): boolean {
  return canCampaign(store, userId, campaignId, "token.update") || canCampaign(store, userId, campaignId, "scene.update");
}

export function canMoveToken(store: StateStore, userId: string, campaignId: string, token: Token): boolean {
  if (canReadHiddenTokens(store, userId, campaignId)) return true;
  // A GM lock takes precedence over both direct ownership and the linked
  // character's owner. Editors retain their explicit placement controls.
  if (token.locked || tokenLayer(token) !== "player") return false;
  return canCampaign(store, userId, campaignId, "token.move") && isTokenOwnedByUser(store, userId, token);
}

export function isTokenVisibleToUser(store: StateStore, userId: string, campaignId: string, token: Token, sceneTokens?: Token[], cache?: TokenVisibilityCache,
  canReveal = canReadHiddenTokens(store, userId, campaignId)): boolean {
  if (!canReveal && (tokenLayer(token) === "gm" || token.hidden)) return false;
  const scene = store.state.scenes.find((item) => item.id === token.sceneId);
  if (!scene) return false;
  if (scene.levels) {
    const key = JSON.stringify([campaignId, userId]);
    const roomCache = cache && (cache.levelAccess ??= new Map());
    let access = roomCache?.get(key);
    if (!access) {
      access = new Set(readableScenesForUser(store, userId, campaignId).map((floor) => floor.id));
      roomCache?.set(key, access);
    }
    if (!access.has(scene.id)) return false;
  }
  if (canReveal) return true;
  if (isTokenOwnedByUser(store, userId, token)) return true;
  return isScenePositionVisible(store, userId, scene, centerOfToken(token), cache, sceneTokens);
}

export function mapCastAudience(store: StateStore, campaignId: string, cast: MapSignal) {
  const scene = store.state.scenes.find((candidate) => candidate.campaignId === campaignId && candidate.id === cast.sceneId);
  if (!scene || !castFitsScene(cast, scene)) return () => false;
  const cache = createTokenVisibilityCache();
  const viewers = new Map<string, boolean>();
  const visible = (userId: string) => {
    if (!canReadSceneRecord(store, userId, scene)) return false;
    if (canReadHiddenTokens(store, userId, campaignId)) return true;
    if (cast.kind === "spotlight") return isScenePositionVisible(store, userId, scene, cast.at, cache);
    if (cast.kind === "effect") {
      return isScenePositionVisible(store, userId, scene, cast.from, cache) && isScenePositionVisible(store, userId, scene, cast.to, cache);
    }
    const visibility = sceneVisibilityForCache(store, scene, cache);
    if ("overBudget" in visibility) return false;
    const covered = foregroundForUser(store, userId, scene, visibility)?.covered ?? [];
    return isPathVisibleInSceneVision(scene, cast.points, liveSight("path", store, userId, scene, visibility, covered), covered);
  };
  return (userId: string) => {
    if (!viewers.has(userId)) viewers.set(userId, visible(userId));
    return viewers.get(userId)!;
  };
}

/** A GM sees the whole map. Anyone else needs light, sight and an uncovered spot. */
export function isScenePositionVisibleToUser(store: StateStore, userId: string, scene: Scene, center: VisionPoint, cache?: TokenVisibilityCache) {
  return canReadHiddenTokens(store, userId, scene.campaignId) || isScenePositionVisible(store, userId, scene, center, cache);
}

function isScenePositionVisible(store: StateStore, userId: string, scene: Scene, center: VisionPoint, cache?: TokenVisibilityCache, sceneTokens?: Token[]) {
  const visibility = sceneVisibilityForCache(store, scene, cache);
  if ("overBudget" in visibility) return false;
  const covered = foregroundForUser(store, userId, scene, visibility)?.covered ?? [];
  if (covered.some((tile) => foregroundContains(tile, center))) return false;
  return isPointVisibleInSceneVision(center, liveSight("point", store, userId, scene, visibility, covered, sceneTokens));
}

function foregroundForUser(store: StateStore, userId: string, scene: Scene, visibility: CachedSceneVisibility): ResolvedForeground | undefined {
  if (!scene.foregroundTiles?.length) return undefined;
  const resolved = visibility.foregroundByUser ??= new Map();
  const cached = resolved.get(userId);
  if (cached) return cached;
  const gm = canManageForeground(store, userId, scene.campaignId);
  const seats = new Set(gm
    ? store.state.members.filter((member) => member.campaignId === scene.campaignId && member.role === "player").map((member) => member.userId)
    : canCampaign(store, userId, scene.campaignId, "token.move") ? [userId] : []);
  const actors = new Set(store.state.actors.filter((actor) => actor.campaignId === scene.campaignId && actor.ownerUserId && seats.has(actor.ownerUserId)).map((actor) => actor.id));
  // Work from a complete scene frame, never just the pieces that moved.
  const result = resolveForeground(scene, visibility.projectedTokens ?? store.state.tokens, gm,
    (token) => Boolean(token.ownerUserIds?.some((id) => seats.has(id)) || (token.actorId && actors.has(token.actorId))),
    (point, covered) => isPointVisibleInSceneVision(point, liveSight("point", store, userId, scene, visibility, covered)));
  resolved.set(userId, result);
  return result;
}

function lightsForUser(store: StateStore, userId: string, scene: Scene, visibility: CachedSceneVisibility, covered: ResolvedForeground["covered"]) {
  if (!visibility.carried.length) return visibility.lightPolygons;
  const seats = visibility.lightsByUser ??= new Map();
  const known = seats.get(userId);
  if (known) return known;
  const lamps = visibleLamps(visibility.carried, canReadHiddenTokens(store, userId, scene.campaignId) ? undefined : {
    visibilityMode: scene.visibilityMode,
    fogActive: visibility.activeFog.length > 0 || Boolean(visibility.memory),
    polygons: [...visibility.fogPolygons, ...ownedVisionPolygonsForUser(store, userId, visibility), ...visibility.darknessPolygons],
    covered,
  });
  const result = [...visibility.lightPolygons, ...lamps];
  seats.set(userId, result);
  return result;
}

function liveSight(
  purpose: "point" | "path" | "memory", store: StateStore, userId: string, scene: Scene,
  visibility: CachedSceneVisibility, covered: ResolvedForeground["covered"], tokens?: Token[],
) {
  // Outside dynamic lighting, ordinary lights cannot affect point visibility.
  // Keep every polygon for memory, paths, rendering and light diagnostics.
  const lights = purpose === "point" && scene.visibilityMode !== "dynamic"
    ? visibility.darknessPolygons : lightsForUser(store, userId, scene, visibility, covered);
  return {
    visibilityMode: scene.visibilityMode,
    fogActive: visibility.activeFog.length > 0 || Boolean(visibility.memory),
    polygons: [...visibility.fogPolygons, ...ownedVisionPolygonsForUser(store, userId, visibility, tokens), ...lights],
  };
}

/** Keep the workspace available for repair while explicit geometry requests
 * retain their 422 diagnostics. No computed sight is a closed mask for players. */
export function campaignVisionForUser(store: StateStore, userId: string, campaignId: string, scene: Scene, cache: TokenVisibilityCache): VisionSnapshot {
  if ("overBudget" in sceneVisibilityForCache(store, scene, cache)) {
    const restricted = !canReadHiddenTokens(store, userId, campaignId);
    return { sceneId: scene.id, userId, fogActive: restricted, strictVisibility: restricted, polygons: [] };
  }
  return visionSnapshotForUser(store, userId, campaignId, scene, cache);
}

export function visionSnapshotForUser(store: StateStore, userId: string, campaignId: string, scene: Scene, cache?: TokenVisibilityCache): VisionSnapshot {
  const visibility = sceneVisibilityForCache(store, scene, cache);
  if ("overBudget" in visibility) throw new SceneVisionBudgetError();
  const { activeFog, memory, darknessPolygons } = visibility;
  const overhead = foregroundForUser(store, userId, scene, visibility);
  const lightPolygons = lightsForUser(store, userId, scene, visibility, overhead?.covered ?? []);
  const foreground = overhead?.view;
  const base = { sceneId: scene.id, userId, ...(foreground && (foreground.entries.length || foreground.raisedTileIds.length) ? { foreground } : {}) };
  const restricted = !canReadHiddenTokens(store, userId, campaignId);
  const fogActive = restricted && (scene.visibilityMode === "dynamic" || activeFog.length > 0 || Boolean(memory));
  const strict = restricted && (Boolean(memory) || darknessPolygons.length > 0);
  const snapshot: VisionSnapshot = { ...base, fogActive, polygons: fogActive || strict
    ? [...visibility.fogPolygons, ...ownedVisionPolygonsForUser(store, userId, visibility), ...lightPolygons] : lightPolygons };
  if (strict) snapshot.strictVisibility = true;
  if (scene.soundZones?.length) {
    const audible = mapAmbienceForUser(store, userId, scene);
    if (audible) snapshot.mapAmbience = audible;
  }
  if (memory) {
    const seat = restricted ? boardPlayerSeat(store, userId, scene) : undefined;
    snapshot.mapMemory = projectMemory(memory, scene, seat, snapshot.polygons, overhead?.covered ?? []);
  }
  if (scene.levels && canCampaign(store, userId, campaignId, "token.move") && canCampaign(store, userId, campaignId, "token.read")) {
    const offers = levelOffers(store.state, scene, snapshot);
    if (offers.length) snapshot.levelOffers = offers;
  }
  if (restricted) {
    const offers = doorOffers(store, userId, scene, snapshot, overhead?.covered ?? []);
    if (offers.length) {
      snapshot.sceneUpdatedAt = scene.updatedAt;
      snapshot.doorOffers = offers;
    }
  } else {
    const prompts = doorPrompts(store, userId, campaignId);
    if (prompts.length) snapshot.doorPrompts = prompts;
  }
  return snapshot;
}

function ownedVisionPolygonsForUser(store: StateStore, userId: string, visibility: CachedSceneVisibility, sceneTokens?: Token[]): VisionPolygon[] {
  const userCache = sceneTokens ? providedTokenVisionCache(visibility, sceneTokens) : visibility.ownedVisionByStoreTokens;
  const cached = userCache.get(userId);
  if (cached) return cached;
  const polygons = computeOwnedVisionPolygonsForUser(store, userId, visibility.sightScene, sceneTokens ?? visibility.projectedTokens);
  userCache.set(userId, polygons);
  return polygons;
}

function computeOwnedVisionPolygonsForUser(store: StateStore, userId: string, scene: Scene, sceneTokens?: Token[]): VisionPolygon[] {
  const tokens = sceneTokens ?? store.state.tokens;
  return tokens.filter((item) => item.sceneId === scene.id && !item.hidden && tokenLayer(item) === "player" && item.visionEnabled && tokenVisionOuterRadius(item) > 0 && isTokenOwnedByUser(store, userId, item)).flatMap((token) => computeTokenVisionPolygons(scene, token));
}

function providedTokenVisionCache(visibility: CachedSceneVisibility, sceneTokens: Token[]): Map<string, VisionPolygon[]> {
  const cached = visibility.ownedVisionByProvidedTokens.get(sceneTokens);
  if (cached) return cached;
  const userCache = new Map<string, VisionPolygon[]>();
  visibility.ownedVisionByProvidedTokens.set(sceneTokens, userCache);
  return userCache;
}

function sceneVisibilityForCache(store: StateStore, scene: Scene, cache?: TokenVisibilityCache): CachedSceneVisibility | { key: string; overBudget: true } {
  const key = `${scene.id}:${scene.updatedAt}`;
  const cached = cache?.scenes.get(scene.id);
  if (cached?.key === key) return cached;
  const visibility = exceedsSceneVisionBudget(scene.walls, scene.lights, store.state.tokens, scene.id)
    ? { key, overBudget: true as const }
    : { ...computeSceneVisibility(projectSecretDoors(scene), key, store.state.tokens), memory: memoryForScene(store.state, scene) };
  cache?.scenes.set(scene.id, visibility);
  return visibility;
}

function computeSceneVisibility(scene: Scene, key: string, tokens: readonly Token[]): CachedSceneVisibility {
  const activeFog = scene.fog.filter((region) => !region.hidden);
  const fogPolygons = activeFog.map((region) => computeFogRevealPolygon(scene, region)).filter((polygon): polygon is VisionPolygon => Boolean(polygon));
  const lightPolygons = computeSceneLightPolygons(scene);
  return { key, sightScene: scene, carried: lampFrames(scene, tokens), activeFog, fogPolygons, lightPolygons, darknessPolygons: lightPolygons.filter((polygon) => polygon.lightingEffect === "darkness"), ownedVisionByStoreTokens: new Map(), ownedVisionByProvidedTokens: new WeakMap() };
}

export function normalizeVisionSamplePoint(scene: Scene, x: string | undefined, y: string | undefined): VisionPoint | undefined {
  const point = { x: Number(x), y: Number(y) };
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return undefined;
  if (point.x < 0 || point.y < 0 || point.x > scene.width || point.y > scene.height) return undefined;
  return point;
}

export function visionPointSampleForUser(store: StateStore, userId: string, campaignId: string, scene: Scene, point: VisionPoint, cache?: TokenVisibilityCache): VisionPointSample {
  const snapshot = visionSnapshotForUser(store, userId, campaignId, scene, cache);
  const containingPolygons = snapshot.polygons.filter((polygon) => isPointInsideVisionPolygon(point, polygon)).map(visionPointSamplePolygon);
  const hiddenBy = containingPolygons.filter((polygon) => polygon.mode === "hide");
  const illuminatedBy = containingPolygons.filter((polygon) => polygon.source === "light" && polygon.lightingEffect !== "darkness");
  const revealedBy = containingPolygons.filter((polygon) => polygon.source !== "light" && polygon.mode !== "hide");
  const covered = scene.foregroundTiles?.some((tile) => tile.audience === "players" && tile.kind !== "cue" && !snapshot.foreground?.raisedTileIds.includes(tile.id) && foregroundContains(tile, point));
  const visible = canReadHiddenTokens(store, userId, campaignId) || (!covered && isPointVisibleInSceneVision(point, { visibilityMode: scene.visibilityMode, fogActive: snapshot.fogActive, polygons: snapshot.polygons }));
  return { sceneId: scene.id, userId, point, fogActive: snapshot.fogActive, visible, revealedBy, hiddenBy, illuminatedBy, blockedBy: visible ? [] : visionBlockersForPoint(store, userId, scene, point) };
}

function visionPointSamplePolygon(polygon: VisionPolygon): VisionPointSamplePolygon {
  return { polygonId: polygon.id, source: polygon.source, sourceId: polygon.sourceId, mode: polygon.mode, radius: polygon.radius, lightLevel: polygon.lightLevel, color: polygon.color, opacity: polygon.opacity, senseType: polygon.senseType, lightingEffect: polygon.lightingEffect, magical: polygon.magical };
}

function visionBlockersForPoint(store: StateStore, userId: string, scene: Scene, point: VisionPoint): VisionPointSample["blockedBy"] {
  const origins = [
    ...store.state.tokens.filter((token) => token.sceneId === scene.id && !token.hidden && tokenLayer(token) === "player" &&
      token.visionEnabled && tokenVisionOuterRadius(token) > 0 && isTokenOwnedByUser(store, userId, token))
      .map((token) => ({ source: "token" as const, sourceId: token.id, origin: centerOfToken(token), radius: tokenVisionOuterRadius(token) })),
    ...scene.lights.filter((light) => light.shadows !== false)
      .map((light) => ({ source: "light" as const, sourceId: light.id, origin: { x: light.x, y: light.y }, radius: light.dimRadius ?? light.radius })),
  ];
  const blockers = new Map<string, VisionPointSample["blockedBy"][number]>();
  const walls = doorManager(store, userId, scene.campaignId) ? scene.walls : projectSecretDoors(scene).walls;
  for (const source of origins) {
    if (Math.hypot(point.x - source.origin.x, point.y - source.origin.y) > source.radius) continue;
    for (const wall of walls) {
      if (!wallBlocksSightFrom(wall, source.origin, point)) continue;
      const intersection = lineSegmentIntersection(source.origin, point, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 });
      if (intersection) {
        blockers.set(`${source.source}:${source.sourceId}:${wall.id}`, { wallId: wall.id, kind: wall.kind, blocksMovement: wall.blocksMovement, source: source.source, sourceId: source.sourceId, intersection: roundVisionPoint(intersection), distanceFromSource: roundDistance(Math.hypot(intersection.x - source.origin.x, intersection.y - source.origin.y)), distanceToPoint: roundDistance(Math.hypot(point.x - intersection.x, point.y - intersection.y)) });
      }
    }
  }
  return [...blockers.values()];
}

export function canManageForeground(store: StateStore, userId: string, campaignId: string): boolean {
  return canCampaign(store, userId, campaignId, "campaign.update") && canCampaign(store, userId, campaignId, "token.reveal");
}
