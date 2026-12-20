import type { BoardArtInput, MapAsset, Scene, Token } from "./types.js";

const keys = new Set(["expectedUpdatedAt", "imageAssetId", "layer", "width", "height", "positions"]);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Validate the complete layout before allocating IDs or mutating the scene. */
export function validBoardArt(scene: Pick<Scene, "width" | "height">, input: unknown): input is BoardArtInput {
  if (!input || typeof input !== "object" || Object.keys(input).some((key) => !keys.has(key))) return false;
  const { expectedUpdatedAt, imageAssetId, layer, width, height, positions } = input as Partial<BoardArtInput>;
  if (typeof expectedUpdatedAt !== "string" || !Number.isFinite(Date.parse(expectedUpdatedAt)) ||
    typeof imageAssetId !== "string" || !imageAssetId.trim() || (layer !== "map" && layer !== "player") ||
    !finite(width) || !finite(height) || width < 1 || height < 1 ||
    !Array.isArray(positions) || positions.length < 1 || positions.length > 6) return false;
  const occupied = new Set<string>();
  for (const point of positions) {
    if (!point || typeof point !== "object" || Object.keys(point).length !== 2 ||
      !finite(point.x) || !finite(point.y) || point.x < 0 || point.y < 0 ||
      point.x + width > scene.width || point.y + height > scene.height) return false;
    occupied.add(`${point.x}:${point.y}`);
  }
  return occupied.size === positions.length;
}

/** Library images are neutral artwork. An unfinished actor draft must not
 * assign a character, vision or light to the new pieces. */
export function boardArtTokens(
  sceneId: string, asset: Pick<MapAsset, "id" | "name">, input: BoardArtInput,
  createId: () => string, timestamp: string, ownerUserId?: string
): Token[] {
  return input.positions.map(({ x, y }) => ({
    id: createId(), sceneId, imageAssetId: asset.id, name: asset.name,
    x, y, width: input.width, height: input.height, layer: input.layer,
    rotation: 0, elevation: 0, disposition: "neutral", hidden: false, locked: false,
    visionEnabled: false, visionRadius: 0, ownerUserIds: ownerUserId ? [ownerUserId] : [],
    conditions: [], auras: [], targetedByUserIds: [], notes: "", metadata: {},
    createdAt: timestamp, updatedAt: timestamp
  }));
}
