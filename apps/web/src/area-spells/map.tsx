import {
  isProjectedGrid, templateConePointList, tokenCenter, type areaSpellMap, type Scene, type Token, type VisionPoint,
} from "@open-tabletop/core";
import { RefreshCw, ZoomIn, ZoomOut } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Snapshot } from "../api.js";
import { ProjectedArea } from "../projected-grid.js";
import { battleMapZoomStep, clampBattleMapZoom } from "../scene-canvas.js";
import { ReadOnlyBoard } from "../table-display-board.js";
import { useReconciledVision, type VisionReconciliation } from "../vision-reconciliation.js";

export interface MapSource {
  snapshot: Snapshot;
  visionStore: VisionReconciliation;
  scene: Scene;
  userId: string;
}

type Marker = {
  caster: Token;
  point?: VisionPoint;
  estimate?: ReturnType<typeof areaSpellMap>;
  choose?(point: VisionPoint): void;
  assign?(point: VisionPoint): void;
  pattern?: boolean;
  /** Several areas in one cast carry their number. */
  numbered?: boolean;
};

function Shape({ scene, point, estimate, caster, pattern, numbered = pattern }: Marker & { scene: Scene }) {
  const origin = tokenCenter(caster);
  const cell = scene.gridSize;
  const source = <circle cx={origin.x} cy={origin.y} r={Math.max(caster.width, caster.height) * .6}
    fill="none" stroke="var(--turn-next)" strokeDasharray="5 3" />;
  const marker = point && <circle cx={point.x} cy={point.y} r={pattern ? cell / 3 : cell / 8}
    stroke={pattern ? "var(--brass)" : "var(--color-black)"} strokeWidth={4} fill={pattern ? "none" : "var(--color-white)"} />;
  if (!estimate) return <>{source}{pattern && marker}</>;
  const danger = estimate.blocked || estimate.outOfRange;
  return <>
    {source}
    <g stroke="currentColor" fill="currentColor" fillOpacity=".21" style={{ color: danger ? "var(--red)" : "var(--brass)" }}>
      {estimate.footprints.map((area, index) => {
        const { points: [start, end], templateShape, radius } = area;
        if (!start || !end) return null;
        const polygon = templateShape === "cone" ? templateConePointList(area) : area.polygon;
        return <g key={index} data-spell-footprint={templateShape}>
          {templateShape === "circle" && <>
            <line x1={origin.x} y1={origin.y} x2={start.x} y2={start.y} strokeDasharray="8 5" />
            {isProjectedGrid(scene.gridType) ? <ProjectedArea scene={scene} start={start} radius={radius} />
              : <circle cx={start.x} cy={start.y} r={radius} />}
          </>}
          {templateShape === "line" && <>
            <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} strokeWidth={cell} strokeOpacity=".33" vectorEffect="none" />
            <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} />
          </>}
          {polygon && <polygon points={polygon.map(v => v.x + "," + v.y).join(" ")} />}
          {numbered && <g fillOpacity="1" stroke="none">
            <circle cx={start.x} cy={start.y} r={cell / 4} fill="var(--color-black)" />
            <text x={start.x} y={start.y} dy=".35em" textAnchor="middle" fontSize={cell / 3} fill="var(--color-white)">{index + 1}</text>
          </g>}
        </g>;
      })}
    </g>
    {estimate.targets.map(({ token, cover }) => {
      const { x, y } = tokenCenter(token);
      const r = Math.max(token.width, token.height) * .58;
      return <g key={token.id} data-spell-target={token.id} data-cover={cover} fill="none">
        <circle cx={x} cy={y} r={r} stroke="var(--color-black)" strokeWidth={6} />
        <circle cx={x} cy={y} r={r} stroke={cover === "total" ? "var(--turn-next)" : "var(--brass)"}
          strokeWidth={3} strokeDasharray={cover === "total" ? "4 4" : undefined} />
      </g>;
    })}
    {marker}
  </>;
}

type ReviewMarker = Omit<Marker, "caster"> & {
  caster?: Token;
  origin?: VisionPoint;
  overlay?: ReactNode;
};

export function SpellMap(props: MapSource & ReviewMarker) {
  const { scene, snapshot, userId, choose } = props;
  const [zoom, setZoom] = useState(1);
  const zoomBy = (delta: number) => setZoom(value => clampBattleMapZoom(value + delta));
  const vision = useReconciledVision(props.visionStore, snapshot.vision, scene.id, userId, value => value);
  const surface = useRef<SVGSVGElement>(null);
  const down = useRef<{ pointerId: number; x: number; y: number }>(undefined);

  function arrows(event: KeyboardEvent) {
    const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
    const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
    const point = props.point ?? props.origin ?? (props.caster && tokenCenter(props.caster));
    const assign = props.assign && (event.key === "Enter" || event.key === " ");
    if (!choose || !point || (!dx && !dy && !assign)) return;
    event.preventDefault();
    event.stopPropagation();
    if (assign) {
      if (!event.repeat) props.assign!(point);
      return;
    }
    const step = event.shiftKey ? 1 : scene.gridSize;
    choose({
      x: Math.max(0, Math.min(scene.width, point.x + dx * step)),
      y: Math.max(0, Math.min(scene.height, point.y + dy * step)),
    });
  }

  return <div className="spell-map">
    <div className="spell-board"
      onPointerDownCapture={event => {
        const svg = surface.current;
        down.current = choose && svg?.contains(event.target as Node) && event.button === 0 && event.isPrimary
          ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY } : undefined;
      }}
      onPointerCancelCapture={() => { down.current = undefined; }}
      onPointerUpCapture={event => {
        const start = down.current;
        down.current = undefined;
        // The board captures drags for pan and pinch. Only a tap is a new aim.
        if (!start || !choose || start.pointerId !== event.pointerId || Math.hypot(start.x - event.clientX, start.y - event.clientY) > 6) return;
        const box = surface.current?.getBoundingClientRect();
        if (!box?.width || !box.height || event.clientX < box.left || event.clientX > box.right ||
            event.clientY < box.top || event.clientY > box.bottom) return;
        (props.assign ?? choose)({
          x: Math.round((event.clientX - box.left) * scene.width / box.width),
          y: Math.round((event.clientY - box.top) * scene.height / box.height),
        });
      }}>
      <ReadOnlyBoard scene={scene} zoom={zoom} assets={snapshot.assets} tokens={snapshot.tokens}
        actors={snapshot.actors} vision={vision} boardCurrentUserId={userId} currentTurnTokenIds={[]} nextTurnTokenIds={[]}
        onZoomBy={zoomBy} boardOverlay={<svg ref={surface} className="spell-burst" viewBox={"0 0 " + scene.width + " " + scene.height}
          preserveAspectRatio="none" role="group" tabIndex={choose ? 0 : undefined} onKeyDown={arrows}
          aria-label={props.pattern && choose ? "Place spell areas. Tap or use arrows, then Enter." : props.assign ? "Assign spell targets on map. Tap or use arrows, then Enter." : choose ? "Aim spell on map. Tap or use arrow keys. Shift moves one pixel." : "Spell area"}>
          {props.caster && <Shape {...props} caster={props.caster} />}
          {props.overlay}
        </svg>} />
    </div>
    <div className="spell-map-footer">
      <span>{props.pattern && choose ? "Tap to place · Drag to pan · Arrows then Enter" : props.assign ? "Tap a target · Drag to pan · Arrows then Enter" : choose ? "Tap to aim · Drag to pan · Arrows move one cell" : "Locked aim · Drag to pan"}</span>
      <button type="button" className="icon-button" aria-label="Zoom spell map out" onClick={() => zoomBy(-battleMapZoomStep)}><ZoomOut size={16} /></button>
      <button type="button" className="icon-button" aria-label="Fit spell map" onClick={() => setZoom(1)}><RefreshCw size={15} /></button>
      <button type="button" className="icon-button" aria-label="Zoom spell map in" onClick={() => zoomBy(battleMapZoomStep)}><ZoomIn size={16} /></button>
    </div>
  </div>;
}
