import { pageClipLimits } from "@open-tabletop/api-contracts/page-clip";
import { countPrintedSquares } from "../map-trace/grid.js";
import type { Size } from "../page-clip-geometry.js";
import { photoLayout, project, type Corners, type Matrix, type PhotoGrid } from "./projection.js";

export type PhotoPixels = Size & { data: Uint8ClampedArray };
export type PhotoRequest = { source: PhotoPixels; grid: PhotoGrid; count?: boolean };
export type PhotoResult = ReturnType<typeof processPhoto>;

/** Clip each scanline to the pixel centres inside all four edges. The
 * interpolation kernel must never pull in a note just outside the selection. */
function scanlines({ width, height }: Size, corners: Corners) {
  const rows = new Array<{ offset: number; left: number; right: number }>(height);
  for (let y = 0; y < height; y++) {
    let left = 0, right = width - 1;
    for (let j = 0; j < 4; j++) {
      const a = corners[j]!, b = corners[(j + 1) % 4]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      if (dy === 0) {
        if (dx * (y + .5 - a.y) <= 0) right = -1;
        continue;
      }
      const edge = a.x - .5 + dx * (y + .5 - a.y) / dy;
      if (dy > 0) right = Math.min(right, Math.ceil(edge) - 1);
      else left = Math.max(left, Math.floor(edge) + 1);
    }
    if (left <= right) rows[y] = { offset: y * width, left, right };
    else if (y) rows[y] = rows[y - 1]!;
  }
  if (!rows[height - 1]) throw new Error("Choose a larger area around the map.");
  for (let y = height - 2; y >= 0; y--) rows[y] ??= rows[y + 1]!;
  return rows;
}

function sample({ source, grid }: PhotoRequest, matrix: Matrix, { width, height }: Size) {
  const { width: w, height: h, data: input } = source;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0 || Math.max(w, h) > pageClipLimits.side ||
      w * h > pageClipLimits.pixels || input.length !== w * h * 4) throw new Error("Check the page dimensions.");
  const rows = scanlines(source, grid.corners);
  const data = new Uint8ClampedArray(width * height * 4);
  let offset = 0;
  for (let y = 0; y < height; y++) {
    const v = (y + .5) / height;
    for (let x = 0; x < width; x++) {
      // Pixel centres at both ends keep an aligned camera scan lossless.
      const point = project(matrix, (x + .5) / width, v);
      const px = point.x - .5, py = Math.max(0, Math.min(h - 1, point.y - .5));
      const y0 = Math.floor(py), fy = py - y0;
      const top = rows[y0]!, bottom = rows[Math.min(h - 1, y0 + 1)]!;
      const tx = Math.max(top.left, Math.min(top.right, px)), bx = Math.max(bottom.left, Math.min(bottom.right, px));
      const t = Math.floor(tx), b = Math.floor(bx);
      const tl = (top.offset + t) * 4, tr = tl + (t < top.right ? 4 : 0);
      const bl = (bottom.offset + b) * 4, br = bl + (b < bottom.right ? 4 : 0);
      for (let i = 0; i < 3; i++) {
        const upper = input[tl + i]! * (1 - (tx - t)) + input[tr + i]! * (tx - t);
        const lower = input[bl + i]! * (1 - (bx - b)) + input[br + i]! * (bx - b);
        data[offset++] = upper * (1 - fy) + lower * fy;
      }
      data[offset++] = 255;
    }
  }
  return data;
}

export function straighten(request: PhotoRequest) {
  const layout = photoLayout(request.source, request.grid);
  if ("error" in layout) throw new Error(layout.error);
  const { width, height, squareGridSize, matrix } = layout;
  return { width, height, squareGridSize, data: sample(request, matrix, layout) };
}

export function suggestSquares(request: PhotoRequest) {
  const layout = photoLayout(request.source, { ...request.grid, columns: 1, rows: 1 });
  if ("error" in layout) return;
  const { span, matrix } = layout;
  for (const scale of [1, .5]) {
    const size = (side: number) => Math.round(Math.min(1440, side) * scale);
    const width = size(span.width), height = size(span.height);
    const data = sample(request, matrix, { width, height });
    const gray = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      gray[i] = (77 * data[p]! + 150 * data[p + 1]! + 29 * data[p + 2]!) >> 8;
    }
    const found = countPrintedSquares(gray, width, height);
    if (found && Math.max(found.columns, found.rows) <= pageClipLimits.cellsPerSide) return found;
  }
}

export function processPhoto(request: PhotoRequest) {
  if (!request.count) return straighten(request);
  const counts = suggestSquares(request);
  if (!counts) throw new Error("No regular grid found. Check the four intersections or enter the counts yourself.");
  return counts;
}
