import {
  computeFogRevealPolygon, computeLightVisionPolygons, computeTokenVisionPolygons, isPointVisibleInSceneVision,
  seedState, type Scene, type SceneMemoryMask, type VisionPolygon,
} from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { memoryRaster } from "./scene-memory-mask.js";

const board = { width: 128, height: 64, visibilityMode: "dynamic" as const };
function rect(source: VisionPolygon["source"], x: number, width: number, extra: Partial<VisionPolygon> = {}): VisionPolygon {
  return {
    source, sourceId: source, id: "shape",
    points: [{ x, y: 0 }, { x: x + width, y: 0 }, { x: x + width, y: 64 }, { x, y: 64 }],
    ...extra,
  };
}
function known(mask: SceneMemoryMask | undefined, x: number, y = 32) {
  if (!mask) return false;
  const index = Math.floor(x * mask.columns / board.width) + Math.floor(y * mask.rows / board.height) * mask.columns;
  return Boolean(Buffer.from(mask.cells, "base64")[index >> 3]! & 1 << (index & 7));
}

describe("conservative map memory", () => {
  it("unions prior discoveries and remembers only completely lit, seen cells", () => {
    const raster = memoryRaster(board);
    const normal = [rect("token", 8.2, 52), rect("light", 0, 30.4)];
    const first = raster.capture(normal, []);
    expect([7, 9, 11, 19, 29, 31, 33].map((x) => known(first, x))).toEqual([false, false, true, true, true, false, false]);
    const next = raster.capture([rect("token", 80, 14, { senseType: "darkvision" })], [], first);
    expect([11, 71, 87, 99].map((x) => known(next, x))).toEqual([true, false, true, false]);
    expect(known(first, 87)).toBe(false);
    expect(raster.capture([rect("fog", 0, 128), rect("light", 0, 128)], [])).toBeUndefined();
  });

  it("honors ordinary and magical darkness, a sliver of hide fog and a roof even inside truesight", () => {
    const raster = memoryRaster(board);
    const polygons = [
      rect("token", 0, 128), rect("light", 0, 128),
      rect("light", 0, 64, { lightingEffect: "darkness" }),
      rect("light", 64, 64, { lightingEffect: "darkness", magical: true }),
      rect("token", 24, 90, { senseType: "darkvision" }), rect("token", 88, 40, { senseType: "truesight" }),
      rect("fog", 92.1, .1, { mode: "hide" }),
    ];
    const mask = raster.capture(polygons, [{ x: 110, y: 16, width: 2, height: 16.2 }]);
    expect([10, 34, 72, 90, 93, 95, 111, 113].map((x) => known(mask, x))).toEqual([false, true, false, true, false, true, false, true]);
    expect(raster.recall(mask!, polygons, [])).toBeUndefined();
  });

  it("removes old detail under current darkness, hidden fog or covered roofs without mutating history", () => {
    const raster = memoryRaster(board);
    const mask = raster.capture([rect("token", 0, 128, { senseType: "darkvision" })], [])!;
    const current = raster.recall(mask, [rect("fog", 20, 10, { mode: "hide" }), rect("light", 60, 10, { lightingEffect: "darkness" })],
      [{ x: 40, y: 26, width: 10, height: 8 }]);
    expect([5, 25, 45, 65, 90].map((x) => known(current, x))).toEqual([true, false, false, false, true]);
    expect(raster.recall(mask, [], [])).toEqual(mask);
    expect(raster.recall({ ...mask, cells: "broken" }, [], [])).toBeUndefined();
    expect(raster.recall({ ...mask, columns: mask.columns + 1 }, [], [])).toBeUndefined();
  });

  it("matches live sight on wall-clipped geometry and a concave GM hide polygon", () => {
    const state = seedState();
    const scene: Scene = { ...state.scenes[0]!, ...board, walls: [
      { id: "gate", x1: 74, y1: 0, x2: 74, y2: 42, kind: "door", open: false, blocksVision: true },
    ] };
    const polygons = [
      ...computeTokenVisionPolygons(scene, { ...state.tokens[0]!, x: 22, y: 30, width: 4, height: 4, visionEnabled: true, visionRadius: 120 }),
      ...computeLightVisionPolygons(scene, { id: "lamp", x: 60, y: 12, radius: 100, color: "#ff9977" }),
      computeFogRevealPolygon(scene, { id: "secret", x: 40, y: 26, radius: 0, shape: "polygon", mode: "hide", hidden: false,
        points: [{ x: 43, y: 20 }, { x: 64, y: 10 }, { x: 53, y: 24 }, { x: 70, y: 42 }, { x: 40, y: 34 }] })!,
    ];
    const mask = memoryRaster(scene).capture(polygons, []);
    expect(known(mask, 40, 10)).toBe(true);
    expect(known(mask, 84, 20)).toBe(false);
    const unexpected = [];
    for (let x = 1; x < board.width; x += 2) for (let y = 1; y < board.height; y += 2) {
      if (known(mask, x, y) && !isPointVisibleInSceneVision({ x, y }, { ...board, polygons, fogActive: true })) unexpected.push({ x, y });
    }
    expect(unexpected).toEqual([]);
  });

  it("caps the stored bit set and stops work on overly complex boundaries", () => {
    const map = { width: 32768, height: 32768 };
    const whole = rect("token", 0, map.width);
    whole.points[2]!.y = whole.points[3]!.y = map.height;
    const raster = memoryRaster(map);
    const mask = raster.capture([whole], [])!;
    expect(mask).toMatchObject({ columns: 256, rows: 256 });
    expect(Buffer.from(mask.cells, "base64")).toHaveLength(8192);
    expect(raster.capture(Array(256).fill(whole), [])).toBeUndefined();
  });
});
