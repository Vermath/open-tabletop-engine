import type { DungeonPlan } from "./plan.js";
import { renderMap } from "./render.js";

self.onmessage = ({ data }: MessageEvent<DungeonPlan>) => {
  void renderMap(data, true).then((raster) => self.postMessage(raster)).catch(() => self.postMessage(null));
};
