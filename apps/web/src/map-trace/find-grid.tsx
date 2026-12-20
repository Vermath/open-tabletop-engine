import type { MapAsset, Scene, VisionPoint } from "@open-tabletop/core";
import { ScanLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { suggestedIntersections } from "./frame.js";

export function FindPrintedGrid({ scene, asset, onFound, onError }: {
  scene: Scene; asset: MapAsset;
  onFound(points: VisionPoint[], steps: number): void;
  onError(message: string): void;
}) {
  const request = useRef<AbortController | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => request.current?.abort(), []);

  async function find() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    onError("");
    try {
      const { loadTrace } = await import("./load.js");
      if (controller.signal.aborted) return;
      const { frame, result } = await loadTrace(scene, asset, controller.signal, true);
      if (controller.signal.aborted) return;
      if (!result.grid) { onError("No regular square grid found. Choose two intersections manually."); return; }
      const { points, steps } = suggestedIntersections(frame, result.grid);
      onFound(points, steps);
    } catch {
      if (!controller.signal.aborted) onError("The map could not be read. Choose two intersections manually.");
    } finally {
      request.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <button className="ghost-button" type="button" disabled={busy} onClick={() => void find()}
    title="Look for repeated lines in this map. Review the suggested spacing and origin before applying.">
    <ScanLine size={14} aria-hidden="true" /> {busy ? "Finding grid…" : "Find printed grid"}
  </button>;
}
