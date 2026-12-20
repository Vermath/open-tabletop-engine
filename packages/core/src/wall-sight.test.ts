import { describe, expect, it } from "vitest";
import {
  computeLampPolygons, computeLightVisionPolygons, computeTokenVisionPolygons, computeVisibilityPolygon,
  isPointInsideVisionPolygon, movementHitsWall, seedState, validWallSight, wallBlocksSightFrom, wallBlocksVision,
  wallSightDirection, type Token, type VisionPoint, type Wall,
} from "./index.js";

const wall: Wall = { id: "screen", kind: "wall", x1: 400, x2: 400, y1: 200, y2: 400,
  blocksVision: true, blocksVisionFrom: "left", blocksMovement: true };
const west = { x: 300, y: 300 }, east = { x: 500, y: 300 };
const north = { x: 400, y: 180 }, south = { x: 400, y: 420 };
const scene = (walls: Wall[]) => ({ width: 800, height: 600, walls });
const sees = (walls: Wall[], a: VisionPoint, b: VisionPoint) =>
  isPointInsideVisionPolygon(b, computeVisibilityPolygon(scene(walls), a, 450));

describe("one-way sight barriers", () => {
  it("defines the blocked side from start to end in map coordinates and reverses on flip or endpoint reversal", () => {
    expect(wallBlocksVision(wall)).toBe(true);
    expect(wallSightDirection(wall)?.x).toBe(1);
    expect(wallBlocksSightFrom(wall, east, west)).toBe(true);
    expect(wallBlocksSightFrom(wall, west, east)).toBe(false);
    expect(sees([wall], east, west)).toBe(false);
    expect(sees([wall], west, east)).toBe(true);
    for (const flipped of [{ ...wall, blocksVisionFrom: "right" as const }, { ...wall, y1: wall.y2, y2: wall.y1 }]) {
      expect(sees([flipped], east, west)).toBe(true);
      expect(sees([flipped], west, east)).toBe(false);
    }
    const horizontal = { ...wall, x1: 200, x2: 600, y1: 300, y2: 300 };
    expect(wallSightDirection(horizontal)?.y).toBe(-1);
    expect(sees([horizontal], north, south)).toBe(false);
    expect(sees([horizontal], south, north)).toBe(true);
    const diagonal = { ...wall, x1: 225, x2: 575, y1: 125, y2: 475 };
    expect(sees([diagonal], north, south)).toBe(false);
    expect(sees([diagonal], south, north)).toBe(true);
  });

  it("allows sight around each end, closes a split seam, and keeps a forward view directly on the line", () => {
    for (const y of [160, 440]) expect(sees([wall], { ...east, y }, { ...west, y })).toBe(true);
    const split = [{ ...wall, y2: 300 }, { ...wall, id: "tail", y1: 300 }];
    expect(sees(split, east, west)).toBe(false);
    expect(sees(split, west, east)).toBe(true);
    for (const y of [200, 250, 300, 400]) {
      const source = { x: 400, y };
      expect(sees(split, source, east)).toBe(true);
      expect(sees(split, source, west)).toBe(false);
      expect(wallBlocksSightFrom(wall, source, east)).toBe(false);
      expect(wallBlocksSightFrom(wall, source, west)).toBe(true);
    }
    expect(sees(split, north, west)).toBe(true);
    expect(sees(split, north, east)).toBe(true);
    const second = { ...wall, id: "curtain", x1: 450, x2: 450, blocksVisionFrom: "right" as const };
    expect(sees([wall, second], west, east)).toBe(false);
  });

  it("uses the source side for every sense, shadow-casting light, darkness and carried lamp", () => {
    const base = seedState().tokens[0]!;
    for (const [from, to, visible] of [[west, east, true], [east, west, false]] as const) {
      const map = scene([wall]);
      const eye: Token = { ...base, x: from.x - 25, y: from.y - 25, width: 50, height: 50, visionEnabled: true, visionRadius: 300,
        senses: [{ type: "darkvision", range: 300 }, { type: "blindsight", range: 300 }, { type: "tremorsense", range: 300 }, { type: "truesight", range: 300 }],
        lamp: { lit: true, ownerControl: true, angle: 360, facing: 0, brightRadius: 245, dimRadius: 300, animation: "none", color: "#ddaa66" } };
      const light = { id: "lamp", ...from, radius: 300, color: "#ddaa66" };
      const polygons = [...computeTokenVisionPolygons(map, eye), ...computeLampPolygons(map, eye), ...computeLightVisionPolygons(map, light),
        ...computeLightVisionPolygons(map, { ...light, kind: "darkness", magical: true })];
      expect(polygons).toHaveLength(9);
      for (const polygon of polygons) expect(isPointInsideVisionPolygon(to, polygon)).toBe(visible);
      expect(isPointInsideVisionPolygon(to, computeLightVisionPolygons(map, { ...light, shadows: false })[0]!)).toBe(true);
    }
  });

  it("keeps movement symmetric and makes open portals clear in both directions", () => {
    for (const blocksMovement of [true, false]) {
      const screen = { ...wall, blocksMovement };
      for (const [start, end] of [[west, east], [east, west]] as const) {
        expect(movementHitsWall(start, end, { width: 50, height: 50 }, screen)).toBe(blocksMovement);
        for (const kind of ["door", "window"] as const) {
          const portal = { ...screen, kind, open: true };
          expect(sees([portal], start, end)).toBe(true);
          expect(movementHitsWall(start, end, { width: 50, height: 50 }, portal)).toBe(false);
        }
      }
    }
    expect(sees([{ ...wall, kind: "door", open: true, locked: true }], east, west)).toBe(false);
  });

  it("keeps existing barriers and unknown directions opaque from both sides and validates authored geometry", () => {
    for (const side of [undefined, "both", "bad" as never] as const) {
      const existing = { ...wall, blocksVisionFrom: side };
      expect(sees([existing], east, west)).toBe(false);
      expect(sees([existing], west, east)).toBe(false);
    }
    expect(validWallSight(wall)).toBe(true);
    for (const invalid of [{ ...wall, blocksVision: false }, { ...wall, y2: 200.4 }, { ...wall, x1: Infinity },
      { ...wall, blocksVisionFrom: "top" as never }]) expect(validWallSight(invalid)).toBe(false);
  });
});
