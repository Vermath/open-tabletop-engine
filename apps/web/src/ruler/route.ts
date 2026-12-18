import {
  clampScenePoint, maxSketchPoints, scenePathDistances, snapScenePointToGrid,
  type Scene, type VisionPoint,
} from "@open-tabletop/core";

/** Keep raw waypoints so toggling snap never loses the original measurement. */
export interface Route {
  pins: VisionPoint[];
  cursor?: VisionPoint;
  snap: boolean;
  complete?: boolean;
}

export const emptyRoute: Route = { pins: [], snap: false };

const same = (a: VisionPoint | undefined, b: VisionPoint) => a?.x === b.x && a.y === b.y;
const project = (scene: Scene, snap: boolean, point: VisionPoint) =>
  snap ? snapScenePointToGrid(scene, point) : clampScenePoint(scene, point);

export function placedPoints(scene: Scene, route: Route) {
  return route.pins.map((p) => project(scene, route.snap, p)).filter((point, i, points) => !same(points[i - 1], point));
}

/** An ordinary drag remains temporary. A tap plants the first waypoint.
 * Shift-drag can pin the entire first leg in a single gesture. */
export function placeRoute(route: Route, stroke: VisionPoint[], shift: boolean, pixel: number): Route {
  const a = stroke[0], b = stroke.at(-1);
  if (!a || !b || route.pins.length >= maxSketchPoints) return route;
  if (!route.pins.length) {
    const tap = Math.hypot(b.x - a.x, b.y - a.y) <= 5 * pixel;
    if (!tap && !shift) return route;
    return { snap: route.snap, pins: tap ? [a] : [a, b] };
  }
  if (same(route.pins.at(-1), b)) return route;
  return { snap: route.snap, pins: [...route.pins, b] };
}

export function undoRoute(route: Route): Route {
  return { snap: route.snap, pins: route.pins.slice(0, -1) };
}

export function keyRoute(scene: Scene, route: Route, origin: VisionPoint, delta: VisionPoint | undefined, pin: boolean): Route {
  const cursor = route.cursor ?? route.pins.at(-1) ?? origin;
  if (delta) return { ...route, cursor: clampScenePoint(scene, { x: cursor.x + delta.x, y: cursor.y + delta.y }) };
  if (route.complete || !route.pins.length) return { snap: route.snap, pins: [cursor], cursor };
  const placed = placeRoute(route, [cursor], false, 1);
  return !pin && placedPoints(scene, placed).length > 1
    ? { ...placed, cursor: undefined, complete: true } : { ...placed, cursor };
}

/** Work on already fixed legs is independent of the moving pointer. Keep
 * full precision until the last leg is added, as in the movement planner. */
export function measuredRoute(scene: Scene, route: Route) {
  const fixed = placedPoints(scene, route);
  const terrain = scene.difficultTerrain ?? [];
  const options = scene.gridType === "gridless" ? {} : scene;
  const unit = scene.gridType === "gridless" ? " px" : " ft";
  const format = (distance: number) => Math.round(distance * 100) / 100 + unit;
  const known = scenePathDistances(fixed, terrain, options);
  const projectPoint = (p: VisionPoint) => project(scene, route.snap, p);
  return (stroke?: VisionPoint[]) => {
    const points = fixed.slice();
    const cursor = stroke?.at(-1) ?? (!route.complete ? route.cursor : undefined);
    if (stroke?.[0] && !points.length) points.push(projectPoint(stroke[0]));
    const last = points.at(-1);
    const end = cursor && projectPoint(cursor);
    let { normalDistance, difficultTerrainDistance } = known;
    if (last && end && !same(last, end) && route.pins.length < maxSketchPoints) {
      points.push(end);
      const leg = scenePathDistances([last, end], terrain, options);
      normalDistance += leg.normalDistance;
      difficultTerrainDistance += leg.difficultTerrainDistance;
    }
    const total = normalDistance + difficultTerrainDistance;
    const label = format(total) + (difficultTerrainDistance > 0 ? " · " + format(total + difficultTerrainDistance) + " cost" : "");
    return { points, label };
  };
}
