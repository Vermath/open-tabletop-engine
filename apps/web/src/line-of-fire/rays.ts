import {
  distanceToSegment, gridPathLength, sceneGridSize, segmentIntersectionParameter, tokenCenter,
  wallBlocksMovement, wallBlocksSightFrom, wallBlocksVision,
  type Scene, type Token, type VisionPoint, type Wall,
} from "@open-tabletop/core";

type Frame = Pick<Token, "x" | "y" | "width" | "height">;
export type Mode = "physical" | "sight";
export type Hit = { wall: Wall; point: VisionPoint; along: number };
export type Ray = { end: VisionPoint; physical?: Hit; sight?: Hit };
interface Edge {
  wall: Wall;
  a: VisionPoint;
  b: VisionPoint;
  physical: boolean;
}

const epsilon = 1e-7;

/** A closed transparent window can obstruct a shot without obstructing
 * sight. A one-way or illusory barrier can have the opposite effect. */
function cast(origin: VisionPoint, end: VisionPoint, edges: Edge[]): Ray {
  const ray: Ray = { end };
  for (const { wall, a, b, physical } of edges) {
    const along = segmentIntersectionParameter(origin, end, a, b);
    if (along === undefined) continue;
    const blocks = physical && along > epsilon && (!ray.physical || along < ray.physical.along);
    const obscures = (!ray.sight || along < ray.sight.along) && wallBlocksSightFrom(wall, origin, end);
    if (!blocks && !obscures) continue;
    const point = { x: origin.x + (end.x - origin.x) * along, y: origin.y + (end.y - origin.y) * along };
    if (blocks) ray.physical = { wall, point, along };
    if (obscures) ray.sight = { wall, point, along };
  }
  return ray;
}

/** Center and four inset corners. Insetting avoids classifying a figure
 * standing flush against a wall as being on the other side of it. */
function samples(target: Frame) {
  const { x, y, width, height } = target;
  const edge = (u: number, v: number) => ({ x: x + u * width, y: y + v * height });
  return [tokenCenter(target), edge(.04, .04), edge(.96, .04), edge(.96, .96), edge(.04, .96)];
}

function trace(origin: VisionPoint, edges: Edge[], target: Frame) {
  const rays = samples(target).map((p) => cast(origin, p, edges));
  const count = (mode: Mode) => rays.filter((ray) => !ray[mode]).length;
  return { rays, physical: count("physical"), sight: count("sight") };
}

export type FiringLine = ReturnType<typeof trace>;

/** Build one set of barriers per point of origin, including when checking
 * several targets in one area. A point exactly on a solid wall has no
 * identifiable starting side, so don't offer bulk exclusions there. */
export function checkFire(scene: Pick<Scene, "walls">, origin: VisionPoint, targets: Token[]) {
  let onWall = false;
  const edges: Edge[] = [];
  for (const wall of scene.walls) {
    const physical = wallBlocksMovement(wall);
    if (!physical && !wallBlocksVision(wall)) continue;
    const a = { x: wall.x1, y: wall.y1 }, b = { x: wall.x2, y: wall.y2 };
    if (physical && distanceToSegment(origin, a, b) <= epsilon) onWall = true;
    edges.push({ wall, a, b, physical });
  }
  const lines = new Map<string, FiringLine>();
  for (const target of targets) lines.set(target.id, trace(origin, edges, target));
  const blocked = onWall ? [] : targets.filter(({ id }) => lines.get(id)?.physical === 0).map(({ id }) => id);
  return { lines, blocked, onWall };
}

export function rangeTo(scene: Pick<Scene, "gridType" | "gridSize" | "gridOrigin">, origin: VisionPoint, target: Frame) {
  const pixels = gridPathLength(scene, origin, tokenCenter(target));
  return scene.gridType === "gridless"
    ? { distance: pixels, unit: "px" }
    : { distance: pixels * 5 / sceneGridSize(scene), unit: "ft" };
}
