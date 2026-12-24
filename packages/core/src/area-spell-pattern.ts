import type { AreaSpellProfile } from "./area-spell-profile.js";
import { sceneGridSize, snapScenePointToGrid } from "./scene-grid.js";
import { FEET_PER_CELL, tokenElevation } from "./tactical.js";
import type { Scene, Token, VisionPoint } from "./types.js";
import { tokenCenter } from "./vision.js";

const tolerance = 1e-6;
type PatternScene = Pick<Scene, "gridType" | "gridOrigin" | "gridSize" | "width" | "height">;

/** The first cube fits the scene grid. Further taps land on a matching
 * ten-foot lattice so a neighbouring cube always shares an entire face. */
export function spellPatternPoint(
  scene: PatternScene, profile: AreaSpellProfile, placed: readonly VisionPoint[], point: VisionPoint,
): VisionPoint {
  // Webs, vines and grease follow the squares they fill. So do the ends of a wall.
  if (profile.zone && (profile.shape === "cube" || profile.shape === "wall")) return snapScenePointToGrid(scene, point);
  if (profile.id !== "fire-storm") return point;
  const first = placed[0];
  if (!first) return snapScenePointToGrid(scene, point);
  const size = sceneGridSize(scene) * profile.length / FEET_PER_CELL;
  const axis = (value: number, origin: number, limit: number) => origin + size *
    Math.max(Math.ceil(-origin / size), Math.min(Math.round((value - origin) / size), Math.floor((limit - origin) / size)));
  return { x: axis(point.x, first.x, scene.width), y: axis(point.y, first.y, scene.height) };
}

/** Validate the complete placement again on the server. A pair of cubes can
 * be separate from another pair. Every cube must have at least one neighbour. */
export function spellPatternProblem(scene: PatternScene, profile: AreaSpellProfile, points: readonly VisionPoint[]) {
  if (points.some(({ x, y }) => !(x >= 0 && y >= 0 && x <= scene.width && y <= scene.height))) return "Aim inside the map.";
  if (profile.shape === "wall") {
    const [from, to] = points;
    if (points.length > 2) return "A wall has two ends.";
    if (!to) return;
    const length = Math.hypot(to.x - from!.x, to.y - from!.y) * FEET_PER_CELL / sceneGridSize(scene);
    return length < 1 ? "Draw the wall to its other end." : length > profile.length + tolerance ? `Keep the wall within ${profile.length} ft.` : undefined;
  }
  if (!profile.pointLimit) return points.length !== 1 ? "Choose a single area." : undefined;
  if (profile.id === "meteor-swarm") {
    if (points.length !== 4 || points.some((a, i) => points.slice(0, i).some(b => Math.hypot(a.x - b.x, a.y - b.y) < tolerance))) {
      return "Place four distinct points in sight of the caster.";
    }
    return;
  }
  if (points.length < 2 || points.length > profile.pointLimit) return "Place two to ten cubes.";
  const size = sceneGridSize(scene) * profile.length / FEET_PER_CELL;
  for (const [i, a] of points.entries()) {
    let neighbour = false;
    for (const [j, b] of points.entries()) {
      if (i === j) continue;
      const x = Math.abs(a.x - b.x), y = Math.abs(a.y - b.y);
      if (Math.max(x, y) < size - tolerance) return "Cubes cannot overlap.";
      if (Math.abs(Math.max(x, y) - size) < tolerance && Math.min(x, y) < tolerance) neighbour = true;
    }
    if (!neighbour) return "Every cube must share a face with another cube.";
  }
}

/** Same circular footprint as line and cone templates. An adjacent cell
 * touching the outside boundary has no area inside the square. */
export function squareHolds(center: VisionPoint, size: number, height: number, token: Token) {
  if (tokenElevation(token) < 0 || tokenElevation(token) > height) return false;
  const at = tokenCenter(token);
  return Math.hypot(Math.max(0, Math.abs(at.x - center.x) - size / 2), Math.max(0, Math.abs(at.y - center.y) - size / 2)) <
    Math.max(token.width, token.height) / 2 - tolerance;
}

export function spellCube(caster: Token, point: VisionPoint, size: number, profile: AreaSpellProfile) {
  const source = tokenCenter(caster);
  const self = !profile.range;
  const half = size / 2;
  const angle = self ? Math.atan2(point.y - source.y, point.x - source.x) : 0;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  // Self cubes start on the casting token's facing edge and leave that
  // token out. A ranged cube uses the center of its lower face as origin.
  const offset = self ? .5 / Math.max(Math.abs(dx) / caster.width, Math.abs(dy) / caster.height) : 0;
  const origin = self ? { x: source.x + dx * offset, y: source.y + dy * offset } : point;
  const center = self ? { x: origin.x + dx * half, y: origin.y + dy * half } : point;
  const corner = (u: number, v: number) => ({ x: center.x + u * dx - v * dy, y: center.y + u * dy + v * dx });
  const polygon = [corner(-half, -half), corner(half, -half), corner(half, half), corner(-half, half)];
  const bottom = self ? tokenElevation(caster) : 0;
  const inside = (token: Token) => {
    const height = tokenElevation(token) - bottom;
    if (height < 0 || height > (profile.height ?? profile.length)) return false;
    const position = tokenCenter(token);
    const x = position.x - center.x, y = position.y - center.y;
    // Same circular footprint as line and cone templates. An adjacent cell
    // touching the outside boundary has no area inside the cube.
    const u = Math.max(0, Math.abs(x * dx + y * dy) - half);
    const v = Math.max(0, Math.abs(y * dx - x * dy) - half);
    return Math.hypot(u, v) < Math.max(token.width, token.height) / 2 - tolerance;
  };
  return { origin, polygon, inside };
}
