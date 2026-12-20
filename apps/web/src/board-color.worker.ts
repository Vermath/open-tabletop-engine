import type { BoardBitmap } from "./board-map-image.js";

function colorMap(bitmap: ImageBitmap, filter: string): BoardBitmap {
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (context && "filter" in context) {
      context.filter = filter;
      if (context.filter !== "none") {
        context.drawImage(bitmap, 0, 0);
        if (!context.isContextLost?.()) {
          const result = canvas.transferToImageBitmap();
          bitmap.close();
          return { bitmap: result, filter };
        }
      }
    }
  } catch {
    // Return the original if this device cannot allocate a full-size canvas.
  }
  return { bitmap };
}

self.onmessage = ({ data }: MessageEvent<Required<BoardBitmap>>) => {
  const result = colorMap(data.bitmap, data.filter);
  self.postMessage(result, { transfer: [result.bitmap] });
};
