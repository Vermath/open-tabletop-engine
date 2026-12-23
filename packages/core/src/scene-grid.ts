import type { GridType, Scene, VisionPoint } from "./types.js";

type SceneGrid = Pick<Scene, "width" | "height"> & Partial<Pick<Scene, "gridType" | "gridSize" | "gridOrigin">>;

/** Resolve the legacy generated-map default without sending the prompt to a shared screen. */
export function sceneGridOverlayVisible(scene: Pick<Scene, "gridType" | "metadata">): boolean {
  if (scene.gridType === "gridless") return false;
  const explicit = scene.metadata?.gridOverlayVisible;
  if (typeof explicit === "boolean") return explicit;
  const prompt = scene.metadata?.generatedBackgroundPrompt;
  return typeof prompt !== "string" || !prompt.trim() || prompt.toLowerCase().includes("gridless virtual tabletop background");
}

/** Retain fractional cell sizes; invalid legacy values use a one-pixel cell. */
export function sceneGridSize(scene: Partial<Pick<Scene, "gridSize">>): number {
  return typeof scene.gridSize === "number" && Number.isFinite(scene.gridSize) && scene.gridSize >= 1 ? scene.gridSize : 1;
}

/** Origins stay in scene coordinates, including negative offsets. */
export function sceneGridOrigin(scene: Partial<Pick<Scene, "gridOrigin">>): VisionPoint {
  const origin = scene.gridOrigin;
  return {
    x: typeof origin?.x === "number" && Number.isFinite(origin.x) ? origin.x : 0,
    y: typeof origin?.y === "number" && Number.isFinite(origin.y) ? origin.y : 0,
  };
}

/** Clamp without quantizing: gridless drawing and fractional grid lines need subpixel precision. */
export function clampScenePoint(scene: Pick<Scene, "width" | "height">, point: VisionPoint): VisionPoint {
  return { x: clampAxis(point.x, scene.width), y: clampAxis(point.y, scene.height) };
}

/** Snap square-grid intersections, then cap partial cells at the scene boundary. */
export function snapScenePointToGrid(scene: SceneGrid, point: VisionPoint): VisionPoint {
  if (isProjectedGrid(scene.gridType)) return clampScenePoint(scene, nearestCenter(scene, clampScenePoint(scene, point), 0, 0));
  if (scene.gridType !== "square") return clampScenePoint(scene, point);
  const size = sceneGridSize(scene);
  const origin = sceneGridOrigin(scene);
  const bounded = clampScenePoint(scene, point);
  // Keep partial-cell scene edges stable when a snapped browser point is sent
  // through the API again. Otherwise a capped point may jump to another line.
  const axis = (value: number, extent: number, offset: number) => value === 0 || value === extent ? value : offset + Math.round((value - offset) / size) * size;
  return clampScenePoint(scene, { x: axis(bounded.x, scene.width, origin.x), y: axis(bounded.y, scene.height, origin.y) });
}

/** Center a token in a grid cell while keeping its full footprint inside the scene. */
export function snapTokenCenterToGrid(scene: SceneGrid, point: VisionPoint, token: { width: number; height: number }): VisionPoint {
  const size = sceneGridSize(scene);
  const origin = sceneGridOrigin(scene);
  if (isProjectedGrid(scene.gridType)) point = nearestCenter(scene, clampScenePoint(scene, point), Math.min(scene.width, token.width), Math.min(scene.height, token.height));
  const axis = (value: number, offset: number, tokenSize: number, sceneSize: number) => {
    const footprint = Number.isFinite(tokenSize) && tokenSize > 0 ? Math.min(tokenSize, sceneSize) : Math.min(size, sceneSize);
    const first = footprint / 2;
    const last = Math.max(first, sceneSize - footprint / 2);
    const snapped = scene.gridType === "square" ? offset + Math.round((value - offset - size / 2) / size) * size + size / 2 : value;
    return Math.max(first, Math.min(last, Number.isFinite(snapped) ? snapped : first));
  };
  return { x: axis(point.x, origin.x, token.width, scene.width), y: axis(point.y, origin.y, token.height, scene.height) };
}

function clampAxis(value: number, size: number): number {
  return Math.max(0, Math.min(Number.isFinite(size) ? Math.max(0, size) : 0, Number.isFinite(value) ? value : 0));
}

export type ProjectedGrid = Exclude<GridType, "square" | "gridless">;
type Grid = Partial<Pick<Scene, "gridType" | "gridSize" | "gridOrigin">>;
export interface GridCell { q: number; r: number }

export const sceneGridTypes = ["square", "gridless", "hex-flat", "hex-pointy", "isometric", "dimetric"] as const satisfies readonly GridType[];
export function isGridType(value: unknown): value is GridType {
  return sceneGridTypes.some((kind) => kind === value);
}
export function isProjectedGrid(kind: GridType | undefined): kind is ProjectedGrid {
  return kind === "hex-flat" || kind === "hex-pointy" || kind === "isometric" || kind === "dimetric";
}
export function isHexGrid(kind: GridType | undefined): kind is "hex-flat" | "hex-pointy" {
  return kind === "hex-pointy" || kind === "hex-flat";
}

/**
 * Origin is the top left of cell (0,0)'s bounding box. Size is measured
 * across parallel hex faces, or across the horizontal diagonal of a diamond.
 * Axial coordinates keep odd rows and negative offsets on the same lattice.
 */
export function gridMetrics(grid: Grid) {
  const size = sceneGridSize(grid);
  const kind = grid.gridType;
  const width = kind === "hex-flat" ? 2 * size / Math.sqrt(3) : size;
  const height = kind === "hex-pointy" ? 2 * size / Math.sqrt(3) :
    kind === "isometric" ? size / Math.sqrt(3) : kind === "dimetric" ? size / 2 : size;
  const origin = sceneGridOrigin(grid);
  const center = { x: origin.x + width / 2, y: origin.y + height / 2 };
  const [q, r] = kind === "hex-flat"
    ? [{ x: width * .75, y: size / 2 }, { x: 0, y: size }]
    : kind === "hex-pointy"
      ? [{ x: size, y: 0 }, { x: size / 2, y: height * .75 }]
      : kind === "isometric" || kind === "dimetric"
        ? [{ x: size / 2, y: height / 2 }, { x: -size / 2, y: height / 2 }]
        : [{ x: size, y: 0 }, { x: 0, y: size }];
  // Every projected lattice consists of two identical sets of rows offset
  // by half a tile in each direction. Reuse the same period for SVG, map
  // cropping and placement, even for negative or fractional origins.
  const repeat = { x: width * (kind === "hex-flat" ? 1.5 : 1), y: height * (kind === "hex-pointy" ? 1.5 : 1) };
  return { center, width, height, q, r, repeat };
}

export function gridCellCenter(grid: Grid, cell: GridCell): VisionPoint {
  const { center, q, r } = gridMetrics(grid);
  return { x: center.x + q.x * cell.q + r.x * cell.r, y: center.y + q.y * cell.q + r.y * cell.r };
}

export function gridCellAt(grid: Grid, point: VisionPoint): GridCell {
  const { center, q, r } = gridMetrics(grid);
  const x = point.x - center.x;
  const y = point.y - center.y;
  const determinant = q.x * r.y - q.y * r.x;
  const u = (x * r.y - y * r.x) / determinant;
  const v = (y * q.x - x * q.y) / determinant;
  let a = Math.round(u);
  let b = Math.round(v);
  if (isHexGrid(grid.gridType)) {
    // Round the third cube coordinate and repair the component with the
    // largest rounding error. Independent rounding clips the hex corners.
    const c = Math.round(-u - v);
    const da = Math.abs(a - u);
    const db = Math.abs(b - v);
    const dc = Math.abs(c + u + v);
    if (da > db && da > dc) a = -b - c;
    else if (db > dc) b = -a - c;
  }
  return { q: a || 0, r: b || 0 };
}

const steps = [
  { q: 1, r: 0 }, { q: 0, r: 1 }, { q: -1, r: 0 }, { q: 0, r: -1 },
  { q: 1, r: -1 }, { q: -1, r: 1 },
] as const;

export function gridNeighbors(grid: Grid, cell: GridCell): GridCell[] {
  return steps.slice(0, isHexGrid(grid.gridType) ? 6 : 4).map(({ q, r }) => ({ q: cell.q + q, r: cell.r + r }));
}

/** Cells between two centres for a round area, so a burst keeps its shape. */
export function gridCellDistance(grid: Grid, from: GridCell, to: GridCell): number {
  const dq = from.q - to.q;
  const dr = from.r - to.r;
  return isHexGrid(grid.gridType) ? Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr)) : Math.hypot(dq, dr);
}

/** Steps between two cells. A diagonal step counts the same as a straight one. */
export function gridStepCount(grid: Grid, from: GridCell, to: GridCell): number {
  return isHexGrid(grid.gridType) ? gridCellDistance(grid, from, to)
    : Math.max(Math.abs(from.q - to.q), Math.abs(from.r - to.r));
}

/** Movement and range in grid-scaled pixels, so callers can retain the
 * existing distance unit. Diagonals cost one cell. Without a grid this is
 * the straight-line length. */
export function gridPathLength(grid: Grid, a: VisionPoint, b: VisionPoint): number {
  if (isProjectedGrid(grid.gridType)) return gridStepCount(grid, gridCellAt(grid, a), gridCellAt(grid, b)) * sceneGridSize(grid);
  const x = Math.abs(b.x - a.x), y = Math.abs(b.y - a.y);
  return grid.gridType === "square" ? Math.max(x, y) : Math.hypot(x, y);
}

/** Radius of a round area in grid-scaled pixels. Unlike movement, a diagonal
 * is longer than a straight line, so circles do not turn into squares. */
export function gridAreaLength(grid: Grid, a: VisionPoint, b: VisionPoint): number {
  return isProjectedGrid(grid.gridType)
    ? gridCellDistance(grid, gridCellAt(grid, a), gridCellAt(grid, b)) * sceneGridSize(grid)
    : Math.hypot(b.x - a.x, b.y - a.y);
}

/** Snap a translation vector, so moving a group preserves every relative offset. */
export function gridTranslation(grid: Grid, delta: VisionPoint): VisionPoint {
  const { center } = gridMetrics(grid);
  const cell = gridCellAt(grid, { x: center.x + delta.x, y: center.y + delta.y });
  const next = gridCellCenter(grid, cell);
  return { x: next.x - center.x, y: next.y - center.y };
}

function nearestCenter(grid: SceneGrid, point: VisionPoint, w: number, h: number) {
  const x = Math.min(grid.width - w / 2, Math.max(w / 2, point.x));
  const y = Math.min(grid.height - h / 2, Math.max(h / 2, point.y));
  const cell = gridCellAt(grid, { x, y });
  // At an edge, prefer an adjacent whole cell over clamping to a half-cell.
  const centers = [cell, ...gridNeighbors(grid, cell)].map((c) => gridCellCenter(grid, c));
  const valid = centers.filter((p) => p.x >= w / 2 - 1e-8 && p.x <= grid.width - w / 2 + 1e-8 &&
    p.y >= h / 2 - 1e-8 && p.y <= grid.height - h / 2 + 1e-8);
  if (valid[0] === centers[0]) return valid[0]!;
  const distance = (p: VisionPoint) => Math.hypot(x - p.x, y - p.y);
  return valid.sort((a, b) => distance(a) - distance(b))[0] ?? { x, y };
}
