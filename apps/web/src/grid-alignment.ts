import {
  clampScenePoint, gridMetrics, isProjectedGrid, sceneGridOrigin, sceneGridOverlayVisible,
  type GridType, type Scene, type VisionPoint,
} from "@open-tabletop/core";
import { createPointerFrame } from "./board-pointer-frame.js";

type Shape = Exclude<GridType, "gridless">;
export type Measure = "line" | "block" | "size";

export interface GridDraft {
  gridType: Shape;
  measure: Measure;
  points: VisionPoint[];
  cells: string;
  size: string;
  preview: boolean;
  overlay: boolean;
}

export interface GridCalibrationResult {
  distance: number;
  cellsBetween: number;
  gridSize: number;
  gridOrigin: VisionPoint;
}

export interface GridApproval extends GridCalibrationResult {
  gridType: Shape;
  overlay: boolean;
  source: string;
}

type MapGrid = Pick<Scene, "id" | "backgroundAssetId" | "width" | "height" | "gridType" | "gridSize" | "gridOrigin" | "metadata">;

export function alignmentSource(scene: MapGrid) {
  const { x, y } = sceneGridOrigin(scene);
  return JSON.stringify([scene.id, scene.backgroundAssetId, scene.width, scene.height, scene.gridType,
    scene.gridSize, x, y, sceneGridOverlayVisible(scene)]);
}

const round = (n: number) => Math.round(n * 100) / 100;
export const finitePoint = (p: VisionPoint) => Number.isFinite(p.x) && Number.isFinite(p.y);
const validOrigin = (p: VisionPoint) => Math.abs(p.x) <= 100_000 && Math.abs(p.y) <= 100_000;
const bounded = (scene: MapGrid, point: VisionPoint) => {
  const { x, y } = clampScenePoint(scene, point);
  return { x: round(x), y: round(y) };
};

function measuredGrid(first: VisionPoint, gridType: Shape, distance: number, cellsBetween: number): GridCalibrationResult | undefined {
  const gridSize = round(distance / cellsBetween);
  if (!finitePoint(first) || !Number.isFinite(gridSize) || gridSize < 1 || gridSize > 10_000) return;
  if (isProjectedGrid(gridType)) {
    const { width, height } = gridMetrics({ gridType, gridSize });
    const gridOrigin = { x: first.x - width / 2, y: first.y - height / 2 };
    if (!validOrigin(gridOrigin)) return;
    return { distance, cellsBetween, gridSize, gridOrigin };
  }
  const offset = (coordinate: number) => round((coordinate % gridSize + gridSize) % gridSize) % gridSize;
  return { distance, cellsBetween, gridSize, gridOrigin: { x: offset(first.x), y: offset(first.y) } };
}

export function gridCalibrationResult(points: VisionPoint[], cellsBetween: number, gridType: GridType = "square", block = false): GridCalibrationResult | undefined {
  if (points.length !== 2 || !Number.isSafeInteger(cellsBetween) || cellsBetween <= 0 || gridType === "gridless") return;
  const [start, end] = points;
  if (!start || !end) return;
  const dx = Math.abs(end.x - start.x);
  const dy = Math.abs(end.y - start.y);
  const distance = Math.max(dx, dy);
  if (!Number.isFinite(distance) || distance < 2) return;
  if (block) {
    // A rectangular measurement cannot be represented by a square lattice.
    // Allow small aiming errors and distribute them over the two axes.
    if (gridType !== "square" || Math.min(dx, dy) < 2 || Math.abs(dx - dy) > Math.max(2, distance * .06)) return;
    return measuredGrid(start, gridType, (dx + dy) / 2, cellsBetween);
  }
  if (isProjectedGrid(gridType) && (gridType === "hex-flat" ? dy <= dx : dx <= dy)) return;
  if (Math.min(dx, dy) > Math.max(2, distance * .03)) return;
  return measuredGrid(start, gridType, distance, cellsBetween);
}

export function gridRecommendation(draft: GridDraft) {
  const { points, gridType, measure, size, cells } = draft;
  if (measure === "size") return points[0] && measuredGrid(points[0], gridType, Number(size), 1);
  return gridCalibrationResult(points, Number(cells), gridType, measure === "block");
}

/** Numeric entry can start with either endpoint. Never leave a sparse array
 * that the board would try to draw while the other point is still empty. */
export function editCoordinate(draft: GridDraft, index: number, axis: "x" | "y", coordinate: number) {
  const points = draft.points.slice();
  const first = points[0] ??= { x: 0, y: 0 };
  const span = Number(draft.size) * Number(draft.cells);
  const fallback = {
    x: first.x + (draft.gridType === "hex-flat" ? 0 : span),
    y: first.y + (draft.measure === "block" || draft.gridType === "hex-flat" ? span : 0),
  };
  points[index] = { ...(points[index] ?? fallback), [axis]: coordinate };
  return points;
}

export function changeMeasure(scene: MapGrid, draft: GridDraft, measure: Measure, gridType = draft.gridType): Partial<GridDraft> {
  const current = gridRecommendation(draft);
  const size = current?.gridSize ?? (draft.measure === "size" ? scene.gridSize : Number(draft.size));
  const reference = { gridType, gridSize: size, gridOrigin: current?.gridOrigin ?? sceneGridOrigin(scene) };
  // A hand-picked corner stays under the cursor when switching to exact spacing.
  const first = gridType === draft.gridType && current && draft.points[0]
    ? draft.points[0] : isProjectedGrid(gridType) ? gridMetrics(reference).center : reference.gridOrigin;
  return {
    gridType, measure, size: String(size), cells: measure === "block" ? "3" : "1",
    points: measure === "size" ? [first] : [], preview: true,
  };
}

interface Drag {
  id: number;
  start: VisionPoint;
  index?: number;
  base: GridDraft;
  slop: number;
  moved: boolean;
}

/** Only the two views of this draft subscribe to pointer motion. The app,
 * scene and saved geometry do not change until the GM applies it. */
export function createGridAlignment(scene: MapGrid) {
  if (scene.gridType === "gridless") return;
  const state = createPointerFrame<GridDraft>({
    gridType: scene.gridType, measure: "line", points: [], cells: "1", size: String(scene.gridSize),
    preview: true, overlay: sceneGridOverlayVisible(scene),
  });
  let drag: Drag | undefined;

  function edit(next: Partial<GridDraft>) {
    drag = undefined;
    state.update({ ...state.snapshot(), ...next });
  }

  function place(raw: VisionPoint) {
    const point = bounded(scene, raw);
    const { measure, points } = state.snapshot();
    edit({ points: measure === "size" || points.length >= 2 ? [point] : [...points, point] });
  }

  function move(id: number, point: VisionPoint) {
    if (!drag || id !== drag.id) return;
    const { base, start, index } = drag;
    const dx = point.x - start.x, dy = point.y - start.y;
    if (!drag.moved && Math.hypot(dx, dy) < drag.slop) return;
    drag.moved = true;
    const points = base.points.slice();
    if (index !== undefined && points[index]) {
      const anchor = points[index];
      points[index] = bounded(scene, { x: anchor.x + dx, y: anchor.y + dy });
    } else {
      points.length = 0;
      if (base.measure !== "size") points.push(start);
      points.push(bounded(scene, point));
    }
    state.update({ ...base, points });
  }

  return {
    source: alignmentSource(scene),
    snapshot: state.snapshot, subscribe: state.subscribe, edit, place, move,
    start(id: number, start: VisionPoint, slop: number, index?: number) {
      drag = { id, start: bounded(scene, start), index, slop, moved: false, base: state.snapshot() };
    },
    end(id: number, point: VisionPoint) {
      if (drag?.id !== id) return;
      move(id, point);
      if (!drag.moved && drag.index === undefined) place(drag.start);
      drag = undefined;
    },
    cancel(id?: number) {
      if (!drag || (id !== undefined && drag.id !== id)) return;
      state.update(drag.base);
      drag = undefined;
    },
  };
}

export type GridAlignment = NonNullable<ReturnType<typeof createGridAlignment>>;
