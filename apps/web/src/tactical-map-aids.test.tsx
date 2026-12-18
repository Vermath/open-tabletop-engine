import type { Scene, Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TacticalMapAids, coverLevelLabel, savedRulerReview, sceneCoverOverrideBetween, terrainRectanglePoints } from "./tactical-map-aids.js";

const timestamp = "2026-07-13T00:00:00.000Z";
const tokens = [
  { id: "tok_source", sceneId: "scn_test", name: "Archer" },
  { id: "tok_target", sceneId: "scn_test", name: "Guard" }
] as Token[];
const scene = {
  id: "scn_test",
  campaignId: "camp_test",
  name: "Test",
  width: 1000,
  height: 800,
  gridType: "square",
  gridSize: 50,
  active: true,
  sortOrder: 1,
  fog: [],
  walls: [],
  lights: [],
  annotations: [{ id: "ruler", sceneId: "scn_test", kind: "ruler", createdByUserId: "usr", color: "#fff", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], createdAt: timestamp, updatedAt: timestamp }],
  difficultTerrain: [{ id: "terrain", sceneId: "scn_test", label: "Rubble", color: "#d97706", points: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }], createdByUserId: "usr", createdAt: timestamp, updatedAt: timestamp }],
  coverOverrides: [{ id: "cover", sceneId: "scn_test", sourceTokenId: "tok_source", targetTokenId: "tok_target", level: "three_quarters", note: "Arrow slit", createdByUserId: "usr", createdAt: timestamp, updatedAt: timestamp }],
  metadata: {},
  createdAt: timestamp,
  updatedAt: timestamp
} as Scene;

describe("TacticalMapAids", () => {
  it("renders advisory measurement, authored terrain, and explicit cover controls", () => {
    const html = renderToStaticMarkup(<TacticalMapAids scene={scene} tokens={tokens} canManage={false} canMoveTokens={false} onSceneChange={vi.fn()} onTokenChange={vi.fn()} onStatus={vi.fn()} />);
    expect(html).toContain("Terrain &amp; cover");
    expect(html).toContain("commit the ruler endpoint as an explicit token move");
    expect(html).toContain("Walls and collisions remain board rulings");
    expect(html).toContain("Rubble");
    expect(html).toContain("Three-quarters cover");
    expect(html).toContain("no geometry is inferred");
    expect(html).not.toMatch(/Add rectangle|Paint terrain|Save ruling|Line of fire|>Delete</);
  });

  it("opens a local trace for the selected pair without replacing the GM's recorded decision", () => {
    const reviewer = { userId: "gm", sceneId: scene.id, map: undefined };
    const render = (local: boolean) => renderToStaticMarkup(<TacticalMapAids scene={scene} tokens={[tokens[1]!, tokens[0]!]}
      local={local} canManage canMoveTokens reviewer={reviewer} selected={tokens[0]!.id}
      onSceneChange={vi.fn()} onTokenChange={vi.fn()} onStatus={vi.fn()} />);
    const table = render(false);
    expect(table).toContain("Line of fire");
    expect(table).toContain("Saved rulings and notes are shared");
    expect(table).toContain('<option value="three_quarters" selected="">Three-quarters</option>');
    expect(table).toContain('value="Arrow slit"');
    expect(render(true)).toContain("Line of fire");
    expect(render(true)).not.toContain("Save ruling");
  });

  it("offers a direct brush to editors and keeps coordinate entry available on connected maps", () => {
    const render = (local: boolean) => renderToStaticMarkup(<TacticalMapAids scene={{ ...scene, annotations: [] }} tokens={tokens} canManage canMoveTokens
      local={local} onPaintTerrain={vi.fn()} onSceneChange={vi.fn()} onTokenChange={vi.fn()} onStatus={vi.fn()} />);
    const table = render(false);
    expect(table).toMatch(/Add rectangle<\/button>/);
    expect(table).toContain("Save ruling");
    expect(table).toContain("Paint terrain");
    expect(table).not.toContain("Measure saved ruler");
    const local = render(true);
    expect(local).toContain("Paint terrain");
    expect(local).not.toMatch(/Add rectangle|Save ruling|>Delete</);
  });

  it("distinguishes a saved line from the bounded movement of the selected piece", () => {
    const token = { ...tokens[0]!, x: 700, y: 170, width: 100, height: 100 };
    const points = [{ x: 930, y: 220 }, { x: 980, y: 220 }];
    expect(savedRulerReview(scene, points, token)).toMatchObject({
      measurement: { movementCostDistance: 5, unit: "feet" },
      move: { center: { x: 950, y: 220 }, position: { x: 900, y: 170 }, cost: 20 }
    });
    expect(savedRulerReview({ ...scene, gridType: "gridless" }, points, token)).toMatchObject({
      measurement: { movementCostDistance: 50, unit: "scene" },
      move: { cost: 200 }
    });
    expect(savedRulerReview(scene, points).move).toBeUndefined();
  });

  it("checks leaving reach on the actual ruler move, ignoring map props and opponents still in reach", () => {
    const source = { ...tokens[0]!, disposition: "friendly" as const, x: 100, y: 100, width: 50, height: 50 };
    const foe = { ...source, disposition: "hostile" as const, id: "red", x: 150 };
    const visible = [source, foe, { ...foe, id: "prop", layer: "map" as const }];
    const risk = (x: number) => savedRulerReview(scene, [{ x: 500, y: 100 }, { x, y: 125 }], source, visible).move?.reactions;
    expect(risk(225)).toEqual([]);
    expect(risk(25)).toEqual([foe]);
    expect(savedRulerReview(scene, [{ x: 25, y: 125 }], { ...source, elevation: 20 }, visible).move?.reactions).toEqual([]);
  });

  it("keeps rectangle math and source-target cover lookup pure", () => {
    expect(terrainRectanglePoints(10, 20, 30, 40)).toEqual([{ x: 10, y: 20 }, { x: 40, y: 20 }, { x: 40, y: 60 }, { x: 10, y: 60 }]);
    expect(terrainRectanglePoints(10, 20, 0, 40)).toBeUndefined();
    expect(sceneCoverOverrideBetween(scene, "tok_source", "tok_target")?.id).toBe("cover");
    expect(sceneCoverOverrideBetween(scene, "tok_target", "tok_source")).toBeUndefined();
    expect(coverLevelLabel("three_quarters")).toBe("Three-quarters cover");
  });
});
