import { describe, expect, it } from "vitest";
import { castFitsScene, parseTableSignal } from "./table-signals.js";

const cast = { kind: "effect", effect: "fire", sceneId: "scene", from: { x: 0, y: 25 }, to: { x: 10, y: 50 } } as const;
describe("table signal vocabulary", () => {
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
