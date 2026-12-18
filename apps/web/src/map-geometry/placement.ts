import {
  clampScenePoint, gridCellAt, gridCellCenter, gridMetrics, isProjectedGrid, sceneGridSize, snapScenePointToGrid,
  type Scene, type VisionPoint, type Wall,
} from "@open-tabletop/core";
import { projectedCellCorners } from "../projected-grid.js";

export type Point = VisionPoint;
export type Grid = Pick<Scene, "width" | "height" | "gridType" | "gridSize" | "gridOrigin">;
export interface Placement {
  grid: boolean;
  join: boolean;
  /** Scene coordinates per CSS pixel at the current zoom. */
  unit: number;
}
export const startOf = (wall: Wall) => ({ x: wall.x1, y: wall.y1 });
export const endOf = (wall: Wall) => ({ x: wall.x2, y: wall.y2 });
export const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const midpoint = (wall: Wall) => ({ x: (wall.x1 + wall.x2) / 2, y: (wall.y1 + wall.y2) / 2 });
export const roundPoint = ({ x, y }: Point) => ({ x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 });

/** Barriers follow cell edges, lamps go at cell centers. Preserve fractional
 * origins and avoid quantizing an existing connection a second time. */
export function snapToGrid(scene: Grid, point: Point, center: boolean): Point {
  if (scene.gridType === "gridless") return clampScenePoint(scene, point);
  const anchor = gridCellCenter(scene, gridCellAt(scene, point));
  if (center) return clampScenePoint(scene, anchor);
  if (!isProjectedGrid(scene.gridType)) return snapScenePointToGrid(scene, point);
  const { width, height } = gridMetrics(scene);
  const corners = projectedCellCorners(scene).map(([x, y]) => ({
    x: anchor.x + x! - width / 2, y: anchor.y + y! - height / 2,
  }));
  const nearest = corners.reduce((a, b) => gap(a, point) <= gap(b, point) ? a : b);
  return clampScenePoint(scene, nearest);
}

export function pickRadius(scene: Grid, unit: number) {
  return Math.min(11 * unit, scene.gridType === "gridless" ? Infinity : sceneGridSize(scene) * .42);
}

export function placePoint(scene: Grid, walls: Wall[], point: Point, settings: Placement,
  options: { center?: boolean; axisFrom?: Point; ignore?: string } = {}) {
  const bounded = clampScenePoint(scene, point);
  const origin = options.axisFrom;
  const horizontal = origin && Math.abs(origin.x - point.x) >= Math.abs(origin.y - point.y);
  const constrain = (hit: Point) => !origin ? hit : horizontal ? { x: hit.x, y: origin.y } : { x: origin.x, y: hit.y };
  const target = constrain(bounded);
  if (!options.center && settings.join) {
    let nearest: Point | undefined;
    let distance = pickRadius(scene, settings.unit);
    for (const wall of walls) {
      if (wall.id === options.ignore) continue;
      for (const end of [startOf(wall), endOf(wall)]) {
        const next = gap(target, end);
        if (next < distance && gap(constrain(end), end) < .001 && gap(clampScenePoint(scene, end), end) === 0) {
          nearest = end;
          distance = next;
        }
      }
    }
    if (nearest) return nearest;
  }
  const hit = settings.grid && scene.gridType !== "gridless" ? snapToGrid(scene, target, !!options.center) : roundPoint(target);
  return clampScenePoint(scene, constrain(hit));
}

export function projectOnWall(wall: Wall, point: Point) {
  const dx = wall.x2 - wall.x1, dy = wall.y2 - wall.y1;
  const t = ((point.x - wall.x1) * dx + (point.y - wall.y1) * dy) / (dx * dx + dy * dy || 1);
  const ratio = Math.max(0, Math.min(1, t));
  return { x: wall.x1 + ratio * dx, y: wall.y1 + ratio * dy };
}

export function wallAt(walls: Wall[], point: Point, reach: number) {
  let closest: Wall | undefined;
  for (const wall of walls) {
    if (wall.kind === "window" || wall.kind === "door") continue;
    const distance = gap(projectOnWall(wall, point), point);
    if (distance <= reach) {
      reach = distance;
      closest = wall;
    }
  }
  return closest;
}

/** A shared corner is one editable junction, even when the neighboring
 * segments run in opposite directions. Only exact connections move. */
export function moveConnected(walls: Wall[], before: Wall, after: Wall, join: boolean) {
  const from = startOf(before), to = endOf(before);
  function shift(end: Point) {
    if (gap(from, end) < .001) return startOf(after);
    if (gap(to, end) < .001) return endOf(after);
    return end;
  }
  return walls.map((wall) => {
    if (wall.id === before.id) return after;
    if (!join) return wall;
    const a = shift(startOf(wall)), b = shift(endOf(wall));
    if (a.x === wall.x1 && a.y === wall.y1 && b.x === wall.x2 && b.y === wall.y2) return wall;
    return { ...wall, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  });
}

/** Keep both ends inside the map while translating a complete segment. */
export function translateWall(scene: Grid, wall: Wall, target: Point): Wall {
  const dx = Math.min(scene.width - Math.max(wall.x1, wall.x2), Math.max(-Math.min(wall.x1, wall.x2), target.x - wall.x1));
  const dy = Math.min(scene.height - Math.max(wall.y1, wall.y2), Math.max(-Math.min(wall.y1, wall.y2), target.y - wall.y1));
  return { ...wall, x1: wall.x1 + dx, y1: wall.y1 + dy, x2: wall.x2 + dx, y2: wall.y2 + dy };
}
