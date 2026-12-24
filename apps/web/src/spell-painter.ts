import type { MapCast, MapEffect, VisionPoint } from "@open-tabletop/core";

// Linear time, fixed particle counts and a stable seed. The same bolt forks in
// the same direction on each screen, regardless of DPR or animation rate.
export const castColors = {
  fire: ["#ff5424", "#ffb64f", "#fff1bb"],
  frost: ["#3288ff", "#80eaff", "#efffff"],
  lightning: ["#8271ff", "#cfbaff", "#f6ffff"],
  bloom: ["#0ca986", "#80efb2", "#e5ffb8"],
  void: ["#8226d9", "#ed96ff", "#fff3fc"],
} satisfies Record<MapEffect, [string, string, string]>;

export const tau = 2 * Math.PI;
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const ease = (x: number) => 1 - (1 - x) ** 3;
export type Brush = CanvasRenderingContext2D;

export function light(ctx: Brush, x: number, y: number, radius: number, color: string, alpha: number) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, color + "00");
  ctx.globalAlpha = clamp(alpha);
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

export function circle(ctx: Brush, x: number, y: number, radius: number, color: string, alpha: number, width = 0) {
  ctx.globalAlpha = clamp(alpha);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, tau);
  if (width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.fill();
  }
}

export function castSeed(id: string) {
  let seed = 1;
  for (const char of id) seed = (Math.imul(31, seed) + char.charCodeAt(0)) >>> 0;
  return seed;
}

/** The same seed always gives the same numbers, so every screen draws the same shape. */
export function seeded(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function lightning(ctx: Brush, start: VisionPoint, end: VisionPoint, spread: number, amount: number, random: () => number) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const [base, fine, white] = castColors.lightning;
  const count = 18;
  const branches = new Path2D();
  const bolt = new Path2D();
  bolt.moveTo(start.x, start.y);
  for (let i = 1; i <= count; ++i) {
    const t = i / count;
    const a = spread * Math.sin(Math.PI * t);
    const x = start.x + t * dx + (random() - .5) * a;
    const y = start.y + t * dy + (random() - .5) * a;
    bolt.lineTo(x, y);
    if (i % 4 !== 1) continue;
    const fork = (random() > .5 ? 1 : -1) * a;
    branches.moveTo(x, y);
    branches.lineTo(x + fork * .28, y - a * .28);
    branches.lineTo(x + fork * .55, y - a * .25);
    branches.lineTo(x + fork, y - a * .7);
  }
  ctx.lineJoin = "round";
  for (const [width, color, opacity] of [[.45, base, .18], [.17, fine, .5], [.055, white, .96]] as const) {
    ctx.lineWidth = width * spread;
    ctx.globalAlpha = clamp(amount * opacity);
    ctx.strokeStyle = color;
    ctx.stroke(bolt);
    ctx.lineWidth *= .48;
    ctx.stroke(branches);
  }
}

/** Coordinates are in scene pixels. Size is a bounded reference radius. */
export function paintSpell(ctx: Brush, cast: MapCast, seed: number, progress: number, size: number) {
  const { effect, from, to } = cast;
  const [base, fine, white] = castColors[effect];
  const random = seeded(seed);
  const dx = to.x - from.x, dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const flight = length < 1 ? 0 : effect === "lightning" ? .12 : .32;
  const age = clamp((progress - flight) / (1 - flight));
  const fade = 1 - age ** 1.75;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  if (effect === "lightning" && length > 0) {
    const t = ease(clamp(progress / flight));
    lightning(ctx, from, { x: from.x + t * dx, y: from.y + t * dy }, Math.min(size * .57, length * .32), 1 - ease(age), random);
  } else if (flight && progress < flight + .15) {
    const arc = Math.min(size * .85, length * .23);
    for (let i = 24; i >= 0; i--) {
      const t = (progress - .006 * i) / flight;
      if (t < 0 || t > 1) continue;
      const x = from.x + t * dx, y = from.y + t * dy - arc * Math.sin(Math.PI * t);
      const power = 1 - i / 25;
      light(ctx, x, y, size * (.06 + power * .18), base, power * .38);
      circle(ctx, x, y, size * .05 * power, i ? fine : white, power);
    }
  }
  if (progress < flight) { ctx.restore(); return; }
  ctx.translate(to.x, to.y);
  ctx.scale(size, size);
  const spread = ease(age);
  const radius = .12 + spread * .82;
  light(ctx, 0, 0, radius * 1.38, base, fade * .65);
  light(ctx, 0, 0, .13 + spread * .3, white, (1 - age) ** 2);
  circle(ctx, 0, 0, radius, fine, (1 - spread) * .95, .014);
  if (effect === "void") {
    ctx.save();
    ctx.rotate(-age * 2.4);
    ctx.scale(1, .54);
    for (let i = 0; i < 3; ++i) {
      ctx.rotate(2.1);
      ctx.beginPath();
      ctx.arc(0, 0, radius * .8, 0, 1.6);
      ctx.lineWidth = .036;
      ctx.globalAlpha = fade;
      ctx.strokeStyle = fine;
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalCompositeOperation = "source-over";
    circle(ctx, 0, 0, .36 * Math.sin(age * Math.PI), "#1a083c", fade);
    ctx.globalCompositeOperation = "lighter";
  }
  for (let i = 0; i < 38; ++i) {
    const jitter = random();
    const distance = .3 + random() * .85;
    const theta = (i + jitter * .6) * tau / 38 + (effect === "void" ? age * 4 : 0);
    const r = (effect === "void" ? 1 - age : spread) * distance;
    const x = Math.cos(theta) * r;
    const y = Math.sin(theta) * r + (effect === "fire" ? age * (age - jitter) * .55 : effect === "bloom" ? -.62 * age : 0);
    const opacity = clamp(1.3 - age * (1 + random() * .8)) * fade;
    const color = i % 3 ? fine : white;
    if (effect === "frost" && i % 2 === 0) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(theta);
      ctx.beginPath();
      ctx.moveTo(.17 * distance, 0);
      ctx.lineTo(-.035, .043);
      ctx.lineTo(-.16, 0);
      ctx.lineTo(-.035, -.043);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.globalAlpha = .7 * opacity;
      ctx.fill();
      ctx.strokeStyle = white;
      ctx.lineWidth = .007;
      ctx.stroke();
      ctx.restore();
    } else if (effect === "bloom" && i % 2 === 0) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(theta + age * 2);
      ctx.fillStyle = color;
      ctx.globalAlpha = .9 * opacity;
      ctx.beginPath();
      ctx.moveTo(-.08, 0);
      ctx.quadraticCurveTo(.01, -.082, .08, 0);
      ctx.quadraticCurveTo(-.02, .082, -.08, 0);
      ctx.fill();
      ctx.restore();
    } else {
      if (effect === "fire") light(ctx, x, y, .13 + .14 * jitter, base, opacity * .56);
      if (effect === "lightning" && i % 6 === 1) lightning(ctx, { x: 0, y: 0 }, { x, y }, .12, opacity, random);
      circle(ctx, x, y, .008 + jitter * .025, color, opacity);
      if (i % 5 === 0) {
        ctx.fillStyle = white;
        ctx.globalAlpha = opacity;
        ctx.fillRect(x - .008, y - .076, .016, .152);
        ctx.fillRect(x - .048, y - .008, .096, .016);
      }
    }
  }
  ctx.restore();
}
