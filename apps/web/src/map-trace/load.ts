import type { MapAsset, Scene } from "@open-tabletop/core";
import { apiMapImageBlob } from "../api.js";
import { rasterSize, type TraceRequest, type TraceResult } from "./analysis.js";
import { canTraceImage, traceFrame, type TraceFrame } from "./frame.js";

export interface PreparedTrace {
  canvas: HTMLCanvasElement;
  frame: TraceFrame;
  result: TraceResult;
}

function analyze(request: TraceRequest, signal: AbortSignal): Promise<TraceResult> {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "map-trace" });
  return new Promise<TraceResult>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = (event: MessageEvent<TraceResult>) => { signal.removeEventListener("abort", abort); resolve(event.data); };
    worker.onerror = (event) => {
      event.preventDefault();
      signal.removeEventListener("abort", abort);
      reject(new Error("The map could not be analysed. Try another image."));
    };
    worker.postMessage(request, [request.pixels.buffer]);
  }).finally(() => worker.terminate());
}

/** Decode once and transfer only a bounded copy to a local worker. The canvas
 * doubles as the preview so no external image URL or second decode is needed. */
export async function loadTrace(scene: Scene, asset: MapAsset, signal: AbortSignal, gridOnly = false): Promise<PreparedTrace> {
  if (scene.backgroundAssetId !== asset.id || asset.campaignId !== scene.campaignId || !canTraceImage(asset)) {
    throw new Error("Choose an uploaded PNG, JPEG, WebP or AVIF still map.");
  }
  if (asset.image && asset.image.width * asset.image.height > 8192 * 8192) throw new Error("Choose a map of 64 megapixels or smaller.");
  const local = asset.url.startsWith("blob:");
  const source = local ? asset.url : URL.createObjectURL(await apiMapImageBlob(asset, signal));
  const image = new Image();
  const release = () => image.removeAttribute("src");
  const canvas = document.createElement("canvas");
  let frame: TraceFrame;
  let pixels: Uint8ClampedArray;
  try {
    signal.throwIfAborted();
    signal.addEventListener("abort", release, { once: true });
    image.src = source;
    await image.decode();
    signal.throwIfAborted();
    const natural = { width: image.naturalWidth, height: image.naturalHeight };
    const size = rasterSize(natural.width, natural.height);
    canvas.width = size.width;
    canvas.height = size.height;
    frame = traceFrame(scene, natural, size);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("This browser cannot read the map pixels.");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, size.width, size.height);
    pixels = context.getImageData(0, 0, size.width, size.height).data;
  } finally {
    signal.removeEventListener("abort", release);
    release();
    if (!local) URL.revokeObjectURL(source);
  }
  const cellSize = scene.gridType === "square" && scene.metadata.mapCalibrationComplete ? scene.gridSize / frame.scaleX : undefined;
  const result = await analyze({ pixels, width: canvas.width, height: canvas.height, cellSize, gridOnly }, signal);
  return { canvas, frame, result };
}
