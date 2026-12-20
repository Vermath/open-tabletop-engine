import type { Scene } from "@open-tabletop/core";

/** Pixel positions and distances cannot be replayed across different maps or grids. */
export function mapFrameKey(scene: Scene) {
  return JSON.stringify([scene.campaignId, scene.id, scene.createdAt, scene.backgroundAssetId, scene.width, scene.height,
    scene.gridType, scene.gridSize, scene.gridOrigin?.x, scene.gridOrigin?.y]);
}
