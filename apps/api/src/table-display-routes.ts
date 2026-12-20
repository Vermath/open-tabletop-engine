import { randomUUID } from "node:crypto";
import type { TableDisplayBoard, TableDisplayResponse } from "@open-tabletop/api-contracts";
import { isMapVideoMetadata, isMapVideoMimeType, sceneGridOverlayVisible, type Combat, type MapAsset, type Scene, type Token, type VisionSnapshot } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { isAssetDeliverable } from "./asset-operations.js";
import { projectForegroundTiles } from "./scene-foreground.js";
import type { StateStore } from "./store.js";

interface DisplayDependencies<TCache> {
  store: StateStore;
  requireAccess(reply: FastifyReply, headers: FastifyRequest["headers"], campaignId: string): true | FastifyReply;
  createTokenVisibilityCache(): TCache;
  scenePayloadForUser(store: StateStore, userId: string, scene: Scene): Scene;
  visibleTokensForUser(store: StateStore, userId: string, campaignId: string, tokens: Token[], cache: TCache): Token[];
  visionSnapshotForUser(store: StateStore, userId: string, campaignId: string, scene: Scene, cache: TCache): VisionSnapshot;
  combatPayloadForUser(store: StateStore, userId: string, combat: Combat): Combat;
}

function readOnly(): never {
  throw new Error("Table display cannot modify a campaign");
}

/** A request-local seat. It cannot inherit user ownership, delegated access, or extra role grants. */
function observerStore(store: StateStore, scene: Scene, userId: string): StateStore {
  const { campaignId, createdAt, updatedAt } = scene;
  return {
    state: {
      ...store.state,
      members: [{ id: userId, campaignId, userId, role: "observer", createdAt, updatedAt }],
      permissionGrants: [],
    },
    save: readOnly,
    replace: readOnly,
  };
}

// Keep only attributes consumed by the board. A projected map has no histories,
// delegation roster, GM rulings, raw fog, generated prompts or private notes.
function displayScene(scene: Scene): Scene {
  const { id, campaignId, name, width, height, gridType, gridSize, gridOrigin, visibilityMode, backgroundAssetId,
    weather, daylight, walls, lights, annotations, difficultTerrain, mapPins, foregroundTiles, createdAt, updatedAt } = scene;
  return {
    id, campaignId, name, width, height, gridType, gridSize, gridOrigin, visibilityMode, backgroundAssetId,
    weather, daylight, walls, lights, mapPins, createdAt, updatedAt, active: true, sortOrder: 0, fog: [],
    metadata: { gridOverlayVisible: sceneGridOverlayVisible(scene) },
    difficultTerrain: difficultTerrain?.map(({ id, sceneId, label, points, color, surface, createdAt, updatedAt }) =>
      ({ id, sceneId, label, points, color, surface, createdAt, updatedAt, createdByUserId: "table-display" })),
    annotations: annotations.map(({ id, sceneId, kind, label, layer, templateShape, points, radius, color, expiresAt, createdAt, updatedAt }) =>
      ({ id, sceneId, kind, label, layer, templateShape, points, radius, color, expiresAt, createdAt, updatedAt, createdByUserId: "table-display" })),
    foregroundTiles: foregroundTiles?.filter((tile) => tile.audience === "players")
      .map(({ entryText: _entry, ...tile }) => tile),
  };
}

function displayToken(token: Token): Token {
  const { id, sceneId, name, x, y, width, height, rotation, elevation, layer, disposition, imageAssetId, createdAt, updatedAt } = token;
  return {
    id, sceneId, name, x, y, width, height, rotation, elevation, layer, disposition, imageAssetId, createdAt, updatedAt,
    hidden: false, locked: true, visionEnabled: false, visionRadius: 0, metadata: {},
    conditions: token.conditions?.map(({ id, name }) => ({ id, name })),
    auras: token.auras?.map(({ id, name, radius, color }) => ({ id, name, radius, color })),
    ...(token.targetedByUserIds?.length ? { targetedByUserIds: ["table-display"] } : {}),
  };
}

function displayAsset(asset: MapAsset): MapAsset | undefined {
  if (!isAssetDeliverable(asset)) return;
  const { id, campaignId, mimeType, sizeBytes, image, video, createdAt, updatedAt } = asset;
  if (!mimeType.startsWith("image/") && !(asset.storage && isMapVideoMetadata(video) && isMapVideoMimeType(mimeType))) return;
  // Managed art carries no storage reference, signature or filename. Its blob
  // route rechecks the observer's current access on every request.
  let url = `/api/v1/assets/${encodeURIComponent(id)}/blob?tableDisplay=true`;
  if (!asset.storage) {
    if (/^data:image\/(png|jpeg|webp|gif|avif|svg\+xml)[;,]/i.test(asset.url)) url = asset.url;
    else {
      try {
        const source = new URL(asset.url, "https://table.invalid");
        if (source.username || source.password || source.protocol !== "https:" || /^\/api(?:\/|$)/i.test(decodeURIComponent(source.pathname))) return;
        if (!asset.url || !(asset.url.startsWith("/") || asset.url.startsWith("https://"))) return;
        url = source.origin === "https://table.invalid" ? source.pathname + source.search : source.href;
      } catch { return; }
    }
  }
  return { id, campaignId, name: "Table art", url, mimeType, sizeBytes, image, video, createdAt, updatedAt };
}

/** A previously projected URL must stop working when the scene, fog or audience changes. */
export function canDisplayAsset(
  store: StateStore,
  asset: MapAsset,
  visibleTokens: (observer: StateStore, userId: string, campaignId: string, tokens: Token[]) => Token[],
): boolean {
  if (!asset.storage || !displayAsset(asset)) return false;
  if (!store.state.campaigns.some((campaign) => campaign.id === asset.campaignId && !campaign.archivedAt)) return false;
  const scene = store.state.scenes.find((item) => item.campaignId === asset.campaignId && item.active);
  if (!scene) return false;
  if (scene.backgroundAssetId === asset.id) return true;
  if (!asset.mimeType.startsWith("image/")) return false;
  if (projectForegroundTiles(scene, scene, false).some((tile) => tile.imageAssetId === asset.id)) return true;
  const candidates = store.state.tokens.filter((token) => token.sceneId === scene.id && token.imageAssetId === asset.id);
  if (candidates.length === 0) return false;
  const userId = randomUUID();
  return visibleTokens(observerStore(store, scene, userId), userId, scene.campaignId, candidates).length > 0;
}

function displayTurn(combat: Combat, tokens: Token[]): TableDisplayBoard["turn"] {
  const visible = new Set(tokens.map((token) => token.id));
  function visibleTokenId(id: string | undefined) {
    const tokenId = id && combat.combatants.find((combatant) => combatant.id === id)?.tokenId;
    return tokenId && visible.has(tokenId) ? tokenId : undefined;
  }
  const currentTokenId = visibleTokenId(combat.turnPresentation?.currentCombatantId);
  const nextTokenId = visibleTokenId(combat.turnPresentation?.nextCombatantId);
  if (currentTokenId || nextTokenId) return { round: combat.round, currentTokenId, nextTokenId };
}

function displayBoard<TCache>(source: Scene, dependencies: DisplayDependencies<TCache>): TableDisplayBoard {
  const userId = randomUUID();
  const observer = observerStore(dependencies.store, source, userId);
  const cache = dependencies.createTokenVisibilityCache();
  const scene = displayScene(dependencies.scenePayloadForUser(observer, userId, source));
  const sceneTokens = observer.state.tokens.filter((token) => token.sceneId === scene.id);
  const tokens = dependencies.visibleTokensForUser(observer, userId, scene.campaignId, sceneTokens, cache).map(displayToken);
  const { fogActive, polygons, foreground, strictVisibility } = dependencies.visionSnapshotForUser(observer, userId, scene.campaignId, source, cache);
  const vision = { sceneId: scene.id, userId: "table-display", fogActive, polygons, foreground, strictVisibility };
  const required = new Set([scene.backgroundAssetId, ...tokens.map((token) => token.imageAssetId),
    ...(scene.foregroundTiles ?? []).map((tile) => tile.imageAssetId)]);
  const assets = observer.state.assets.filter((asset) => asset.campaignId === scene.campaignId && required.has(asset.id)
      && (asset.id === scene.backgroundAssetId || asset.mimeType.startsWith("image/")))
    .flatMap((asset) => displayAsset(asset) ?? []);
  const active = observer.state.combats.find((combat) => combat.campaignId === scene.campaignId && combat.active);
  const turn = active && displayTurn(dependencies.combatPayloadForUser(observer, userId, active), tokens);
  return { scene, tokens, assets, vision, turn };
}

export function registerTableDisplayRoutes<TCache>(app: FastifyInstance, dependencies: DisplayDependencies<TCache>): void {
  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/table-display", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId } = request.params;
    const allowed = dependencies.requireAccess(reply, request.headers, campaignId);
    if (allowed !== true) return allowed;
    const { state } = dependencies.store;
    if (!state.campaigns.some((campaign) => campaign.id === campaignId && !campaign.archivedAt)) {
      return reply.code(404).send({ error: "not_found", message: "Campaign unavailable" });
    }
    // Never fall back to the GM's selected prep scene or accept a viewer/scene override.
    const active = state.scenes.find((scene) => scene.campaignId === campaignId && scene.active);
    return { readOnly: true, campaignId, board: active && displayBoard(active, dependencies) } satisfies TableDisplayResponse;
  });
}
