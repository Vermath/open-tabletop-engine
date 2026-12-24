import { templateConePointList, templateTargets } from "./annotation-geometry.js";
import { estimateSpellCover, moonbeamProfile } from "./area-spell-profile.js";
import { checkFire } from "./firing-lines.js";
import { gridAreaLength, gridPathLength, isProjectedGrid, sceneGridSize } from "./scene-grid.js";
import { FEET_PER_CELL, segmentIntersectionParameter, tokenElevation } from "./tactical.js";
import type { Scene, SceneAnnotation, Token, VisionPoint } from "./types.js";
import { tokenCenter } from "./vision.js";

type MapGrid = Pick<Scene, "id" | "gridType" | "gridSize" | "gridOrigin">;
type Shape = Pick<SceneAnnotation, "points" | "templateShape" | "radius">;

export function moonbeamArea(scene: MapGrid, center: VisionPoint) {
  const radius = sceneGridSize(scene) * moonbeamProfile.length / FEET_PER_CELL;
  return { templateShape: "circle" as const, points: [center, { x: center.x + radius, y: center.y }], radius };
}

const between = (a: VisionPoint, b: VisionPoint, t: number) =>
  ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function nearest(a: VisionPoint, b: VisionPoint, p: VisionPoint) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  return between(a, b, Math.max(0, Math.min(1, t)));
}

function atCenter(token: Token, at: VisionPoint) {
  return { ...token, x: at.x - token.width / 2, y: at.y - token.height / 2 };
}

/** Endpoints outside do not rule out a crossing. A straight leg can enter
 * a line or cone by crossing an edge or clipping a rounded corner. */
function passedThrough(scene: MapGrid, shape: Shape, from: VisionPoint, to: VisionPoint, inside: (p: VisionPoint) => boolean) {
  const start = shape.points[0];
  if (!start) return;
  if ((shape.templateShape ?? "circle") === "circle") {
    if (isProjectedGrid(scene.gridType)) {
      // The ruler tests snapped cells. Verified paths already include grid
      // steps. Interpolate a swept beam (maximum 60 ft) in that same metric.
      const steps = Math.min(72, Math.ceil(4 * gridAreaLength(scene, from, to) / sceneGridSize(scene)));
      for (let i = 1; i < steps; i++) {
        const sample = between(from, to, i / steps);
        if (inside(sample)) return sample;
      }
      return;
    }
    const contact = nearest(from, to, start);
    return inside(contact) ? contact : undefined;
  }
  const vertices = shape.templateShape === "cone" ? templateConePointList(shape) : shape.points.slice(0, 2);
  if (!vertices || vertices.length < 2) return;
  for (const [i, vertex] of vertices.entries()) {
    const contact = nearest(from, to, vertex);
    if (inside(contact)) return contact;
    const crossing = segmentIntersectionParameter(from, to, vertex, vertices[(i + 1) % vertices.length]!);
    if (crossing !== undefined) return between(from, to, crossing);
  }
}

function meetsHeight(token: Token) {
  const height = tokenElevation(token);
  return height >= 0 && height <= moonbeamProfile.height!;
}

/** For ordinary drags only arrival is known. A server-verified planner route
 * tests every leg, including a crossing followed by an exit in one move. */
export function zoneEntry(
  scene: MapGrid, shape: Shape, token: Token, before: VisionPoint, checked?: readonly VisionPoint[], cylinder = false,
): Token | undefined {
  if (cylinder && !meetsHeight(token)) return;
  const inside = (point: VisionPoint) => templateTargets(scene, shape, [atCenter(token, point)]).length > 0;
  const destination = tokenCenter(token);
  let prior = before;
  for (const point of checked?.length ? [...checked, destination] : [destination]) {
    if ((point.x !== prior.x || point.y !== prior.y) && !inside(prior)) {
      if (inside(point)) return atCenter(token, point);
      const contact = checked?.length && passedThrough(scene, shape, prior, point, inside);
      if (contact) return atCenter(token, contact);
    }
    prior = point;
  }
}

/** Moving the spell into a creature is distinct from a creature ending its
 * own turn there. A figure that never leaves the beam has not re-entered. */
export function sweepMoonbeam(
  scene: MapGrid & Pick<Scene, "walls">, from: VisionPoint, to: VisionPoint, pieces: readonly Token[],
) {
  const path = checkFire(scene, from, [], to);
  const feet = gridPathLength(scene, from, to) * FEET_PER_CELL / sceneGridSize(scene);
  const area = moonbeamArea(scene, to);
  const targets = pieces.flatMap(token => {
    if (!token.actorId || token.sceneId !== scene.id || token.layer === "map" || !meetsHeight(token)) return [];
    const inside = (center: VisionPoint) => templateTargets(scene, moonbeamArea(scene, center), [token]).length > 0;
    if (inside(from)) return [];
    const point = inside(to) ? to : passedThrough(scene, moonbeamArea(scene, tokenCenter(token)), from, to, inside);
    if (!point) return [];
    const clear = checkFire(scene, point, [token]).lines.get(token.id)!.physical;
    return [{ token, clear, cover: estimateSpellCover(clear) }];
  });
  return { area, targets, feet, blocked: !!path.aim?.physical || path.onWall, outOfRange: feet > 60 + 1e-7 };
}
