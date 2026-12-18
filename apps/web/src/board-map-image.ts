import { boardCanvasPinsImage } from "./board-canvas-geometry.js";

export interface BoardBitmap {
  bitmap: ImageBitmap;
  filter?: string;
}

/** Only the configured API supports credentialed CORS. Leave third-party media alone. */
export function mapCrossOrigin(url: string | undefined, api: string) {
  return api && url?.startsWith(api.replace(/\/+$/, "") + "/api/v1/assets/") ? "use-credentials" : undefined;
}

/** Transfer ownership to one short-lived worker. A failed or blocked worker leaves the
 * original image available to the board for every draw. */
function prepareMap(image: HTMLImageElement, bitmap: ImageBitmap, accept: (value: BoardBitmap) => void) {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined" ||
    (!image.crossOrigin && !image.src.startsWith(location.origin + "/") && !/^(blob|data):/.test(image.src))) {
    accept({ bitmap });
    return;
  }
  const filter = getComputedStyle(image).filter;
  // Only colour adjustments can be applied before cropping and scaling.
  if (!/^(?:(?:saturate|contrast|brightness)\([\d.]+%?\)\s*)+$/.test(filter)) {
    accept({ bitmap });
    return;
  }
  let worker: Worker | undefined;
  let timeout: number;
  const stop = () => {
    window.clearTimeout(timeout);
    worker?.terminate();
    worker = undefined;
  };
  try {
    worker = new Worker(new URL("./board-color.worker.ts", import.meta.url), { type: "module", name: "map-color" });
    worker.onmessage = ({ data }: MessageEvent<BoardBitmap>) => {
      if (worker) accept(data);
      else data.bitmap.close();
      stop();
    };
    worker.onerror = (event) => { event.preventDefault(); stop(); };
    worker.onmessageerror = stop;
    timeout = window.setTimeout(stop, 15_000);
    worker.postMessage({ bitmap, filter }, [bitmap]);
    return stop;
  } catch {
    stop();
    if (bitmap.width) accept({ bitmap });
  }
}

/** One map revision in one seat. Load and decode can both signal readiness,
 * and a renewed delivery URL can load the same pixels again on this element. */
export function watchBoardImage(image: HTMLImageElement, pinned: { current: BoardBitmap | null }, redraw: () => void) {
  let current = true;
  let source: string | undefined;
  let requested = false;
  let cancel: (() => void) | undefined;
  const pin = () => {
    if (!current || !image.complete || !image.naturalWidth || source === image.src) return;
    source = image.src;
    // A resize while the new URL was loading may have cleared the canvas.
    redraw();
    if (requested || !boardCanvasPinsImage(image.naturalWidth, image.naturalHeight) || typeof createImageBitmap !== "function") return;
    requested = true;
    createImageBitmap(image).then((bitmap) => {
      if (!current) bitmap.close();
      else cancel = prepareMap(image, bitmap, (value) => { pinned.current = value; });
    }, () => { requested = false; });
  };
  image.addEventListener("load", pin);
  image.decode?.().then(pin, () => undefined);
  return () => {
    current = false;
    image.removeEventListener("load", pin);
    cancel?.();
    pinned.current?.bitmap.close();
    pinned.current = null;
  };
}
