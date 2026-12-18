import { measureScenePath, seedState, type DifficultTerrainRegion, type Scene, type TerrainSurface } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BoardDifficultTerrainLayer } from "../board-layers.js";
import { sketchPath, type DrawingStyle } from "../sketch/stroke.js";
import { TerrainDraft, terrainCostLabel } from "./canvas.js";
import { surfaces, terrainAt, terrainOutline } from "./surface.js";

const points = [{ x: 100, y: 125 }, { x: 300, y: 125 }, { x: 300, y: 275 }, { x: 100, y: 275 }];
const region: DifficultTerrainRegion = {
  id: "area", label: "Pool", points, color: "#33baec", surface: "water", createdByUserId: "gm", sceneId: "scene", createdAt: "", updatedAt: "",
};
const scene: Scene = { ...seedState().scenes[0]!, gridSize: 50, gridType: "square", gridOrigin: { x: 11.25, y: -15.5 }, difficultTerrain: [region] };
const brush: DrawingStyle = { shape: "box", color: "#339dc1", surface: "water", snap: false, temporary: false, label: "" };
const a = { x: 0, y: 200 }, b = { x: 400, y: 200 };

describe("painting difficult ground", () => {
  it("avoids duplicate closure and rejects lines, backtracking or oversize polygons", () => {
    const raw = [points[0]!, points[0]!, ...points, points[0]!];
    expect(terrainOutline(raw)).toEqual(points);
    expect(terrainOutline([a, b])).toBeUndefined();
    expect(terrainOutline([a, b, a, points[0]!])).toBeUndefined();
    expect(terrainOutline(Array.from({ length: 70 }, (_, x) => ({ x, y: x % 8 })))).toBeUndefined();
    expect(terrainOutline(sketchPath(scene, [points[0]!, points[2]!], brush))).toHaveLength(4);
  });
  it("erases the topmost region under the cursor and ignores empty ground", () => {
    const upper = { ...region, id: "above", points: points.map(({ x, y }) => ({ x: x + 100, y })) };
    expect(terrainAt([region, upper], { x: 220, y: 180 })?.id).toBe("above");
    expect(terrainAt([region, upper], { x: 175, y: 130 })?.id).toBe("area");
    expect(terrainAt([region, upper], a)).toBeUndefined();
    expect(terrainAt(undefined, b)).toBeUndefined();
  });
  it("draws one world-anchored texture per material with a bounded number of elements", () => {
    const regions = Array.from({ length: 75 }, (_, i) => ({ ...region, id: String(i) }));
    const svg = renderToStaticMarkup(<BoardDifficultTerrainLayer regions={regions} width={800} height={600}
      cell={50} originX={11.25} originY={-15.5} />);
    expect(svg.match(/<pattern /g)).toHaveLength(1);
    expect(svg.match(/data-surface="water"/g)).toHaveLength(75);
    expect(svg).toContain('patternUnits="userSpaceOnUse" width="130" height="130" x="11.25" y="-15.5"');
    expect(svg).not.toMatch(/<image|<script|https?:/);
  });
  it.each(Object.keys(surfaces) as TerrainSurface[])("previews %s, retaining the same double movement in overlapping regions", (surface) => {
    const map = { ...scene, difficultTerrain: [region, { ...region, surface }] };
    const svg = renderToStaticMarkup(<svg><TerrainDraft scene={map} raw={[points[0]!, points[2]!]} brush={{ ...brush, surface }} pixel={1} /></svg>);
    expect(svg).toContain('data-surface="' + surface + '"');
    expect(svg).toContain('data-preview="add"');
    expect(terrainCostLabel(map, a, b)).toBe("40 ft · 60 ft cost");
    expect(terrainCostLabel(map, a, { x: 0, y: 350 })).toBeUndefined();
    expect(terrainCostLabel({ ...map, gridType: "gridless" }, a, b)).toBe("400 px · 600 px cost");
  });
  it.each(["isometric", "dimetric", "hex-flat", "hex-pointy"] as const)("matches the %s planner's calibrated route distances", (gridType) => {
    const projected = { ...scene, gridType };
    const measured = measureScenePath([a, b], [region], projected);
    expect(terrainCostLabel(projected, a, b)).toBe(measured.totalDistance + " ft · " + measured.movementCostDistance + " ft cost");
  });
});
