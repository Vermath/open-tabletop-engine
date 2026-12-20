import { describe, expect, it } from "vitest";
import { annotationGroups, planAnnotationGroupEdit } from "./annotation-geometry.js";
import { gridMetrics, sceneGridTypes } from "./scene-grid.js";
import { seedState } from "./state.js";
import type { Scene, SceneAnnotation } from "./types.js";

const base = seedState().scenes[0]!;
const expectedUpdatedAt = "2026-12-07T18:00:00.000Z";
const next = "2026-12-07T18:00:00.001Z";
const drawing: SceneAnnotation = {
  id: "path", sceneId: base.id, kind: "drawing", color: "#00b4c8", groupLabel: "Path",
  points: [{ x: 40.5, y: 22 }, { x: 50.25, y: 33 }], createdByUserId: "host", createdAt: expectedUpdatedAt,
  updatedAt: expectedUpdatedAt, snapToGrid: false,
};
const circle: SceneAnnotation = {
  ...drawing, id: "aura", kind: "template", radius: 67.5, snapToGrid: true,
  points: [{ x: 100, y: 80.5 }, { x: 167.5, y: 80.5 }],
};
const secret: SceneAnnotation = { ...drawing, id: "hidden", visibility: "gm" };
const other = { ...drawing, id: "lantern", groupLabel: "Lantern" };
const expired = { ...drawing, id: "expired", expiresAt: "2020-01-01T00:00:00.000Z" };
const scene: Scene = {
  ...base, width: 400, height: 300, gridType: "square", gridSize: 32.5, gridOrigin: { x: -5.5, y: 18 },
  annotations: [drawing, other, secret, expired, circle], updatedAt: expectedUpdatedAt,
};
const request = { annotationIds: [circle.id, drawing.id], expectedUpdatedAt };

describe("atomic annotation groups", () => {
  it("keeps audience, labels and ungrouped marks distinct without trusting arbitrary label keys", () => {
    const marks = [...scene.annotations, ...["__proto__", "constructor", undefined, "Ungrouped"].map((groupLabel) =>
      ({ ...drawing, id: groupLabel ?? "anonymous", groupLabel }))];
    expect(annotationGroups(marks, false).map((group) => group.marks.map((mark) => mark.id))).toEqual([
      ["path", "aura"], ["lantern"], ["__proto__"], ["constructor"], ["anonymous"], ["Ungrouped"],
    ]);
    const groups = annotationGroups(marks, true);
    expect(groups.filter((group) => group.label === "Path")).toHaveLength(2);
    expect(groups.find((group) => group.private)?.marks).toEqual([secret]);
  });

  it.each(sceneGridTypes)("translates snapped and free marks by one shared %s grid axis", (gridType) => {
    const map = { ...scene, gridType };
    const delta = gridType === "gridless" ? { x: 0.25, y: 0.125 } : gridMetrics(map).q;
    const result = planAnnotationGroupEdit(map, { ...request, action: "move", delta }, true, next);
    if ("error" in result) throw new Error(result.error);
    expect(result.edited).toHaveLength(2);
    for (const [i, mark] of [drawing, circle].entries()) {
      const moved = result.edited[i]!;
      expect(moved.radius).toBe(mark.radius);
      expect(moved.updatedAt).toBe(next);
      expect(mark.updatedAt).toBe(expectedUpdatedAt);
      for (const [j, point] of mark.points.entries()) {
        expect(moved.points[j]!.x).toBeCloseTo(point.x + delta.x);
        expect(moved.points[j]!.y).toBeCloseTo(point.y + delta.y);
      }
    }
    expect(result.annotations.slice(1, 4)).toEqual([other, secret, expired]);
  });

  it("caps every member at the same partial step and rejects a blocked nudge", () => {
    const map = { ...scene, width: 171 };
    const move = { ...request, action: "move" as const, delta: { x: 30, y: 0 } };
    const first = planAnnotationGroupEdit(map, move, false, next);
    if ("error" in first) throw new Error(first.error);
    expect(first.edited[0]!.points[0]!.x).toBe(44);
    expect(first.edited[1]!.points[1]!.x).toBe(171);
    expect(planAnnotationGroupEdit({ ...map, annotations: first.annotations }, move, false, next)).toEqual({ error: "edge" });
  });

  it("rejects missing, stale, extra, private, duplicate and mixed-audience selections uniformly", () => {
    for (const annotationIds of [[], ["path"], ["hidden"], ["aura", "aura"], ["path", "hidden"], ["path", "aura", "expired"], ["unknown"]]) {
      expect(planAnnotationGroupEdit(scene, { ...request, action: "delete", annotationIds }, false, next)).toEqual({ error: "review" });
    }
    expect(planAnnotationGroupEdit(scene, { ...request, action: "delete", expectedUpdatedAt: next }, true, next)).toEqual({ error: "review" });
    expect(planAnnotationGroupEdit(scene, { ...request, action: "delete" }, true, next)).toEqual({
      annotations: [other, secret, expired], edited: [drawing, circle],
    });
  });
});
