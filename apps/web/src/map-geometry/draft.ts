import { MAX_SCENE_LIGHTS, MAX_SCENE_WALLS, type LightSource, type Scene, type Wall } from "@open-tabletop/core";
import { mapFrameKey } from "../map-trace/draft.js";
import { problem, type Feature, type Geometry } from "./edit.js";
import { sameFeature } from "./review.js";

export interface GeometryDraft {
  frame: string;
  revision: string;
  before: Geometry;
  after: Geometry;
}

function changed<T extends Feature>(items: T[], other: T[]) {
  if (items === other) return [];
  const comparison = new Map(other.map((item) => [item.id, item]));
  return items.filter((item) => !sameFeature(item, comparison.get(item.id)));
}

/** Never cache the scene, other features, the selection or in-progress gestures.
 * A before image for each edited or deleted ID supports three-way review. */
export function geometryDraft(scene: Scene, next: Geometry): GeometryDraft | null {
  const before = { walls: changed(scene.walls, next.walls), lights: changed(scene.lights, next.lights) };
  const after = { walls: changed(next.walls, scene.walls), lights: changed(next.lights, scene.lights) };
  if (!before.walls.length && !before.lights.length && !after.walls.length && !after.lights.length) return null;
  return { frame: mapFrameKey(scene), revision: scene.updatedAt, before, after };
}

function fields(value: object, keys: string[]) {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every((key) => keys.includes(key));
}

function text(value: unknown, max: number) {
  return typeof value === "string" && !!value.trim() && value.length <= max;
}

function validWall(wall: Wall) {
  return fields(wall, ["id", "x1", "x2", "y1", "y2", "blocksVision", "blocksVisionFrom", "blocksMovement", "kind",
    "open", "locked", "concealed", "playerAccess"]) && text(wall.id, 200) &&
    [wall.x1, wall.y1, wall.x2, wall.y2].every(Number.isFinite) && typeof wall.blocksVision === "boolean" &&
    [wall.open, wall.locked, wall.concealed, wall.blocksMovement].every((v) => v === undefined || typeof v === "boolean") &&
    (wall.blocksVisionFrom === undefined || ["both", "left", "right"].includes(wall.blocksVisionFrom)) &&
    (wall.kind === undefined || ["wall", "window", "door", "terrain"].includes(wall.kind)) &&
    (wall.playerAccess === undefined || ((wall.kind === "door" || wall.kind === "window") && ["gm", "ask", "operate"].includes(wall.playerAccess)));
}

function validLight(light: LightSource) {
  return fields(light, ["id", "x", "y", "kind", "radius", "brightRadius", "dimRadius", "color", "intensity", "magical", "shadows", "animation"]) &&
    text(light.id, 200) && [light.x, light.y, light.radius].every(Number.isFinite) && light.radius > 0 &&
    [light.brightRadius, light.dimRadius].every((v) => v === undefined || (Number.isFinite(v) && v > 0)) &&
    typeof light.color === "string" && /^#[a-f\d]{6}$/i.test(light.color) &&
    (light.intensity === undefined || (Number.isFinite(light.intensity) && light.intensity >= 0 && light.intensity <= 1)) &&
    [light.shadows, light.magical].every((v) => v === undefined || typeof v === "boolean") &&
    (light.kind === undefined || ["light", "darkness"].includes(light.kind)) &&
    (light.animation === undefined || ["none", "pulse", "flicker"].includes(light.animation));
}

function validChanges(items: Geometry) {
  return fields(items, ["walls", "lights"]) &&
    Array.isArray(items.walls) && items.walls.length <= MAX_SCENE_WALLS && items.walls.every(validWall) &&
    Array.isArray(items.lights) && items.lights.length <= MAX_SCENE_LIGHTS && items.lights.every(validLight) &&
    [items.walls, items.lights].every((list) => new Set(list.map(({ id }) => id)).size === list.length);
}

export function validGeometryDraft(value: unknown): value is GeometryDraft {
  const draft = value as GeometryDraft;
  return fields(draft, ["frame", "revision", "before", "after"]) && text(draft.frame, 4096) && text(draft.revision, 100) &&
    validChanges(draft.before) && validChanges(draft.after);
}

/** Replay just the touched IDs on both sides of the comparison, preserving
 * the latest version and order of everything else. */
function overlay<T extends Feature>(current: T[], desired: T[], opposite: T[]) {
  if (!desired.length && !opposite.length) return current;
  const items = new Map(current.map((item) => [item.id, item]));
  const keep = new Set(desired.map(({ id }) => id));
  for (const item of opposite) if (!keep.has(item.id)) items.delete(item.id);
  for (const item of desired) items.set(item.id, item);
  return [...items.values()];
}

export function recoverGeometry(scene: Scene, draft: GeometryDraft | null): { base: Scene; local?: Geometry; blocked?: string } {
  if (!draft) return { base: scene };
  if (mapFrameKey(scene) !== draft.frame) {
    return { base: scene, blocked: "This draft uses a different map or grid. Close to keep it or load the latest map to discard it." };
  }
  const rebuild = (desired: Geometry, opposite: Geometry) => ({
    walls: overlay(scene.walls, desired.walls, opposite.walls),
    lights: overlay(scene.lights, desired.lights, opposite.lights),
  });
  const before = rebuild(draft.before, draft.after), local = rebuild(draft.after, draft.before);
  if (problem(scene, before) || problem(scene, local)) {
    return { base: scene, blocked: "The draft no longer fits this map. Close to keep it or load the latest map to discard it." };
  }
  return { base: { ...scene, ...before, updatedAt: draft.revision }, local };
}
