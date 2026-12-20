import { describe, expect, it } from "vitest";
import type { Wall } from "./index.js";
import { computeVisibilityPolygon, isPointInsideVisionPolygon } from "./vision.js";

function wall(id: string, x1: number, y1: number, x2: number, y2: number): Wall {
  return { id, x1, y1, x2, y2, blocksVision: true, blocksMovement: true, kind: "wall" } as Wall;
}

describe("vision wall culling", () => {
  const origin = { x: 1000, y: 1000 };
  const radius = 300;
  const nearWalls = [wall("near-a", 1100, 900, 1100, 1100), wall("crossing", 700, 1250, 1600, 1250)];
  const farWalls = Array.from({ length: 400 }, (_, index) => wall(`far-${index}`, 2000 + (index % 20) * 40, 2000 + Math.floor(index / 20) * 40, 2020 + (index % 20) * 40, 2030 + Math.floor(index / 20) * 40));

  it("gives the same visible area whether or not walls outside the radius are present", () => {
    const withoutFar = computeVisibilityPolygon({ width: 4000, height: 4000, walls: nearWalls }, origin, radius);
    const withFar = computeVisibilityPolygon({ width: 4000, height: 4000, walls: [...nearWalls, ...farWalls] }, origin, radius);
    for (let x = 680; x <= 1320; x += 16) {
      for (let y = 680; y <= 1320; y += 16) {
        const point = { x, y };
        expect(isPointInsideVisionPolygon(point, withFar), `${x},${y}`).toBe(isPointInsideVisionPolygon(point, withoutFar));
      }
    }
  });

  it("still blocks sight with walls that only cross the radius", () => {
    const polygon = computeVisibilityPolygon({ width: 4000, height: 4000, walls: nearWalls }, origin, radius);
    expect(isPointInsideVisionPolygon({ x: 1050, y: 1000 }, polygon)).toBe(true);
    expect(isPointInsideVisionPolygon({ x: 1200, y: 1000 }, polygon)).toBe(false);
    expect(isPointInsideVisionPolygon({ x: 1000, y: 1280 }, polygon)).toBe(false);
  });

  it("counts the last edge, shared vertices and the half-pixel boundary while sampling sight", () => {
    const polygon = [{ x: 5, y: 5 }, { x: 10, y: 5 }, { x: 10, y: 5 }, { x: 10, y: 10 }, { x: 5, y: 10 }];
    for (const ring of [polygon, polygon.slice().reverse()]) {
      const contains = (x: number, y: number) => isPointInsideVisionPolygon({ x, y }, ring);
      expect(contains(4.5, 6)).toBe(true);
      expect(contains(4.499, 6)).toBe(false);
      expect(contains(10.3, 4.7)).toBe(true);
      expect(contains(10.4, 4.6)).toBe(false);
      expect(contains(20, 5)).toBe(false);
      expect(contains(6, 6)).toBe(true);
    }
  });

  // Repeating segments leaves the exact sight geometry and candidate
  // directions unchanged. It switches a small direct cast to the dense
  // wall index without exposing a separate test mode in the public API.
  function compareCasts(walls: Wall[], at = origin, reach = radius) {
    const cast = (lines: Wall[]) => computeVisibilityPolygon({ width: 4000, height: 4000, walls: lines }, at, reach);
    expect(cast(Array.from({ length: 32 }, () => walls).flat())).toEqual(cast(walls));
  }

  it("gives identical dense and direct casts on either side of each angular boundary", () => {
    for (let i = 0; i < 64; i++) {
      const angle = i * Math.PI / 32;
      const x = origin.x + Math.cos(angle) * 180;
      const y = origin.y + Math.sin(angle) * 180;
      const dx = Math.sin(angle) * 9, dy = -Math.cos(angle) * 9;
      compareCasts([
        wall("cross", x - dx, y - dy, x + dx, y + dy),
        wall("tip", x, y, x - dx * 2, y - dy * 2),
        wall("back", 2000 - x, 2000 - y, 2000 - x - dx, 2000 - y - dy),
      ]);
    }
  });

  it("keeps endpoint and source tolerances, transparent doors and one-way walls in dense casts", () => {
    const gate: Wall = { ...wall("gate", 790, 850, 1290, 850), kind: "door" };
    const balcony: Wall = { ...wall("balcony", 980, 700, 980, 1400), blocksVisionFrom: "left" };
    const pillar = wall("pillar", 1000, 1000, 1215, 1113);
    const span = wall("crossing", 100, 1300.125, 2300, 900.25);
    for (const open of [true, false]) {
      for (const offset of [-1, -.0001, 0, .0001, 1]) {
        const walls = [pillar, span, balcony, { ...gate, open }];
        compareCasts(walls, { x: 1000 + offset, y: 1000 - offset });
        compareCasts(walls, { x: 980 + offset, y: 1050.25 }, 500);
        compareCasts(walls, { x: 790.001 + offset, y: 850.001 }, 2000);
      }
    }
  });
});
