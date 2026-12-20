import { boardArtTokens, sceneGridSize, validBoardArt, type BoardArtInput, type BoardArtResult, type MapAsset, type Scene, type Token, type VisionPoint } from "@open-tabletop/core";
import { apiPost } from "./api.js";
import { tokenCoordinatesFromCenter } from "./board-token-geometry.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { WorkspaceRequests } from "./use-workspace-requests.js";

export interface ArtPlacement {
  center?: VisionPoint;
  layer?: "map" | "player";
  cells?: number;
}

/** Keep a batch together at the drop point, wrapping on smaller scenes. */
export function boardArtLayout(
  scene: Scene, imageAssetId: string, count: number, placement: ArtPlacement = {}
): BoardArtInput {
  if (!Number.isInteger(count) || count < 1 || count > 6) throw new Error("Place between one and six copies at once.");
  const cells = Math.max(1, Math.min(6, Math.round(placement.cells ?? 1)));
  const size = sceneGridSize(scene) * cells;
  const columns = Math.min(count, Math.floor(scene.width / size));
  const rows = Math.ceil(count / columns);
  if (!columns || rows * size > scene.height) throw new Error("Choose fewer copies or a smaller size to fit this map.");
  const center = placement.center ?? { x: scene.width / 2, y: scene.height / 2 };
  const left = Math.min(scene.width - columns * size, Math.max(0, center.x - columns * size / 2));
  const top = Math.min(scene.height - rows * size, Math.max(0, center.y - rows * size / 2));
  const positions = Array.from({ length: count }, (_, index) => tokenCoordinatesFromCenter(
    scene, size, size, left + (index % columns + 0.5) * size, top + (Math.floor(index / columns) + 0.5) * size
  ));
  const input = { imageAssetId, expectedUpdatedAt: scene.updatedAt, layer: placement.layer ?? "map", width: size, height: size, positions };
  if (!validBoardArt(scene, input)) throw new Error("The grid has no room here. Try fewer copies or a different point.");
  return input;
}

interface ArtContext {
  scene?: Scene;
  canPlace: boolean;
  footprint: number;
  requests: Pick<WorkspaceRequests, "runWorkspaceBoundAction">;
  currentSceneForMutation(scene: Scene): Scene;
  activeSceneId(): string;
  localId?: () => string;
  applySceneToSnapshot(scene: Scene): void;
  applyTokensToSnapshot(tokens: Token[]): void;
  pushBoardHistoryAction(action: { kind: "tokens.create"; tokens: Token[] }): void;
  setActiveTokenLayer(layer: "map" | "player"): void;
  selectCanvasTokens(ids: string[]): void;
  setStatus(message: string): void;
}

export function boardArtPlacement(context: ArtContext) {
  return async (asset: MapAsset, count = 1, placement: ArtPlacement = {}) => {
    if (!context.canPlace) throw new Error("You cannot place artwork on this map.");
    if (!context.scene || context.activeSceneId() !== context.scene.id || context.scene.campaignId !== asset.campaignId) {
      throw new Error("Return to the original scene before placing this artwork.");
    }
    const scene = context.currentSceneForMutation(context.scene);
    const input = boardArtLayout(scene, asset.id, count, { cells: context.footprint, ...placement });
    const localId = context.localId;
    await context.requests.runWorkspaceBoundAction(
      async (request): Promise<BoardArtResult> => {
        if (localId) {
          const now = new Date().toISOString();
          return { tokens: boardArtTokens(scene.id, asset, input, localId, now), sceneUpdatedAt: now };
        }
        return apiPost<BoardArtResult>(`/api/v1/scenes/${encodeURIComponent(scene.id)}/tokens/art`, input, {
          idempotencyKey: sharedMutationIdempotencyKey(`board:art:${scene.id}`, scene.updatedAt, input), signal: request.controller.signal
        });
      },
      ({ tokens, sceneUpdatedAt }) => {
        context.applySceneToSnapshot({ ...scene, updatedAt: sceneUpdatedAt });
        context.applyTokensToSnapshot(tokens);
        if (context.activeSceneId() !== scene.id) return;
        context.pushBoardHistoryAction({ kind: "tokens.create", tokens });
        context.setActiveTokenLayer(input.layer);
        context.selectCanvasTokens(tokens.map(({ id }) => id));
        context.setStatus(count === 1 ? `${asset.name} placed on scene` : `Placed ${count} ${asset.name} tokens`);
      }
    );
  };
}
