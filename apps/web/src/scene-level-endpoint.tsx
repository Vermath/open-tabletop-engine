import {
  isProjectedGrid, sceneGridOrigin, sceneGridSize, snapScenePointToGrid, tokenCenter,
  type MapAsset, type Scene, type SceneLevelArea, type Token,
} from "@open-tabletop/core";
import { Move } from "lucide-react";
import { useId, useRef, useState, type PointerEvent } from "react";
import { AnimatedMap, MapThumbnail } from "./animated-map.js";
import { scenePointFromClient } from "./board-geometry.js";
import { isVideoMap } from "./map-media.js";
import { ProjectedGridOverlay } from "./projected-grid.js";
import {
  foregroundFrameFromPoint, foregroundFrameValid, type ForegroundAction, type ForegroundDrag,
} from "./scene-foreground-geometry.js";
import { foregroundPosition } from "./scene-foreground-layer.js";

export function initialLevelArea(scene: Scene, label: string, token?: Token): SceneLevelArea {
  const cell = scene.gridType === "gridless" ? 50 : sceneGridSize(scene);
  const centre = token ? tokenCenter(token) : { x: scene.width / 2, y: scene.height / 2 };
  const width = Math.min(scene.width, Math.max(3 * cell, token?.width ?? 0));
  const height = Math.min(scene.height, Math.max(3 * cell, token?.height ?? 0));
  const start = { x: centre.x - width / 2, y: centre.y - height / 2 };
  const point = scene.gridType === "square" ? snapScenePointToGrid(scene, start) : start;
  const x = Math.max(0, Math.min(point.x, scene.width - width));
  const y = Math.max(0, Math.min(point.y, scene.height - height));
  return { label, x, y, width, height };
}

export function levelArea({ label, x, y, width, height }: SceneLevelArea): SceneLevelArea {
  return { label: label.trim(), x, y, width, height };
}

/** A scaled copy of a map in the GM editor. Pointer math stays in scene pixels. */
export function LevelEndpoint({ title, scene, assets, tokens, value: committed, onChange }: {
  title: "Entrance" | "Landing"; scene: Scene; assets: MapAsset[]; tokens: Token[];
  value: SceneLevelArea; onChange(value: SceneLevelArea): void;
}) {
  const asset = assets.find((candidate) => candidate.id === scene.backgroundAssetId);
  const drag = useRef<ForegroundDrag | null>(null);
  // Only commit the finished gesture. A cancelled drag never writes a draft.
  const [preview, setPreview] = useState<SceneLevelArea>();
  const value = preview ?? committed;
  const pattern = "level-grid-" + useId().replace(/:/g, "");
  const step = sceneGridSize(scene);
  const origin = sceneGridOrigin(scene);
  const valid = foregroundFrameValid(value, scene);
  function point(event: PointerEvent<HTMLDivElement>) {
    return scenePointFromClient(event.currentTarget.getBoundingClientRect(), scene, event.clientX, event.clientY);
  }
  function cancel(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId !== drag.current?.pointerId) return;
    setPreview(undefined);
    drag.current = null;
  }
  function position(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId !== drag.current?.pointerId) return;
    setPreview({ ...committed, ...foregroundFrameFromPoint(scene, drag.current, point(event)) });
  }
  return <section className="level-endpoint" aria-label={title}>
    <h3>{scene.name}</h3>
    <div className="level-map-container">
      <div role="group" tabIndex={0} aria-label={`Place ${title.toLowerCase()} on ${scene.name}`} aria-describedby="level-position-help"
        className="level-map" style={{ aspectRatio: `${scene.width}/${scene.height}`, maxWidth: `${32 * scene.width / scene.height}dvh` }}
        onPointerDown={(event) => {
          if (event.button !== 0 || drag.current) return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture(event.pointerId);
          const action = (event.target as Element).closest<HTMLElement>("[data-level-handle]")?.dataset.levelHandle as ForegroundAction | undefined;
          drag.current = { pointerId: event.pointerId, action: action ?? "draw", start: point(event), origin: value };
        }}
        onPointerMove={position}
        onPointerUp={(event) => {
          if (event.pointerId !== drag.current?.pointerId) return;
          onChange({ ...committed, ...foregroundFrameFromPoint(scene, drag.current, point(event)) });
          setPreview(undefined);
          drag.current = null;
        }}
        onPointerCancel={cancel} onLostPointerCapture={cancel}
        onKeyDown={(event) => {
          const amount = event.altKey ? 1 : step;
          const dx = event.key === "ArrowLeft" ? -amount : event.key === "ArrowRight" ? amount : 0;
          const dy = event.key === "ArrowUp" ? -amount : event.key === "ArrowDown" ? amount : 0;
          if (!dx && !dy) return;
          event.preventDefault();
          const next = event.shiftKey ? { ...value, width: value.width + dx, height: value.height + dy } : { ...value, x: value.x + dx, y: value.y + dy };
          if (foregroundFrameValid(next, scene)) onChange(next);
        }}>
        {asset && (isVideoMap(asset) ? <AnimatedMap key={asset.id} asset={asset} paused preview /> : <MapThumbnail asset={asset} />)}
        {isProjectedGrid(scene.gridType) && <ProjectedGridOverlay scene={scene} />}
        <svg aria-hidden="true" viewBox={`0 0 ${scene.width} ${scene.height}`} preserveAspectRatio="none">
          {scene.gridType === "square" && <>
            <defs><pattern id={pattern} patternUnits="userSpaceOnUse" x={origin.x} y={origin.y} width={step} height={step}>
              <path d={`M0,${step}V0H${step}`} fill="none" stroke="currentColor" strokeOpacity=".36" vectorEffect="non-scaling-stroke" />
            </pattern></defs>
            <rect width="100%" height="100%" fill={`url(#${pattern})`} />
          </>}
          {scene.walls.map((wall) => <line key={wall.id} x1={wall.x1} y1={wall.y1} x2={wall.x2} y2={wall.y2} vectorEffect="non-scaling-stroke" />)}
          {tokens.filter((token) => token.sceneId === scene.id && token.layer !== "map").map((token) =>
            <ellipse key={token.id} cx={token.x + token.width / 2} cy={token.y + token.height / 2} rx={token.width / 2} ry={token.height / 2}
              fillOpacity={token.hidden ? .5 : 1} vectorEffect="non-scaling-stroke"><title>{token.name}</title></ellipse>)}
        </svg>
        {valid && <div className="level-outline" data-level-handle="move" style={foregroundPosition(value, scene)}>
          <Move size={16} aria-hidden="true" />
          {(["nw", "ne", "sw", "se"] as const).map((corner) => <i key={corner} data-level-handle={corner} />)}
        </div>}
      </div>
    </div>
    <label>{title} label
      <input required maxLength={60} value={value.label} onChange={(event) => onChange({ ...value, label: event.target.value })} />
    </label>
    <details>
      <summary>Position and size · {Math.round(value.width)} × {Math.round(value.height)} px</summary>
      <div>{(["x", "y", "width", "height"] as const).map((key) =>
        <label key={key}>{key}
          <input type="number" aria-label={`${title} ${key}`} required step="any" min={key === "width" || key === "height" ? 1 : 0}
            max={key === "x" || key === "width" ? scene.width : scene.height}
            value={Number.isFinite(value[key]) ? value[key] : ""} onChange={(event) => onChange({ ...value, [key]: event.target.valueAsNumber })} />
        </label>)}</div>
    </details>
    {!valid && <p role="alert">Place the whole area inside this map.</p>}
  </section>;
}
