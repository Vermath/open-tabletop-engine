import { gridAreaLength, gridTranslation, isProjectedGrid, sceneGridSize } from "./scene-grid.js";
import type { Scene, SceneAnnotation, SceneAnnotationGroupRequest, SceneTemplateShape, Token, VisionPoint } from "./types.js";
import { distanceToSegment, tokenCenter } from "./vision.js";

/** A common delta identifies translation without confusing it with vertex edits. */
export function annotationTranslationDelta(original: readonly VisionPoint[], points: readonly VisionPoint[]): VisionPoint | undefined {
  if (original.length === 0 || original.length !== points.length) return undefined;
  const first = points[0];
  if (!first || !Number.isFinite(first.x) || !Number.isFinite(first.y)) return undefined;
  const delta = { x: first.x - original[0]!.x, y: first.y - original[0]!.y };
  return points.every((point, index) => point && Number.isFinite(point.x) && Number.isFinite(point.y)
    && Math.abs(point.x - original[index]!.x - delta.x) < 1e-9
    && Math.abs(point.y - original[index]!.y - delta.y) < 1e-9) ? delta : undefined;
}

/** Snap one translation, then cap it at the scene edge without deforming geometry. */
export function translatedAnnotationPoints(
  scene: Pick<Scene, "width" | "height"> & Partial<Pick<Scene, "gridSize" | "gridType">>,
  points: readonly VisionPoint[],
  delta: VisionPoint,
  snapToGrid = false
): VisionPoint[] {
  if (points.length === 0) return [];
  const step = snapToGrid && scene.gridType === "square" ? sceneGridSize(scene) : undefined;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const boundedDelta = (value: number, min: number, max: number) => {
    // An edge may lie between grid lines. Preserve an already capped delta so
    // submitting the canvas result to the API cannot snap it a second time.
    if (Math.abs(value - min) < 1e-9 || Math.abs(value - max) < 1e-9) return value;
    return Math.max(min, Math.min(max, step === undefined ? value : Math.round(value / step) * step));
  };
  if (snapToGrid && isProjectedGrid(scene.gridType)) {
    // A previously capped vector should remain fixed on a round trip.
    const capped = Math.abs(minX + delta.x) < 1e-9 || Math.abs(minY + delta.y) < 1e-9 ||
      Math.abs(scene.width - maxX - delta.x) < 1e-9 || Math.abs(scene.height - maxY - delta.y) < 1e-9;
    if (!capped) delta = gridTranslation(scene, delta);
  }
  const deltaX = boundedDelta(delta.x, -minX, scene.width - maxX);
  const deltaY = boundedDelta(delta.y, -minY, scene.height - maxY);
  return points.map((point) => ({ x: point.x + deltaX, y: point.y + deltaY }));
}

export interface AnnotationGroup {
  key: string;
  label?: string;
  private: boolean;
  marks: SceneAnnotation[];
}

/** A matching name does not join public and private annotations. Unnamed
 * marks also stay separate from an explicitly named "Ungrouped" group. */
export function annotationGroups(annotations: readonly SceneAnnotation[], reveal: boolean, now = Date.now()) {
  const groups = new Map<string, AnnotationGroup>();
  for (const mark of annotations) {
    if (mark.expiresAt && Date.parse(mark.expiresAt) <= now) continue;
    if (mark.visibility !== undefined && mark.visibility !== "public" && !(reveal && mark.visibility === "gm")) continue;
    const label = mark.groupLabel ?? mark.groupId;
    const hidden = mark.visibility === "gm";
    const key = JSON.stringify([label, hidden]);
    const group = groups.get(key);
    if (group) group.marks.push(mark);
    else groups.set(key, { key, label, private: hidden, marks: [mark] });
  }
  return [...groups.values()];
}

/** Plan a single revision without touching the scene. Match the exact set
 * of reviewed IDs. Missing, hidden and regrouped marks fail identically. */
export function planAnnotationGroupEdit(
  scene: Scene, command: SceneAnnotationGroupRequest, reveal: boolean, updatedAt: string, now = Date.now(),
) {
  const ids = new Set(command.annotationIds);
  if (command.expectedUpdatedAt !== scene.updatedAt || !ids.size || ids.size !== command.annotationIds.length) {
    return { error: "review" } as const;
  }
  const current = scene.annotations ?? [];
  const marks = annotationGroups(current, reveal, now).find((group) =>
    group.marks.length === ids.size && group.marks.every((mark) => mark.sceneId === scene.id && ids.has(mark.id)))?.marks;
  if (!marks || new Set(marks.map((mark) => mark.id)).size !== ids.size) return { error: "review" } as const;
  const selected = new Set(marks);
  if (command.action === "delete") {
    return { annotations: current.filter((mark) => !selected.has(mark)), edited: marks };
  }
  // Snap and bound the selection as one shape so no member can shear off
  // when another reaches the edge. Preserve the template's original radius.
  let moved: VisionPoint[] = [];
  if (command.action === "move") {
    const points = marks.flatMap((mark) => mark.points);
    moved = translatedAnnotationPoints(scene, points, command.delta, marks.some((mark) => mark.snapToGrid));
    if (!moved.length || !moved.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y)) ||
        points[0]!.x === moved[0]!.x && points[0]!.y === moved[0]!.y) return { error: "edge" } as const;
  }
  let offset = 0;
  const edited: SceneAnnotation[] = [];
  const annotations = current.map((mark) => {
    if (!selected.has(mark)) return mark;
    const next = command.action === "recolor"
      ? { ...mark, color: command.color, updatedAt }
      : { ...mark, points: moved.slice(offset, offset + mark.points.length), updatedAt };
    offset += mark.points.length;
    edited.push(next);
    return next;
  });
  return { annotations, edited };
}

type MapGrid = Pick<Scene, "gridType" | "gridSize" | "gridOrigin">;
type Template = Pick<SceneAnnotation, "points" | "templateShape" | "radius">;
type Footprint = Pick<Token, "sceneId" | "x" | "y" | "width" | "height">;

function projectedCircle(scene: MapGrid, shape?: SceneTemplateShape) {
  return isProjectedGrid(scene.gridType) && (shape ?? "circle") === "circle";
}

export function templateSpan(scene: MapGrid | undefined, shape: SceneTemplateShape | undefined, start: VisionPoint, end: VisionPoint): number {
  return scene && projectedCircle(scene, shape)
    ? gridAreaLength(scene, start, end)
    : Math.round(Math.hypot(end.x - start.x, end.y - start.y));
}

/** A projected path can exceed either screen dimension. Keep fractional
 * ranges so the destination cell stays inside its own template. */
export function normalizeAnnotationRadius(
  radius: unknown, scene: MapGrid & Pick<Scene, "width" | "height">, points: VisionPoint[], shape?: SceneTemplateShape,
): number | undefined {
  const [start, end] = points;
  const value = typeof radius === "number" && Number.isFinite(radius) && radius >= 0 ? radius
    : start && end ? templateSpan(scene, shape, start, end) : undefined;
  if (value === undefined) return;
  return projectedCircle(scene, shape) ? Math.min(4 * Math.max(scene.width, scene.height, scene.gridSize), value)
    : Math.min(Math.max(scene.width, scene.height), Math.round(value));
}

/** The endpoint lies at the centre of the far edge. The renderer and
 * targeting use the same two corners even for a separately supplied radius. */
export function templateConePointList(area: Pick<Template, "points" | "radius">): [VisionPoint, VisionPoint, VisionPoint] | undefined {
  const [origin, edge] = area.points;
  if (!origin || !edge) return;
  const dx = edge.x - origin.x, dy = edge.y - origin.y;
  const length = Math.hypot(dx, dy), half = area.radius ?? length;
  if (length <= 0 || half <= 0) return;
  const x = -dy / length * half, y = dx / length * half;
  return [origin, { x: edge.x + x, y: edge.y + y }, { x: edge.x - x, y: edge.y - y }];
}

function touchesCone(center: VisionPoint, radius: number, [a, b, c]: [VisionPoint, VisionPoint, VisionPoint]) {
  const side = (p: VisionPoint, q: VisionPoint) => (center.x - q.x) * (p.y - q.y) - (p.x - q.x) * (center.y - q.y);
  const d1 = side(a, b), d2 = side(b, c), d3 = side(c, a);
  return Math.min(d1, d2, d3) >= 0 || Math.max(d1, d2, d3) <= 0 ||
    distanceToSegment(center, a, b) <= radius || distanceToSegment(center, b, c) <= radius || distanceToSegment(center, c, a) <= radius;
}

/** This computes overlap only. A caller making a preview must pass only
 * tokens visible to that seat. Server placement uses all scene tokens. */
export function templateTargets<T extends Footprint>(scene: MapGrid & Pick<Scene, "id">, area: Template, tokens: readonly T[]): T[] {
  const [start, end] = area.points;
  const { templateShape: shape, radius } = area;
  if (!start || radius === undefined) return [];
  const cone = shape === "cone" && templateConePointList(area);
  const projected = projectedCircle(scene, shape);
  return tokens.filter((token) => {
    if (token.sceneId !== scene.id) return false;
    const center = tokenCenter(token);
    const reach = Math.max(token.width, token.height) / 2;
    if (shape === "line") return !!end && distanceToSegment(center, start, end) <= Math.max(scene.gridSize / 2, 1) + reach;
    if (shape === "cone") return !!cone && touchesCone(center, reach, cone);
    // Projected areas select centre cells plus a larger figure's overhang.
    if (projected) return gridAreaLength(scene, start, center) <= radius + Math.max(0, reach - scene.gridSize / 2) + 1e-7;
    return Math.hypot(center.x - start.x, center.y - start.y) <= radius + reach;
  });
}
