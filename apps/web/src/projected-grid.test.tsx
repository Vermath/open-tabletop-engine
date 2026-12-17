import { gridCellAt, gridCellCenter, gridMetrics, gridPathLength, type Scene, type SceneAnnotation } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { gridCalibrationResult } from "./grid-calibration.js";
import { ProjectedArea, ProjectedGridOverlay, templateSpan } from "./projected-grid.js";
import { annotationLabel, boardArrowDelta, snappedTokenCoordinates } from "./scene-canvas.js";
import { gridLabels, normalizeSceneGridType, SceneGridFields } from "./scene-grid-fields.js";

describe.each(["hex-pointy", "hex-flat", "isometric", "dimetric"] as const)("%s map tools", (gridType) => {
  const scene = { gridType, gridSize: 47.5, width: 800, height: 600, gridOrigin: { x: 3.75, y: -9.5 } } as Scene;
  const start = gridCellCenter(scene, { q: 6, r: 3 });
  const next = gridCellCenter(scene, { q: 6, r: 4 });

  it("calibrates a strip from center to center without drifting the phase", () => {
    const across = { x: start.x + scene.gridSize * 3, y: start.y };
    const down = { x: start.x, y: start.y + scene.gridSize * 3 };
    const vertical = gridType === "hex-flat";
    const result = gridCalibrationResult([start, vertical ? down : across], 3, gridType)!;
    expect(gridCalibrationResult([start, vertical ? across : down], 3, gridType)).toBeUndefined();
    expect(result.gridSize).toBe(scene.gridSize);
    const anchored = gridMetrics({ gridType, ...result }).center;
    expect(anchored.x).toBeCloseTo(start.x);
    expect(anchored.y).toBeCloseTo(start.y);
    expect(normalizeSceneGridType(gridType)).toBe(gridType);
    const fields = renderToStaticMarkup(<SceneGridFields mode="edit" gridSize={47.5} gridType={gridType} onGridTypeChange={() => {}} onGridSizeChange={() => {}} />);
    expect(fields).toContain(gridLabels[gridType]);
    expect(fields).toContain("grid-swatch");
    expect(fields).toContain("Edit scene grid size");
  });

  it("aligns pointer, keyboard, ruler and circular templates", () => {
    const token = { width: 31, height: 35 };
    const pos = snappedTokenCoordinates(scene, token, next.x - 16, next.y - 18);
    expect(pos.x + 15.5).toBeCloseTo(next.x);
    expect(pos.y + 17.5).toBeCloseTo(next.y);
    const keys = ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"];
    if (gridType.startsWith("hex")) keys.push("PageUp", "PageDown");
    const neighbors = keys.map((key) => {
      const delta = boardArrowDelta(key, scene, false)!;
      const target = { x: start.x + delta.x, y: start.y + delta.y };
      expect(gridPathLength(scene, start, target)).toBe(scene.gridSize);
      return JSON.stringify(gridCellAt(scene, target));
    });
    expect(new Set(neighbors).size).toBe(keys.length);
    expect(boardArrowDelta("ArrowDown", scene, true)).toEqual({ x: 0, y: 1 });
    expect(annotationLabel({ kind: "ruler", points: [start, next] } as SceneAnnotation, scene)).toBe("5 ft");
    expect(templateSpan(scene, "circle", start, next)).toBe(scene.gridSize);
    const markup = renderToStaticMarkup(<ProjectedArea scene={scene} start={start} radius={scene.gridSize} />);
    expect(markup.match(/Z/g)).toHaveLength(keys.length + 1);
  });

  it("keeps a fixed drawing budget on enormous maps", () => {
    const huge = { ...scene, width: 100_000, height: 100_000, gridSize: 1 };
    const markup = renderToStaticMarkup(<ProjectedGridOverlay scene={huge} />);
    expect(markup.match(/<pattern/g)).toHaveLength(1);
    expect(markup.length).toBeLessThan(1200);
    expect(renderToStaticMarkup(<ProjectedArea scene={huge} start={start} radius={100_000} />).length).toBeLessThan(800);
  });
});
