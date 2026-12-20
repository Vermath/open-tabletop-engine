import { type Scene, type VisionPoint } from "@open-tabletop/core";
import { useEffect, useSyncExternalStore, type PointerEvent } from "react";
import { touchTapTolerancePx } from "./map-viewport-gestures.js";
import { finitePoint, gridRecommendation, type GridAlignment } from "./grid-alignment.js";
import { ProjectedGridOverlay } from "./projected-grid.js";
import { formatNumber } from "./sheet-format.js";

type Bounds = Pick<Scene, "width" | "height">;

function position(scene: Bounds, point: VisionPoint) {
  return { left: point.x / scene.width * 100 + "%", top: point.y / scene.height * 100 + "%" };
}

export function GridAlignmentSurface({ scene, alignment }: { scene: Bounds; alignment: GridAlignment }) {
  const draft = useSyncExternalStore(alignment.subscribe, alignment.snapshot, alignment.snapshot);
  const result = gridRecommendation(draft);
  const { gridType, points, preview, measure } = draft;
  const [first, last] = points;
  const guide = measure === "size" || !!last;
  useEffect(() => {
    const cancel = () => alignment.cancel();
    window.addEventListener("blur", cancel);
    return () => window.removeEventListener("blur", cancel);
  }, [alignment]);
  function point(event: PointerEvent<HTMLDivElement>) {
    // Measure inside the border. Rounding to scene pixels before measuring a
    // span would introduce an error in every repeated cell on the map.
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * scene.width / Math.max(1, bounds.width),
      y: (event.clientY - bounds.top) * scene.height / Math.max(1, bounds.height),
    };
  }

  return <div className="grid-alignment-surface" role="group" aria-label="Grid alignment"
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const handle = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-grid-point]") : null;
      handle?.focus({ preventScroll: true });
      const pixel = scene.width / Math.max(1, event.currentTarget.clientWidth);
      const slop = event.pointerType === "touch" ? touchTapTolerancePx : 3;
      alignment.start(event.pointerId, point(event), pixel * slop, handle ? Number(handle.dataset.gridPoint) : undefined);
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      event.stopPropagation();
      alignment.move(event.pointerId, point(event));
    }}
    onPointerUp={(event) => {
      event.stopPropagation();
      alignment.end(event.pointerId, point(event));
    }}
    onPointerCancel={(event) => alignment.cancel(event.pointerId)}
    onLostPointerCapture={(event) => alignment.cancel(event.pointerId)}>
    {preview && result && <ProjectedGridOverlay preview scene={{ ...result, gridType, width: scene.width, height: scene.height }} />}
    {first && last && finitePoint(first) && finitePoint(last) &&
      <svg className="grid-alignment-span" viewBox={`0 0 ${scene.width} ${scene.height}`} preserveAspectRatio="none" aria-hidden="true">
        {measure === "block" ? <rect x={Math.min(first.x, last.x)} y={Math.min(first.y, last.y)}
          width={Math.abs(first.x - last.x)} height={Math.abs(first.y - last.y)} />
          : <line x1={first.x} y1={first.y} x2={last.x} y2={last.y} />}
      </svg>}
    {points.map((p, index) => finitePoint(p) && p.x >= 0 && p.y >= 0 && p.x <= scene.width && p.y <= scene.height &&
      <button type="button" className="grid-alignment-point"
      key={index} data-grid-point={index} style={position(scene, p)} data-fixed={!guide || undefined}
      aria-label={index ? "Second grid anchor" : "First grid anchor"}
      aria-description={`At ${formatNumber(p.x)}, ${formatNumber(p.y)}. Arrows move one pixel. Shift moves a tenth.`}
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
      onKeyDown={(event) => {
        if (event.key === "Tab") return;
        event.stopPropagation();
        if (event.key === "Escape") {
          alignment.cancel();
          event.currentTarget.closest<HTMLElement>(".scene-board")?.focus({ preventScroll: true });
          return;
        }
        const step = event.shiftKey ? .1 : 1;
        const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
        const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
        if (!dx && !dy) return;
        event.preventDefault();
        const next = points.slice();
        next[index] = {
          x: Math.max(0, Math.min(scene.width, Math.round((p.x + dx) * 100) / 100)),
          y: Math.max(0, Math.min(scene.height, Math.round((p.y + dy) * 100) / 100)),
        };
        alignment.edit({ points: next });
      }}><span aria-hidden="true">{index + 1}</span></button>)}
  </div>;
}
