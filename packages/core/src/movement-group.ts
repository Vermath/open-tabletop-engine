import { movementRange, type MovementRange, type MovementRoute } from "./movement-planner.js";
import type { MovementVision } from "./movement-geometry.js";
import { gridCellAt, gridCellCenter, gridPathLength, isProjectedGrid } from "./scene-grid.js";
import type { Scene, Token, TokenMovementPlan, VisionPoint } from "./types.js";
import { tokenCenter } from "./vision.js";

export const MAX_MOVEMENT_GROUP = 6;
export type MovementGroupMode = NonNullable<TokenMovementPlan["group"]>["mode"];
export interface MovementFollower {
  token: Token;
  field: MovementRange;
}
export interface FollowerRoute {
  token: Token;
  route?: MovementRoute;
  issue?: "overlap" | "space" | "unavailable";
}
interface Slot {
  point: VisionPoint;
  token: Token;
}

const epsilon = 1e-7;
const same = (a: VisionPoint, b: VisionPoint) => Math.abs(a.x - b.x) < epsilon && Math.abs(a.y - b.y) < epsilon;

/** Build each companion's search tree once, independently of pointer
 * movement and leader waypoints. Each has the full shared allowance. */
export function followerRanges(
  scene: Scene, tokens: Token[], budget: number, dash: boolean, vision?: MovementVision,
  avoidReactionsFrom?: readonly Token[],
): MovementFollower[] {
  if (tokens.length >= MAX_MOVEMENT_GROUP) throw new RangeError("Choose up to six pieces.");
  const settings = { budget, dash, via: [], avoidReactions: avoidReactionsFrom !== undefined };
  return tokens.map((token) => ({ token, field: movementRange(scene, token, settings, vision, avoidReactionsFrom) }));
}

/** Only compare the requested party's landings. Checking other pieces
 * would let a blocked position reveal an unseen occupant. */
function overlaps(scene: Scene, item: Slot, other: Slot): boolean {
  const width = (item.token.width + other.token.width) / 2;
  const height = (item.token.height + other.token.height) / 2;
  if (isProjectedGrid(scene.gridType)) {
    // Adjacent diamond and hex cells overlap in screen-space bounds.
    return gridPathLength(scene, item.point, other.point) < Math.max(width, height) - epsilon;
  }
  return Math.abs(item.point.x - other.point.x) < width - epsilon && Math.abs(item.point.y - other.point.y) < height - epsilon;
}

/** A gridless route can be a single long leg. Walk backwards continuously
 * until the next miniature fits instead of jumping to the start of the leg. */
function freeSlot(scene: Scene, a: VisionPoint, b: VisionPoint, token: Token, occupied: Slot[]) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const exit = (start: number, delta: number, center: number, reach: number) =>
    delta ? (center + Math.sign(delta) * reach - start) / delta : Infinity;
  let t = 0;
  for (let i = 0; i <= occupied.length && t <= 1 + epsilon; i++) {
    const point = t >= 1 ? b : { x: a.x + dx * t, y: a.y + dy * t };
    const other = occupied.find((slot) => overlaps(scene, { token, point }, slot));
    if (!other) return point;
    t = Math.min(exit(a.x, dx, other.point.x, (token.width + other.token.width) / 2),
      exit(a.y, dy, other.point.y, (token.height + other.token.height) / 2));
  }
}

/** Keep offsets or take successive spaces on the leader's trail. For a
 * short step, earlier party starts extend the trail in marching order.
 * Each piece independently finds a visible, affordable path to its slot.
 * Never silently drop a member or move the rest when one route fails. */
export function followerRoutes(
  scene: Scene, leader: Token, route: MovementRoute, mode: MovementGroupMode, followers: MovementFollower[],
): FollowerRoute[] {
  const end = route.points.at(-1)!;
  const start = tokenCenter(leader);
  const occupied: Slot[] = [{ token: leader, point: end }];
  const trail = [...route.points].reverse();
  let cursor = 1;
  return followers.map(({ token, field }) => {
    const origin = tokenCenter(token);
    const snap = (point: VisionPoint) => scene.gridType === "gridless" ? point : gridCellCenter(field.grid, gridCellAt(field.grid, point));
    let point: VisionPoint | undefined;
    if (mode === "formation") {
      point = snap({ x: origin.x + end.x - start.x, y: origin.y + end.y - start.y });
      if (occupied.some((slot) => overlaps(scene, { token, point: point! }, slot))) return { token, issue: "overlap" };
    } else {
      while (cursor < trail.length) {
        const next = trail[cursor]!;
        if (scene.gridType === "gridless") {
          point = freeSlot(scene, trail[cursor - 1]!, next, token, occupied);
          if (point) { trail[cursor - 1] = point; break; }
          cursor++;
        } else {
          cursor++;
          const candidate = snap(next);
          if (!occupied.some((slot) => overlaps(scene, { token, point: candidate }, slot))) { point = candidate; break; }
        }
      }
      trail.push(origin);
      if (!point) return { token, issue: "space" };
    }
    occupied.push({ token, point });
    if (field.issue) return { token, issue: "unavailable" };
    if (same(point, origin)) return { token, route: { points: [origin], cost: 0, distance: 0, difficultDistance: 0 } };
    const path = field.routeTo(point);
    return path && same(path.points.at(-1)!, point) ? { token, route: path } : { token, issue: "unavailable" };
  });
}
