import { describe, expect, it } from "vitest";
import { analyzeMap, rasterSize } from "./analysis.js";
import { suggestedIntersections, traceFrame } from "./frame.js";
import { gridCalibrationResult } from "../grid-calibration.js";

const plan = [
  [42, 36, 470, 36], [42, 348, 470, 348], [42, 36, 42, 348], [470, 36, 470, 348],
  [42, 190, 230, 190], [278, 190, 470, 190], [170, 36, 170, 190],
] as const;

/** Reproducible ground truth. Six pixels of masonry either side of each
 * centre, one open passage, a T junction and a printed grid on its own origin. */
function floorPlan({ dark, printed, noise, lamps }: { dark: boolean; printed: boolean; noise: number; lamps: boolean }) {
  const width = 512, height = 384;
  const pixels = new Uint8ClampedArray(width * height * 4);
  let seed = 982;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    const grid = printed && ((x + 33) % 40 < 2 || (y + 27) % 40 < 2);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const material = (grid ? 166 : 218) + (seed / 2 ** 32 - 0.5) * 2 * noise;
    const value = dark ? 255 - material : material;
    pixels[i] = value;
    pixels[i + 1] = value;
    pixels[i + 2] = value;
    pixels[i + 3] = 255;
  }
  for (const [x1, y1, x2, y2] of plan) {
    for (let y = y1 - (x1 === x2 ? 0 : 6); y < y2 + (x1 === x2 ? 0 : 6); y++) {
      for (let x = x1 - (y1 === y2 ? 0 : 6); x < x2 + (y1 === y2 ? 0 : 6); x++) {
        const i = (y * width + x) * 4;
        const texture = (y * 7 + x) % 5 / 5 * noise;
        pixels.fill(dark ? 205 - texture : 46 + texture, i, i + 3);
      }
    }
  }
  if (lamps) for (const [cx, cy, r, g, b] of [[120, 94, 255, 150, 25], [358, 303, 23, 214, 255]] as const) {
    for (let y = cy - 35; y < cy + 35; y++) for (let x = cx - 35; x < cx + 35; x++) {
      const i = (y * width + x) * 4;
      const magnitude = Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 225);
      pixels[i] = pixels[i]! + magnitude * r;
      pixels[i + 1] = pixels[i + 1]! + magnitude * g;
      pixels[i + 2] = pixels[i + 2]! + magnitude * b;
    }
  }
  return { pixels, width, height, cellSize: 40 };
}

describe("local map tracing", () => {
  it.each([
    { dark: false, printed: false, noise: 0, lamps: false },
    { dark: true, printed: false, noise: 16, lamps: true },
    { dark: false, printed: true, noise: 18, lamps: false },
    { dark: true, printed: true, noise: 12, lamps: true },
  ])("recovers seven walls, a passage and any lights in %o", (input) => {
    const result = analyzeMap(floorPlan(input));
    const walls = result.segments.filter((line) => !line.gap && line.score >= 0.77);
    const gaps = result.segments.filter((line) => line.gap && line.score >= 0.77);
    const matches = plan.filter(([x1, y1, x2, y2]) => walls.some((wall) =>
      Math.max(Math.abs(wall.x1 - x1), Math.abs(wall.x2 - x2), Math.abs(wall.y1 - y1), Math.abs(wall.y2 - y2)) <= 4));
    expect(matches.length / plan.length, JSON.stringify(walls)).toBe(1);
    expect(matches.length / walls.length).toBe(1);
    expect(gaps).toHaveLength(1);
    expect(Math.abs(gaps[0]!.x1 - 230) + Math.abs(gaps[0]!.x2 - 278)).toBeLessThanOrEqual(6);
    expect(result.lights).toHaveLength(input.lamps ? 2 : 0);
    if (input.lamps) {
      for (const [x, y] of [[120, 94], [358, 303]] as const) {
        expect(result.lights.some((p) => Math.hypot(p.x - x, p.y - y) < 2 && p.score > 0.54)).toBe(true);
      }
    }
    if (input.printed) {
      expect(result.grid?.size).toBeCloseTo(40, 1);
      expect(result.grid?.firstX).toBeCloseTo(8, 0);
      expect(result.grid?.firstY).toBeCloseTo(14, 0);
    } else expect(result.grid).toBeUndefined();
  });

  it("fits a subpixel printed grid through missing lines, with no suggested walls or lamps", () => {
    const width = 1020, height = 760;
    const pixels = new Uint8ClampedArray(width * height * 4);
    const coverage = (offset: number) => {
      const index = Math.round(offset / 47.5);
      return index === 3 ? 0 : Math.max(0, 1 - Math.abs(offset - 47.5 * index));
    };
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const value = 217 - 125 * Math.max(coverage(x + 0.5 - 23), coverage(y + 0.5 - 17));
      const i = 4 * (y * width + x);
      pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
      pixels[i + 3] = 255;
    }
    const result = analyzeMap({ width, height, pixels });
    expect(result.grid).toEqual({ size: 47.5, firstX: 23, firstY: 17, steps: 20 });
    expect(result.segments).toEqual([]);
    expect(result.lights).toEqual([]);
    const frame = traceFrame({ width: 510, height: 900 }, { width, height }, { width, height });
    const { points, steps } = suggestedIntersections(frame, result.grid!);
    expect(gridCalibrationResult(points, steps)).toMatchObject({ gridSize: 23.75, gridOrigin: { x: 11.5, y: 8.5 } });
  });

  it("bounds the raster even on large maps and leaves blank maps empty", () => {
    const short = rasterSize(12_000, 9000);
    expect(short).toEqual({ width: 1600, height: 1200 });
    expect(rasterSize(99_999, 40).width).toBe(1800);
    expect(() => analyzeMap({ width: 4000, height: 3500, pixels: new Uint8ClampedArray() })).toThrow("limits");
    const blank = analyzeMap({ width: 144, height: 112, pixels: new Uint8ClampedArray(144 * 112 * 4) });
    expect(blank.grid).toBeUndefined();
    expect(blank.segments).toEqual([]);
    expect(blank.lights).toEqual([]);
  });
});
