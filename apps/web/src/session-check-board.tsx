import { Maximize, Minus, Plus } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Scene } from "@open-tabletop/core";
import type { PlayerPreviewSnapshot } from "./player-preview.js";
import { ReadOnlyBoard } from "./table-display-board.js";

export function SessionCheckBoard({ board }: { board: PlayerPreviewSnapshot & { playerId: string; scene: Scene } }) {
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [mediaError, setMediaError] = useState(false);
  const { scene } = board;
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const scale = Math.min(size.width / scene.width, size.height / scene.height) * zoom;
  const dimensions = useMemo(() => ({
    width: Math.max(1, Math.floor(scene.width * scale)), height: Math.max(1, Math.floor(scene.height * scale)),
  }), [scene.width, scene.height, scale]);
  const zoomBy = (delta: number) => setZoom((current) => Math.max(1, Math.min(5, current + delta)));
  return <>
    <div className="session-check-map" ref={container} onErrorCapture={() => setMediaError(true)}>
      {scale > 0 && <ReadOnlyBoard scene={scene} tokens={board.tokens} actors={board.actors} assets={board.assets} vision={board.vision}
        zoom={scale} displayDimensions={dimensions} onZoomBy={zoomBy} boardCurrentUserId={board.playerId}
        currentTurnTokenIds={[]} nextTurnTokenIds={[]} />}
    </div>
    <div className="session-check-map-tools">
      <button type="button" className="icon-button" aria-label="Zoom out preview" disabled={zoom <= 1} onClick={() => zoomBy(-0.5)}><Minus size={14} /></button>
      <button type="button" className="ghost-button" aria-label="Fit preview" onClick={() => setZoom(1)}><Maximize size={14} /> {Math.round(zoom * 100)}%</button>
      <button type="button" className="icon-button" aria-label="Zoom in preview" disabled={zoom >= 5} onClick={() => zoomBy(0.5)}><Plus size={14} /></button>
    </div>
    {mediaError && <p role="alert">An image or video failed to load in this view. Check the files below.</p>}
  </>;
}
