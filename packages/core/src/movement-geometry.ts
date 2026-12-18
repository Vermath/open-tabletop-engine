import { scenePathDistances, segmentIntersectionParameter } from "./tactical.js";
import type { Scene, SceneForegroundTile, Token, VisionPoint, VisionSnapshot, Wall } from "./types.js";
import { isPointVisibleInSceneVision } from "./vision.js";

type Footprint = Pick<Token, "width" | "height">;
export type MovementVision = Pick<VisionSnapshot, "fogActive" | "polygons" | "foreground">;

export function wallBlocksMovement(wall: Wall): boolean {
  if (wall.concealed) return true;
  if (wall.blocksMovement === false || (wall.kind === "terrain" && !wall.blocksMovement)) return false;
  return !((wall.kind === "door" || wall.kind === "window") && wall.open && !wall.locked);
}

/** Separating axes of a segment and the swept rectangle. A token may slide
 * flush along a wall or fit an exactly one-cell doorway. Cutting a corner
 * with the trailing part of the footprint still counts as a collision. */
export function movementHitsWall(start: VisionPoint, end: VisionPoint, token: Footprint, wall: Wall): boolean {
  if (!wallBlocksMovement(wall)) return false;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const intersects = (nx: number, ny: number) => {
    if (!nx && !ny) return true;
    const margin = (token.width / 2 - 1e-8) * Math.abs(nx) + (token.height / 2 - 1e-8) * Math.abs(ny);
    const a = (wall.x1 - start.x) * nx + (wall.y1 - start.y) * ny;
    const b = (wall.x2 - start.x) * nx + (wall.y2 - start.y) * ny;
    const d = dx * nx + dy * ny;
    return Math.max(a, b) > Math.min(0, d) - margin && Math.min(a, b) < Math.max(0, d) + margin;
  };
  return intersects(1, 0) && intersects(0, 1) && intersects(-dy, dx) && intersects(wall.y1 - wall.y2, wall.x2 - wall.x1);
}

function underRoof(a: VisionPoint, b: VisionPoint, roof: SceneForegroundTile): boolean {
  const x = (a.x - roof.x) / roof.width - 0.5;
  const y = (a.y - roof.y) / roof.height - 0.5;
  const dx = (b.x - a.x) / roof.width;
  const dy = (b.y - a.y) / roof.height;
  if (roof.shape === "ellipse") {
    const t = Math.min(1, Math.max(0, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)));
    return (x + dx * t) ** 2 + (y + dy * t) ** 2 <= 0.25;
  }
  let lo = 0;
  let hi = 1;
  for (const [start, delta] of [[x, dx], [y, dy]] as const) {
    if (!delta) {
      if (Math.abs(start) > 0.5) return false;
      continue;
    }
    const p = (-0.5 - start) / delta;
    const q = (0.5 - start) / delta;
    lo = Math.max(lo, Math.min(p, q));
    hi = Math.min(hi, Math.max(p, q));
  }
  return lo <= hi;
}

function bounds<T extends { points: VisionPoint[] }>(polygon: T) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const point of polygon.points) {
    left = Math.min(left, point.x);
    top = Math.min(top, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  return { polygon, left, top, right, bottom };
}

/** Limit work independently of map dimensions, movement allowance and input
 * complexity. A clipped search never supplies a route through unchecked cells. */
export class MovementComplexityLimit extends Error {}

function segmentBounds(a: VisionPoint, b: VisionPoint) {
  // Bounds include the half-pixel tolerance of isPointInsideVisionPolygon.
  return (box: ReturnType<typeof bounds>) => box.left <= Math.max(a.x, b.x) + 0.5 &&
    box.right >= Math.min(a.x, b.x) - 0.5 && box.top <= Math.max(a.y, b.y) + 0.5 && box.bottom >= Math.min(a.y, b.y) - 0.5;
}

function sightCheck(
  scene: Pick<Scene, "visibilityMode">, vision: MovementVision | undefined,
  roofs: readonly SceneForegroundTile[], spend: (work: number) => void,
) {
  const sight = (vision?.polygons ?? []).filter((polygon) =>
    scene.visibilityMode === "dynamic" || polygon.source !== "light" || polygon.lightingEffect === "darkness").map(bounds);
  return (a: VisionPoint, b: VisionPoint): boolean => {
    spend(roofs.length + sight.length);
    if (roofs.some((roof) => underRoof(a, b, roof))) return false;
    if (vision && (vision.fogActive || sight.length || scene.visibilityMode === "dynamic")) {
      const polygons = sight.filter(segmentBounds(a, b)).map((box) => box.polygon);
      const options = { visibilityMode: scene.visibilityMode, fogActive: vision.fogActive, polygons };
      const vertices = polygons.reduce((sum, polygon) => sum + polygon.points.length, 0);
      spend(vertices * 3);
      if (!isPointVisibleInSceneVision(b, options)) return false;
      // Polygon crossings partition the entire segment into intervals with
      // fixed sight. Endpoint sampling alone would skip thin strips of fog.
      const cuts = [0, 1];
      for (const { points } of polygons) {
        for (let index = 0; index < points.length; index++) {
          const t = segmentIntersectionParameter(a, b, points[index]!, points[(index + 1) % points.length]!);
          if (t !== undefined && t > 0 && t < 1) cuts.push(t);
        }
      }
      cuts.sort((x, y) => x - y);
      for (let index = 1; index < cuts.length; index++) {
        if (cuts[index] === cuts[index - 1]) continue;
        const t = (cuts[index]! + cuts[index - 1]!) / 2;
        spend(vertices);
        if (!isPointVisibleInSceneVision({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, options)) return false;
      }
    }
    return true;
  };
}

/** Check the entire path, including its first point. A complex path must
 * never be partially disclosed when the visibility budget is exhausted. */
export function isPathVisibleInSceneVision(
  scene: Pick<Scene, "visibilityMode">, points: readonly VisionPoint[],
  vision: MovementVision, roofs: readonly SceneForegroundTile[] = [],
): boolean {
  let remaining = 1_000_000;
  const visible = sightCheck(scene, vision, roofs, (work) => {
    if ((remaining -= work) < 0) throw new MovementComplexityLimit();
  });
  try {
    return points.length > 0 && points.every((point, index) => visible(points[index - 1] ?? point, point));
  } catch (error) {
    if (error instanceof MovementComplexityLimit) return false;
    throw error;
  }
}

export function movementGeometry(scene: Scene, token: Footprint, vision?: MovementVision) {
  const walls = scene.walls.filter(wallBlocksMovement);
  const terrain = (scene.difficultTerrain ?? []).map(bounds);
  const roofs = vision ? (scene.foregroundTiles ?? []).filter((tile) => tile.audience === "players" &&
    tile.kind !== "cue" && !tile.lifted && !vision.foreground?.raisedTileIds.includes(tile.id)) : [];
  const units = scene.gridType === "gridless" ? {} : scene;
  let remaining = 8_000_000;

  function spend(work: number) {
    if ((remaining -= work) < 0) throw new MovementComplexityLimit();
  }

  const visible = sightCheck(scene, vision, roofs, spend);
  function step(a: VisionPoint, b: VisionPoint) {
    spend(1 + walls.length + terrain.length);
    if (walls.some((wall) => movementHitsWall(a, b, token, wall)) || !visible(a, b)) return;
    const regions = terrain.filter(segmentBounds(a, b)).map((box) => box.polygon);
    const edges = regions.reduce((sum, region) => sum + region.points.length, 0);
    // In the worst case, every edge splits the segment and each sub-segment
    // must be checked against every polygon, including overlapping terrain.
    spend(edges * (edges + 2));
    const { normalDistance, difficultTerrainDistance } = scenePathDistances([a, b], regions, units);
    return { normalDistance, difficultTerrainDistance, cost: normalDistance + 2 * difficultTerrainDistance };
  }

  return { step, spend, beginPreview() { remaining = 1_000_000; } };
}
