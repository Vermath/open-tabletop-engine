import type { MapAsset, Scene, VisionPoint } from "@open-tabletop/core";
import { containedImageRect } from "../board-canvas-geometry.js";
import type { PrintedGrid } from "./grid.js";

export function canTraceImage(asset?: MapAsset): asset is MapAsset {
  return !!asset && asset.lifecycle?.status !== "deleted" && !asset.image?.animated
    && ["image/png", "image/jpeg", "image/webp", "image/avif"].includes(asset.mimeType)
    && (asset.url === `/api/v1/assets/${asset.id}/blob` || asset.url.startsWith("blob:"));
}

export interface TraceFrame {
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
}

/** Preserve the board's contain-at-top-left geometry, including any unused
 * space when a replacement image has a different aspect ratio. */
export function traceFrame(scene: Pick<Scene, "width" | "height">, natural: { width: number; height: number },
  raster: { width: number; height: number }): TraceFrame {
  const { width, height } = containedImageRect(natural.width, natural.height, scene.width, scene.height);
  return { width, height, scaleX: width / raster.width, scaleY: height / raster.height };
}

export const precision = (n: number) => Math.round(100 * n) / 100;

/** Suggest ordinary calibration points. The user still reviews and applies
 * them through the same two-point square-grid operation as manual clicks. */
export function suggestedIntersections(frame: TraceFrame, grid: PrintedGrid): { points: VisionPoint[]; steps: number } {
  const x = precision(grid.firstX * frame.scaleX);
  const y = precision(grid.firstY * frame.scaleY);
  return {
    points: [{ x, y }, { x: precision((grid.firstX + grid.steps * grid.size) * frame.scaleX), y }],
    steps: grid.steps,
  };
}
