import { measureTokenRange, type Scene, type Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import HeightRuler, { RangeReadout } from "./height.js";
import { nextPair, pickPair, rangePieces, selectPiece, startingPair } from "./range.js";
import { validRulerPreferences } from "./waypoints.js";

const scene = { id: "hall", width: 800, height: 600, gridType: "square", gridSize: 50 } as Scene;
const a = { id: "a", name: "Scout", x: 75, y: 75, width: 50, height: 50, elevation: -5, sceneId: scene.id } as Token;
const b = { ...a, id: "b", name: "Raven", x: 225, elevation: 15 };
const c = { ...a, id: "c", name: "Hawk", x: 375, elevation: 30 };
const pieces = [a, b, c];
const pair = { from: a.id, to: b.id };
const swapped = { from: b.id, to: a.id };

function read(source: Token, target: Token, map = scene) {
  return renderToStaticMarkup(<RangeReadout source={source} target={target} range={measureTokenRange(map, source, target)} />);
}

describe("private token-height ruler", () => {
  it("offers comparisons only for visible current-floor pieces with different heights", () => {
    const visible = rangePieces(scene.id, [a, { ...b, hidden: true }, { ...c, layer: "gm" },
      { ...c, layer: "map" }, { ...b, sceneId: "cellar" }]);
    expect(visible).toEqual([a]);
    expect(startingPair(visible)).toBeUndefined();
    expect(startingPair([a, { ...c, elevation: a.elevation }])).toBeUndefined();
    expect(startingPair(pieces, "b")).toEqual(swapped);
    expect(startingPair(pieces, "missing")).toEqual(pair);
  });

  it("chooses targets by tap, origins by Shift, and both ends by drag", () => {
    const p = { x: 100, y: 100 }, q = { x: 400, y: 100 };
    expect(pickPair(pieces, pair, [q], false, 1)).toEqual({ ...pair, to: "c" });
    expect(pickPair(pieces, pair, [q], true, 1)).toEqual({ ...pair, from: "c" });
    expect(pickPair(pieces, pair, [q, p], false, 1)).toEqual({ from: "c", to: "a" });
    expect(pickPair(pieces, pair, [{ x: 700, y: 50 }], false, 1)).toBeUndefined();
    expect(pickPair([a, { ...b, x: a.x }], pair, [p], false, 1)).toEqual(pair);
    expect(pickPair(pieces, pair, [], false, 1)).toBeUndefined();
  });

  it("cycles only distinct pieces, swaps selectors and recovers from a missing endpoint", () => {
    expect(nextPair(pieces, pair, false, 1)).toEqual({ ...pair, to: "c" });
    expect(nextPair(pieces, pair, true, -1)).toEqual({ ...pair, from: "c" });
    expect(nextPair([a, c], pair, false, 1)).toEqual({ ...pair, to: "c" });
    expect(nextPair([a], pair, false, 1)).toEqual(pair);
    expect(selectPiece(pair, true, b.id)).toEqual(swapped);
    expect(selectPiece(pair, false, a.id)).toEqual(swapped);
  });

  it("keeps the profile and spoken output consistent for both directions and stacked pieces", () => {
    expect(read(a, b)).toContain("Scout to Raven.");
    expect(read(a, b)).toContain("25 ft direct");
    expect(read(a, b)).toContain("15 ft across · 20 ft up");
    expect(read(b, a)).toContain("20 ft down");
    const stacked = read(a, { ...b, x: a.x });
    expect(stacked).toContain("20 ft direct");
    expect(stacked).toContain("height-profile");
    expect(stacked).not.toMatch(/Infinity|NaN/);
    expect(read(a, { ...b, x: a.x, elevation: a.elevation })).not.toMatch(/Infinity|NaN|height-profile/);
    expect(read(a, { ...b, elevation: a.elevation })).toContain("Same height");
  });

  it("shows gridless elevation and map pixels separately without claiming a combined distance", () => {
    const markup = read(a, b, { ...scene, gridType: "gridless" });
    expect(markup).toContain("20 ft up");
    expect(markup).toContain("150 px across");
    expect(markup).not.toMatch(/direct|height-profile/);
  });

  it("drops labels and geometry immediately when a token disappears", () => {
    const markup = renderToStaticMarkup(<HeightRuler ref={null} scene={scene} pieces={[b]}
      announce={() => {}} close={() => {}} start={pair} pixel={1} board={{} as HTMLElement} />);
    expect(markup).toContain("Choose two visible tokens");
    expect(markup).toContain("Raven · 15 ft");
    expect(markup).not.toMatch(/Scout|25 ft direct|height-measurement/);
  });

  it("keeps device settings limited to the two switches", () => {
    const settings = { compare: true, snap: false };
    expect(validRulerPreferences(settings)).toBe(true);
    for (const input of [null, "3d", [], {}, { ...settings, compare: "yes" }, { ...settings, ...pair }]) {
      expect(validRulerPreferences(input)).toBe(false);
    }
  });
});
