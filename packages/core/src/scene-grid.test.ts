import { describe, expect, it } from "vitest";
import { gridAreaLength, gridCellAt, gridCellCenter, gridCellDistance, gridMetrics, gridNeighbors, gridPathLength, gridTranslation, isHexGrid, clampScenePoint, sceneGridOrigin, sceneGridOverlayVisible, sceneGridSize, snapScenePointToGrid, snapTokenCenterToGrid } from "./scene-grid.js";
import { translatedAnnotationPoints } from "./annotation-geometry.js";
import { applyProposal, revertProposal } from "./proposals.js";
import { createTimestamped, makeArchive, normalizeEngineState, seedState } from "./state.js";
import type { Proposal, Scene } from "./types.js";

const scene = { width: 202.5, height: 164.75, gridType: "square" as const, gridSize: 37.5, gridOrigin: { x: 12.25, y: -8.5 } };

describe("scene grid coordinates", () => {
  it("resolves one grid setting for the interactive map and projections without exposing generation prompts", () => {
    const visible = (metadata: Scene["metadata"], gridType: Scene["gridType"] = "square") => sceneGridOverlayVisible({ gridType, metadata });
    expect(visible({})).toBe(true);
    expect(visible({ generatedBackgroundPrompt: "Paint the keep" })).toBe(false);
    expect(visible({ generatedBackgroundPrompt: "Gridless virtual tabletop background of a keep" })).toBe(true);
    expect(visible({ generatedBackgroundPrompt: "Paint the keep", gridOverlayVisible: true })).toBe(true);
    expect(visible({ gridOverlayVisible: false }, "hex-flat")).toBe(false);
    expect(visible({ gridOverlayVisible: true }, "gridless")).toBe(false);
  });

  it("preserves fractional cells and positive or negative grid origins", () => {
    expect(sceneGridSize(scene)).toBe(37.5);
    expect(snapScenePointToGrid(scene, { x: 51.75, y: 70 })).toEqual({ x: 49.75, y: 66.5 });
    expect(snapScenePointToGrid({ ...scene, gridOrigin: { x: -12.25, y: 8.5 } }, { x: 51.75, y: 70 })).toEqual({ x: 62.75, y: 83.5 });
    expect(sceneGridOrigin({})).toEqual({ x: 0, y: 0 });
    expect(snapScenePointToGrid({ ...scene, gridOrigin: undefined }, { x: 51.75, y: 70 })).toEqual({ x: 37.5, y: 75 });
  });

  it("defines half-cell ties toward the positive axis and clamps partial edge cells idempotently", () => {
    expect(snapScenePointToGrid(scene, { x: 31, y: 10.25 })).toEqual({ x: 49.75, y: 29 });
    const edge = snapScenePointToGrid(scene, { x: 999, y: -999 });
    expect(edge).toEqual({ x: 202.5, y: 0 });
    expect(snapScenePointToGrid(scene, edge)).toEqual(edge);
    expect(snapScenePointToGrid({ ...scene, gridOrigin: { x: -100000, y: 100000 } }, { x: 10, y: 10 })).toEqual({ x: 12.5, y: 25 });
  });

  it("keeps gridless points and free translations continuous", () => {
    const gridless = { ...scene, gridType: "gridless" as const };
    const point = { x: 37.625, y: 71.125 };
    expect(clampScenePoint(scene, point)).toEqual(point);
    expect(snapScenePointToGrid(gridless, point)).toEqual(point);
    expect(translatedAnnotationPoints(gridless, [point, { x: 50.625, y: 91.125 }], { x: 0.125, y: -0.25 }, true)).toEqual([{ x: 37.75, y: 70.875 }, { x: 50.75, y: 90.875 }]);
  });

  it("moves a whole annotation by fractional cells without deforming it at scene edges", () => {
    const points = [{ x: 49.75, y: 66.5 }, { x: 99.875, y: 104.125 }];
    expect(translatedAnnotationPoints(scene, points, { x: 40, y: 30 }, true)).toEqual([{ x: 87.25, y: 104 }, { x: 137.375, y: 141.625 }]);
    const bounded = translatedAnnotationPoints(scene, points, { x: 999, y: 999 }, true);
    expect(bounded).toEqual([{ x: 152.375, y: 127.125 }, { x: 202.5, y: 164.75 }]);
    expect(translatedAnnotationPoints(scene, points, { x: bounded[0]!.x - points[0]!.x, y: bounded[0]!.y - points[0]!.y }, true)).toEqual(bounded);
  });

  it("centers token footprints without integer rounding or crossing scene bounds", () => {
    expect(snapTokenCenterToGrid(scene, { x: 45, y: 70 }, { width: 37.5, height: 37.5 })).toEqual({ x: 31, y: 85.25 });
    expect(snapTokenCenterToGrid(scene, { x: -999, y: 999 }, { width: 75, height: 56.25 })).toEqual({ x: 37.5, y: 136.625 });
    expect(snapTokenCenterToGrid({ ...scene, gridType: "gridless" }, { x: 37.625, y: 71.125 }, { width: 37.5, height: 37.5 })).toEqual({ x: 37.625, y: 71.125 });
  });

  it("uses safe legacy fallbacks for invalid geometry without rounding valid values", () => {
    expect(sceneGridSize({ gridSize: Number.NaN })).toBe(1);
    expect(sceneGridSize({ gridSize: 0 })).toBe(1);
    expect(sceneGridOrigin({ gridOrigin: { x: Number.POSITIVE_INFINITY, y: -0.125 } })).toEqual({ x: 0, y: -0.125 });
  });
});

describe("saved grid calibration", () => {
  it("round-trips new and legacy scenes through detached archives and normalization", () => {
    const state = seedState();
    const base = state.scenes[0]!;
    state.scenes.push({ ...base, id: "scn_fractional", ...scene, active: false });
    const archive = JSON.parse(JSON.stringify(makeArchive(state, base.campaignId)));
    const restored = normalizeEngineState(archive.data);
    const legacy = restored.scenes.find((candidate) => candidate.id === base.id)!;
    const calibrated = restored.scenes.find((candidate) => candidate.id === "scn_fractional")!;
    expect(legacy.gridOrigin).toBeUndefined();
    expect(sceneGridOrigin(legacy)).toEqual({ x: 0, y: 0 });
    expect(calibrated).toMatchObject(scene);
    calibrated.gridOrigin!.x = 99;
    expect(state.scenes[1]!.gridOrigin!.x).toBe(12.25);
  });

  it("preserves calibration in generic scene proposal create/update and revert without changing proposal behavior", () => {
    const state = seedState();
    const original = state.scenes[0]!;
    const copy: Scene = { ...original, id: "scn_grid_proposal", ...scene, active: false };
    const proposal: Proposal = createTimestamped("prop", { campaignId: original.campaignId, createdByUserId: "usr_demo_gm", createdByType: "user" as const, title: "Grid calibration", summary: "Preserve scene geometry", status: "approved" as const, changesJson: [
      { entity: "scene" as const, action: "create" as const, data: copy as unknown as Record<string, unknown> },
      { entity: "scene" as const, action: "update" as const, id: original.id, data: { gridSize: 37.5, gridOrigin: { x: -12.25, y: 8.5 } } },
    ], diffJson: {}, approvalRequired: true, approvedByUserId: "usr_demo_gm" });
    state.proposals.push(proposal);
    const applied = applyProposal(state, proposal, "usr_demo_gm");
    expect(applied.scenes.find((candidate) => candidate.id === copy.id)).toMatchObject(scene);
    expect(applied.scenes.find((candidate) => candidate.id === original.id)).toMatchObject({ gridSize: 37.5, gridOrigin: { x: -12.25, y: 8.5 } });
    const reverted = revertProposal(applied, applied.proposals.find((candidate) => candidate.id === proposal.id)!, "usr_demo_gm");
    expect(reverted.scenes.find((candidate) => candidate.id === copy.id)).toBeUndefined();
    expect(reverted.scenes.find((candidate) => candidate.id === original.id)?.gridOrigin).toBeUndefined();
    expect(reverted.scenes.find((candidate) => candidate.id === original.id)?.gridSize).toBe(original.gridSize);
  });
});

describe.each(["hex-flat", "hex-pointy", "isometric", "dimetric"] as const)("%s lattice", (gridType) => {
  const grid = { ...scene, width: 900, height: 720, gridType };
  it("round trips positive and negative axial coordinates at fractional origins", () => {
    for (let q = -5; q <= 5; q++) {
      for (let r = -5; r <= 5; r++) {
        const point = gridCellCenter(grid, { q, r });
        expect(gridCellAt(grid, { x: point.x + 0.001, y: point.y - 0.001 })).toEqual({ q, r });
      }
    }
    const { width, height } = gridMetrics(grid);
    if (gridType === "dimetric") expect(width / height).toBe(2);
    if (gridType === "isometric") expect(width / height).toBeCloseTo(Math.sqrt(3));
  });

  it("counts every adjacent step once and keeps snapped moves aligned", () => {
    const start = gridCellAt(grid, { x: 200, y: 300 });
    const center = gridCellCenter(grid, start);
    const adjacent = gridNeighbors(grid, start);
    expect(adjacent).toHaveLength(isHexGrid(gridType) ? 6 : 4);
    for (const next of adjacent) {
      const end = gridCellCenter(grid, next);
      const approx = { x: end.x - 1, y: end.y + 1 };
      expect(gridPathLength(grid, center, approx)).toBe(grid.gridSize);
      expect(gridCellDistance(grid, start, next)).toBe(1);
      expect(snapScenePointToGrid(grid, approx)).toEqual(end);
      expect(snapTokenCenterToGrid(grid, approx, { width: 25, height: 25 })).toEqual(end);
      const offset = gridTranslation(grid, { x: approx.x - center.x, y: approx.y - center.y });
      expect(center.x + offset.x).toBeCloseTo(end.x);
      expect(center.y + offset.y).toBeCloseTo(end.y);
    }
    expect(gridCellDistance(grid, { q: 0, r: 0 }, { q: 3, r: -4 })).toBe(isHexGrid(gridType) ? 4 : 5);
  });

  it("uses stable edge positions and fits oversized pieces", () => {
    const token = { width: 36, height: 39 };
    for (const x of [-1, 50, 899, 910]) for (const y of [-1, 130, 715, 750]) {
      const point = snapTokenCenterToGrid(grid, { x, y }, token);
      expect(point.x).toBeGreaterThanOrEqual(18);
      expect(point.y).toBeGreaterThanOrEqual(19.5);
      expect(snapTokenCenterToGrid(grid, point, token)).toEqual(point);
    }
    expect(snapTokenCenterToGrid(grid, { x: 0, y: 0 }, { width: 1200, height: 740 })).toEqual({ x: 450, y: 360 });
  });

  it("counts a diagonal as one cell for movement, but keeps areas round", () => {
    const square = { gridType: "square" as const, gridSize: 50 };
    const from = { x: 25, y: 25 }, corner = { x: 75, y: 75 };
    expect(gridPathLength(square, from, corner)).toBe(50);
    expect(gridPathLength(square, from, { x: 175, y: 75 })).toBe(150);
    expect(gridAreaLength(square, from, corner)).toBeCloseTo(50 * Math.SQRT2);
    for (const gridType of ["isometric", "dimetric"] as const) {
      const grid = { gridType, gridSize: 50 };
      const a = gridCellCenter(grid, { q: 0, r: 0 }), b = gridCellCenter(grid, { q: 1, r: 1 });
      expect(gridPathLength(grid, a, b)).toBe(50);
      expect(gridAreaLength(grid, a, b)).toBeCloseTo(50 * Math.SQRT2);
    }
    // With no calibrated grid there are no squares to count.
    expect(gridPathLength({}, { x: 0, y: 0 }, { x: 30, y: 40 })).toBe(50);
    expect(gridPathLength({ gridType: "gridless" }, { x: 0, y: 0 }, { x: 30, y: 40 })).toBe(50);
  });
});
