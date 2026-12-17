import type { VisionPoint } from "@open-tabletop/core";
import type { MapRaster } from "./analysis.js";

export interface TraceLight extends VisionPoint {
  color: string;
  score: number;
}

/**
 * Find compact coloured highlights with a surrounding glow. A flat token,
 * corner registration mark or bright text has a hard edge and no halo.
 */
export function detectLights({ pixels, width, height }: MapRaster, cell: number): TraceLight[] {
  const count = width * height;
  const bright = new Uint8Array(count);
  const queue = new Int32Array(count);
  const lights: TraceLight[] = [];
  for (let i = 0; i < count; i++) {
    const r = pixels[i * 4]!, g = pixels[i * 4 + 1]!, b = pixels[i * 4 + 2]!;
    const max = Math.max(r, g, b);
    if (pixels[i * 4 + 3]! >= 200 && max >= 218 && max - Math.min(r, g, b) > 70 && r + g + b > 350) bright[i] = 1;
  }
  const minArea = Math.max(5, cell * cell * 0.005);
  const colour = (v: number) => Math.min(255, Math.round(v * 0.84 + 41)).toString(16).padStart(2, "0");
  for (let seed = 0; seed < count; seed++) {
    if (!bright[seed]) continue;
    let area = 1, sx = 0, sy = 0;
    let r = 0, g = 0, b = 0;
    let minX = width, maxX = 0, minY = height, maxY = 0;
    queue[0] = seed;
    bright[seed] = 0;
    for (let k = 0; k < area; k++) {
      const i = queue[k]!;
      const x = i % width, y = Math.floor(i / width);
      minX = Math.min(x, minX);
      maxX = Math.max(x, maxX);
      minY = Math.min(y, minY);
      maxY = Math.max(y, maxY);
      sx += x + 0.5;
      sy += y + 0.5;
      r += pixels[4 * i]!;
      g += pixels[4 * i + 1]!;
      b += pixels[4 * i + 2]!;
      for (let ty = Math.max(y - 1, 0); ty <= Math.min(y + 1, height - 1); ty++) {
        for (let tx = Math.max(x - 1, 0); tx <= Math.min(x + 1, width - 1); tx++) {
          const j = ty * width + tx;
          if (bright[j]) { queue[area++] = j; bright[j] = 0; }
        }
      }
    }
    const span = Math.max(maxX - minX, maxY - minY) + 1;
    if (area < minArea || area > cell * cell * 2 || span > cell * 2.4 || area < span * span * 0.06) continue;
    const x = sx / area, y = sy / area;
    const channel = r > g && r > b ? 0 : g > b ? 1 : 2;
    const ring = (radius: number) => {
      let sum = 0, samples = 0, chroma = 0, coloured = 0;
      for (let i = 0; i < 32; i++) {
        const angle = i * Math.PI / 16;
        const tx = Math.floor(x + radius * Math.cos(angle)), ty = Math.floor(y + radius * Math.sin(angle));
        if (tx < 0 || tx >= width || ty < 0 || ty >= height) continue;
        const index = (ty * width + tx) * 4;
        const value = pixels[index + channel]!;
        sum += value;
        const saturation = value - Math.min(pixels[index]!, pixels[index + 1]!, pixels[index + 2]!);
        chroma += saturation;
        if (value > 65 && saturation > 17) coloured++;
        samples++;
      }
      return { value: sum / Math.max(1, samples), chroma: chroma / Math.max(1, samples), coverage: coloured / Math.max(1, samples) };
    };
    // A bright grid line crossing the flame can lengthen the component.
    // Base the first ring mostly on its area so the halo still falls inside.
    const radius = Math.max(2, Math.min(span * 0.78, 1.65 * Math.sqrt(area / Math.PI)));
    const near = ring(radius);
    const far = ring(radius + cell * 0.86);
    const falloff = Math.max(near.value - far.value, 0.8 * (near.chroma - far.chroma));
    if (falloff < 17 || near.value < 54 || near.value > 242 || near.chroma < far.chroma + 9 || near.coverage < 0.4) continue;
    const score = Math.min(1, falloff / 95) * 0.6 + Math.min(1, area / (minArea * 4)) * 0.4;
    lights.push({ x, y, score, color: "#" + colour(r / area) + colour(g / area) + colour(b / area) });
  }
  const accepted: TraceLight[] = [];
  for (const candidate of lights.sort((a, b) => b.score - a.score)) {
    if (!accepted.some((p) => Math.hypot(p.x - candidate.x, p.y - candidate.y) < cell * 0.76)) accepted.push(candidate);
    if (accepted.length === 48) break;
  }
  return accepted;
}
