import { describe, expect, it } from "vitest";
import { castFitsScene, maxSketchPoints, parseTableSignal } from "./table-signals.js";
import { isPathVisibleInSceneVision } from "./movement-geometry.js";
import type { MapSketch } from "./table-signals.js";

const cast = { kind: "effect", effect: "fire", sceneId: "scene", from: { x: 0, y: 25 }, to: { x: 10, y: 50 } } as const;
const sketch: MapSketch = { kind: "sketch", sceneId: cast.sceneId, color: "#719abe", points: [cast.from, cast.to] };
describe("table signal vocabulary", () => {
  it("prompts a camera move using a point and zoom only", () => {
    const spot = { kind: "spotlight", sceneId: "scene", at: cast.to, zoom: 2 } as const;
    const scene = { id: "scene", width: 10, height: 50 };
    expect(parseTableSignal({ ...spot, name: "Secret", at: { ...spot.at, token: "hidden" } })).toEqual(spot);
    expect(castFitsScene(spot, scene)).toBe(true);
    expect(castFitsScene(spot, { ...scene, id: "other" })).toBe(false);
    expect(castFitsScene(spot, { ...scene, height: 49 })).toBe(false);
    for (const zoom of [.49, 6.01, Infinity, NaN, "1", null]) expect(parseTableSignal({ ...spot, zoom })).toBeUndefined();
    for (const at of [undefined, [], { x: 0, y: -1 }, { x: NaN, y: 1 }]) expect(parseTableSignal({ ...spot, at })).toBeUndefined();
  });

  it("copies only bounded sketch coordinates and six-digit colors", () => {
    const parsed = parseTableSignal({ ...sketch, displayName: "no", label: "no", points: [{ ...cast.from, tokenId: "no" }, cast.to] });
    expect(parsed).toEqual(sketch);
    for (const color of ["url(x)", "red", "#aaa", "#00112222", "x#112233", {}, 30, false, undefined]) {
      expect(parseTableSignal({ ...sketch, color })).toBeUndefined();
    }
    for (const points of [null, [], [cast.to], [cast.to, cast.to], [cast.from, { x: -1, y: 1 }], [cast.to, {}, cast.from],
      [cast.to, { x: NaN, y: 1 }], [cast.from, ...Array(maxSketchPoints).fill(cast.to)]]) {
      expect(parseTableSignal({ ...sketch, points })).toBeUndefined();
    }
    const scene = { id: "scene", width: 10, height: 50 };
    expect(castFitsScene(sketch, scene)).toBe(true);
    expect(castFitsScene({ ...sketch, points: [cast.from, { x: 11, y: 9 }, cast.to] }, scene)).toBe(false);
    expect(castFitsScene(sketch, { ...scene, id: "other" })).toBe(false);
  });

  it("requires full visibility from the first point through every crossing including narrow fog and covered roofs", () => {
    const path = [{ x: 0, y: 4 }, { x: 30, y: 4 }];
    const open = { fogActive: false, polygons: [] };
    const roof = { id: "roof", audience: "players", kind: "roof", label: "Test", shape: "ellipse", x: 2, y: 1, width: 1, height: 6 } as const;
    const fog = { id: "fog", source: "fog", sourceId: "fog", mode: "hide", points: [
      { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 6 }, { x: 2, y: 6 },
    ] } as const;
    const hidden = { fogActive: false, polygons: [{ ...fog, points: [...fog.points] }] };
    expect(isPathVisibleInSceneVision({}, path, open)).toBe(true);
    expect(isPathVisibleInSceneVision({ visibilityMode: "dynamic" }, path, open)).toBe(false);
    expect(isPathVisibleInSceneVision({}, path, { fogActive: true, polygons: [] })).toBe(false);
    expect(isPathVisibleInSceneVision({}, path, open, [roof])).toBe(false);
    expect(isPathVisibleInSceneVision({}, path, hidden)).toBe(false);
    expect(isPathVisibleInSceneVision({}, [{ x: 2, y: 1 }, path[1]!], hidden)).toBe(false);
    expect(isPathVisibleInSceneVision({}, [path[0]!, { x: 1, y: 9 }, { x: 5, y: 9 }, path[1]!], hidden, [roof])).toBe(true);
    expect(isPathVisibleInSceneVision({}, path, { fogActive: false, polygons: Array(10000).fill(hidden.polygons[0]) })).toBe(false);
  });

  it("copies only whitelisted values, including both ends of the cast", () => {
    const parsed = parseTableSignal({ ...cast, extra: 1, to: { ...cast.to, item: "no" } });
    expect(parsed).toEqual(cast);
    expect(parseTableSignal({ kind: "reaction", reaction: "love", sceneId: "x" })).toEqual({ kind: "reaction", reaction: "love" });
    expect(castFitsScene(cast, { id: "scene", width: 10, height: 50 })).toBe(true);
    expect(castFitsScene(cast, { id: "scene", width: 10, height: 49 })).toBe(false);
    expect(castFitsScene(cast, { id: "another", width: 10, height: 50 })).toBe(false);
  });
  it("rejects missing, non-finite and unrecognized fields", () => {
    for (const value of [undefined, null, [], {}, { kind: "reaction", reaction: "unknown" }, { ...cast, sceneId: "" },
      { ...cast, effect: "none" }, { ...cast, from: undefined }]) expect(parseTableSignal(value)).toBeUndefined();
    for (const x of [-1, 1 / 0, NaN, "1", true, undefined]) {
      expect(parseTableSignal({ ...cast, from: { x, y: 1 } })).toBeUndefined();
      expect(parseTableSignal({ ...cast, to: { x: 1, y: x } })).toBeUndefined();
    }
  });
});
