import { canvasFor, encodePreview, type PagePreview } from "../page-clip-output.js";
import type { PhotoGrid } from "./projection.js";
import { processPhoto, type PhotoResult } from "./raster.js";

async function render(paper: HTMLCanvasElement, grid: PhotoGrid, signal: AbortSignal, count = false): Promise<PhotoResult> {
  signal.throwIfAborted();
  const context = paper.getContext("2d");
  if (!context) throw new Error("This device cannot read the map.");
  const source = context.getImageData(0, 0, paper.width, paper.height);
  const request = { source, grid, count };
  if (typeof Worker === "undefined") return processPhoto(request);
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<PhotoResult>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      worker.onerror = () => reject(new Error("The map could not be straightened. Try a smaller image."));
      worker.onmessage = ({ data }: MessageEvent<PhotoResult | { error: string }>) =>
        "error" in data ? reject(new Error(data.error)) : resolve(data);
      worker.postMessage(request, [request.source.data.buffer]);
    });
  } finally { worker.terminate(); }
}

export async function countPhotoGrid(paper: HTMLCanvasElement, grid: PhotoGrid, signal: AbortSignal): Promise<PhotoGrid> {
  const suggestion = await render(paper, grid, signal, true);
  signal.throwIfAborted();
  if ("data" in suggestion) throw new Error("Count unavailable.");
  return { ...grid, ...suggestion };
}

export async function previewPhoto(paper: HTMLCanvasElement, grid: PhotoGrid, signal: AbortSignal): Promise<PagePreview> {
  const raster = await render(paper, grid, signal);
  signal.throwIfAborted();
  if (!("data" in raster)) throw new Error("Preview unavailable.");
  const canvas = canvasFor(raster);
  const output = canvas.getContext("2d", { alpha: false });
  if (!output) throw new Error("This device cannot prepare the map.");
  output.putImageData(new ImageData(raster.data, raster.width, raster.height), 0, 0);
  return encodePreview(canvas, signal, raster.squareGridSize);
}
