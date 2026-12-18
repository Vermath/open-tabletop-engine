import { straighten, type PhotoRequest } from "./raster.js";

self.onmessage = ({ data }: MessageEvent<PhotoRequest>) => {
  try {
    const raster = straighten(data);
    self.postMessage(raster, { transfer: [raster.data.buffer] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "Cannot straighten this page." });
  }
};
