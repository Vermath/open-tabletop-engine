import {
  computeFogRevealPolygon, computeSceneLightPolygons, computeTokenVisionPolygons, exceedsSceneVisionBudget,
  foregroundContains, isPointVisibleInSceneVision, lampFrames, tokenCenter, visibleLamps,
  type Scene, type Token, type VisionPolygon, type VisionSnapshot,
} from "@open-tabletop/core";
import { useDeferredValue, useId, useMemo } from "react";
import { BoardLightingLayer, polygonPoints } from "./board-layers.js";
import { DynamicVisibilityMask } from "./scene-visibility-mask.js";
import { compassBearing } from "./token-lamp-presets.js";
import { WallSightArrow } from "./wall-sight-arrow.js";
import { previewDoorWalls } from "./door-preview.js";
import { DaylightTint } from "./scene-daylight.js";

export function sceneSightLayers(scene: Scene, tokens: Token[]) {
  if (exceedsSceneVisionBudget(scene.walls, scene.lights, tokens, scene.id)) return;
  // Hand-painted reveals and other party members' eyes don't belong to this
  // particular sentry. Hidden zones and the actual light sources still apply.
  const hidden = scene.fog.filter((region) => !region.hidden && region.mode === "hide")
    .map((region) => computeFogRevealPolygon(scene, region)).filter((polygon): polygon is VisionPolygon => !!polygon);
  const lights = computeSceneLightPolygons(scene);
  return { hidden, lights, frames: lampFrames(scene, tokens) };
}

/** A GM rehearsal from one eye, using the viewer rules of the actual map.
 * This never publishes a player projection or updates exploration. */
export function previewTokenSight(scene: Scene, token: Token, tokens: Token[], layers = sceneSightLayers(scene, tokens)) {
  if (!layers || token.sceneId !== scene.id || exceedsSceneVisionBudget(scene.walls, scene.lights, tokens, scene.id, [token])) return;
  const { lights, hidden, frames } = layers;
  const origin = tokenCenter(token);
  const covered = (scene.foregroundTiles ?? []).filter((tile) => tile.audience === "players" && tile.kind !== "cue" &&
    !tile.lifted && !foregroundContains(tile, origin));
  const sight = computeTokenVisionPolygons(scene, token);
  const carried = visibleLamps(frames, {
    visibilityMode: scene.visibilityMode, fogActive: true, covered,
    polygons: [...hidden, ...sight, ...lights.filter((polygon) => polygon.lightingEffect === "darkness")],
  });
  const vision: VisionSnapshot = {
    sceneId: scene.id, userId: "preview", fogActive: true, polygons: [...hidden, ...sight, ...lights, ...carried],
  };
  const options = { visibilityMode: scene.visibilityMode, fogActive: true, polygons: vision.polygons };
  const seen = tokens.filter((other) => {
    if (other.id === token.id || other.sceneId !== scene.id || other.hidden || (other.layer ?? "player") !== "player") return false;
    const center = tokenCenter(other);
    return !covered.some((tile) => foregroundContains(tile, center)) && isPointVisibleInSceneVision(center, options);
  });
  return { seen, vision, sight, covered, lights: [...lights, ...carried], origin };
}

export function TokenSightPreview({ scene: original, token, tokens, art, aim }: {
  scene: Scene; token: Token; tokens: Token[]; art?: string; aim?(degrees: number): void;
}) {
  const pattern = "sight-grid-" + useId().replace(/:/g, "");
  const draft = useDeferredValue(token);
  const scene = useMemo(() => previewDoorWalls(original), [original]);
  const layers = useMemo(() => sceneSightLayers(scene, tokens), [scene, tokens]);
  const preview = useMemo(() => layers && previewTokenSight(scene, draft, tokens, layers), [scene, draft, tokens, layers]);
  if (!preview) return <p role="alert">This view exceeds the map's lighting budget. Try a shorter range.</p>;
  const { vision, lights, origin, seen, covered, sight } = preview;
  const { x, y } = origin;
  const box = [0, 0, scene.width, scene.height].join(" ");
  const unit = Math.max(scene.width, scene.height) / 60;
  const grid = Math.max(unit * 1.5, scene.gridSize);
  return <section className="sight-preview" aria-label="GM sentry preview">
    <header><strong>Sentry preview</strong><span>{scene.visibilityMode === "dynamic" ? "Scene light" : "Ambient light"}{scene.daylight && " · " + scene.daylight}</span></header>
    <div className="sight-stage">
      <svg aria-hidden="true" viewBox={box}>
        <defs><pattern id={pattern} patternUnits="userSpaceOnUse" width={grid} height={grid} x={scene.gridOrigin?.x} y={scene.gridOrigin?.y}>
          <path d={"M0 " + grid + "V0H" + grid} fill="none" stroke="currentColor" strokeWidth={unit / 6} opacity=".25" />
        </pattern></defs>
        <rect width={scene.width} height={scene.height} className="sight-ground" />
        {art ? <image width={scene.width} height={scene.height} href={art} preserveAspectRatio="none" opacity=".84" /> :
          <rect width={scene.width} height={scene.height} fill={"url(#" + pattern + ")"} />}
        {sight.map((polygon) => <polygon key={polygon.id} className="sight-footprint" points={polygonPoints(polygon)} />)}
      </svg>
      <DaylightTint daylight={scene.daylight} />
      <BoardLightingLayer width={scene.width} height={scene.height} polygons={lights} lights={scene.lights} />
      <DynamicVisibilityMask scene={scene} vision={vision} />
      <svg viewBox={box} className="sight-bearings" aria-hidden="true" data-aim={Boolean(aim)} onClick={(event) => {
        if (!aim) return;
        const matrix = event.currentTarget.getScreenCTM();
        if (!matrix) return;
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        if (point.x >= 0 && point.x <= scene.width && point.y >= 0 && point.y <= scene.height && Math.hypot(point.x - x, point.y - y) >= unit) {
          aim(compassBearing(point.x - x, point.y - y));
        }
      }}>
        {scene.walls.map((wall) => <line key={wall.id} className="sight-wall" x1={wall.x1} y1={wall.y1} x2={wall.x2} y2={wall.y2}
          strokeWidth={unit * .5} data-open={!!wall.open} data-kind={wall.kind} />)}
        {scene.walls.map((wall) => wall.blocksVisionFrom &&
          <WallSightArrow key={"sight-" + wall.id} wall={wall} unit={unit * .2} />)}
        {covered.map((roof) => <rect key={roof.id} x={roof.x} y={roof.y} width={roof.width} height={roof.height}
          rx={roof.shape === "ellipse" ? roof.width / 2 : undefined} ry={roof.shape === "ellipse" ? roof.height / 2 : undefined}
          className="sight-roof" />)}
        {seen.map((piece) => <circle key={piece.id} data-sighted="true" cx={tokenCenter(piece).x} cy={tokenCenter(piece).y}
          r={unit} strokeWidth={unit * .44}><title>{piece.name}</title></circle>)}
        <g transform={"translate(" + x + " " + y + ") rotate(" + (draft.visionCone?.facing ?? 0) + ") scale(" + unit + ")"}>
          <circle r="1.55" className="sight-eye" strokeWidth=".7" />
          {draft.visionCone && <path className="sight-heading" d="M0 -4.3L1.15 -2.2H-1.15Z" />}
        </g>
      </svg>
    </div>
    <div className="sight-count" role="status">
      <strong>{seen.length} in sight</strong>
      {seen.length > 0 && <span>{seen.slice(0, 8).map((piece) => piece.name).join(", ")}{seen.length > 8 && " +" + (seen.length - 8)}</span>}
    </div>
    {aim && <small>Tap the map to turn, or use the facing slider.</small>}
  </section>;
}
