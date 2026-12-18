export interface PrintedGrid {
  size: number;
  firstX: number;
  firstY: number;
  steps: number;
}

/** Accumulate thin light or dark ridges. A single high-contrast edge has a
 * neighbour on the same side, so it contributes no signal to a grid line. */
function gridProfile(gray: Uint8Array, length: number, count: number, stride: number, jump: number) {
  const result = new Float64Array(length);
  const skip = Math.max(1, Math.floor(count / 512));
  for (let j = 0; j < count; j += skip) {
    let k = j * jump + 2 * stride;
    for (let i = 2; i < length - 2; i++, k += stride) {
      const dl = gray[k]! - gray[k - 2 * stride]!;
      const dr = gray[k]! - gray[k + 2 * stride]!;
      if (dl * dr > 0) result[i] = result[i]! + Math.min(Math.abs(dl), Math.abs(dr));
    }
  }
  const sorted = result.slice().sort();
  const median = sorted[Math.floor(length / 2)]!;
  const spread = sorted[Math.floor(length * 0.75)]! - median;
  const threshold = median + Math.max(5 * Math.ceil(count / skip), spread * 5);
  const peaks: number[] = [];
  for (let i = 0; i < length; i++) {
    if (result[i]! < threshold) continue;
    const start = i;
    let sum = 0, moment = 0;
    while (i < length && result[i]! >= threshold) {
      const weight = result[i]! - median;
      sum += weight;
      moment += (i + 0.5) * weight;
      i++;
    }
    if (i - start <= 4) peaks.push(moment / sum);
  }
  return peaks;
}

interface Train { first: number; step: number; steps: number; matches: number }

/** Fit a line through peak positions indexed by cell. Allow missing lines
 * where scenery covers the printed grid, but reject irregular masonry. */
function fitTrain(peaks: number[], length: number): Train | undefined {
  if (peaks.length < 4 || peaks.length > 300) return;
  let best: Train | undefined;
  for (let i = 0; i < peaks.length - 1; i++) {
    for (let separation = 1; separation <= 3 && i + separation < peaks.length; separation++) {
      let first = peaks[i]!;
      let step = (peaks[i + separation]! - first) / separation;
      if (step < 7.5 || step > length / 3) continue;
      for (let pass = 0; pass < 2; pass++) {
        let n = 0, sx = 0, sy = 0, sxy = 0, sxx = 0;
        let start = Infinity, end = -Infinity;
        const tolerance = Math.min(pass ? 0.95 : 1.65, step * 0.12);
        for (const point of peaks) {
          const index = Math.round((point - first) / step);
          if (Math.abs(point - (first + index * step)) > tolerance || index === end) continue;
          start = Math.min(start, index);
          end = index;
          sx += index;
          sy += point;
          sxx += index * index;
          sxy += index * point;
          n++;
        }
        if (n < 4) break;
        step = (n * sxy - sx * sy) / (n * sxx - sx * sx);
        first = (sy - step * sx) / n;
        const steps = end - start;
        if (pass && n >= 0.72 * (steps + 1) && steps * step >= length * 0.48 && n > (best?.matches ?? 0)) {
          best = { first: first + start * step, step, matches: n, steps };
        }
      }
    }
  }
  return best;
}

function printedAxes(gray: Uint8Array, width: number, height: number) {
  const x = fitTrain(gridProfile(gray, width, height, 1, width), width);
  if (!x) return;
  const y = fitTrain(gridProfile(gray, height, width, width, 1), height);
  if (y) return { x, y };
}

/** A perspective-corrected crop has straight lines but an unknown aspect
 * ratio. Fit both axes independently and require a line at each cut edge. */
export function countPrintedSquares(gray: Uint8Array, width: number, height: number) {
  const axes = printedAxes(gray, width, height);
  if (!axes) return;
  function count({ matches, first, step }: Train, length: number) {
    const cells = Math.round(length / step);
    const aligned = (offset: number) => Math.abs(offset - Math.round(offset / step) * step) < Math.min(6, step * .15);
    if (matches >= (cells - 1) * .7 && aligned(first) && aligned(length - first)) return cells;
  }
  const columns = count(axes.x, width), rows = count(axes.y, height);
  if (columns && rows) return { columns, rows };
}

export function detectPrintedGrid(gray: Uint8Array, width: number, height: number): PrintedGrid | undefined {
  const axes = printedAxes(gray, width, height);
  if (!axes) return;
  const { x, y } = axes;
  if (Math.abs(x.step - y.step) > Math.max(0.22, Math.min(x.step, y.step) * 0.012)) return;
  const size = (x.step * x.matches + y.step * y.matches) / (x.matches + y.matches);
  // Centre the fitted grid about observed lines so tiny sampling errors
  // are spread over both ends of the map instead of accumulating at one end.
  return { size, firstX: x.first + (x.step - size) * x.steps / 2, firstY: y.first + (y.step - size) * y.steps / 2, steps: x.steps };
}
