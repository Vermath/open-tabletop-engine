import { clampScenePoint, maxSketchPoints, sceneGridSize, snapScenePointToGrid, type Scene, type SceneAnnotation, type TerrainSurface, type VisionPoint } from "@open-tabletop/core";

export type DrawingShape = "ink" | "arrow" | "route" | "ring" | "box" | "label" | "eraser";
export interface DrawingStyle {
  shape: DrawingShape;
  color: string;
  snap: boolean;
  label: string;
  temporary: boolean;
  surface?: TerrainSurface;
}

export type SketchBoard = Pick<Scene, "width" | "height" | "gridType" | "gridSize" | "gridOrigin">;
const distance = (a: VisionPoint, b: VisionPoint) => Math.hypot(b.x - a.x, b.y - a.y);

function segmentDistance(p: VisionPoint, a: VisionPoint, b: VisionPoint) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const fraction = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.min(1, Math.max(0, fraction));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Split at the largest remaining bend first. Unlike truncation, a capped
 * stroke always includes its destination and preserves the main turns. */
function simplify(points: VisionPoint[], tolerance: number, limit: number): VisionPoint[] {
  const kept = [0, points.length - 1];
  while (kept.length < limit) {
    let largest = tolerance, insert = 0, bend = 0;
    for (let k = 1; k < kept.length; k++) {
      const start = kept[k - 1]!, end = kept[k]!;
      for (let i = start + 1; i < end; i++) {
        const d = segmentDistance(points[i]!, points[start]!, points[end]!);
        if (d > largest) { largest = d; insert = k; bend = i; }
      }
    }
    if (!insert) break;
    kept.splice(insert, 0, bend);
  }
  return kept.map((index) => points[index]!);
}

export function appendInk(points: VisionPoint[], point: VisionPoint) {
  const last = points.at(-1);
  if (last && distance(last, point) < .25) return points;
  const sampled = points.length < 256 ? points : simplify(points, .5, maxSketchPoints);
  return [...sampled, point];
}

/** Materialize a line before saving or sending. Neither storage nor the
 * network needs drawing-specific commands, and the preview is exact. */
export function sketchPath(board: SketchBoard, raw: VisionPoint[], style: DrawingStyle): VisionPoint[] {
  if (!raw.length) return [];
  const snap = (point: VisionPoint) => style.snap ? snapScenePointToGrid(board, point) : clampScenePoint(board, point);
  const first = snap(raw[0]!);
  const last = snap(raw.at(-1)!);
  const size = sceneGridSize(board);
  if (style.shape === "eraser") return [];
  if (style.shape === "label") return [last, last];
  if (style.shape === "ink") return simplify(raw.map(snap), Math.min(1, size / 60), maxSketchPoints);
  if (style.shape === "box") return [first, { x: last.x, y: first.y }, last, { x: first.x, y: last.y }, first];
  if (style.shape === "ring") {
    const r = Math.min(distance(first, last), first.x, first.y, board.width - first.x, board.height - first.y);
    const points = Array.from({ length: 48 }, (_, i) => {
      const angle = i * Math.PI / 24;
      return { x: first.x + r * Math.cos(angle), y: first.y + r * Math.sin(angle) };
    });
    return [...points, points[0]!];
  }
  const line = style.shape === "route" ? simplify(raw.map(snap), Math.max(1, size * .16), maxSketchPoints - 4) : [first, last];
  // A short final wobble must not flip the arrowhead.
  let start = line.length - 2;
  while (start > 0 && distance(last, line[start]!) < size * .22) start--;
  const prev = line[start]!, length = distance(last, prev);
  if (!length) return line;
  const scale = Math.min(.42, Math.max(7, size * .35) / length);
  const dx = (last.x - prev.x) * scale, dy = (last.y - prev.y) * scale;
  const wing = (side: number) => clampScenePoint(board, { x: last.x - dx + side * dy, y: last.y - dy - side * dx });
  return [...line, wing(-.52), last, wing(.52), last];
}

export function textOnlyDrawing(points: readonly VisionPoint[]) {
  const first = points[0];
  return !!first && points.every((point) => point.x === first.x && point.y === first.y);
}

// Older strokes included the tool name by default. A standalone label is
// always deliberate, even when its entire text is the word "Drawing".
export function drawingLabel(text: string | undefined, points: VisionPoint[]) {
  return text && (text !== "Drawing" || textOnlyDrawing(points)) ? text : undefined;
}

/** Use the same placement for painting and hit testing near map edges. */
export function labelPlacement(scene: Pick<Scene, "width" | "height">, anchor: VisionPoint, text: string, pixel: number) {
  const estimated = Math.max(1, Array.from(text).length) * 8 * pixel;
  const width = Math.min(scene.width * .9, estimated);
  const x = Math.max(3 * pixel, Math.min(scene.width - width - 4 * pixel, anchor.x + 6 * pixel));
  const y = Math.min(scene.height - 4 * pixel, anchor.y < 27 * pixel ? anchor.y + 21 * pixel : anchor.y - 9 * pixel);
  return { x, y, width, textLength: estimated > width ? width : undefined };
}

/** A repeated endpoint closes a contour or traces an arrowhead. A single
 * move handle avoids overlapping controls that tear apart the shared tip. */
export function hasJoinedTip(points: VisionPoint[]) {
  const end = points.at(-1);
  return !!end && points.some((p, i) => i < points.length - 1 && p.x === end.x && p.y === end.y);
}

/** Erase one visible stroke, using a constant screen-space hit area at any
 * zoom. Templates and pings can never be erased by this brush. */
export function drawingUnderPoint(scene: Pick<Scene, "width" | "height">, annotations: SceneAnnotation[], target: VisionPoint, pixel: number) {
  let chosen: SceneAnnotation | undefined;
  let closest = pixel * 10;
  for (const mark of annotations) {
    if (mark.kind !== "drawing" || !mark.points[0]) continue;
    const label = drawingLabel(mark.label, mark.points);
    if (label) {
      const { x, y, width } = labelPlacement(scene, mark.points[0], label, pixel);
      if (target.x >= x && target.x <= x + width && target.y >= y - 14 * pixel && target.y <= y + 3 * pixel) {
        chosen = mark;
        closest = 0;
      }
    }
    for (let i = 0; i < mark.points.length; i++) {
      const point = mark.points[i]!;
      const d = segmentDistance(target, mark.points[i - 1] ?? point, point);
      if (d <= closest) { chosen = mark; closest = d; }
    }
  }
  return chosen;
}
