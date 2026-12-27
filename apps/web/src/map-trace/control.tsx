import { PrepLabel } from "../prep-actions.js";
import { usePaletteTarget } from "../palette-launch.js";
import type { MapAsset, Scene } from "@open-tabletop/core";
import { ScanLine } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { TracePatch } from "./draft.js";
import { canTraceImage } from "./frame.js";
import type { TraceRefinement } from "./refine.js";

const TraceDialog = lazy(() => import("./dialog.js"));

export function TraceMapControl({ scene, asset, disabled, onSave, draftKey, onRefine }: {
  scene: Scene;
  asset?: MapAsset;
  disabled: boolean;
  draftKey?: string;
  onRefine(ready: TraceRefinement, launcher?: HTMLButtonElement): void;
  onSave(base: Scene, patch: TracePatch): Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  usePaletteTarget("trace-map", !disabled && canTraceImage(asset), () => setOpen(true));
  if (!canTraceImage(asset)) return null;
  return <>
    <button type="button" className="ghost-button" aria-haspopup="dialog" ref={launcher} disabled={disabled}
      title={disabled ? "Save or discard scene edits first" : "Find walls, openings and lights on this map"}
      onClick={() => setOpen(true)}>
      <ScanLine size={16} aria-hidden="true" /> <PrepLabel short="Trace">Trace map</PrepLabel>
    </button>
    {open && createPortal(<Suspense fallback={<span role="status">Opening map trace…</span>}>
      <TraceDialog scene={scene} asset={asset} launcher={launcher.current} onSave={onSave} onClose={() => setOpen(false)}
        draftKey={draftKey} onRefine={disabled ? undefined : (ready) => onRefine(ready, launcher.current ?? undefined)} />
    </Suspense>, document.body)}
  </>;
}
