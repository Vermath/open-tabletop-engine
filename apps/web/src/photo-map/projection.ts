import { pageClipLimits } from "@open-tabletop/api-contracts/page-clip";
import type { Point, Size } from "../page-clip-geometry.js";

export type Corners = [Point, Point, Point, Point];
export type PhotoGrid = { corners: Corners; columns: number; rows: number };
export const cornerNames = ["Top left", "Top right", "Bottom right", "Bottom left"] as const;

export function fullPhoto({ width, height }: Size): PhotoGrid {
  const side = Math.max(width, height);
  return {
    corners: [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }],
    columns: Math.max(1, Math.round(20 * width / side)),
    rows: Math.max(1, Math.round(20 * height / side))
  };
}

export function turnPhoto({ corners: [a, b, c, d], columns, rows }: PhotoGrid): PhotoGrid {
  return { corners: [d, a, b, c], rows: columns, columns: rows };
}

export function moveCorner(grid: PhotoGrid, index: number, point: Point): PhotoGrid {
  const corners: Corners = [...grid.corners];
  corners[index] = point;
  return { ...grid, corners };
}

function distance(a: Point, b: Point) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function clockwise([a, b, c, d]: Corners) {
  const points = [a, b, c, d, a, b];
  for (let i = 0; i < 4; i++) {
    const p = points[i]!, q = points[i + 1]!, r = points[i + 2]!;
    const cross = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    // The four turns must agree. A tiny altitude produces a singular or
    // numerically unstable map, even when the paper spans many pixels.
    if (cross <= 3 * Math.max(distance(p, q), distance(q, r))) return false;
  }
  return true;
}

/** Destination unit square to source page edges. The two perspective terms
 * make straight grid lines meet at the photograph's vanishing points. */
function homography([a, b, c, d]: Corners) {
  const bx = b.x - c.x, by = b.y - c.y, dx = d.x - c.x, dy = d.y - c.y;
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y;
  const det = bx * dy - dx * by;
  const g = (sx * dy - dx * sy) / det;
  const h = (bx * sy - sx * by) / det;
  return {
    a: b.x * (1 + g) - a.x, b: d.x * (1 + h) - a.x, c: a.x,
    d: b.y * (1 + g) - a.y, e: d.y * (1 + h) - a.y, f: a.y, g, h
  };
}

export type Matrix = ReturnType<typeof homography>;

export function project(m: Matrix, u: number, v: number): Point {
  const w = m.g * u + m.h * v + 1;
  return { x: (m.a * u + m.b * v + m.c) / w, y: (m.d * u + m.e * v + m.f) / w };
}

export function photoLayout(size: Size, { corners, columns, rows }: PhotoGrid) {
  const { cellsPerSide, side, pixels } = pageClipLimits;
  if (![columns, rows].every((count) => Number.isInteger(count) && count >= 1 && count <= cellsPerSide)) {
    return { error: `Enter 1 to ${cellsPerSide} whole squares per side.` } as const;
  }
  if (!corners.every(({ x, y }) => x >= 0 && y >= 0 && x <= size.width && y <= size.height) || !clockwise(corners)) {
    return { error: "Place the four corners clockwise around a flat rectangle. Keep the sides apart." } as const;
  }
  const [a, b, c, d] = corners;
  const horizontal = (distance(a, b) + distance(d, c)) / (2 * columns);
  const vertical = (distance(a, d) + distance(b, c)) / (2 * rows);
  // Keep useful detail on the longer axis. Bound the working set by the
  // page export budget and round down *before* multiplying by cell counts.
  const squareGridSize = Math.floor(Math.min(Math.max(32, horizontal, vertical),
    side / Math.max(columns, rows), Math.sqrt(pixels / (columns * rows))));
  return {
    width: columns * squareGridSize, height: rows * squareGridSize, squareGridSize,
    matrix: homography(corners), lowResolution: Math.min(horizontal, vertical) < 12,
    span: { width: horizontal * columns, height: vertical * rows }
  } as const;
}

export function gridLines(m: Matrix, grid: PhotoGrid) {
  let fine = "", bold = "";
  for (const axis of ["columns", "rows"] as const) {
    const count = grid[axis];
    for (let i = 1; i < count; i++) {
      if (count > 80 && i % 5) continue;
      const t = i / count;
      const a = axis === "columns" ? project(m, t, 0) : project(m, 0, t);
      const b = axis === "columns" ? project(m, t, 1) : project(m, 1, t);
      const line = `M${a.x} ${a.y}L${b.x} ${b.y}`;
      if (i % 5) fine += line;
      else bold += line;
    }
  }
  return { fine, bold };
}
