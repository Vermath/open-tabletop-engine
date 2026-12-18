import { maxSketchPoints, parseTableSignal, seedState, type SceneAnnotation, type VisionPoint } from "@open-tabletop/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DrawingPalette } from "./palette.js";
import { DrawingEditor, drawingChanges, editableDrawing } from "./drawing-editor.js";
import { DrawingStroke } from "./marks.js";
import { appendInk, drawingUnderPoint, hasJoinedTip, labelPlacement, sketchPath, type DrawingStyle } from "./stroke.js";

const map = { ...seedState().scenes[0]!, width: 805, height: 603, gridType: "square" as const, gridSize: 50, gridOrigin: { x: 13.5, y: 6.25 } };
const brush: DrawingStyle = { shape: "ink", color: "#34d399", temporary: false, snap: false, label: "Cross here" };
const a = { x: 121.25, y: 41.5 }, b = { x: 198, y: 100 };
const mark: SceneAnnotation = {
  id: "line", sceneId: map.id, kind: "drawing", color: brush.color, points: [a, b], createdByUserId: "gm", createdAt: "", updatedAt: "",
};

describe("tactical drawing paths", () => {
  it("keeps the first point, sharp bends and destination on a long freehand drag", () => {
    let points: VisionPoint[] = [];
    for (let i = 0; i < 1024; i++) {
      points = appendInk(points, { x: 15 + i * .75, y: i === 100 ? 475 : 110 + 32 * Math.sin(i * .19) });
      expect(points.length).toBeLessThanOrEqual(256);
    }
    for (const shape of ["ink", "route"] as const) {
      const path = sketchPath(map, points, { ...brush, shape });
      expect(path.length).toBeLessThanOrEqual(maxSketchPoints);
      expect(path[0]).toEqual(points[0]);
      expect(path.at(-1)).toEqual(points.at(-1));
      expect(path).toContainEqual({ x: 90, y: 475 });
      expect(parseTableSignal({ kind: "sketch", sceneId: map.id, color: brush.color, points: path })).toBeDefined();
    }
  });

  it("preserves unrounded coordinates and snaps controls only on request", () => {
    expect(sketchPath(map, [a, b], brush)).toEqual([a, b]);
    expect(sketchPath(map, [a, b], { ...brush, snap: true, shape: "box" })).toEqual([
      { x: 113.5, y: 56.25 }, { x: 213.5, y: 56.25 }, { x: 213.5, y: 106.25 },
      { x: 113.5, y: 106.25 }, { x: 113.5, y: 56.25 },
    ]);
    const arrow = sketchPath(map, [a, b], { ...brush, shape: "arrow", snap: true });
    expect(arrow.at(-1)).toEqual({ x: 213.5, y: 106.25 });
    expect(arrow[2]!.x).not.toEqual(arrow[3]!.x);
    expect(sketchPath({ ...map, gridType: "gridless" }, [a, b], { ...brush, snap: true })).toEqual([a, b]);
  });

  it.each(["square", "hex-flat", "isometric", "dimetric", "hex-pointy", "gridless"] as const)("keeps %s generated vertices on the scene", (gridType) => {
    for (const shape of ["ring", "box", "arrow", "ink", "route"] as const) {
      const points = sketchPath({ ...map, gridType }, [a, { x: 1800, y: -50 }], { ...brush, shape, snap: true });
      for (const p of points) expect(p.x >= 0 && p.y >= 0 && p.x <= map.width && p.y <= map.height).toBe(true);
      if (shape === "ring" || shape === "box") expect(points[0]).toEqual(points.at(-1));
      expect(parseTableSignal({ kind: "sketch", sceneId: map.id, color: brush.color, points })).toBeDefined();
    }
  });

  it("picks the closest visible stroke and breaks ties in paint order, never touching templates", () => {
    const p = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const marks: SceneAnnotation[] = [mark, { ...mark, id: "last" }, { ...mark, id: "template", kind: "template" }];
    expect(drawingUnderPoint(map, marks, p, 1)?.id).toBe("last");
    expect(drawingUnderPoint(map, marks, { x: p.x + 12, y: p.y }, 1)?.id).toBe("last");
    expect(drawingUnderPoint(map, marks, { x: p.x + 12, y: p.y }, .25)).toBeUndefined();
    expect(drawingUnderPoint(map, marks.slice(2), p, 1)).toBeUndefined();
  });

  it("keeps labels near the edge tappable across zoom levels", () => {
    const anchor = { x: map.width - 1, y: 0 }, label = "Hold the ledge";
    const marks = [{ ...mark, label, points: [anchor, anchor] }];
    for (const pixel of [.5, 1, 3, 8]) {
      const box = labelPlacement(map, anchor, label, pixel);
      expect(box.x).toBeGreaterThan(0);
      expect(box.x + box.width).toBeLessThan(map.width);
      expect(drawingUnderPoint(map, marks, { x: box.x + 15 * pixel, y: box.y - 7 * pixel }, pixel)).toBe(marks[0]);
    }
  });

  it("avoids separating a shared endpoint or overlapping editing handles", () => {
    for (const shape of ["label", "ring", "box", "arrow", "route"] as const) {
      expect(hasJoinedTip(sketchPath(map, [a, b], { ...brush, shape }))).toBe(true);
    }
    expect(hasJoinedTip([a, b])).toBe(false);
  });

  it("uses a single anchor for labels, escapes text and suppresses the legacy generic label", () => {
    const points = sketchPath(map, [b], { ...brush, shape: "label" });
    expect(points).toEqual([b, b]);
    const svg = (label: string, path = points) => renderToStaticMarkup(createElement(DrawingStroke, { scene: map, pixel: 1, label, points: path, color: brush.color }));
    expect(svg("Drawing", [a, b])).not.toContain("<text");
    expect(svg("Drawing")).toContain(">Drawing</text>");
    expect(drawingUnderPoint(map, [{ ...mark, label: "Drawing", points }], { x: b.x + 45, y: b.y - 12 }, 1)).toBeDefined();
    expect(svg("<script>")).toContain("&lt;script&gt;");
  });

  it("offers temporary marks without character, text, eraser or persistent layer actions to players", () => {
    const panel = renderToStaticMarkup(createElement(DrawingPalette, {
      style: { ...brush, temporary: true }, canSave: false, grid: true, onChange: () => {},
    }));
    expect(panel).toContain("Route");
    expect(panel).not.toMatch(/Erase|Map label|Save to map|Cross here/);
  });

  it("changes only the reviewed text fields, keeps custom group IDs and allows ungrouping", () => {
    const named = { ...mark, label: "Hold", groupLabel: "Trail", groupId: "custom-4" };
    expect(drawingChanges(named, { label: "  Hold  ", groupLabel: "Trail " })).toEqual({});
    expect(drawingChanges(named, { label: "  Retreat  ", groupLabel: "Trail" })).toEqual({ patch: { label: "Retreat" } });
    expect(drawingChanges(named, { label: "Hold", groupLabel: "  Rear   guard" })).toEqual({ patch: { groupLabel: "Rear guard" } });
    expect(drawingChanges(named, { label: "", groupLabel: " " })).toEqual({ patch: { label: "", groupLabel: "" } });
    expect(drawingChanges({ ...named, groupLabel: undefined }, { label: "", groupLabel: "custom-4" })).toEqual({ patch: { label: "" } });
    expect(drawingChanges({ ...named, points: [a, a] }, { label: " ", groupLabel: "Trail" }).error).toContain("needs a label");
  });

  it("offers only visible durable drawings and keeps collapsed choices out of the document", () => {
    const props = { visible: { effects: true, drawings: true, measurement: true, notes: false }, sceneId: map.id, reveal: false };
    const privateMark: SceneAnnotation = { ...mark, visibility: "gm", label: "Secret" };
    const hidden: SceneAnnotation[] = [privateMark, { ...mark, sceneId: "elsewhere" }, { ...mark, kind: "template" },
      { ...mark, kind: "ping" }, { ...mark, expiresAt: "2027-01-01" }, { ...mark, layer: "notes" }, { ...mark, points: [] }];
    expect(hidden.some((item) => editableDrawing(item, props))).toBe(false);
    expect(editableDrawing(mark, props)).toBe(true);
    expect(editableDrawing(privateMark, { ...props, reveal: true })).toBe(true);
    const panel = (reveal: boolean) => renderToStaticMarkup(createElement(DrawingEditor, {
      ...props, reveal, annotations: hidden, save: async () => true,
    }));
    expect(panel(false)).toBe("");
    expect(panel(true)).toContain("Edit a drawing");
    expect(panel(true)).not.toContain("Secret");
  });
});
