import { exceedsSceneVisionBudget, type Scene, type Token, type Wall } from "@open-tabletop/core";
import { sameTraceGeometry, type TracePatch } from "../map-trace/draft.js";
import { problem, type Feature, type Geometry } from "./edit.js";

export function sameFeature(a: Feature | undefined, b: Feature | undefined) {
  if (a === b) return true;
  if (!a || !b) return false;
  const fields = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const field of fields) {
    if (a[field as keyof Feature] !== b[field as keyof Feature]) return false;
  }
  return true;
}

interface Delta<T extends Feature> { changed: boolean; conflict: boolean; merged: T[] }

/** Compare by persistent ID. Preserve independent changes and remote ordering,
 * but never replace a concurrently edited or removed item. */
function delta<T extends Feature>(old: T[], current: T[], local: T[]): Delta<T> {
  if (old === local) return { changed: false, conflict: false, merged: current };
  const before = new Map(old.map((item) => [item.id, item]));
  const proposed = new Map(local.map((item) => [item.id, item]));
  const live = new Map(current.map((item) => [item.id, item]));
  let changed = false;
  let conflict = before.size !== old.length || proposed.size !== local.length || live.size !== current.length;
  const merged: T[] = [];
  for (const id of new Set([...live.keys(), ...before.keys(), ...proposed.keys()])) {
    const original = before.get(id), updated = live.get(id), edit = proposed.get(id);
    if (sameFeature(original, edit)) {
      if (updated) merged.push(updated);
      continue;
    }
    if (edit) merged.push(edit);
    if (sameFeature(edit, updated)) continue;
    changed = true;
    if (!sameFeature(original, updated)) conflict = true;
  }
  return { changed, conflict, merged: current === old ? local : merged };
}

/** Crossing lines and shared endpoints are fine. A second wall on top of
 * an opened door still blocks movement. Reject any such new overlap. */
function overlaps(a: Wall, b: Wall) {
  if (Math.max(a.x1, a.x2) < Math.min(b.x1, b.x2) || Math.max(b.x1, b.x2) < Math.min(a.x1, a.x2) ||
      Math.max(a.y1, a.y2) < Math.min(b.y1, b.y2) || Math.max(b.y1, b.y2) < Math.min(a.y1, a.y2)) return false;
  const dx = a.x2 - a.x1, dy = a.y2 - a.y1, length = Math.hypot(dx, dy);
  const x = b.x1 - a.x1, y = b.y1 - a.y1, u = b.x2 - a.x1, v = b.y2 - a.y1;
  if (Math.abs(x * dy - y * dx) > length * .01 || Math.abs(u * dy - v * dx) > length * .01) return false;
  const p = (x * dx + y * dy) / length, q = (u * dx + v * dy) / length;
  return Math.min(length, Math.max(p, q)) - Math.max(0, Math.min(p, q)) > .01;
}

export function hasNewOverlap(existing: Wall[], walls: Wall[]) {
  if (existing === walls) return false;
  const initial = new Map(existing.map((wall) => [wall.id, wall]));
  return walls.some((wall) => !sameFeature(initial.get(wall.id), wall) &&
    walls.some((other) => other.id !== wall.id && overlaps(wall, other)));
}

interface Review {
  changed: boolean;
  message?: string;
  patch?: TracePatch;
  merged?: Geometry;
}

export function reviewGeometry(base: Scene, current: Scene, local: Geometry, tokens: Token[]): Review {
  if (!sameTraceGeometry(base, current)) {
    return { changed: true, message: "The map or grid changed. Load the latest scene before editing." };
  }
  const walls = delta(base.walls, current.walls, local.walls);
  const lights = delta(base.lights, current.lights, local.lights);
  const changed = walls.changed || lights.changed;
  if (walls.conflict || lights.conflict) {
    return { changed: true, message: "Someone changed the same feature. Your draft is intact. Load the latest scene to start over." };
  }
  const merged = { walls: walls.merged, lights: lights.merged };
  if (base.updatedAt !== current.updatedAt) return { changed, merged, message: "The scene changed. Review the merged map before saving." };
  if (!changed) return { changed };
  const invalid = problem(base, local);
  if (invalid) return { changed, message: invalid };
  if (hasNewOverlap(base.walls, local.walls)) return { changed, message: "Two barriers overlap. Split a wall to insert a door or window." };
  if (exceedsSceneVisionBudget(local.walls, local.lights, tokens, base.id)) {
    return { changed, message: "Too many walls or overlapping lights. Reduce a light radius or remove some features." };
  }
  const patch: TracePatch = { expectedUpdatedAt: base.updatedAt };
  if (walls.changed) patch.walls = local.walls;
  if (lights.changed) patch.lights = local.lights;
  return { changed, patch };
}
