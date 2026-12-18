import { browserUuid } from "../browser-uuid.js";
import {
  MAX_SCENE_LIGHTS, MAX_SCENE_WALLS, lightZonesOrdered, sceneGridSize, validDoorConcealment, validWallSight, type LightSource, type Scene, type Wall, type WallKind,
} from "@open-tabletop/core";
import { endOf, gap, moveConnected, projectOnWall, startOf, type Grid, type Point } from "./placement.js";

export type Geometry = Pick<Scene, "walls" | "lights">;
export type Feature = Wall | LightSource;
export type Tool = "select" | "room" | WallKind | "light" | "darkness" | "sight";
export interface Selection { type: "wall" | "light"; id: string }
export interface Change { geometry: Geometry; selection?: Selection }

export function identify(feature: Feature): Selection {
  return { type: "x1" in feature ? "wall" : "light", id: feature.id };
}

export function featureFor(geometry: Geometry, selection?: Selection): Feature | undefined {
  if (!selection) return undefined;
  return selection.type === "wall"
    ? geometry.walls.find((wall) => wall.id === selection.id)
    : geometry.lights.find((light) => light.id === selection.id);
}

export function setBarrierKind(wall: Wall, kind: WallKind): Wall {
  const { open: _open, locked: _locked, playerAccess: _access, concealed: _secret, blocksVisionFrom: _direction, ...line } = wall;
  return {
    ...line, kind, blocksVision: kind !== "window", blocksMovement: kind !== "terrain",
    ...(kind === "door" || kind === "window" ? { open: false } : {}),
  };
}

function barrier(kind: WallKind, a: Point, b: Point) {
  return setBarrierKind({ id: "wall_" + browserUuid(), x1: a.x, y1: a.y, x2: b.x, y2: b.y, blocksVision: true }, kind);
}

export function lamp(scene: Grid, point: Point, kind: "light" | "darkness"): LightSource {
  const cell = sceneGridSize(scene);
  const base = { id: "light_" + browserUuid(), ...point, kind };
  if (kind === "darkness") return { ...base, radius: Math.min(cell * 3, 10000), color: "#111827", intensity: .86, magical: true };
  const radius = Math.min(cell * 5, 10000);
  return { ...base, radius, dimRadius: radius, brightRadius: radius * .4, color: "#ffb55b", intensity: .44 };
}

export function resizeLight(light: LightSource, radius: number): LightSource {
  if (light.dimRadius === undefined && light.brightRadius === light.radius) return { ...light, radius, brightRadius: radius };
  return { ...light, radius, dimRadius: radius, brightRadius: light.brightRadius && Math.min(light.brightRadius, radius * .99) };
}

export function draw(geometry: Geometry, scene: Grid, tool: Exclude<Tool, "select" | "sight">, a: Point, b: Point): Change {
  if (tool === "light" || tool === "darkness") {
    const light = lamp(scene, a, tool);
    return { geometry: { ...geometry, lights: [...geometry.lights, light] }, selection: identify(light) };
  }
  const c = { x: b.x, y: a.y }, d = { x: a.x, y: b.y };
  const lines = tool === "room"
    ? [barrier("wall", a, c), barrier("wall", c, b), barrier("wall", b, d), barrier("wall", d, a)]
    : [barrier(tool, a, b)];
  return { geometry: { ...geometry, walls: [...geometry.walls, ...lines] }, selection: identify(lines[0]!) };
}

export function update(geometry: Geometry, feature: Feature, join: boolean): Change {
  const selection = identify(feature);
  if ("x1" in feature) {
    const wall = geometry.walls.find(({ id }) => id === feature.id);
    if (!wall) return { geometry };
    return { geometry: { ...geometry, walls: moveConnected(geometry.walls, wall, feature, join) }, selection };
  }
  return { geometry: { ...geometry, lights: geometry.lights.map((light) => light.id === feature.id ? feature : light) }, selection };
}

export function remove(geometry: Geometry, feature: Feature): Change {
  return { geometry: "x1" in feature
    ? { ...geometry, walls: geometry.walls.filter(({ id }) => id !== feature.id) }
    : { ...geometry, lights: geometry.lights.filter(({ id }) => id !== feature.id) } };
}

export function splitBarrier(geometry: Geometry, wall: Wall, at: Point): Change {
  const cut = projectOnWall(wall, at);
  const left = { ...wall, x2: cut.x, y2: cut.y };
  const right = { ...wall, id: "wall_" + browserUuid(), x1: cut.x, y1: cut.y };
  const walls = geometry.walls.flatMap((old) => old.id === wall.id ? [left, right] : [old]);
  return { geometry: { ...geometry, walls }, selection: identify(right) };
}

/** Replace the opening itself. Laying a second segment on top would leave
 * the underlying wall blocking sight and movement after the door opens. */
export function fitPortal(geometry: Geometry, wall: Wall, at: Point, kind: "door" | "window", width: number): Change {
  const start = startOf(wall), end = endOf(wall);
  const length = gap(start, end);
  if (length <= width + 1) return update(geometry, setBarrierKind(wall, kind), false);
  const hit = gap(start, projectOnWall(wall, at));
  const offset = Math.max(0, Math.min(length - width, hit - width / 2));
  function point(distance: number) {
    return { x: start.x + (end.x - start.x) * distance / length, y: start.y + (end.y - start.y) * distance / length };
  }
  const left = offset < 1 ? start : point(offset);
  const right = length - offset - width < 1 ? end : point(offset + width);
  const portal = barrier(kind, left, right);
  const parts: Wall[] = [];
  if (left !== start) parts.push({ ...wall, x2: left.x, y2: left.y });
  parts.push(portal);
  if (right !== end) parts.push({ ...wall, id: left === start ? wall.id : "wall_" + browserUuid(), x1: right.x, y1: right.y });
  const walls = geometry.walls.flatMap((old) => old.id === wall.id ? parts : [old]);
  return { geometry: { ...geometry, walls }, selection: identify(portal) };
}

export function problem(scene: Grid, geometry: Geometry) {
  if (geometry.walls.length > MAX_SCENE_WALLS || geometry.lights.length > MAX_SCENE_LIGHTS) {
    return "Each scene supports up to " + MAX_SCENE_WALLS + " walls and " + MAX_SCENE_LIGHTS + " lights.";
  }
  const inside = (x: number, y: number) => x >= 0 && x <= scene.width && y >= 0 && y <= scene.height;
  for (const wall of geometry.walls) {
    if (!inside(wall.x1, wall.y1) || !inside(wall.x2, wall.y2)) return "Keep both ends inside the scene.";
    if (gap(startOf(wall), endOf(wall)) < .5) return "Move the ends farther apart. A connected wall would be too short.";
    if (!validWallSight(wall)) return "Choose a sight direction on a barrier longer than half a pixel.";
    if (!validDoorConcealment(wall)) return "Keep secret doors closed, solid and longer than half a pixel.";
    if (wall.locked && wall.open) return "Unlock the door before opening it.";
  }
  for (const light of geometry.lights) {
    if (!inside(light.x, light.y)) return "Position the light inside the scene.";
    if (!(light.radius > 0) || !Number.isFinite(light.radius)) return "Enter a positive light radius.";
    if (light.brightRadius !== undefined && (!(light.brightRadius > 0) || !lightZonesOrdered(light))) {
      return "Bright light must fit inside the total radius and leave room for any dim zone.";
    }
  }
}
