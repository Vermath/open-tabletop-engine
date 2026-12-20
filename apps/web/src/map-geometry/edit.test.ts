import {
  computeVisibilityPolygon, gridCellCenter, gridMetrics, isPointInsideVisionPolygon, movementHitsWall, sceneGridTypes,
  type Scene, type Wall,
} from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { createBlankCanvasDemoSnapshot } from "../blank-canvas-demo.js";
import { projectedCellCorners } from "../projected-grid.js";
import {
  draw, featureFor, fitPortal, lamp, problem, remove, setBarrierKind, splitBarrier, update,
} from "./edit.js";
import { endOf, moveConnected, placePoint, projectOnWall, snapToGrid, startOf, translateWall, wallAt } from "./placement.js";
import { hasNewOverlap, reviewGeometry } from "./review.js";

const base = createBlankCanvasDemoSnapshot("2026-12-18T00:00:00.000Z").scenes[0]!;
const start = { x: 100, y: 200 }, end = { x: 600, y: 200 };
const barrier: Wall = { id: "w", x1: 100, x2: 600, y1: 200, y2: 200, blocksVision: true, blocksMovement: true, kind: "wall" };
const settings = { grid: true, join: true, unit: 1 };
const map: Scene = { ...base, walls: [barrier], lights: [], gridSize: 50 };
const later = "2026-12-18T00:00:05.500Z";

describe("precise map placement", () => {
  it("tracks square grid offsets and fractional sizes while preserving exact junctions", () => {
    const scene = { ...map, gridOrigin: { x: -9.5, y: 14.75 }, gridSize: 37.5 };
    expect(placePoint(scene, [], { x: 95, y: 196 }, settings)).toEqual({ x: 103, y: 202.25 });
    expect(placePoint(scene, [barrier], { x: 95, y: 196 }, settings)).toEqual(start);
    expect(placePoint(scene, [barrier], { x: 95, y: 196 }, { ...settings, join: false })).toEqual({ x: 103, y: 202.25 });
    expect(placePoint(scene, [barrier], { x: 95, y: 196 }, { ...settings, grid: false, join: false })).toEqual({ x: 95, y: 196 });
    expect(placePoint(scene, [], { x: 340, y: 196 }, settings, { axisFrom: start }).y).toBe(200);
    expect(placePoint(scene, [], { x: -80, y: scene.height + 55 }, settings)).toEqual({ x: 0, y: scene.height });
    const free = { ...scene, gridType: "gridless" as const };
    expect(snapToGrid(free, { x: 93.76, y: 15.99 }, false)).toEqual({ x: 93.76, y: 15.99 });
  });

  it("snaps barriers to projected vertices and lights to cell centers on every grid orientation", () => {
    for (const gridType of sceneGridTypes.filter((kind) => kind !== "square" && kind !== "gridless")) {
      const grid = { ...map, gridOrigin: { x: 90.5, y: 83.75 }, gridType };
      const center = gridCellCenter(grid, { q: 4, r: 2 });
      expect(snapToGrid(grid, { x: center.x + 4, y: center.y - 3 }, true)).toEqual(center);
      const { width, height } = gridMetrics(grid);
      for (const [x, y] of projectedCellCorners(grid)) {
        const corner = { x: center.x + x! - width / 2, y: center.y + y! - height / 2 };
        const hit = snapToGrid(grid, { x: corner.x - 2, y: corner.y + 2 }, false);
        expect(hit.x, gridType).toBeCloseTo(corner.x, 5);
        expect(hit.y, gridType).toBeCloseTo(corner.y, 5);
      }
    }
  });

  it("connects four walls as a room and moves all shared ends without disturbing other segments", () => {
    const rectangle = draw(base, map, "room", start, { x: 300, y: 500 });
    const walls = rectangle.geometry.walls;
    expect(walls).toHaveLength(4);
    const selected = walls[0]!;
    expect(featureFor(rectangle.geometry, rectangle.selection)).toBe(selected);
    const target = { ...selected, x1: 120, y1: 110 };
    const connected = moveConnected(walls, selected, target, true);
    expect(endOf(connected[3]!)).toEqual(startOf(target));
    expect(connected[1]).toBe(walls[1]);
    expect(connected[2]).toBe(walls[2]);
    expect(moveConnected(walls, selected, target, false)[3]).toBe(walls[3]);
    expect(translateWall(base, selected, { x: -30, y: -10 })).toMatchObject({ x1: 0, y1: 0, x2: 200, y2: 0 });
    const cut = splitBarrier(rectangle.geometry, selected, { x: 186, y: 201 });
    expect(cut.geometry.walls).toHaveLength(5);
    expect(endOf(cut.geometry.walls[0]!)).toEqual({ x: 186, y: 200 });
    expect(startOf(cut.geometry.walls[1]!)).toEqual({ x: 186, y: 200 });
    expect(walls).toHaveLength(4);
    expect(hasNewOverlap(walls, cut.geometry.walls)).toBe(false);
  });

  it("cuts a functional doorway in the exact projected location without a hidden wall", () => {
    const hit = { x: 330, y: 202 };
    expect(wallAt(map.walls, hit, 4)).toBe(barrier);
    expect(wallAt(map.walls, hit, 1)).toBeUndefined();
    expect(projectOnWall(barrier, hit)).toEqual({ x: 330, y: 200 });
    const change = fitPortal(map, barrier, hit, "door", 100);
    const [left, door, right] = change.geometry.walls;
    expect(left).toMatchObject({ x1: 100, x2: 280 });
    expect(door).toMatchObject({ x1: 280, x2: 380, kind: "door", open: false });
    expect(right).toMatchObject({ x1: 380, x2: 600 });
    expect(hasNewOverlap(map.walls, change.geometry.walls)).toBe(false);
    const eye = { x: 320, y: 100 }, token = { x: 320, y: 280 };
    const blocked = (walls: Wall[]) => walls.some((wall) => movementHitsWall(eye, token, { width: 50, height: 50 }, wall));
    const canSee = (walls: Wall[]) => isPointInsideVisionPolygon(token, computeVisibilityPolygon({ ...map, walls }, eye, 350));
    expect(blocked(change.geometry.walls)).toBe(true);
    expect(canSee(change.geometry.walls)).toBe(false);
    const opened = update(change.geometry, { ...door!, open: true }, true).geometry.walls;
    expect(blocked(opened)).toBe(false);
    expect(canSee(opened)).toBe(true);
    const window = update(change.geometry, setBarrierKind({ ...door!, locked: true, playerAccess: "operate" }, "window"), true).geometry.walls;
    expect(window[1]!.playerAccess).toBeUndefined();
    expect(window[1]!.locked).toBeUndefined();
    expect(blocked(window)).toBe(true);
    expect(canSee(window)).toBe(true);
    expect(problem(map, { walls: opened, lights: [] })).toBeUndefined();
  });

  it("fits portals near corners without tiny residuals or duplicate IDs", () => {
    for (const at of [start, end, { x: 150.1, y: 205 }]) {
      const { geometry } = fitPortal(map, barrier, at, "window", 100);
      expect(geometry.walls).toHaveLength(2);
      expect(new Set(geometry.walls.map((item) => item.id)).size).toBe(2);
      expect(problem(map, geometry)).toBeUndefined();
    }
    const changed = fitPortal(map, barrier, start, "window", 700);
    expect(changed.geometry.walls).toHaveLength(1);
    expect(changed.geometry.walls[0]).toMatchObject({ kind: "window", id: barrier.id, blocksVision: false });
  });
});

describe("scene edit review", () => {
  const torch = lamp(map, { x: 240, y: 100 }, "light");
  const scene = { ...map, lights: [torch] };
  const moved = { ...barrier, y1: 290 };
  const draft = update(scene, moved, true).geometry;

  it("only saves modified collections, including removal of the final feature", () => {
    expect(reviewGeometry(scene, scene, scene, []).patch).toBeUndefined();
    expect(reviewGeometry(scene, scene, draft, []).patch).toEqual({ expectedUpdatedAt: scene.updatedAt, walls: [moved] });
    const removed = remove(scene, torch).geometry;
    expect(reviewGeometry(scene, scene, removed, []).patch).toEqual({ expectedUpdatedAt: scene.updatedAt, lights: [] });
    expect(reviewGeometry(scene, scene, { walls: [{ ...barrier }], lights: [{ ...torch }] }, []).changed).toBe(false);
  });

  it("requires a fresh review after an independent edit and prevents overwriting concurrent work", () => {
    const sibling = { ...barrier, id: "sibling", y1: 540, y2: 540 };
    const current = { ...scene, updatedAt: later, walls: [sibling, barrier], lights: [{ ...torch, x: 10 }] };
    const review = reviewGeometry(scene, current, draft, []);
    expect(review.patch).toBeUndefined();
    expect(review.merged).toEqual({ walls: [sibling, moved], lights: current.lights });
    expect(reviewGeometry(current, current, review.merged!, []).patch).toEqual({ expectedUpdatedAt: later, walls: [sibling, moved] });
    for (const latest of [{ ...current, walls: [] }, { ...current, walls: [{ ...barrier, y2: 287 }] }, { ...current, gridSize: 44 }]) {
      expect(reviewGeometry(scene, latest, draft, []).merged).toBeUndefined();
      expect(reviewGeometry(scene, latest, draft, []).patch).toBeUndefined();
    }
  });

  it("rejects duplicates, missed snaps, invalid ranges and excess geometry", () => {
    const overlap = { ...barrier, id: "duplicate", x1: 185, x2: 612 };
    expect(reviewGeometry(map, map, { walls: [barrier, overlap], lights: [] }, []).message).toContain("overlap");
    expect(hasNewOverlap([], [barrier, { ...overlap, x1: 250, x2: 250, y1: 100, y2: 350 }])).toBe(false);
    expect(problem(map, { walls: [{ ...barrier, x2: barrier.x1 }], lights: [] })).toContain("too short");
    expect(problem(map, { walls: [], lights: [{ ...torch, dimRadius: 100, brightRadius: 150 }] })).toContain("Bright");
    expect(problem(map, { walls: [], lights: [{ ...torch, radius: NaN }] })).toContain("positive");
    expect(problem(map, { walls: [], lights: [{ ...torch, x: -1 }] })).toContain("inside");
    expect(problem(map, { walls: Array(513).fill(barrier), lights: [] })).toContain("512");
  });
});
