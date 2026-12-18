import { processPhoto, type PhotoRequest } from "./raster.js";

self.onmessage = ({ data }: MessageEvent<PhotoRequest>) => {
  try {
    const result = processPhoto(data);
    self.postMessage(result, { transfer: "data" in result ? [result.data.buffer] : [] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "Cannot straighten this page." });
  }
};
