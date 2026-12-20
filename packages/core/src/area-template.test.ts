import { describe, expect, it } from "vitest";
import { normalizeAnnotationRadius, templateConePointList, templateSpan, templateTargets } from "./annotation-geometry.js";
import { gridCellCenter } from "./scene-grid.js";

const scene = { id: "quarry", width: 800, height: 600, gridType: "square" as const, gridSize: 50 };
const token = (x: number, y: number, radius = 10) => ({ x: x - radius, y: y - radius, width: radius * 2, height: radius * 2, sceneId: scene.id });
const start = { x: 120, y: 120 }, end = { x: 220, y: 120 };
const area = { points: [start, end], radius: 100 };

describe("area template footprints", () => {
  it("includes a figure touching the circle while respecting scene boundaries", () => {
    const edge = token(230, 120), large = token(261, 120, 42);
    const targets = [token(231, 120), edge, large, { ...edge, sceneId: "shrine" }];
    expect(templateTargets(scene, area, targets)).toEqual([edge, large]);
    expect(templateTargets(scene, { ...area, radius: undefined }, targets)).toEqual([]);
    expect(templateTargets(scene, { ...area, points: [] }, targets)).toEqual([]);
  });

  it("uses a grid-wide capsule, including rounded ends, for a line", () => {
    const along = token(190, 85), cap = token(255, 120);
    const targets = [token(185, 84.999), cap, token(255, 125), along];
    expect(templateTargets(scene, { ...area, templateShape: "line" }, targets)).toEqual([cap, along]);
  });

  it("matches the painted cone interior, both edges and the far side", () => {
    const a = token(145, 120), b = token(195, 40), c = token(195, 200), d = token(229, 120);
    const cone = { ...area, templateShape: "cone" as const };
    expect(templateConePointList(cone)).toEqual([start, { x: 220, y: 220 }, { x: 220, y: 20 }]);
    const targets = [a, token(108, 120), b, c, token(195, 220), d, token(231, 120)];
    expect(templateTargets(scene, cone, targets)).toEqual([a, b, c, d]);
    expect(templateTargets(scene, { ...cone, points: [start, start] }, targets)).toEqual([]);
    expect(templateTargets(scene, { ...cone, radius: 0 }, targets)).toEqual([]);
  });

  it.each(["hex-flat", "hex-pointy", "isometric", "dimetric"] as const)("retains fractional %s reach and includes only covered cells", (gridType) => {
    const grid = { ...scene, gridType, gridSize: 37.5, gridOrigin: { x: -13.4, y: 9.15 } };
    const cell = (q: number) => gridCellCenter(grid, { q, r: 5 });
    const points = [cell(6), cell(7)];
    const radius = normalizeAnnotationRadius(undefined, grid, points, "circle");
    expect(radius).toBe(grid.gridSize);
    expect(templateSpan(grid, "circle", cell(6), cell(7))).toBe(radius);
    const onEdge = token(cell(7).x, cell(7).y), outside = token(cell(8).x, cell(8).y);
    const large = token(cell(8).x, cell(8).y, grid.gridSize * 1.5);
    expect(templateTargets(grid, { points, radius }, [onEdge, outside, large])).toEqual([onEdge, large]);
  });

  it("limits off-board radius and preserves gridless map units", () => {
    expect(normalizeAnnotationRadius(1000, scene, area.points)).toBe(800);
    expect(normalizeAnnotationRadius(undefined, { ...scene, gridType: "gridless" }, area.points)).toBe(100);
    expect(normalizeAnnotationRadius(-1, scene, [])).toBeUndefined();
  });
});
