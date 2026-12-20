import { paintDungeon } from "./paint.js";
import type { DungeonPlan } from "./plan.js";

export interface Raster { cell: number; blob: Blob }

/** Native WebP when supported. A smaller second pass keeps browsers with
 * PNG-only encoding under the embedded image budget without changing cells. */
export async function renderMap(plan: DungeonPlan, useOffscreen: boolean): Promise<Raster> {
  for (const cell of [48, 28]) {
    const width = plan.width * cell, height = plan.height * cell;
    const canvas = useOffscreen ? new OffscreenCanvas(width, height) : document.createElement("canvas");
    if (!useOffscreen) { canvas.width = width; canvas.height = height; }
    try {
      const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
      if (!ctx) throw new Error("Canvas is unavailable on this device.");
      paintDungeon(ctx, plan, cell);
      const blob = "convertToBlob" in canvas
        ? await canvas.convertToBlob({ type: "image/webp", quality: 0.92 })
        : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.92));
      if (blob && blob.size > 0 && blob.size < 5.9 * 1024 * 1024 && ["image/webp", "image/png"].includes(blob.type)) return { cell, blob };
    } finally {
      canvas.width = 1;
      canvas.height = 1;
    }
  }
  throw new Error("The map could not be encoded on this device.");
}
