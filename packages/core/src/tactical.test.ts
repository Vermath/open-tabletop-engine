import { describe, expect, it } from "vitest";
import { gridCellCenter } from "./scene-grid.js";
import { measureScenePath, measureTokenRange, tokenElevation } from "./tactical.js";

describe("center-to-center range", () => {
  const low = { x: 50, y: 100, width: 50, height: 50, elevation: -5 };
  const high = { x: 175, y: 75, width: 100, height: 100, elevation: 15 };
  it("uses signed rise, different footprints and exact distance in either direction", () => {
    const grid = { gridSize: 50, gridType: "square" as const };
    expect(measureTokenRange(grid, low, high)).toEqual({ distance: 15, unit: "ft", rise: 20, direct: 25 });
    expect(measureTokenRange(grid, high, low)).toEqual({ distance: 15, unit: "ft", rise: -20, direct: 25 });
    expect(measureTokenRange(grid, low, { ...low, elevation: undefined })).toEqual({ distance: 0, unit: "ft", rise: 5, direct: 5 });
    expect(tokenElevation({ elevation: NaN })).toBe(0);
  });
  it("keeps pixel distance separate from elevation on an uncalibrated picture", () => {
    expect(measureTokenRange({ gridType: "gridless", gridSize: 50 }, low, high)).toEqual({
      distance: 150, unit: "px", rise: 20, direct: undefined,
    });
  });
  it.each(["hex-flat", "hex-pointy", "isometric", "dimetric"] as const)("continues the %s ruler vertically", (gridType) => {
    const grid = { gridType, gridSize: 39.5, gridOrigin: { x: -17.25, y: 18.4 } };
    const piece = (q: number, elevation: number) => {
      const center = gridCellCenter(grid, { q, r: 5 });
      return { ...low, x: center.x - 25, y: center.y - 25, elevation };
    };
    expect(measureTokenRange(grid, piece(2, 5), piece(5, 25))).toEqual({ distance: 15, unit: "ft", rise: 20, direct: 25 });
  });
});

describe("tactical path measurement", () => {
  it("splits a path into normal and difficult distance without double-counting overlaps", () => {
    const result = measureScenePath(
      [{ x: 0, y: 50 }, { x: 200, y: 50 }],
      [
        { points: [{ x: 50, y: 0 }, { x: 150, y: 0 }, { x: 150, y: 100 }, { x: 50, y: 100 }] },
        { points: [{ x: 100, y: 0 }, { x: 175, y: 0 }, { x: 175, y: 100 }, { x: 100, y: 100 }] }
      ],
      { sceneId: "scn_test", gridSize: 50, distancePerGrid: 5 }
    );

    expect(result).toMatchObject({
      sceneId: "scn_test",
      unit: "feet",
      normalDistance: 7.5,
      difficultTerrainDistance: 12.5,
      totalDistance: 20,
      movementCostDistance: 32.5
    });
  });

  it("sums waypoint segments and leaves input untouched", () => {
    const points = [{ x: 0, y: 0 }, { x: 30, y: 40 }, { x: 60, y: 40 }];
    const result = measureScenePath(points, []);
    expect(result).toMatchObject({ normalDistance: 80, difficultTerrainDistance: 0, totalDistance: 80, movementCostDistance: 80, unit: "scene" });
    expect(points).toEqual([{ x: 0, y: 0 }, { x: 30, y: 40 }, { x: 60, y: 40 }]);
  });
});
