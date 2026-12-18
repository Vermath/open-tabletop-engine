import {
  clampScenePoint, sceneGridSize, wallBlocksMovement, type MapAsset, type Scene, type SceneSoundZone, type VisionPoint,
} from "@open-tabletop/core";
import { useId, type PointerEvent } from "react";
import { MapBackdrop } from "./map-geometry/background.js";

const arrows: Record<string, [number, number]> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
};

/** A private preview with a single keyboard target, independent of board
 * zoom, fog, play tools and a live token's position. */
export function MapSoundStage({ scene, asset, zones, selected, listener, disabled, place }: {
  scene: Scene; asset?: MapAsset; zones: SceneSoundZone[]; selected: number;
  listener?: VisionPoint; disabled: boolean; place(point: VisionPoint): void;
}) {
  const gradient = useId();
  const { width, height } = scene;
  const scale = Math.max(width / 360, height / 198);
  const current = listener ?? zones[selected];
  const interactive = Boolean(current && !disabled);
  const step = scene.gridType === "gridless" ? 10 : sceneGridSize(scene);

  function pointer(event: PointerEvent<SVGSVGElement>) {
    if (!interactive || !event.isPrimary) return;
    const transform = event.currentTarget.getScreenCTM();
    if (!transform) return;
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
    place(clampScenePoint(scene, { x: Math.round(x), y: Math.round(y) }));
  }

  return <div className="map-sound-stage" style={{ aspectRatio: width + " / " + height, maxWidth: 198 * width / height }}>
    <MapBackdrop scene={scene} asset={asset} grid />
    <svg viewBox={`0 0 ${width} ${height}`} className="map-sound-area"
      role="application" aria-label={listener ? "Map listening point" : "Map sound placement"} aria-disabled={!interactive}
      tabIndex={interactive ? 0 : -1} aria-describedby={gradient + "-help"}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary || !interactive) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.focus({ preventScroll: true });
        pointer(event);
      }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) pointer(event); }}
      onKeyDown={(event) => {
        const move = arrows[event.key];
        if (!move || !interactive || !current) return;
        event.preventDefault();
        event.stopPropagation();
        const delta = event.shiftKey ? 1 : step;
        place(clampScenePoint(scene, { x: current.x + delta * move[0], y: current.y + delta * move[1] }));
      }}>
      <desc id={gradient + "-help"}>Drag or press arrows to move. Hold Shift with an arrow for one pixel.</desc>
      <defs>
        {["selected", "other"].map((id) => <radialGradient id={gradient + id} key={id}>
          <stop offset="0" stopColor={id === "selected" ? "var(--accent-strong)" : "var(--teal)"} stopOpacity=".7" />
          <stop offset="1" stopColor={id === "selected" ? "var(--accent-strong)" : "var(--teal)"} stopOpacity=".05" />
        </radialGradient>)}
      </defs>
      {scene.walls.filter(wallBlocksMovement).map((wall) => <line key={wall.id} x1={wall.x1} y1={wall.y1} x2={wall.x2} y2={wall.y2}
        stroke="var(--paper)" strokeOpacity=".85" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
      {zones.map((zone, index) => <circle key={index} cx={zone.x} cy={zone.y} r={zone.radius}
        fill={`url(#${gradient}${index === selected ? "selected" : "other"})`} opacity={zone.volume ? 1 : .35}
        stroke={index === selected ? "var(--accent-strong)" : "var(--teal)"} strokeWidth={index === selected ? 2 : 1}
        vectorEffect="non-scaling-stroke" />)}
      {zones.map((zone, index) => <g key={index} transform={`translate(${zone.x} ${zone.y}) scale(${scale})`}>
        <circle r={10} fill={index === selected ? "var(--accent-strong)" : "var(--teal)"} stroke="var(--color-black)" strokeWidth={1.5} />
        <text fill="var(--color-black)" fontSize={12} fontWeight={800} textAnchor="middle" dominantBaseline="central">{index + 1}</text>
      </g>)}
      {listener && <g transform={`translate(${listener.x} ${listener.y}) scale(${scale})`}>
        <circle r={8} fill="var(--color-black)" stroke="var(--paper)" strokeWidth={2} />
        <path d="M-4 3V0a4 4 0 018 0V3" stroke="var(--paper)" strokeWidth={2} fill="none" />
        <path d="M-3 0v4M3 0v4" stroke="var(--paper)" strokeWidth={2} />
      </g>}
    </svg>
  </div>;
}
