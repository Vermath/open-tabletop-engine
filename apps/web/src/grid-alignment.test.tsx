import { gridCellCenter, sceneGridTypes, type Scene } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  alignmentSource, changeMeasure, createGridAlignment, editCoordinate, gridCalibrationResult, gridRecommendation,
} from "./grid-alignment.js";
import { GridAlignmentSurface } from "./grid-alignment-surface.js";

const map = { id: "hall", width: 1200, height: 900, gridType: "square", gridSize: 40,
  gridOrigin: { x: 11, y: 6 }, metadata: {} } satisfies Pick<Scene, "id" | "width" | "height" | "gridType" | "gridSize" | "gridOrigin" | "metadata">;
const first = { x: 211.25, y: 125.75 };
const last = { x: 323.75, y: 238.25 };

describe("printed grid alignment", () => {
  it("fits the same fractional lattice from all four drag directions", () => {
    for (const x of [1, -1]) for (const y of [1, -1]) {
      const result = gridCalibrationResult([first, { x: first.x + x * 112.5, y: first.y + y * 112.5 }], 3, "square", true);
      expect(result).toEqual({ gridSize: 37.5, cellsBetween: 3, distance: 112.5, gridOrigin: { x: 23.75, y: 13.25 } });
    }
    expect(gridCalibrationResult([first, { x: 324.25, y: 237.75 }], 3, "square", true)?.gridSize).toBe(37.5);
  });

  it("rejects rectangles, unsupported lattices, invalid cell counts, sparse and nonfinite measurements", () => {
    expect(gridCalibrationResult([first, { x: 378, y: 238 }], 3, "square", true)).toBeUndefined();
    expect(gridCalibrationResult([first, last], 3, "hex-flat", true)).toBeUndefined();
    for (const steps of [-1, 0, 1.5, Number.NaN, 200]) {
      expect(gridCalibrationResult([first, last], steps, "square", true)).toBeUndefined();
    }
    expect(gridCalibrationResult(new Array(2), 3)).toBeUndefined();
    expect(gridCalibrationResult([first, { x: NaN, y: first.y }], 1)).toBeUndefined();
    expect(createGridAlignment({ ...map, gridType: "gridless" })).toBeUndefined();
  });

  it("lets the GM type the second coordinate first and clear a value without a broken preview", () => {
    const tool = createGridAlignment(map)!;
    tool.edit({ points: editCoordinate(tool.snapshot(), 1, "x", 122.5) });
    expect(tool.snapshot().points).toEqual([{ x: 0, y: 0 }, { x: 122.5, y: 0 }]);
    tool.edit({ points: editCoordinate(tool.snapshot(), 0, "x", NaN) });
    expect(gridRecommendation(tool.snapshot())).toBeUndefined();
    const markup = renderToStaticMarkup(<GridAlignmentSurface scene={map} alignment={tool} />);
    expect(markup).not.toMatch(/NaN|undefined|Infinity|grid-swatch/);
  });

  it("keeps a live drag local, returns to the last span on a pinch, ignores unrelated fingers and preserves subpixel motion", () => {
    const tool = createGridAlignment(map)!;
    const paint = vi.fn();
    const unsubscribe = tool.subscribe(paint);
    tool.edit(changeMeasure(map, tool.snapshot(), "block"));
    tool.start(7, first, 6);
    tool.move(8, last);
    expect(tool.snapshot().points).toEqual([]);
    tool.move(7, last);
    expect(gridRecommendation(tool.snapshot())?.gridSize).toBe(37.5);
    tool.end(7, last);
    const accepted = tool.snapshot();
    expect(accepted.points).toEqual([first, last]);
    tool.start(9, last, 3, 1);
    tool.move(9, { x: 500, y: 310 });
    expect(gridRecommendation(tool.snapshot())).toBeUndefined();
    tool.cancel(9);
    tool.end(9, last);
    expect(tool.snapshot()).toBe(accepted);
    expect(map.gridSize).toBe(40);
    expect(paint).toHaveBeenCalled();
    paint.mockClear();
    unsubscribe();
    tool.start(12, { x: 325, y: 240 }, 3, 1);
    tool.end(12, { x: 330, y: 245 });
    expect(tool.snapshot().points[1]).toEqual({ x: last.x + 5, y: last.y + 5 });
    expect(paint).not.toHaveBeenCalled();
  });

  it("treats minor motion as a tap and a cancelled tap as no measurement", () => {
    const tool = createGridAlignment(map)!;
    tool.start(1, first, 7);
    tool.cancel(1);
    tool.end(1, last);
    expect(tool.snapshot().points).toHaveLength(0);
    tool.start(2, first, 7);
    tool.end(2, { x: first.x + 2, y: first.y - 3 });
    expect(tool.snapshot().points).toEqual([first]);
    tool.place({ x: 361.25, y: first.y });
    tool.edit({ cells: "4" });
    expect(gridRecommendation(tool.snapshot())?.gridSize).toBe(37.5);
    tool.place(last);
    expect(tool.snapshot().points).toEqual([last]);
  });

  it("retains the chosen corner and cell size for refinement and rolls back on blur", () => {
    const tool = createGridAlignment(map)!;
    tool.edit(changeMeasure(map, tool.snapshot(), "block"));
    tool.place(first);
    tool.place(last);
    tool.edit(changeMeasure(map, tool.snapshot(), "size"));
    expect(tool.snapshot()).toMatchObject({ points: [first], size: "37.5" });
    tool.start(1, first, 4, 0);
    tool.move(1, last);
    tool.cancel();
    tool.end(1, last);
    expect(tool.snapshot().points).toEqual([first]);
    tool.edit(changeMeasure(map, tool.snapshot(), "line", "hex-flat"));
    tool.edit(changeMeasure(map, tool.snapshot(), "size"));
    expect(gridRecommendation(tool.snapshot())).toMatchObject({ gridSize: 37.5 });
    tool.edit({ points: [{ x: 100_001, y: -100_000 }] });
    expect(gridRecommendation(tool.snapshot())).toBeUndefined();
  });

  it.each(sceneGridTypes.filter((kind) => kind !== "gridless"))("previews %s from the exact persisted metrics and keeps comparison local", (gridType) => {
    const tool = createGridAlignment({ ...map, gridType })!;
    tool.edit(changeMeasure(map, tool.snapshot(), "size", gridType));
    const original = gridRecommendation(tool.snapshot())!;
    expect(original.gridOrigin.x).toBeCloseTo(map.gridOrigin.x, 8);
    expect(original.gridOrigin.y).toBeCloseTo(map.gridOrigin.y, 8);
    tool.edit({ size: "41.2", overlay: false });
    tool.place(first);
    const result = gridRecommendation(tool.snapshot())!;
    expect(result.gridSize).toBe(41.2);
    if (gridType !== "square") {
      const center = gridCellCenter({ ...result, gridType }, { q: 0, r: 0 });
      expect(center.x).toBeCloseTo(first.x);
      expect(center.y).toBeCloseTo(first.y);
    }
    const render = () => renderToStaticMarkup(<GridAlignmentSurface scene={map} alignment={tool} />);
    const markup = render();
    expect(markup).toContain(`data-grid="${gridType}"`);
    expect(markup).toContain(`patternTransform="translate(${result.gridOrigin.x} ${result.gridOrigin.y})"`);
    expect(markup.match(/<pattern /g)).toHaveLength(1);
    tool.edit({ preview: false });
    expect(render()).not.toContain("grid-swatch");
    expect(gridRecommendation(tool.snapshot())).toEqual(result);
  });

  it("retains work across unrelated updates and invalidates it when the actual map registration changes", () => {
    const original = alignmentSource(map);
    expect(alignmentSource({ ...map, metadata: { note: "New text" } })).toBe(original);
    for (const update of [{ id: "other" }, { backgroundAssetId: "new" }, { width: 1199 }, { height: 910 },
      { gridType: "hex-flat" as const }, { gridSize: 40.1 }, { gridOrigin: { x: 11, y: 5 } }, { metadata: { gridOverlayVisible: false } }]) {
      expect(alignmentSource({ ...map, ...update })).not.toBe(original);
    }
  });
});
