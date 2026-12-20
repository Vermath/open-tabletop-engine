import {
  clampScenePoint, gridPathLength, snapScenePointToGrid, translatedAnnotationPoints,
  type FogMode, type Scene, type SceneAnnotation, type SceneAnnotationKind, type SceneAnnotationLayer,
  type SceneTemplateShape, type Token, type VisionPoint,
} from "@open-tabletop/core";
import { useSyncExternalStore } from "react";
import type { createPointerFrame } from "./board-pointer-frame.js";
import { templateSpan } from "./projected-grid.js";
import { titleCaseLabel } from "./sheet-format.js";
import { DrawingStroke } from "./sketch/marks.js";
import { appendInk, drawingUnderPoint, hasJoinedTip, sketchPath, type DrawingStyle } from "./sketch/stroke.js";
import { aimArea, type TemplateBrush } from "./templates/aim.js";
import { TemplateArtwork } from "./templates/art.js";
import { TerrainDraft, TerrainRuler, terrainCostLabel } from "./terrain/canvas.js";
import type { ActiveAnnotationTool, MeasurementTool } from "./workspace-types.js";

export interface FogStrokeDraft {
  pointerId: number;
  mode: FogMode;
  points: VisionPoint[];
}

export interface AnnotationDraft {
  pointerId: number;
  kind: ActiveAnnotationTool;
  points: VisionPoint[];
}

export interface AnnotationMoveDraft {
  annotationId: string;
  originalUpdatedAt?: string;
  pointerId: number;
  mode: "move" | "point";
  pointIndex?: number;
  start: VisionPoint;
  originalPoints: VisionPoint[];
  snapToGrid?: boolean;
  points: VisionPoint[];
  current: VisionPoint;
}

export type KeyboardFogGestureKind = `fog-${FogMode}`;

export interface KeyboardBoardGesture {
  kind: ActiveAnnotationTool | KeyboardFogGestureKind;
  points: VisionPoint[];
  complete?: boolean;
}

export function editedAnnotationPoints(scene: Pick<Scene, "width" | "height"> & Partial<Pick<Scene, "gridSize" | "gridType" | "gridOrigin">>, draft: AnnotationMoveDraft, point: VisionPoint): VisionPoint[] {
  if (draft.mode === "point" && draft.pointIndex !== undefined) {
    const place = draft.snapToGrid ? snapScenePointToGrid : clampScenePoint;
    return draft.originalPoints.map((prior, index) => place(scene, index === draft.pointIndex ? point : prior));
  }
  return translatedAnnotationPoints(scene, draft.originalPoints, { x: point.x - draft.start.x, y: point.y - draft.start.y }, draft.snapToGrid);
}

export function isKeyboardFogGestureKind(kind: KeyboardBoardGesture["kind"]): kind is KeyboardFogGestureKind {
  return kind === "fog-reveal" || kind === "fog-hide";
}

export function movedKeyboardGesture(gesture: KeyboardBoardGesture, point: VisionPoint): KeyboardBoardGesture {
  if (gesture.complete) return gesture;
  const first = gesture.points[0] ?? point;
  if (gesture.kind === "drawing") return { ...gesture, points: appendInk(gesture.points, point) };
  return { ...gesture, points: isKeyboardFogGestureKind(gesture.kind) ? [...gesture.points, point] : [first, point] };
}

export type BoardStroke = FogStrokeDraft | AnnotationDraft;

/** Both the in-progress preview and final release use this exact sampling rule. */
export function strokeAt(stroke: BoardStroke, point: VisionPoint | undefined, gridSize: number): BoardStroke {
  if (!point) return stroke;
  const { points } = stroke;
  if ("mode" in stroke || stroke.kind === "drawing") {
    const next = "mode" in stroke ? appendStrokePoint(points, point, gridSize) : appendInk(points, point);
    return next === points ? stroke : { ...stroke, points: next };
  }
  const end = points[1];
  if (end && end.x === point.x && end.y === point.y) return stroke;
  return { ...stroke, points: [points[0]!, point] };
}

interface BoardDraftProps {
  pointer: ReturnType<typeof createPointerFrame<BoardStroke | null>>;
  keyboard: KeyboardBoardGesture | null;
  scene: Scene;
  drawing?: DrawingStyle;
  pixel: number;
  templateShape: SceneTemplateShape;
  templateBrush?: TemplateBrush;
  annotations: SceneAnnotation[];
  preview?: Token[];
}

function keyboardStroke(gesture: KeyboardBoardGesture | null): BoardStroke | undefined {
  if (!gesture) return;
  const { kind, points } = gesture;
  if (isKeyboardFogGestureKind(kind)) return { pointerId: -1, mode: kind === "fog-reveal" ? "reveal" : "hide", points };
  return { pointerId: -1, kind, points };
}

export function BoardDraft(props: BoardDraftProps) {
  const pointer = useSyncExternalStore(props.pointer.subscribe, props.pointer.snapshot, props.pointer.snapshot);
  const draft = pointer ?? keyboardStroke(props.keyboard);
  if (!draft) return null;
  const viewBox = `0 0 ${props.scene.width} ${props.scene.height}`;

  function renderDraft(draft: AnnotationDraft) {
    const style = props.drawing;
    if (draft.kind !== "drawing" || !style) {
      const mark = draftAnnotation(draft, props.templateShape, props.scene);
      if (draft.kind === "template" && props.templateBrush) {
        Object.assign(mark, aimArea(props.scene, props.templateBrush, draft.points), { color: props.templateBrush.color });
      }
      return <SceneAnnotationShape annotation={mark} scene={props.scene} pixel={props.pixel}
        preview={props.preview} />;
    }
    if (style.surface) return <TerrainDraft scene={props.scene} brush={style} raw={draft.points} pixel={props.pixel} />;
    if (style.shape === "eraser") {
      const cursor = draft.points.at(-1)!;
      const target = drawingUnderPoint(props.scene, props.annotations, cursor, props.pixel);
      return <>
        {target && <DrawingStroke scene={props.scene} pixel={props.pixel} points={target.points} label={target.label} color={target.color} erase />}
        <circle cx={cursor.x} cy={cursor.y} r={props.pixel * 10} fill="none" stroke="var(--red)" strokeWidth={props.pixel * 2} />
      </>;
    }
    return <DrawingStroke scene={props.scene} pixel={props.pixel} points={sketchPath(props.scene, draft.points, style)}
      color={style.color} label={style.temporary ? undefined : style.label.trim()} />;
  }

  if ("mode" in draft) {
    return <svg className={pointer ? "fog-brush-preview" : "fog-brush-preview keyboard-preview"} viewBox={viewBox} aria-hidden="true">
      <polyline className={draft.mode} points={draft.points.map(({ x, y }) => `${x},${y}`).join(" ")} />
    </svg>;
  }
  const className = pointer ? "annotation-layer draft" : `annotation-layer draft keyboard-preview ${props.keyboard?.complete ? "complete" : ""}`;
  return <svg className={className} viewBox={viewBox} aria-hidden="true">{renderDraft(draft)}</svg>;
}

export function SceneAnnotationShape(props: { annotation: SceneAnnotation; scene: Scene; pixel?: number; preview?: Token[] }) {
  const annotation = props.annotation;
  const [first, second] = annotation.points;
  if (!first) return null;
  const color = annotation.color || annotationColor(annotation.kind);
  if (annotation.kind === "ping") {
    return (
      <g className="scene-annotation ping" style={{ color }}>
        <circle cx={first.x} cy={first.y} r={18} />
        <line x1={first.x - 28} y1={first.y} x2={first.x - 8} y2={first.y} />
        <line x1={first.x + 8} y1={first.y} x2={first.x + 28} y2={first.y} />
        <line x1={first.x} y1={first.y - 28} x2={first.x} y2={first.y - 8} />
        <line x1={first.x} y1={first.y + 8} x2={first.x} y2={first.y + 28} />
      </g>
    );
  }
  if (annotation.kind === "template") {
    return <TemplateArtwork annotation={annotation} scene={props.scene} pixel={props.pixel ?? 1}
      label={annotationLabel(annotation, props.scene)} preview={props.preview} />;
  }
  if (annotation.kind === "drawing") {
    return <DrawingStroke scene={props.scene} pixel={props.pixel ?? 1} color={color} points={annotation.points} label={annotation.label} />;
  }
  if (!second) return null;
  return (
    <g className="scene-annotation ruler" style={{ color }}>
      <TerrainRuler scene={props.scene} start={first} end={second} label={annotationLabel(annotation, props.scene)} pixel={props.pixel ?? 1} />
    </g>
  );
}

export function isCircleTemplateAnnotation(annotation: SceneAnnotation): boolean {
  return annotation.kind === "template" && (annotation.templateShape ?? "circle") === "circle";
}

export function annotationHandlePoint(annotation: SceneAnnotation): VisionPoint | undefined {
  if (annotation.points.length === 0) return undefined;
  // Circle templates are grabbed where users expect: at the circle's center.
  if (isCircleTemplateAnnotation(annotation) && annotation.points[0]) return annotation.points[0];
  if (annotation.kind === "drawing" && hasJoinedTip(annotation.points)) {
    const xs = annotation.points.map((point) => point.x), ys = annotation.points.map((point) => point.y);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  }
  const total = annotation.points.reduce(
    (sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }),
    { x: 0, y: 0 }
  );
  return {
    x: Math.round(total.x / annotation.points.length),
    y: Math.round(total.y / annotation.points.length)
  };
}

export function annotationEditHandles(annotation: SceneAnnotation): Array<{ id: string; label: string; mode: AnnotationMoveDraft["mode"]; point: VisionPoint; pointIndex?: number }> {
  const movePoint = annotationHandlePoint(annotation);
  const handles: Array<{ id: string; label: string; mode: AnnotationMoveDraft["mode"]; point: VisionPoint; pointIndex?: number }> = movePoint ? [{ id: "move", label: "Move", mode: "move", point: movePoint }] : [];
  if ((annotation.kind === "ruler" || annotation.kind === "template") && annotation.points.length >= 2) {
    // For circle templates the start point IS the center, which the move
    // handle already occupies; only the rim handle (radius edit) remains.
    if (!isCircleTemplateAnnotation(annotation)) {
      handles.push({ id: "start", label: "Edit start", mode: "point", pointIndex: 0, point: annotation.points[0]! });
    }
    handles.push({ id: "end", label: "Edit end", mode: "point", pointIndex: 1, point: annotation.points[1]! });
  }
  if (annotation.kind === "drawing" && annotation.points.length >= 2 && !hasJoinedTip(annotation.points)) {
    const endIndex = annotation.points.length - 1;
    const middleIndex = Math.floor(endIndex / 2);
    handles.push(
      { id: "path-start", label: "Edit path start", mode: "point", pointIndex: 0, point: annotation.points[0]! },
      ...(middleIndex > 0 && middleIndex < endIndex ? [{ id: "path-middle", label: "Edit path middle", mode: "point" as const, pointIndex: middleIndex, point: annotation.points[middleIndex]! }] : []),
      { id: "path-end", label: "Edit path end", mode: "point", pointIndex: endIndex, point: annotation.points[endIndex]! }
    );
  }
  return handles;
}

export const feetPerGridSquare = 5;

export function isDistanceMeasurementTool(kind: ActiveAnnotationTool): kind is "ruler" | MeasurementTool {
  return kind === "ruler" || kind === "measure-circle" || kind === "measure-cone";
}

export function isTransientMeasurementTool(kind: ActiveAnnotationTool): kind is "ruler" | MeasurementTool {
  return isDistanceMeasurementTool(kind);
}

export function annotationToolShowsSettings(kind: ActiveAnnotationTool): boolean {
  return kind === "drawing" || kind === "template";
}

export function draftAnnotationKind(kind: ActiveAnnotationTool): SceneAnnotationKind {
  if (kind === "measure-circle" || kind === "measure-cone") return "template";
  return kind;
}

export function draftTemplateShape(kind: ActiveAnnotationTool, templateShape: SceneTemplateShape): SceneTemplateShape | undefined {
  if (kind === "measure-circle") return "circle";
  if (kind === "measure-cone") return "cone";
  return kind === "template" ? templateShape : undefined;
}

export function formatFeet(distancePx: number, scene: Scene): string {
  if (scene.gridType === "gridless") return "Manual distance";
  const feet = (distancePx / Math.max(scene.gridSize, 1)) * feetPerGridSquare;
  const rounded = Math.round(feet * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)} ft`;
}

export function draftAnnotation(draft: AnnotationDraft, templateShape: SceneTemplateShape, scene?: Scene): SceneAnnotation {
  const kind = draftAnnotationKind(draft.kind);
  const resolvedTemplateShape = draftTemplateShape(draft.kind, templateShape);
  return {
    id: "draft",
    sceneId: "draft",
    kind,
    createdByUserId: "draft",
    color: annotationColor(kind),
    label: annotationToolLabel(draft.kind),
    templateShape: resolvedTemplateShape,
    points: draft.points,
    radius: kind === "template" && draft.points.length >= 2 ? templateSpan(scene, resolvedTemplateShape, draft.points[0]!, draft.points[1]!) : undefined,
    createdAt: "",
    updatedAt: ""
  };
}

export function annotationLabel(annotation: SceneAnnotation, scene: Scene): string {
  if (annotation.kind === "ruler" && annotation.points.length >= 2) {
    return terrainCostLabel(scene, annotation.points[0]!, annotation.points[1]!) ??
      formatFeet(gridPathLength(scene, annotation.points[0]!, annotation.points[1]!), scene);
  }
  if (annotation.kind === "template") {
    const distance = scene.gridType === "gridless" ? Math.round(annotation.radius ?? 0) + " px" : formatFeet(annotation.radius ?? 0, scene);
    return titleCaseLabel(annotation.templateShape ?? "circle") + " " + distance;
  }
  return annotation.label ?? annotationToolLabel(annotation.kind);
}

export function annotationGroupKey(annotation: SceneAnnotation): string {
  return annotation.groupLabel ?? annotation.groupId ?? "Ungrouped";
}

export function annotationToolLabel(kind: ActiveAnnotationTool): string {
  if (kind === "ping") return "Ping";
  if (kind === "ruler") return "Ruler";
  if (kind === "measure-circle") return "Circle measure";
  if (kind === "measure-cone") return "Cone measure";
  if (kind === "template") return "Template";
  return "Drawing";
}

export function defaultAnnotationLayer(kind: SceneAnnotationKind): SceneAnnotationLayer {
  if (kind === "template") return "effects";
  if (kind === "drawing") return "drawings";
  return "measurement";
}

export function annotationColor(kind: SceneAnnotationKind): string {
  if (kind === "ping") return "#facc15";
  if (kind === "ruler") return "#38bdf8";
  if (kind === "template") return "#fb7185";
  return "#a78bfa";
}

export function distanceBetween(left: VisionPoint, right: VisionPoint): number {
  return Math.hypot(right.x - left.x, right.y - left.y);
}

export function appendStrokePoint(points: VisionPoint[], point: VisionPoint, gridSize: number): VisionPoint[] {
  const previous = points.at(-1);
  if (previous && Math.hypot(previous.x - point.x, previous.y - point.y) < Math.max(6, gridSize / 8)) return points;
  return [...points, point];
}
