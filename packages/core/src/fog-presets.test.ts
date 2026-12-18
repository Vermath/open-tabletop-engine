import { expect, it } from "vitest";
import type { FogPresetRegion } from "./types.js";
import { buildSmoothFogBrushPolygon, fogPresetFitsScene, MAX_SCENE_FOG_REGIONS } from "./vision.js";

const scene = { width: 800, height: 600 };
const circle: FogPresetRegion = { x: 800, y: 600, radius: 48, hidden: false };
const polygon: FogPresetRegion = { ...circle, x: 500, y: 230, shape: "polygon", mode: "hide", radius: 0,
  points: [{ x: 220, y: 190 }, { x: 750, y: 125 }, { x: 520, y: 375 }] };

it("preserves edge circles, hide polygons and brush strokes without silently clipping control points", () => {
  const stroke = buildSmoothFogBrushPolygon(scene, polygon.points!, { radius: 75 })!;
  const both = [circle, polygon, { ...polygon, ...stroke }];
  expect(fogPresetFitsScene(scene, both)).toBe(true);
  expect(fogPresetFitsScene({ width: 700, height: 600 }, [polygon])).toBe(false);
  expect(fogPresetFitsScene({ width: 799, height: 600 }, [circle])).toBe(false);
  expect(fogPresetFitsScene(scene, [...both].reverse())).toBe(true);
});

it("rejects empty, oversized and invalid saved regions without trusting stored shapes", () => {
  expect(fogPresetFitsScene(scene, [])).toBe(false);
  expect(fogPresetFitsScene(scene, Array.from({ length: MAX_SCENE_FOG_REGIONS + 1 }, () => circle))).toBe(false);
  for (const malformed of [
    null, { ...circle, hidden: "false" }, { ...circle, radius: 0 }, { ...circle, x: Infinity },
    { ...circle, y: -1 }, { ...circle, shape: "line" }, { ...circle, mode: "open" }, { ...circle, points: [] },
    { ...polygon, points: [] }, { ...polygon, points: [...polygon.points!, null] },
    { ...polygon, points: [...polygon.points!, { x: NaN, y: 0 }] }, { ...polygon, points: undefined },
    { ...polygon, points: Array.from({ length: 65 }, () => ({ x: 0, y: 0 })) }
  ]) expect(fogPresetFitsScene(scene, [circle, malformed as FogPresetRegion])).toBe(false);
});
