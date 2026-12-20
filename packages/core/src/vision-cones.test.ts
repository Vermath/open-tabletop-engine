import { describe, expect, it } from "vitest";
import {
  computeTokenVisionPolygon, computeTokenVisionPolygons, isPointInsideVisionPolygon,
  isPointVisibleInSceneVision, isTokenVisionCone, type Token, type VisionPolygon, type Wall,
} from "./index.js";

const scene = { width: 800, height: 600, walls: [] as Wall[] };
const eye = {
  id: "sentinel", x: 375, y: 275, width: 50, height: 50,
  visionEnabled: true, visionRadius: 250, visionCone: { angle: 90, facing: 0 },
};
const sees = (polygons: VisionPolygon[], x: number, y: number) =>
  isPointVisibleInSceneVision({ x, y }, { visibilityMode: "dynamic", fogActive: true, polygons });

describe("directional sight", () => {
  it("keeps original full-circle geometry, constrains the cone and validates both angles", () => {
    const all = computeTokenVisionPolygon(scene, { ...eye, visionCone: undefined })!;
    const cone = computeTokenVisionPolygon(scene, eye)!;
    expect(computeTokenVisionPolygons(scene, eye)).toEqual([cone]);
    for (const target of [{ x: 400, y: 400 }, { x: 500, y: 300 }, { x: 300, y: 300 }]) {
      expect(isPointInsideVisionPolygon(target, all)).toBe(true);
      expect(isPointInsideVisionPolygon(target, cone)).toBe(false);
    }
    expect(isPointInsideVisionPolygon({ x: 400, y: 200 }, cone)).toBe(true);
    expect(isPointInsideVisionPolygon({ x: 400, y: 300 }, cone)).toBe(true);
    for (const patch of [{ angle: 14 }, { angle: 181 }, { angle: Infinity }, { facing: -1 }, { facing: 360 }, { facing: NaN }, { hide: true }]) {
      expect(isTokenVisionCone({ ...eye.visionCone, ...patch })).toBe(false);
    }
    for (const angle of [15, 90, 180]) expect(isTokenVisionCone({ angle, facing: 359.5 })).toBe(true);
  });

  it("wraps past north and rotates clockwise without changing the token or clipping nonvisual senses", () => {
    const visionCone = { angle: 30, facing: 358 };
    const senses: Token["senses"] = [{ type: "darkvision", range: 120 }, { type: "truesight", range: 120 },
      { type: "tremorsense", range: 120 }, { type: "blindsight", range: 120 }];
    const sight = computeTokenVisionPolygons(scene, { ...eye, visionCone, senses, brightVisionRadius: 40 });
    for (const polygon of sight) {
      expect(isPointInsideVisionPolygon({ x: 402, y: 270 }, polygon)).toBe(true);
      const omni = polygon.senseType === "blindsight" || polygon.senseType === "tremorsense";
      expect(isPointInsideVisionPolygon({ x: 400, y: 330 }, polygon)).toBe(omni);
    }
    const east = computeTokenVisionPolygons(scene, { ...eye, visionCone: { angle: 180, facing: 90 }, senses: senses.slice(0, 1) });
    expect(sees(east, 460, 265)).toBe(true);
    expect(sees(east, 460, 335)).toBe(true);
    expect(sees(east, 390, 300)).toBe(false);
    expect(eye.visionCone).toEqual({ angle: 90, facing: 0 });
  });

  it("clips only after the wall ray cast and respects light, darkness and hidden fog", () => {
    const actor = { ...eye, senses: [{ type: "darkvision" as const, range: 200 }] };
    const door: Wall = { id: "oak", kind: "door", x1: 390, y1: 250, x2: 410, y2: 250, blocksVision: true };
    const vision = (open: boolean) => computeTokenVisionPolygons({ ...scene, walls: [{ ...door, open }] }, actor);
    expect(sees(vision(false), 400, 190)).toBe(false);
    expect(sees(vision(false), 450, 190)).toBe(true);
    const lit = vision(true);
    expect(sees(lit, 400, 190)).toBe(true);
    expect(sees(lit, 400, 410)).toBe(false);
    const blocked = { ...lit[1]!, id: "blocked" };
    expect(sees([...lit, { ...blocked, source: "fog", mode: "hide" }], 400, 190)).toBe(false);
    expect(sees([...lit, { ...blocked, source: "light", lightingEffect: "darkness", magical: true }], 400, 190)).toBe(false);
    expect(computeTokenVisionPolygons(scene, { ...actor, visionEnabled: false })).toEqual([]);
  });
});
