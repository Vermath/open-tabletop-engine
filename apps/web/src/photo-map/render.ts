import { canvasFor, encodePreview, type PagePreview } from "../page-clip-output.js";
import type { PhotoGrid } from "./projection.js";
import { straighten, type PhotoRaster, type PhotoRequest } from "./raster.js";

async function render(request: PhotoRequest, signal: AbortSignal): Promise<PhotoRaster> {
  if (typeof Worker === "undefined") return straighten(request);
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<PhotoRaster>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      worker.onerror = () => reject(new Error("The map could not be straightened. Try a smaller image."));
      worker.onmessage = ({ data }: MessageEvent<PhotoRaster | { error: string }>) =>
        "error" in data ? reject(new Error(data.error)) : resolve(data);
      worker.postMessage(request, [request.source.data.buffer]);
    });
  } finally { worker.terminate(); }
}

export async function previewPhoto(paper: HTMLCanvasElement, grid: PhotoGrid, signal: AbortSignal): Promise<PagePreview> {
  signal.throwIfAborted();
  const context = paper.getContext("2d");
  if (!context) throw new Error("This device cannot read the map.");
  const source = context.getImageData(0, 0, paper.width, paper.height);
  const raster = await render({ source, grid }, signal);
  signal.throwIfAborted();
  const canvas = canvasFor(raster);
  const output = canvas.getContext("2d", { alpha: false });
  if (!output) throw new Error("This device cannot prepare the map.");
  output.putImageData(new ImageData(raster.data, raster.width, raster.height), 0, 0);
  return encodePreview(canvas, signal, raster.squareGridSize);
}
