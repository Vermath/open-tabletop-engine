import { describe, expect, it } from "vitest";
import {
  computeLampPolygons, exceedsSceneVisionBudget, isPointInsideVisionPolygons, isTokenLamp,
  MAX_SCENE_LIGHTS, seedState, tokenCenter, type Token, type TokenLamp, type Wall,
} from "./index.js";

const lamp: TokenLamp = {
  lit: true, ownerControl: true, brightRadius: 60, dimRadius: 130,
  angle: 60, facing: 90, color: "#ffd889", animation: "flicker",
};
const hero: Token = { ...seedState().tokens[0]!, x: 175, y: 175, width: 50, height: 50, lamp };
const map = { width: 400, height: 400, walls: [] as Wall[] };
const door: Wall = { id: "door", kind: "door", x1: 235, y1: 0, x2: 235, y2: 400, blocksMovement: true, blocksVision: true };
const at = (degrees: number, distance: number) => ({
  x: 200 + Math.sin(degrees * Math.PI / 180) * distance,
  y: 200 - Math.cos(degrees * Math.PI / 180) * distance,
});

describe("carried light", () => {
  it("validates the complete lamp before it can emit or enter a scene archive", () => {
    expect(isTokenLamp(lamp)).toBe(true);
    for (const broken of [{ unknown: true }, { lit: "yes" }, { ownerControl: 1 }, { dimRadius: Infinity }, { dimRadius: 4097 },
      { dimRadius: 59 }, { facing: 360 }, { angle: 14 }, { angle: 220 }, { brightRadius: -1 }, { color: "url(#other)" }, { animation: "spin" }]) {
      expect(isTokenLamp({ ...lamp, ...broken })).toBe(false);
    }
    expect(isTokenLamp({ ...lamp, angle: 360, brightRadius: 0 })).toBe(true);
  });

  it("keeps all compass quadrants, sector edges and full circles aligned to the carrier", () => {
    for (const facing of [0, 20, 90, 157, 180, 270, 359.5]) {
      for (const angle of [15, 45, 90, 180, 360]) {
        const polygons = computeLampPolygons(map, { ...hero, lamp: { ...lamp, angle, facing } });
        expect(polygons.map((p) => p.lightLevel)).toEqual(["dim", "bright"]);
        for (const polygon of polygons) {
          expect(polygon.lamp).toEqual({ ...tokenCenter(hero), animation: "flicker" });
          expect(polygon.source).toBe("light");
          expect(polygon.sourceId).not.toContain(hero.id);
        }
        for (let offset = -180; offset <= 180; offset += 5) {
          expect(isPointInsideVisionPolygons(at(facing + offset, 90), polygons)).toBe(Math.abs(offset) <= angle / 2);
        }
        expect(isPointInsideVisionPolygons(tokenCenter(hero), polygons)).toBe(true);
        expect(isPointInsideVisionPolygons(at(facing, 50), [polygons[1]!])).toBe(true);
        expect(isPointInsideVisionPolygons(at(facing, 90), [polygons[1]!])).toBe(false);
        expect(isPointInsideVisionPolygons(at(facing, 140), polygons)).toBe(false);
      }
    }
  });

  it("keeps both zones behind a closed or locked door even with animation or a rotated beam", () => {
    for (const open of [true, false]) {
      for (const locked of [true, false]) {
        const polygons = computeLampPolygons({ ...map, walls: [{ ...door, open, locked }] }, hero);
        expect(isPointInsideVisionPolygons(at(90, 20), polygons)).toBe(true);
        expect(isPointInsideVisionPolygons(at(90, 110), polygons)).toBe(open && !locked);
        expect(isPointInsideVisionPolygons(at(90, 50), polygons)).toBe(open && !locked);
      }
    }
  });

  it("never renders a light for a hidden, private or unlit token", () => {
    for (const patch of [{ hidden: true }, { layer: "gm" as const }, { layer: "map" as const }, { lamp: { ...lamp, lit: false } }]) {
      expect(computeLampPolygons(map, { ...hero, ...patch })).toEqual([]);
    }
    expect(computeLampPolygons(map, { ...hero, visionEnabled: false })).toHaveLength(2);
  });

  it("charges carried lamps, even without vision, against light and ray limits on admission and movement", () => {
    const carrier = { ...hero, visionEnabled: false };
    const lights = Array.from({ length: MAX_SCENE_LIGHTS }, () => ({ x: 300, y: 300, radius: 30, color: "#abcdef" }));
    expect(exceedsSceneVisionBudget([], lights, [carrier])).toBe(true);
    expect(exceedsSceneVisionBudget([], lights.slice(1), [carrier])).toBe(false);
    expect(exceedsSceneVisionBudget([], lights, [carrier], carrier.sceneId, [{ ...carrier, lamp: { ...lamp, lit: false } }])).toBe(false);
    const dense = Array(430).fill(door);
    expect(exceedsSceneVisionBudget(dense, [], [carrier])).toBe(true);
    expect(exceedsSceneVisionBudget(dense, [], [carrier], carrier.sceneId, [{ ...carrier, x: 20 }])).toBe(false);
  });
});
