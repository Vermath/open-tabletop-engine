import { describe, expect, it } from "vitest";
import { frameOnBoard } from "./board-framing.js";

const request = { key: "bridge", left: .4, top: 0, width: .4, height: 1 };

describe("map framing", () => {
  it("keeps a tall corridor legible on a phone and the whole board visible on a wide screen", () => {
    const phone = frameOnBoard(request, { width: 320, height: 240 }, { left: 7, top: 100, width: 340, height: 500 });
    expect(phone?.zoom).toBe(2);
    expect(phone?.anchor).toMatchObject({ clientX: 177, clientY: 350, v: .5 });
    expect(phone?.anchor.u).toBeCloseTo(.6);
    const desktop = frameOnBoard(request, { width: 800, height: 600 }, { left: 200, top: 100, width: 900, height: 620 });
    expect(desktop?.zoom).toBe(1);
  });

  it("ignores hidden viewports and malformed regions", () => {
    const fit = { width: 800, height: 600 };
    const view = { ...fit, left: 100, top: 50 };
    expect(frameOnBoard(request, fit, { ...view, height: 0 })).toBeUndefined();
    for (const change of [{ left: -1 }, { height: NaN }, { width: 1.1 }, { top: .8 }, { width: 0 }]) {
      expect(frameOnBoard({ ...request, ...change }, fit, view)).toBeUndefined();
    }
  });
});
