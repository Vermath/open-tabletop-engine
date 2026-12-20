import { measureScenePath, type Scene, type VisionPoint } from "@open-tabletop/core";
import { useId } from "react";
import { sketchPath, type DrawingStyle } from "../sketch/stroke.js";
import { TerrainArtwork } from "./art.js";
import { surfaceLabel, terrainAt, terrainOutline } from "./surface.js";

export function TerrainDraft({ scene, brush, raw, pixel }: {
  scene: Scene; brush: DrawingStyle; raw: VisionPoint[]; pixel: number;
}) {
  const point = raw.at(-1);
  if (!point || !brush.surface) return null;
  if (brush.shape === "eraser") {
    const target = terrainAt(scene.difficultTerrain, point);
    return <>
      {target && <TerrainArtwork regions={[target]} cell={scene.gridSize} origin={scene.gridOrigin} preview="erase" />}
      <circle cx={point.x} cy={point.y} r={pixel * 10} fill="none" stroke="var(--red)" strokeWidth={pixel * 2} />
    </>;
  }
  const path = sketchPath(scene, raw, brush);
  const points = terrainOutline(path);
  if (!points) return <polyline points={path.map((p) => p.x + "," + p.y).join(" ")} fill="none"
    stroke={brush.color} strokeWidth={pixel * 3} strokeLinecap="round" />;
  return <TerrainArtwork regions={[{ id: "draft", points, color: brush.color, surface: brush.surface,
    label: brush.label || surfaceLabel(brush.surface) }]} cell={scene.gridSize} origin={scene.gridOrigin} preview="add" />;
}

/** Mirror server path measurement. Overlaps still cost double only once.
 * On gridless maps retain explicit scene units rather than guessing a scale. */
export function terrainCostLabel(scene: Scene, start: VisionPoint, end: VisionPoint) {
  if (!scene.difficultTerrain?.length) return;
  const measure = measureScenePath([start, end], scene.difficultTerrain, scene.gridType === "gridless" ? {} : scene);
  if (measure.difficultTerrainDistance <= 0) return;
  const unit = measure.unit === "feet" ? " ft" : " px";
  return measure.totalDistance + unit + " · " + measure.movementCostDistance + unit + " cost";
}

/** Use an SVG clip to colour just the difficult portions of a live ruler.
 * This preview has no movement, history or network side effects. */
export function TerrainRuler({ scene, points, pixel, label }: {
  scene: Pick<Scene, "width" | "height" | "difficultTerrain">; points: VisionPoint[]; pixel: number; label: string;
}) {
  const id = useId();
  const end = points.at(-1);
  if (!end) return null;
  if (points.length === 1) return <circle cx={end.x} cy={end.y} r={5 * pixel} />;
  const start = points.at(-2)!;
  const legs = points.slice(1).map((to, i) => ({ x1: points[i]!.x, y1: points[i]!.y, x2: to.x, y2: to.y }));
  const width = Math.min(scene.width * .94, label.length * pixel * 7.6);
  const x = Math.max(width / 2, Math.min(scene.width - width / 2, (start.x + end.x) / 2));
  const y = Math.max(14 * pixel, Math.min(scene.height - 5 * pixel, (start.y + end.y) / 2 - 11 * pixel));
  return <>
    {legs.map((line, i) => <line key={i} {...line} />)}
    {!!scene.difficultTerrain?.length && <>
      <defs><clipPath id={id}>
        {scene.difficultTerrain.map((region) => <path key={region.id} clipRule="evenodd"
          d={"M" + region.points.map((p) => p.x + "," + p.y).join(" ") + "Z"} />)}
      </clipPath></defs>
      {legs.map((line, i) => <line key={i} {...line} clipPath={`url(#${id})`}
        style={{ stroke: "var(--accent-strong)", strokeWidth: 5, strokeDasharray: "6 4" }} />)}
    </>}
    {points.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={5 * pixel} />)}
    <text x={x} y={y} textAnchor="middle" style={{ fontSize: 13 * pixel, fill: "var(--color-white)", stroke: "var(--color-black)", strokeWidth: 4 * pixel }}
      textLength={width < label.length * pixel * 7.6 ? width : undefined} lengthAdjust="spacingAndGlyphs">{label}</text>
  </>;
}
