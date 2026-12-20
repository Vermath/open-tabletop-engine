import {
  gridCellCenter, maxSketchPoints, measureScenePath, parseTableSignal,
  type DifficultTerrainRegion, type Scene, type VisionPoint,
} from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TerrainRuler } from "../terrain/canvas.js";
import { emptyRoute, keyRoute, measuredRoute, placedPoints, placeRoute, undoRoute, type Route } from "./route.js";

const a = { x: 100, y: 150 }, b = { x: 400, y: 150 }, c = { x: 400, y: 350 };
const scene = { id: "hall", width: 800, height: 600, gridType: "square", gridSize: 50 } as Scene;
const mud = { id: "mud", points: [{ x: 150, y: 100 }, { x: 350, y: 100 }, { x: 350, y: 200 }, { x: 150, y: 200 }] } as DifficultTerrainRegion;
const ground = { ...scene, difficultTerrain: [mud, { ...mud, id: "roots" }] };
const pin = (route: Route, point: VisionPoint) => placeRoute(route, [point], false, 1);

describe("ruler waypoints", () => {
  it("leaves ordinary pointer measurements temporary while Shift-drag locks a leg", () => {
    expect(placeRoute(emptyRoute, [a, b], false, 1)).toBe(emptyRoute);
    expect(measuredRoute(scene, emptyRoute)([a, b])).toEqual({ points: [a, b], label: "30 ft" });
    const locked = placeRoute(emptyRoute, [a, b], true, 1);
    expect(locked).toEqual(pin(pin(emptyRoute, a), b));
    expect(pin(locked, b)).toBe(locked);
    expect(pin(locked, c).pins).toEqual([a, b, c]);
    expect(undoRoute(locked).pins).toEqual([a]);
  });

  it("scales the tap tolerance with map zoom and never moves a previous waypoint", () => {
    const drift = { x: a.x + 9, y: a.y };
    expect(placeRoute(emptyRoute, [a, drift], false, 1)).toBe(emptyRoute);
    const locked = placeRoute(emptyRoute, [a, drift], false, 2);
    expect(locked.pins).toEqual([a]);
    expect(measuredRoute(scene, locked)([drift, b]).points).toEqual([a, b]);
    expect(placeRoute(locked, [drift, b], false, 2).pins).toEqual([a, b]);
    expect(locked.pins).toEqual([a]);
  });

  it("checks all terrain legs and overlapping regions only once, including on gridless maps", () => {
    const route = pin(pin(emptyRoute, a), b);
    const measure = measuredRoute(ground, route);
    expect(measure([b, c])).toEqual({ points: [a, b, c], label: "50 ft · 70 ft cost" });
    expect(measure([b, a]).label).toBe("60 ft · 100 ft cost");
    expect(measure().label).toBe("30 ft · 50 ft cost");
    expect(measuredRoute({ ...ground, gridType: "gridless" }, pin(route, c))().label).toBe("500 px · 700 px cost");
  });

  it("does not rescan fixed points for every frame, and rounds only the full path", () => {
    const pins = Array.from({ length: 54 }, (_, i) => ({ x: 110 + i * 6, y: 137 + i * 2 }));
    let reads = 0;
    const tracked = pins.map((point) => ({ get x() { reads += 1; return point.x; }, y: point.y }));
    const preview = measuredRoute(ground, { pins: tracked, snap: false });
    const initial = reads;
    for (let i = 0; i < 32; i++) {
      const end = { x: 590 + i, y: 413 };
      const expected = measureScenePath([...pins, end], ground.difficultTerrain, ground);
      expect(preview([end]).label).toBe(expected.totalDistance + " ft · " + expected.movementCostDistance + " ft cost");
    }
    expect(initial).toBeGreaterThan(0);
    expect(reads).toBe(initial);
  });

  it("keeps original coordinates when neighboring taps snap to the same calibrated intersection", () => {
    const grid = { ...scene, gridSize: 47.5, gridOrigin: { x: 23.5, y: 17 } };
    const pins = [{ x: 117, y: 160 }, { x: 120, y: 165 }, { x: 210, y: 158 }];
    const snapped = { pins, snap: true };
    expect(placedPoints(grid, snapped)).toEqual([{ x: 118.5, y: 159.5 }, { x: 213.5, y: 159.5 }]);
    expect(placedPoints(grid, { ...snapped, snap: false })).toEqual(pins);
    expect(measuredRoute(grid, snapped)().label).toBe("10 ft");
  });

  it.each(["hex-flat", "hex-pointy", "isometric", "dimetric"] as const)("measures the chosen %s turns, not a direct endpoint", (gridType) => {
    const map = { ...scene, gridType, gridSize: 47.5, gridOrigin: { x: 23.5, y: 17 } };
    const centers = [4, 7, 5].map((q) => gridCellCenter(map, { q, r: 3 }));
    const route = { pins: centers.map(({ x, y }) => ({ x: x + 1, y: y + 1 })), snap: true };
    const result = measuredRoute(map, route)();
    expect(result.label).toBe("25 ft");
    expect(result.points).toEqual(centers);
  });

  it("allows keyboard aiming, waypoints, editing, finish and restart from the same position", () => {
    const key = (route: Route, delta?: VisionPoint, shift = false) => keyRoute(scene, route, a, delta, shift);
    const step = { x: 50, y: 0 }, down = { x: 0, y: 50 };
    const ready = key(emptyRoute, step);
    expect(ready.pins).toHaveLength(0);
    const first = key(ready);
    const turn = key(key(first, step), undefined, true);
    expect(turn.pins).toEqual([{ x: 150, y: 150 }, { x: 200, y: 150 }]);
    expect(undoRoute(turn).pins).toEqual(first.pins);
    const aimed = key(turn, down);
    expect(aimed.pins).toBe(turn.pins);
    expect(measuredRoute(scene, aimed)().label).toBe("10 ft");
    const done = key(aimed);
    expect(done.complete).toBe(true);
    expect(done.pins).toHaveLength(3);
    expect(key(done).pins).toEqual([{ x: 200, y: 200 }]);
  });

  it("keeps a full route eligible for a bounded sketch and excludes unpinned cursor positions", () => {
    let route = emptyRoute;
    for (let i = 0; i < maxSketchPoints; i++) route = pin(route, { x: 50 + i * 5, y: 150 });
    expect(pin(route, c)).toBe(route);
    expect(measuredRoute(scene, route)([c]).points).toHaveLength(maxSketchPoints);
    const share = placedPoints(scene, { ...undoRoute(route), cursor: c });
    expect(share).not.toContainEqual(c);
    expect(parseTableSignal({ kind: "sketch", sceneId: scene.id, color: "#38bdf8", points: share })).toMatchObject({ points: share });
  });

  it("draws one clip per ruler, a marker at each turn and a single total", () => {
    const svg = renderToStaticMarkup(<svg><TerrainRuler scene={ground} points={[a, b, c]} pixel={1} label="50 ft · 70 ft cost" /></svg>);
    expect(svg.match(/<clipPath /g)).toHaveLength(1);
    expect(svg.match(/clip-path=/g)).toHaveLength(2);
    expect(svg.match(/<circle /g)).toHaveLength(3);
    expect(svg.match(/<text /g)).toHaveLength(1);
    expect(svg).toContain("50 ft · 70 ft cost");
  });
});
