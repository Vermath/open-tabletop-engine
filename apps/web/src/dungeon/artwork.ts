import { useEffect, useState } from "react";
import { errorMessage } from "../sheet-format.js";
import { dungeonDocument } from "./format.js";
import type { DungeonPlan } from "./plan.js";
import type { Raster } from "./render.js";

function paintInWorker(plan: DungeonPlan, signal: AbortSignal) {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "dungeon-map" });
  return new Promise<Raster | null>((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    worker.onmessage = (event: MessageEvent<Raster | null>) => { signal.removeEventListener("abort", stop); resolve(event.data); };
    worker.onerror = (event) => { event.preventDefault(); signal.removeEventListener("abort", stop); resolve(null); };
    worker.postMessage(plan);
  }).finally(() => worker.terminate());
}

async function draw(plan: DungeonPlan, signal: AbortSignal) {
  if (typeof OffscreenCanvas !== "undefined" && typeof Worker !== "undefined") {
    const raster = await paintInWorker(plan, signal);
    if (raster) return raster;
  }
  const { renderMap } = await import("./render.js");
  signal.throwIfAborted();
  return renderMap(plan, false);
}

export interface Artwork extends Raster { url: string; plan: DungeonPlan }

/** Close, reroll and changing themes all terminate the previous render.
 * The exact preview bytes become the saved background. */
export function useDungeonArtwork(plan: DungeonPlan) {
  const [art, setArt] = useState<Artwork>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    setError("");
    setArt(undefined);
    void draw(plan, controller.signal).then((raster) => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(raster.blob);
      setArt({ ...raster, url, plan });
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(cause));
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [plan]);
  return { art: art?.plan === plan ? art : undefined, error };
}

export function encodeDungeon(art: Artwork): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(dungeonDocument(art.plan, art.cell, String(reader.result).split(",")[1]!));
    reader.onerror = () => reject(new Error("The artwork could not be read. Try a different seed."));
    reader.readAsDataURL(art.blob);
  });
}
