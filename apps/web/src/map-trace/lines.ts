import type { Wall } from "@open-tabletop/core";
import type { PrintedGrid } from "./grid.js";

/** Coordinates along and across a candidate wall, in analysis pixels. */
interface Run {
  from: number;
  to: number;
  at: number;
  thickness: number;
  score: number;
}
interface Edge {
  from: number;
  to: number;
  at: number;
  contrast: number;
  density: number;
}
export interface TraceSegment extends Pick<Wall, "x1" | "x2" | "y1" | "y2"> {
  score: number;
  gap: boolean;
}

const length = (run: Pick<Run, "from" | "to">) => run.to - run.from;
const overlap = (a: Edge | Run, b: Edge | Run) => Math.min(a.to, b.to) - Math.max(a.from, b.from);
const quality = (e: Edge) => Math.abs(e.contrast) * e.density * Math.sqrt(length(e));

/** Sweep a small, oriented edge filter. Tangential smoothing keeps a stone
 * course together across mortar joints. A break of doorway width survives. */
function longEdges(gray: Uint8Array, span: number, rows: number, stride: number, jump: number, cell: number) {
  const prefix = new Float32Array(span + 1);
  const edges: Edge[] = [];
  const tolerance = Math.max(2, Math.min(7, Math.round(cell * 0.1)));
  const minimum = Math.max(10, Math.min(60, Math.round(cell * 0.88)));
  const add = (edge: Edge) => {
    if (length(edge) >= minimum && edge.density >= 0.55) edges.push(edge);
  };
  for (let at = 2; at < rows - 1; at++) {
    let sum = 0;
    for (let i = 0, k = at * jump; i < span; i++, k += stride) {
      sum += (gray[k]! + gray[k + jump]! - gray[k - jump]! - gray[k - 2 * jump]!) * 0.5;
      prefix[i + 1] = sum;
    }
    for (const direction of [-1, 1]) {
      let from = 0, to = 0, hits = 0, total = 0;
      for (let i = 0; i <= span; i++) {
        const left = Math.max(0, i - 2), right = Math.min(span, i + 3);
        const delta = (prefix[right]! - prefix[left]!) / (right - left);
        if (i < span && delta * direction >= 13) {
          if (!hits) from = i;
          to = i + 1;
          hits++;
          total += delta;
        } else if (hits && (i === span || i - to >= tolerance)) {
          if (to - from >= minimum) add({ from, to, at, contrast: total / hits, density: hits / (to - from) });
          total = hits = 0;
        }
      }
    }
  }

  // Neighbouring filter responses frequently describe one physical edge.
  // Keep the stronger one and bound work on highly textured input.
  const ordered = edges.sort((a, b) => quality(b) - quality(a)).slice(0, 3600);
  const kept: Edge[][] = Array.from({ length: rows }, () => []);
  for (const e of ordered) {
    let covered = false;
    for (let i = Math.max(0, e.at - 2); !covered && i <= Math.min(rows - 1, e.at + 2); i++) {
      covered = kept[i]!.some((other) => Math.sign(other.contrast) === Math.sign(e.contrast) && overlap(other, e) > length(e) * 0.72);
    }
    if (!covered) kept[e.at]!.push(e);
  }
  return kept;
}

/** Match oppositely signed edges into a single centre line. Both immediate
 * exterior margins must differ from the interior stripe over most of its run. */
function wallRuns(gray: Uint8Array, span: number, rows: number, stride: number, jump: number, cell: number, grid?: PrintedGrid) {
  const edges = longEdges(gray, span, rows, stride, jump, cell);
  const candidates: Run[] = [];
  const maxThickness = Math.min(86, cell * 0.84);
  const minThickness = Math.max(2, cell * 0.035);
  const gridPhase = grid && (stride === 1 ? grid.firstY : grid.firstX);
  for (const layer of edges) for (const a of layer) {
    for (let pos = a.at + Math.ceil(minThickness); pos < rows && pos <= a.at + maxThickness; pos++) {
      for (const b of edges[pos]!) {
        if (a.contrast * b.contrast >= 0) continue;
        const common = overlap(a, b);
        if (common < Math.max(9, cell * 0.64, Math.min(length(a), length(b)) * 0.61)) continue;
        const thickness = b.at - a.at;
        const at = (a.at + b.at) / 2;
        if (grid && gridPhase !== undefined) {
          const followsGrid = (pos: number) => {
            const distance = pos - gridPhase;
            return Math.abs(distance - grid.size * Math.round(distance / grid.size)) < 1.8;
          };
          const printedEdge = (edge: Edge, opposite: Edge) => followsGrid(edge.at) &&
            (length(edge) > span * 0.55 || Math.abs(edge.contrast) < Math.abs(opposite.contrast) * 0.6);
          if ((thickness <= 4.5 && followsGrid(at)) || printedEdge(a, b) || printedEdge(b, a)) continue;
        }
        const direction = Math.sign(a.contrast);
        const start = Math.max(a.from, b.from), end = Math.min(a.to, b.to);
        const inset = Math.min(3, Math.floor(thickness / 3));
        let good = 0, core = 0, total = 0, samples = 0;
        const step = Math.max(1, Math.floor(common / 64));
        for (let i = start; i < end; i += step) {
          const base = i * stride;
          const inside = (gray[base + (a.at + inset) * jump]! + gray[base + (b.at - 1 - inset) * jump]!
            + gray[base + Math.floor(at) * jump]!) / 3;
          const before = gray[base + (a.at - 2) * jump]!;
          const after = gray[base + (b.at + 1) * jump]!;
          const difference = Math.min((inside - before) * direction, (inside - after) * direction);
          const center = gray[base + Math.floor(at) * jump]!;
          if (Math.min((center - before) * direction, (center - after) * direction) >= 8) core++;
          if (difference >= 8) { good++; total += difference; }
          samples++;
        }
        const coverage = good / samples;
        if (coverage < (grid ? 0.76 : 0.47) || core / samples < (grid ? 0.72 : 0.38)) continue;
        const contrast = Math.min(1, total / samples / 58);
        const extent = Math.min(1, common / cell / 3.5);
        const score = 0.26 * coverage + 0.16 * (a.density + b.density) / 2 + 0.23 * contrast
          + 0.22 * extent + 0.13 * Math.min(1, thickness / cell / 0.15);
        candidates.push({ at, from: start, to: end, score: score * Math.min(1, 0.56 + common / cell * 0.27), thickness });
      }
    }
  }
  const runs: Run[] = [];
  for (const candidate of candidates.sort((a, b) => (b.score - a.score) || length(b) - length(a))) {
    if (runs.some((run) => Math.abs(run.at - candidate.at) < Math.max(3, cell * 0.16, 0.68 * (run.thickness + candidate.thickness))
        && overlap(run, candidate) > Math.min(length(run), length(candidate)) * 0.48)) continue;
    runs.push(candidate);
    if (runs.length >= 220) break;
  }

  // Limited collinear joining bridges a crossing wall but leaves gaps wider
  // than a third of a cell unfilled for the GM to inspect.
  const merged: Run[] = [];
  for (const run of runs.sort((a, b) => a.from - b.from)) {
    const previous = merged.find((other) => Math.abs(run.at - other.at) <= Math.max(1.75, cell * 0.06)
      && overlap(other, run) >= -Math.min(cell * 0.36, Math.max(0.19 * cell, run.thickness + 2)));
    if (!previous) { merged.push(run); continue; }
    if (run.score > previous.score) {
      previous.at = run.at;
      previous.thickness = run.thickness;
      previous.score = run.score;
    }
    previous.to = Math.max(previous.to, run.to);
  }
  return merged;
}

function connectCorners(runs: Run[], perpendicular: Run[], cell: number) {
  for (const run of runs) for (const endpoint of ["from", "to"] as const) {
    let nearest = Infinity;
    let target = run[endpoint];
    for (const cross of perpendicular) {
      const tolerance = Math.min(cell * 0.37, Math.max(4, Math.max(cross.thickness, run.thickness) * 0.85));
      if (run.at < cross.from - tolerance || run.at > cross.to + tolerance) continue;
      const distance = Math.abs(run[endpoint] - cross.at);
      if (distance <= tolerance && distance < nearest) {
        nearest = distance;
        target = cross.at;
      }
    }
    run[endpoint] = target;
  }
}

/** An opening between two runs is a suggestion, never a closed door by default. */
function segments(runs: Run[], vertical: boolean, cell: number) {
  const result: TraceSegment[] = [];
  const add = (from: number, to: number, at: number, score: number, gap: boolean) => {
    const coordinates = vertical ? { x1: at, y1: from, x2: at, y2: to } : { x1: from, y1: at, x2: to, y2: at };
    result.push({ ...coordinates, score, gap });
  };
  for (const run of runs) {
    if (length(run) < cell * 0.55) continue;
    add(run.from, run.to, run.at, run.score, false);
    const next = runs.find((other) => other !== run && other.from >= run.to && Math.abs(other.at - run.at) <= Math.max(2, cell * 0.09));
    if (!next) continue;
    const gap = next.from - run.to;
    if (gap >= cell * 0.44 && gap <= cell * 2.65) {
      const score = Math.min(run.score, next.score);
      const points = vertical
        ? { x1: run.at, y1: run.to, x2: next.at, y2: next.from }
        : { x1: run.to, y1: run.at, x2: next.from, y2: next.at };
      result.push({ ...points, gap: true, score });
    }
  }
  return result;
}

export function detectSegments(gray: Uint8Array, width: number, height: number, cell: number, grid?: PrintedGrid): TraceSegment[] {
  const horizontal = wallRuns(gray, width, height, 1, width, cell, grid);
  const vertical = wallRuns(gray, height, width, width, 1, cell, grid);
  connectCorners(horizontal, vertical, cell);
  connectCorners(vertical, horizontal, cell);
  return [...segments(horizontal, false, cell), ...segments(vertical, true, cell)]
    .sort((a, b) => b.score - a.score).slice(0, 160);
}
