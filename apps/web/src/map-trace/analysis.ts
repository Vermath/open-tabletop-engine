import { detectPrintedGrid, type PrintedGrid } from "./grid.js";
import { detectLights, type TraceLight } from "./lights.js";
import { detectSegments, type TraceSegment } from "./lines.js";

export interface MapRaster {
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
}
export interface TraceRequest extends MapRaster {
  cellSize?: number;
  gridOnly?: boolean;
}
export interface TraceResult {
  grid?: PrintedGrid;
  segments: TraceSegment[];
  lights: TraceLight[];
  cell: number;
}

const longestSide = 1800;
const maximumArea = 1_920_000;

export function rasterSize(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) throw new Error("The image has no readable dimensions.");
  const scale = Math.min(1, longestSide / Math.max(width, height), Math.sqrt(maximumArea / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

export function analyzeMap(request: TraceRequest): TraceResult {
  const { width, height, pixels, cellSize, gridOnly } = request;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > longestSide || height > longestSide
      || width * height > maximumArea || pixels.length !== 4 * width * height) throw new Error("Map preview exceeds the tracing limits.");
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const value = (77 * pixels[p]! + 150 * pixels[p + 1]! + 29 * pixels[p + 2]!) / 256;
    gray[i] = Math.round(128 + (value - 128) * pixels[p + 3]! / 255);
  }
  const grid = detectPrintedGrid(gray, width, height);
  const short = Math.min(width, height);
  const supplied = cellSize && cellSize >= 6 && cellSize <= short / 4 ? cellSize : short / 18;
  const cell = Math.max(8, Math.min(200, grid?.size ?? supplied));
  if (gridOnly) return { grid, segments: [], lights: [], cell };
  return { grid, segments: detectSegments(gray, width, height, cell, grid), lights: detectLights(request, cell), cell };
}
