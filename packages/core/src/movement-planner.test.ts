import { describe, expect, it } from "vitest";
import {
  createTimestamped, gridCellAt, gridCellCenter, gridNeighbors, isHexGrid, measureScenePath, movementHitsWall, movementRange,
  firstReactionExit, movementOpponents, movementReactions, seedState, type Scene, type Token, type VisionPoint, type VisionPolygon, type Wall,
} from "./index.js";

const state = seedState();
const scene: Scene = { ...state.scenes[0]!, width: 500, height: 350, gridType: "square", gridSize: 50,
  walls: [], fog: [], lights: [], difficultTerrain: [], visibilityMode: "fog" };
const token: Token = { ...state.tokens[0]!, sceneId: scene.id, x: 50, y: 100, width: 50, height: 50, disposition: "friendly" };
const start = { x: 75, y: 125 };
const target = { x: 225, y: 125 };
const wall: Wall = { id: "wall", x1: 150, y1: 50, x2: 150, y2: 150, blocksVision: false };
const options = { budget: 30, dash: false, via: [] };
function rectangle(x: number, y: number, width: number, height: number): VisionPoint[] {
  return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
}
function terrain(points: VisionPoint[]) {
  return createTimestamped("mud", { sceneId: scene.id, createdByUserId: "gm", label: "Mud", points });
}

describe("movement cost and reach", () => {
  it("previews a deterministic least-cost detour around a blocking wall, including the full token footprint", () => {
    const map = { ...scene, walls: [wall] };
    const range = movementRange(map, token, options);
    const detour = { points: [start, { x: 125, y: 175 }, { x: 175, y: 175 }, target], distance: 15, difficultDistance: 0, cost: 15 };
    expect(range.routeTo(target)).toEqual(detour);
    expect(range.routeTo({ x: 249, y: 104 })).toEqual(detour);
    expect(range.reachable.find(({ center }) => center.x === target.x && center.y === target.y)?.cost).toBe(15);
    expect(range.routeTo(start)).toBeUndefined();
    expect(range.routeTo({ x: -10, y: 125 })).toBeUndefined();
    expect(movementRange(map, token, { ...options, budget: 14.99 }).routeTo(target)).toBeUndefined();
    expect(movementRange(map, token, { ...options, budget: 10, dash: true }).routeTo(target)).toEqual(detour);
  });

  it("charges 5 ft for each diagonal square and draws the shortest of the equal routes", () => {
    const range = movementRange(scene, token, options);
    expect(range.routeTo({ x: 125, y: 175 })).toMatchObject({ cost: 5 });
    expect(range.routeTo({ x: 225, y: 275 })).toEqual({
      points: [start, { x: 125, y: 175 }, { x: 175, y: 225 }, { x: 225, y: 275 }], cost: 15, distance: 15, difficultDistance: 0,
    });
    const long = range.routeTo({ x: 325, y: 175 })!;
    expect(long.cost).toBe(25);
    expect(long.points.slice(1).filter((point, i) => point.y !== long.points[i]!.y)).toHaveLength(1);
    const mud = { ...scene, difficultTerrain: [terrain(rectangle(0, 0, 500, 350))] };
    expect(movementRange(mud, token, options).routeTo({ x: 125, y: 175 })?.cost).toBe(10);
  });

  it("still plans a 180 ft allowance on an open map", () => {
    const open = { ...scene, width: 5_000, height: 5_000 };
    const field = movementRange(open, { ...token, x: 2_500, y: 2_500 }, { ...options, budget: 90, dash: true });
    expect(field.issue).toBeUndefined();
    expect(field.reachable).toHaveLength(73 * 73 - 1);
  });

  it("distinguishes touching a segment, cutting a corner, an exact doorway and a narrow one", () => {
    expect(movementHitsWall({ x: 125, y: 75 }, { x: 125, y: 175 }, token, wall)).toBe(false);
    expect(movementHitsWall({ x: 125, y: 175 }, { x: 175, y: 125 }, token, wall)).toBe(true);
    expect(movementHitsWall({ x: 125, y: 175 }, { x: 175, y: 175 }, token, wall)).toBe(false);
    expect(movementHitsWall({ x: 225, y: 25 }, { x: 75, y: 175 }, token, { ...wall, x1: 50, x2: 250 })).toBe(true);
    const gate = (gap: number) => [{ ...wall, y1: 0, y2: 100 }, { ...wall, y1: 100 + gap, y2: scene.height }];
    expect(movementRange({ ...scene, walls: gate(50) }, token, options).routeTo(target)?.cost).toBe(15);
    expect(movementRange({ ...scene, walls: gate(49.5) }, token, options).routeTo(target)).toBeUndefined();
    expect(movementRange({ ...scene, walls: gate(50) }, { ...token, height: 65 }, options).routeTo(target)).toBeUndefined();
  });

  it.each([
    ["door", false, false, undefined, false],
    ["door", true, false, true, true],
    ["door", true, true, undefined, false],
    ["window", true, false, true, true],
    ["window", false, false, true, false],
    ["terrain", false, false, undefined, true],
    ["terrain", false, false, true, false],
    ["wall", false, false, false, true],
  ] as const)("respects %s open=%s locked=%s blocks=%s", (kind, open, locked, blocksMovement, passable) => {
    const map = { ...scene, walls: [{ ...wall, kind, y1: 0, y2: scene.height, open, locked, blocksMovement }] };
    expect(Boolean(movementRange(map, token, options).routeTo(target))).toBe(passable);
  });

  it("detours around expensive ground, or charges only the covered fractions of a forced route", () => {
    const box = rectangle(100, 100, 100, 50);
    const map = { ...scene, difficultTerrain: [terrain(box), terrain([...box, box[0]!])] };
    const best = movementRange(map, token, options).routeTo(target)!;
    expect(best).toMatchObject({ cost: 15, difficultDistance: 0 });
    const via = [{ x: 125, y: 125 }, { x: 175, y: 125 }];
    const fixed = movementRange(map, token, { ...options, via });
    expect(fixed.prefix).toMatchObject({ cost: 17.5, difficultDistance: 7.5 });
    expect(fixed.routeTo(target)).toEqual({ points: [start, ...via, target], distance: 15, difficultDistance: 10, cost: 25 });
    expect(measureScenePath([start, target], map.difficultTerrain, scene).movementCostDistance).toBe(25);
    expect(movementRange(map, token, { ...options, via, budget: 15 }).issue).toMatch(/waypoint/);
  });

  it.each(["square", "hex-flat", "hex-pointy", "dimetric", "isometric"] as const)("follows the calibrated %s lattice", (gridType) => {
    const map = { ...scene, gridType, gridSize: 39.5, gridOrigin: { x: -17.75, y: 9.25 } };
    const cell = gridCellAt(map, target);
    const center = gridCellCenter(map, cell);
    const mover = { ...token, x: center.x - 25, y: center.y - 25 };
    const range = movementRange(map, mover, { ...options, budget: 5 });
    const diagonals = isHexGrid(gridType) ? [] : [-1, 1].flatMap((q) => [-1, 1].map((r) => ({ q: cell.q + q, r: cell.r + r })));
    const neighbors = [...gridNeighbors(map, cell), ...diagonals];
    expect(range.reachable).toHaveLength(neighbors.length);
    for (const step of neighbors) {
      const next = gridCellCenter(map, step);
      expect(range.routeTo(next)).toEqual({ points: [center, next], cost: 5, distance: 5, difficultDistance: 0 });
    }
  });

  it.each(["square", "hex-flat", "hex-pointy", "dimetric", "isometric", "gridless"] as const)(
    "only paints selectable %s destinations before, during and after a waypoint", (gridType) => {
      const map = { ...scene, gridType };
      const center = gridType === "gridless" ? target : gridCellCenter(map, gridCellAt(map, target));
      const mover = { ...token, x: center.x - 25, y: center.y - 25 };
      const budget = gridType === "gridless" ? 120 : 15;
      const range = (via: VisionPoint[]) => movementRange(map, mover, { ...options, budget, via });
      const initial = range([]);
      const stop = initial.reachable.find(step => step.center.x > center.x && step.cost <= budget / 2)!.center;
      const restored = range([]);
      for (const field of [initial, range([stop]), restored]) {
        expect(field.issue).toBeUndefined();
        expect(field.routeTo(center)).toBeUndefined();
        expect(field.reachable.length).toBeGreaterThan(0);
        for (const step of field.reachable) {
          const route = field.routeTo(step.center);
          expect(route?.points.at(-1)).toEqual(step.center);
          expect(route?.cost).toBe(step.cost);
        }
      }
      expect(restored.reachable).toEqual(initial.reachable);
    },
  );

  it.each([[2, 2], [2, 1], [3, 2]])("aligns the edges of %i × %i square-grid footprints through exact-width passages", (cols, rows) => {
    const origin = { x: -12.25, y: 9.5 };
    const size = 39.5;
    const mover = { ...token, x: origin.x + size, y: origin.y + size, width: cols * size, height: rows * size };
    const walls = [mover.y, mover.y + mover.height].map((y, i) => ({ ...wall, id: String(i), x1: 0, x2: 500, y1: y, y2: y }));
    const map = { ...scene, gridOrigin: origin, gridSize: size, walls };
    const range = movementRange(map, mover, { ...options, budget: 5 });
    const from = { x: mover.x + mover.width / 2, y: mover.y + mover.height / 2 };
    const next = { x: from.x + size, y: from.y };
    expect(range.routeTo({ x: next.x + 4, y: next.y - 5 })).toMatchObject({ points: [from, next], cost: 5 });
    expect(range.routeTo({ x: next.x, y: next.y + size })).toBeUndefined();
  });

  it("keeps exact off-grid starts and exact free-map stops, including direct lines and wall detours", () => {
    const off = movementRange(scene, { ...token, x: 52 }, options);
    expect(off.routeTo(start)).toMatchObject({ cost: 0.2, points: [{ x: 77, y: 125 }, start] });
    const free: Scene = { ...scene, gridType: "gridless" };
    const stop = { x: 110.5, y: 107.25 };
    const point = { x: 228.125, y: 119 };
    const settings = { budget: 200, dash: false, via: [stop] };
    const path = movementRange(free, token, settings).routeTo(point)!;
    expect(path.points).toEqual([start, stop, point]);
    expect(path.cost).toBe(measureScenePath(path.points, []).totalDistance);
    const field = movementRange({ ...free, walls: [wall] }, token, { ...settings, via: [] });
    const detour = field.routeTo(point)!;
    expect(detour.cost).toBeGreaterThan(155);
    expect(detour.points.at(-1)).toEqual(point);
    expect(field.routeTo({ x: 2, y: 75 })).toBeUndefined();
    expect(field.routeTo(point)).toEqual(detour);
  });

  it("bounds work and refuses invalid budgets, excessive stops and off-map tokens", () => {
    expect(movementRange(scene, token, { ...options, budget: Number.NaN }).issue).toBeTruthy();
    expect(movementRange(scene, token, { ...options, via: Array(7).fill(target) }).issue).toBeTruthy();
    expect(movementRange(scene, { ...token, y: -1 }, options).issue).toBeTruthy();
    const field = movementRange({ ...scene, width: 30_000, height: 30_000 }, { ...token, x: 8_000, y: 8_000 }, { ...options, budget: 300 });
    expect(field.issue).toMatch(/complex/);
    expect(field.reachable).toEqual([]);
  });
});

describe("seat-specific planning", () => {
  const map = { ...scene, visibilityMode: "dynamic" as const };
  const polygon: VisionPolygon = { id: "sight", source: "token", sourceId: token.id, points: rectangle(0, 0, 300, 350) };
  const light: VisionPolygon = { ...polygon, id: "light", source: "light", lightingEffect: "light" };
  it("requires token sight and light, with no fallback to explored terrain", () => {
    const range = (polygons: VisionPolygon[]) => movementRange(map, token, options, { fogActive: true, polygons });
    expect(range([light]).reachable).toHaveLength(0);
    expect(range([polygon]).reachable).toHaveLength(0);
    expect(range([light, polygon]).routeTo(target)?.cost).toBe(15);
    expect(range([light, polygon]).routeTo({ x: 325, y: 125 })).toBeUndefined();
    expect(range([{ ...polygon, senseType: "darkvision" }]).routeTo(target)?.cost).toBe(15);
  });

  it("cannot jump narrow fog or darkness between otherwise visible cells", () => {
    const points = rectangle(109, 0, 1, 350);
    const fog: VisionPolygon = { ...polygon, source: "fog", mode: "hide", points };
    const shadow: VisionPolygon = { ...light, lightingEffect: "darkness", points };
    for (const obstruction of [fog, shadow]) {
      const range = movementRange(scene, token, options, { fogActive: true, polygons: [polygon, obstruction] });
      expect(range.routeTo(target)).toBeUndefined();
      expect(range.reachable.every(({ center }) => center.x < 109)).toBe(true);
    }
  });

  it.each(["rectangle", "ellipse"] as const)("uses the current seat's raised %s roofs and ignores private triggers", (shape) => {
    const roof = { id: "tile", audience: "players" as const, kind: "roof" as const, label: "Inn", shape, x: 100, y: 60, width: 50, height: 130 };
    const sight = { fogActive: false, polygons: [] };
    const direct = { ...options, budget: 15 };
    const covered = { ...scene, foregroundTiles: [roof] };
    expect(movementRange(covered, token, direct, sight).routeTo(target)).toBeUndefined();
    expect(movementRange(covered, token, direct, { ...sight, foreground: { entries: [], raisedTileIds: [roof.id] } }).routeTo(target)?.cost).toBe(15);
    expect(movementRange({ ...scene, foregroundTiles: [{ ...roof, audience: "gm" }] }, token, direct, sight).routeTo(target)?.cost).toBe(15);
    expect(movementRange(covered, token, direct).routeTo(target)?.cost).toBe(15);
  });

  it("prompts once per visible opponent when leaving reach, including mid-route", () => {
    const foe = { ...token, disposition: "hostile" as const, id: "foe", x: 200, y: 50 };
    const points = [start, target, { x: 325, y: 125 }, target, start];
    expect(movementReactions(scene, token, [start, target], [foe])).toEqual([]);
    expect(movementReactions(scene, token, points, [foe, token, { ...foe, id: "map", layer: "map" }])).toEqual([foe]);
    expect(movementReactions(scene, token, points, [])).toEqual([]);
  });

  it("finds the cheapest unprovoking detour, still allows approaching a foe and checks every waypoint", () => {
    const foe = { ...token, disposition: "hostile" as const, id: "foe", x: 150, y: 50 };
    const visible = [foe, token, { ...foe, id: "prop", layer: "map" as const }, { ...foe, id: "other", sceneId: "other" }];
    expect(movementOpponents(scene, token, visible)).toEqual([foe]);
    const end = { x: 325, y: 125 };
    const direct = movementRange(scene, token, options).routeTo(end)!;
    expect(direct.cost).toBe(25);
    expect(firstReactionExit(scene, direct.points, foe)).toBe(4);
    const policy = { ...options, avoidReactions: true };
    const protectedRange = movementRange(scene, token, policy, undefined, visible);
    const detour = protectedRange.routeTo(end)!;
    // Swinging wide costs nothing extra when every diagonal is one square.
    expect(detour.cost).toBe(25);
    expect(detour.points).not.toEqual(direct.points);
    for (const sign of [-1, 1]) {
      const high = { ...token, elevation: 20 * sign };
      const near = { ...foe, elevation: 12.5 * sign };
      const far = { ...foe, elevation: 12.49 * sign };
      expect(movementReactions(scene, high, direct.points, [far])).toEqual([]);
      expect(movementReactions(scene, high, direct.points, [near])).toEqual([near]);
      expect(movementRange(scene, high, policy, undefined, [far]).routeTo(end)).toEqual(direct);
      expect(movementRange(scene, high, policy, undefined, [near]).routeTo(end)).toEqual(detour);
    }
    expect(movementReactions(scene, token, detour.points, visible)).toEqual([]);
    expect(protectedRange.routeTo(target)?.cost).toBe(15);
    expect(movementRange(scene, token, { ...policy, budget: 24.99 }, undefined, visible).routeTo(end)).toBeUndefined();
    expect(movementRange(scene, token, { ...policy, via: [target] }, undefined, visible).routeTo(end)).toBeUndefined();
    expect(movementRange(scene, token, policy, undefined, []).routeTo(end)).toEqual(direct);
    expect(movementRange(scene, token, policy).issue).toContain("combat grid");
    expect(movementRange({ ...scene, gridType: "gridless" }, token, policy, undefined, visible).issue).toContain("combat grid");
  });

  it.each(["hex-flat", "hex-pointy", "isometric", "dimetric"] as const)("routes around %s reach on its calibrated lattice", (gridType) => {
    const map = { ...scene, gridType, width: 1000, height: 900, gridSize: 40.5, gridOrigin: { x: .5, y: 2 } };
    const cell = gridCellAt(map, { x: 370, y: 400 });
    const point = (q: number) => gridCellCenter(map, { q: cell.q + q, r: cell.r });
    const spot = (q: number) => ({ x: point(q).x - 20, y: point(q).y - 20, width: 40, height: 40 });
    const mover = { ...token, ...spot(0) };
    const enemy = { ...token, ...spot(2), id: "enemy", disposition: "hostile" as const };
    const direct = movementRange(map, mover, options).routeTo(point(4))!;
    expect(movementReactions(map, mover, direct.points, [enemy])).toEqual([enemy]);
    expect(movementReactions(map, { ...mover, elevation: -10 }, direct.points, [enemy])).toEqual([]);
    const field = movementRange(map, mover, { ...options, budget: 60, avoidReactions: true }, undefined, [enemy]);
    const detour = field.routeTo(point(4))!;
    expect(detour.cost).toBeGreaterThan(direct.cost);
    expect(movementReactions(map, mover, detour.points, [enemy])).toEqual([]);
  });
});
