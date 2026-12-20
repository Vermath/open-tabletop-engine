import type { RandomStream } from "./random.js";
import type { Theme } from "./themes.js";

/** The painter works entirely in grid cells. Browser and worker canvases
 * share these primitives, including the small-map export fallback. */
export type Painter = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Point = [number, number];
export type Fill = string | CanvasGradient;
export const tau = 2 * Math.PI;
export const ink = "#100e10";
export const gold = "#d3a75b";
export const wood = "#784832";
export const palettes = {
  cistern: { deep: "#161f20", stone: "#657269", edge: "#9e9277", trim: "#49574e", moss: "#64804a", cloth: "#7f352f", water: "#1ba998" },
  foundry: { deep: "#241a1d", stone: "#6b5952", edge: "#92847d", trim: "#433c40", moss: "#91613c", cloth: "#264c55", water: "#ea5a1e" },
  cloister: { deep: "#161927", stone: "#697086", edge: "#9d9cad", trim: "#42455c", moss: "#74658a", cloth: "#482f68", water: "#895bcb" },
} satisfies Record<Theme, Record<string, string>>;
export type Palette = typeof palettes[Theme];

export function tint(color: string, difference = 0, alpha = 1) {
  const rgb = parseInt(color.slice(1), 16);
  return `rgba(${(rgb >> 16) + difference},${(rgb >> 8 & 255) + difference},${(rgb & 255) + difference},${alpha})`;
}

export function path(ctx: Painter, points: Point[]) {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
}

export function polygon(ctx: Painter, points: Point[], color: Fill, outline?: string, weight = 0.035) {
  path(ctx, points);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  if (outline) { ctx.strokeStyle = outline; ctx.lineWidth = weight; ctx.stroke(); }
}

export function line(ctx: Painter, points: Point[], color: string, weight: number) {
  path(ctx, points);
  ctx.strokeStyle = color;
  ctx.lineWidth = weight;
  ctx.stroke();
}

export function circle(ctx: Painter, x: number, y: number, r: number, fill?: Fill, stroke?: string, weight = 0.035) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, tau);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = weight; ctx.stroke(); }
}

export function ring(sides: number, radius: number, rotation = 0): Point[] {
  return Array.from({ length: sides }, (_, i) => [Math.cos(i * tau / sides + rotation) * radius, Math.sin(i * tau / sides + rotation) * radius]);
}

export function haze(ctx: Painter, x: number, y: number, size: number, color: string, opacity: number) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, size);
  gradient.addColorStop(0, tint(color, 0, opacity));
  gradient.addColorStop(0.42, tint(color, 0, opacity * 0.47));
  gradient.addColorStop(1, tint(color, 0, 0));
  circle(ctx, x, y, size, gradient);
}

export function glow(ctx: Painter, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  haze(ctx, x, y, size, color, 0.54);
  haze(ctx, x, y, size * 0.42, color, 0.65);
  haze(ctx, x, y, size * 0.15, color, 0.9);
  ctx.restore();
}

/** Chipped corners and two bevels catch light on paving and masonry. */
export function block(ctx: Painter, random: RandomStream, x: number, y: number, w: number, h: number, base: string, shift = 0, relief = 1) {
  const corner = () => Math.min(w, h) * (0.01 + random.next() * 0.14);
  const a = corner(), b = corner(), c = corner(), d = corner();
  const p: Point[] = [
    [x + a, y], [x + w - b, y], [x + w, y + b], [x + w, y + h - c],
    [x + w - c, y + h], [x + d, y + h], [x, y + h - d], [x, y + a],
  ];
  polygon(ctx, p, tint(base, shift));
  line(ctx, [p[6]!, p[7]!, p[0]!, p[1]!], tint(base, shift + 26 * relief, 0.8), 0.028 * relief);
  line(ctx, p.slice(2, 6), tint(base, shift - 24 * relief, 0.86), 0.042 * relief);
}

export function rubble(ctx: Painter, random: RandomStream, x: number, y: number, size: number, base: string) {
  const shade = random.int(-36, 19);
  polygon(ctx, [[x - size, y], [x, y - size * 0.6], [x + size * 0.7, y + size * 0.3], [x - size * 0.55, y + size * 0.7]],
    tint(base, shade), tint(ink, 0, 0.6), 0.02);
  line(ctx, [[x - size, y], [x, y - size * 0.6], [x + size * 0.6, y]], tint(base, shade + 30), 0.02);
}
