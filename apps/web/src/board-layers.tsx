import type { Scene, VisionPolygon } from "@open-tabletop/core";
import { Fragment, memo, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import "./board-light-finish.css";
import { boardRenderCounts } from "./board-render-counts.js";
import { safeLightCssColor } from "./light-color.js";
import { TerrainArtwork } from "./terrain/art.js";
import { WallSightArrow } from "./wall-sight-arrow.js";
import { t } from "./i18n.js";

/**
 * The board's static layers as memoised components. Each draws only from its
 * props, so a render of the board that did not change a layer's data skips
 * that layer entirely: no element creation, no reconciliation, no attribute
 * diffing. Every element here is positioned in scene units (an SVG viewBox or
 * percentages), so zooming the board does not change any of them.
 */
type Wall = Scene["walls"][number];
type Light = Scene["lights"][number];

const polygonPointStrings = new WeakMap<VisionPolygon, string>();

/** The SVG `points` attribute for a polygon. Cached per polygon object: vision polygons are large and drawn several times. */
export function polygonPoints(polygon: VisionPolygon): string {
  const cached = polygonPointStrings.get(polygon);
  if (cached !== undefined) return cached;
  const points = polygon.points.map((point) => `${point.x},${point.y}`).join(" ");
  polygonPointStrings.set(polygon, points);
  return points;
}

export function titleCaseWallKind(kind: Wall["kind"]): string {
  if (kind === "terrain") return "Terrain wall";
  if (kind === "door") return "Door";
  if (kind === "window") return "Window";
  return "Wall";
}

export function visionPolygonClassName(polygon: VisionPolygon): string {
  return ["vision-outline", polygon.source, polygon.lightLevel].filter(Boolean).join(" ");
}

export function lightPolygonClassName(polygon: VisionPolygon): string {
  return ["light-polygon", polygon.lightLevel].filter(Boolean).join(" ");
}

function FeatherInside({ id }: { id: string }) {
  return <filter id={id}><feGaussianBlur stdDeviation="2" /><feComposite in2="SourceGraphic" operator="in" /></filter>;
}

export function DoorGlyph({ wall, unit }: { wall: Wall; unit?: number }) {
  const x = (wall.x1 + wall.x2) / 2;
  const y = (wall.y1 + wall.y2) / 2;
  const state = wall.concealed ? "secret" : wall.locked ? "locked" : wall.open ? "open" : "closed";
  const icon = {
    secret: "M-7-7 7 7 M-4-4Q-7-2-8 0Q-4 7 3 4 M-1-5Q5-6 8 0L6 2 M-2-1A2 2 0 0 0 1 2",
    locked: "M-5 0h10v7h-10z M-3 0v-3a3 3 0 0 1 6 0v3 M0 3v1",
    open: "M-6 7V-7H5V7 M-6-7L1-4V9L-6 7",
    closed: "M-5 7V-7H5V7Z M2 0h1",
  }[state];
  return <g className={"door-glyph " + state} transform={"translate(" + x + " " + y + ")" + (unit ? " scale(" + unit + ")" : "")}>
    <rect x="-11" y="-11" width="22" height="22" rx="4" />
    <path d={icon} />
  </g>;
}

/** Preserve the exact clipped polygon. Fade toward the source's true
 * radius, independent of how much of the circle was cut off by walls. */
export const BoardLightingLayer = memo(function BoardLightingLayer(props: {
  width: number; height: number; polygons: readonly VisionPolygon[]; lights?: readonly Light[];
  animateLamps?: boolean;
}) {
  const feather = useId();
  boardRenderCounts.lighting += 1;
  if (props.polygons.length === 0) return null;
  const lights = new Map(props.lights?.map((light) => [light.id, light]));
  return (
    <svg className="lighting-layer" viewBox={`0 0 ${props.width} ${props.height}`} aria-hidden="true" style={{ "--light-feather": "url(#" + feather + ")" } as CSSProperties}>
      <defs><FeatherInside id={feather} /></defs>
      {props.polygons.map((polygon, index) => {
        if (polygon.opacity === 0) return null;
        const light = polygon.lamp ?? lights.get(polygon.sourceId);
        const color = safeLightCssColor(polygon.color, polygon.lightingEffect);
        const id = feather + "-glow-" + index;
        const origin = light && polygon.radius && polygon.radius > 0 && Number.isFinite(light.x + light.y + polygon.radius) ? light : undefined;
        return <Fragment key={polygon.id}>
          {origin && <defs><radialGradient id={id} gradientUnits="userSpaceOnUse" cx={origin.x} cy={origin.y} r={polygon.radius}>
            <stop stopColor={color} />
            <stop offset=".5" stopColor={color} stopOpacity=".64" />
            <stop offset="1" stopColor={color} stopOpacity=".04" />
          </radialGradient></defs>}
          <polygon className={lightPolygonClassName(polygon)} points={polygonPoints(polygon)} filter={"url(#" + feather + ")"}
            data-carried-light={polygon.lamp ? props.animateLamps ? polygon.lamp.animation : "none" : undefined}
            style={{ fill: origin ? "url(#" + id + ")" : color, opacity: polygon.opacity ?? 0.22 }} />
        </Fragment>;
      })}
    </svg>
  );
});

export const BoardDarknessLayer = memo(function BoardDarknessLayer(props: {
  width: number;
  height: number;
  /** Whether any darkness is present; the layer is absent without it. */
  present: boolean;
  mundane: readonly VisionPolygon[];
  magical: readonly VisionPolygon[];
  mundaneBypass: readonly VisionPolygon[];
  magicalBypass: readonly VisionPolygon[];
  mundaneMaskId: string;
  magicalMaskId: string;
}) {
  const feather = useId();
  boardRenderCounts.darkness += 1;
  if (!props.present) return null;
  return (
    <svg className="darkness-layer" viewBox={`0 0 ${props.width} ${props.height}`} aria-hidden="true">
      <defs>
        <FeatherInside id={feather} />
        <mask id={props.mundaneMaskId} maskUnits="userSpaceOnUse">
          <rect width={props.width} height={props.height} fill="black" />
          {props.mundane.map((polygon) => <polygon key={`${polygon.id}-mundane-darkness`} points={polygonPoints(polygon)} fill="white" filter={"url(#" + feather + ")"} />)}
          {props.mundaneBypass.map((polygon) => <polygon key={`${polygon.id}-mundane-bypass`} points={polygonPoints(polygon)} fill="black" />)}
        </mask>
        <mask id={props.magicalMaskId} maskUnits="userSpaceOnUse">
          <rect width={props.width} height={props.height} fill="black" />
          {props.magical.map((polygon) => <polygon key={`${polygon.id}-magical-darkness`} points={polygonPoints(polygon)} fill="white" filter={"url(#" + feather + ")"} />)}
          {props.magicalBypass.map((polygon) => <polygon key={`${polygon.id}-magical-bypass`} points={polygonPoints(polygon)} fill="black" />)}
        </mask>
      </defs>
      {props.mundane.length > 0 && <rect className="darkness-fill mundane" width={props.width} height={props.height} mask={`url(#${props.mundaneMaskId})`} />}
      {props.magical.length > 0 && <rect className="darkness-fill magical" width={props.width} height={props.height} mask={`url(#${props.magicalMaskId})`} />}
    </svg>
  );
});

export const BoardDifficultTerrainLayer = memo(function BoardDifficultTerrainLayer(props: { width: number; height: number; cell?: number; originX?: number; originY?: number; regions: NonNullable<Scene["difficultTerrain"]> }) {
  boardRenderCounts.difficultTerrain += 1;
  if (props.regions.length === 0) return null;
  return (
    <svg className="difficult-terrain-layer" viewBox={`0 0 ${props.width} ${props.height}`} aria-label={t("Authored difficult terrain")}>
      <TerrainArtwork cell={props.cell} origin={{ x: props.originX ?? 0, y: props.originY ?? 0 }} regions={props.regions} />
    </svg>
  );
});

export const BoardWallLayer = memo(function BoardWallLayer(props: { width: number; height: number; walls: readonly Wall[]; showSightDirections?: boolean }) {
  boardRenderCounts.walls += 1;
  if (props.walls.length === 0) return null;
  return (
    // One layer for every wall: a map imported with hundreds of walls must not add hundreds of full-size layers.
    <svg className="wall-layer" viewBox={`0 0 ${props.width} ${props.height}`} aria-hidden="true">
      {props.walls.map((wall) => (
        <line className={`${wall.kind ?? "wall"} ${wall.open ? "open" : "closed"}`} key={wall.id} x1={wall.x1} y1={wall.y1} x2={wall.x2} y2={wall.y2} />
      ))}
      {props.walls.filter((wall) => wall.kind === "door").map((wall) => <DoorGlyph key={"door-" + wall.id} wall={wall} />)}
      {props.showSightDirections && props.walls.map((wall) => wall.blocksVisionFrom && <WallSightArrow key={"sight-" + wall.id} wall={wall} />)}
    </svg>
  );
});

export interface BoardStructureHandlers {
  selectWall(wallId: string): void;
  togglePortal(wallId: string, toggleLock?: boolean | "reveal"): void;
  selectLight(lightId: string): void;
  setLightAnimation(lightId: string, animation: NonNullable<Light["animation"]>): void;
  [name: string]: (...args: never[]) => unknown;
}

/** The editing handles on walls and lights: one button per wall and per light. */
export const BoardStructureHandles = memo(function BoardStructureHandles(props: {
  width: number;
  height: number;
  walls: readonly Wall[];
  lights: readonly Light[];
  selectedWallId: string | undefined;
  selectedLightId: string | undefined;
  compact?: boolean;
  canAnimateLight?: boolean;
  handlers: BoardStructureHandlers;
}) {
  boardRenderCounts.structureHandles += 1;
  const door = props.walls.find((wall) => wall.kind === "door" && wall.id === props.selectedWallId);
  const lockLabel = door?.concealed ? "Reveal door" : door?.locked ? "Unlock door" : "Lock door";
  const light = props.canAnimateLight ? props.lights.find(({ id, kind }) => id === props.selectedLightId && kind !== "darkness") : undefined;
  const walls = props.compact ? props.walls.filter(({ id, kind }) => kind === "door" || kind === "window" || id === props.selectedWallId) : props.walls;
  const lights = props.compact ? props.lights.filter(({ id }) => id === props.selectedLightId) : props.lights;
  return (
    <div className="annotation-handles structure-handles" aria-label={t("Wall and light handles")}>
      {walls.map((wall) => (
        <button
          key={`wall-${wall.id}`}
          className={`structure-handle ${wall.kind === "terrain" ? "terrain-handle" : wall.kind === "door" ? "door-handle" : wall.kind === "window" ? "window-handle" : "wall-handle"} ${wall.open ? "open" : "closed"} ${props.selectedWallId === wall.id ? "selected" : ""}`}
          type="button"
          style={{ left: `${((wall.x1 + wall.x2) / 2 / props.width) * 100}%`, top: `${((wall.y1 + wall.y2) / 2 / props.height) * 100}%` }}
          aria-label={`Select ${wall.concealed ? "secret door" : wall.kind === "terrain" ? "terrain wall" : wall.kind ?? "wall"}`}
          title={wall.concealed ? t("Secret door. Select to reveal it to the table.") :
            `${titleCaseWallKind(wall.kind)}${wall.locked ? " (locked)" : wall.kind === "door" || wall.kind === "window" ? ` (${wall.open ? "open" : "closed"}) - double-click to ${wall.open ? "close" : "open"}` : ""} - click to select, Delete to remove`}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.stopPropagation();
            props.handlers.selectWall(wall.id);
          }}
          onDoubleClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (wall.concealed) return;
            if ((wall.kind === "door" && !wall.locked) || wall.kind === "window") props.handlers.togglePortal(wall.id);
          }}
        />
      ))}
      {door && <button key={door.id + lockLabel}
        className="structure-handle door-lock-toggle"
        style={{ left: `${((door.x1 + door.x2) / 2 / props.width) * 100}%`, top: `${((door.y1 + door.y2) / 2 / props.height) * 100}%` }}
        type="button"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          if (event.detail < 2) props.handlers.togglePortal(door.id, door.concealed ? "reveal" : true);
        }}
      >{lockLabel}</button>}
      {lights.map((light) => (
        <button
          key={`light-${light.id}`}
          className={`structure-handle light-handle ${props.selectedLightId === light.id ? "selected" : ""}`}
          type="button"
          style={{ left: `${(light.x / props.width) * 100}%`, top: `${(light.y / props.height) * 100}%` }}
          aria-label={t("Select light")}
          title={t("Light - click to select, Delete to remove")}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.stopPropagation();
            props.handlers.selectLight(light.id);
          }}
        />
      ))}
      {light && <label className="scene-light-animation"
        style={{ left: `${light.x / props.width * 100}%`, top: `${light.y / props.height * 100}%` }}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}>
        {t("Light animation")}
        <select value={light.animation ?? "none"} onChange={(event) => props.handlers.setLightAnimation(light.id, event.target.value as NonNullable<Light["animation"]>)}>
          <option value="none">{t("Steady")}</option>
          <option value="flicker">{t("Flicker")}</option>
          <option value="pulse">{t("Pulse")}</option>
        </select>
      </label>}
    </div>
  );
});

interface FogPolygons {
  revealed: readonly VisionPolygon[];
  hidden: readonly VisionPolygon[];
}

function FogMask({ id, width, height, fog, inverse = false }: {
  id: string; width: number; height: number; fog: FogPolygons; inverse?: boolean;
}) {
  const shaded = inverse ? "black" : "white";
  const clear = inverse ? "white" : "black";
  return <mask id={id}>
    <rect width={width} height={height} fill={shaded} />
    {fog.revealed.map((polygon) => <polygon key={polygon.id} points={polygonPoints(polygon)} fill={clear} />)}
    {fog.hidden.map((polygon) => <polygon key={polygon.id} points={polygonPoints(polygon)} fill={shaded} />)}
  </mask>;
}

function fogGeometry(fog: FogPolygons): string {
  const revealed = fog.revealed.filter((polygon) => polygon.source === "fog").map(polygonPoints);
  return JSON.stringify([revealed, fog.hidden.map(polygonPoints)]);
}

type FogFrame = FogPolygons & { width: number; height: number; maskId: string };

/** The live mask is always painted first. A change can add shade, never uncover a hidden pixel. */
export function FogChangeOverlay(props: FogFrame) {
  const { width, height, maskId, revealed, hidden } = props;
  const previous = useRef<{ maskId: string; geometry: string; fog: FogPolygons }>(undefined);
  const [transition, setTransition] = useState<{ from: FogPolygons; geometry: string }>();
  useLayoutEffect(() => {
    const fog = { revealed, hidden };
    const geometry = fogGeometry(fog);
    const before = previous.current;
    previous.current = { maskId, geometry, fog };
    if (!before || before.maskId !== maskId) {
      setTransition(undefined);
      return;
    }
    if (geometry === before.geometry) return;
    const reduced = document.documentElement.dataset.reducedMotion === "true" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTransition(reduced ? undefined : { from: before.fog, geometry });
  }, [maskId, revealed, hidden]);

  useLayoutEffect(() => {
    if (!transition) return;
    const clear = window.setTimeout(() => setTransition(undefined), 240);
    return () => window.clearTimeout(clear);
  }, [transition]);

  if (!transition) return null;
  return <g key={transition.geometry}>
    <defs>
      <FogMask id={maskId + "-prior"} width={width} height={height} fog={transition.from} />
      <FogMask id={maskId + "-prior-clear"} width={width} height={height} fog={transition.from} inverse />
      <FogMask id={maskId + "-current-clear"} width={width} height={height} fog={props} inverse />
    </defs>
    <g mask={`url(#${maskId}-prior)`}>
      <rect className="vision-dim fog-shade-transition" width={width} height={height} mask={`url(#${maskId}-current-clear)`} />
    </g>
    <g mask={`url(#${maskId})`}>
      <rect className="fog-hide-feedback fog-shade-transition" width={width} height={height} mask={`url(#${maskId}-prior-clear)`} />
    </g>
  </g>;
}

export const BoardVisionMaskLayer = memo(function BoardVisionMaskLayer(props: FogFrame) {
  const { width, height, maskId, revealed, hidden } = props;
  boardRenderCounts.visionMask += 1;
  return (
    <svg className="vision-mask-layer" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <defs>
        <FogMask id={maskId} width={width} height={height} fog={props} />
      </defs>
      <rect className="vision-dim" width={width} height={height} mask={`url(#${maskId})`} />
      <FogChangeOverlay key={maskId} {...props} />
      {revealed.map((polygon) => (
        <polygon key={`${polygon.id}-outline`} className={visionPolygonClassName(polygon)} points={polygonPoints(polygon)} />
      ))}
      {hidden.map((polygon) => (
        <polygon key={`${polygon.id}-outline`} className="vision-outline hide" points={polygonPoints(polygon)} />
      ))}
    </svg>
  );
});
