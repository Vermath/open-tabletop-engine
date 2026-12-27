import { momentAreaOutline, momentImpactMs, type MapMoment, type MomentArea, type MomentLook, type MomentMark, type VisionPoint } from "@open-tabletop/core";
import { momentColors } from "./moment-colors.js";
import { fallDelayMs, strikeDelay } from "./moment-timing.js";
import { circle, clamp, ease, light, lightning, seeded, tau, type Brush } from "./spell-painter.js";

export { momentColors };
const shadow = "#0b0712";

const areaMs = 1250, markMs = 720, fallMs = 1100, restMs = 2400;

export function momentDurationMs(moment: MapMoment): number {
  const strikes = moment.kind === "bolt" ? strikeDelay(moment.marks.length - 1) : 0;
  const tail = moment.kind === "burst" ? areaMs : moment.kind === "arrive" ? 1300 : moment.kind === "glow" ? 1100 : moment.kind === "rest" ? restMs : markMs;
  return momentImpactMs(moment) + Math.max(0, strikes) + Math.max(tail, moment.marks.some(({ down }) => down) ? fallDelayMs + fallMs : 0);
}

type Random = () => number;
type Shades = readonly [string, string, string];
const along = (a: VisionPoint, b: VisionPoint, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export function streak(ctx: Brush, a: VisionPoint, b: VisionPoint, width: number, color: string, alpha: number) {
  ctx.globalAlpha = clamp(alpha);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

/** One small shape in the character of its damage type. `age` runs from 0 to 1. */
export function particle(ctx: Brush, look: MomentLook, [base, fine, white]: Shades, x: number, y: number, r: number, turn: number, age: number, alpha: number) {
  switch (look) {
    case "fire":
      light(ctx, x, y - age * r * 3, r * 2.6, base, alpha * .6);
      return circle(ctx, x, y - age * r * 3, r * .55 * (1 - age * .6), fine, alpha);
    case "frost":
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(turn);
      ctx.beginPath();
      ctx.moveTo(r * 2.1, 0);
      ctx.lineTo(0, r * .5);
      ctx.lineTo(-r * 1.6, 0);
      ctx.lineTo(0, -r * .5);
      ctx.closePath();
      ctx.globalAlpha = clamp(alpha * .85);
      ctx.fillStyle = fine;
      ctx.fill();
      ctx.lineWidth = r * .14;
      ctx.strokeStyle = white;
      ctx.stroke();
      ctx.restore();
      return;
    case "acid":
      return circle(ctx, x, y + age * age * r * 5, r * (.8 - age * .4), fine, alpha);
    case "poison":
      light(ctx, x, y - age * r * 2, r * 3, base, alpha * .5);
      return circle(ctx, x, y - age * r * 2, r * (.5 + age * .8), fine, alpha * .8, r * .16);
    case "life":
      ctx.globalAlpha = clamp(alpha);
      ctx.fillStyle = turn % 1 > .5 ? white : fine;
      ctx.fillRect(x - r * .25, y - age * r * 7 - r, r * .5, r * 2);
      ctx.fillRect(x - r, y - age * r * 7 - r * .25, r * 2, r * .5);
      return;
    case "necrotic":
      light(ctx, x, y - age * r * 4, r * 3, base, alpha * .8);
      return circle(ctx, x + Math.sin(turn + age * 6) * r, y - age * r * 4, r * .6, fine, alpha);
    case "steel": {
      const cos = Math.cos(turn), sin = Math.sin(turn);
      return streak(ctx, { x, y }, { x: x + cos * r * 2.4 * (1 - age), y: y + sin * r * 2.4 * (1 - age) }, r * .3, white, alpha);
    }
    case "radiant": {
      const cos = Math.cos(turn) * r * 2.2, sin = Math.sin(turn) * r * 2.2;
      streak(ctx, { x: x - cos, y: y - sin }, { x: x + cos, y: y + sin }, r * .28, fine, alpha * .9);
      return circle(ctx, x, y, r * .4, white, alpha);
    }
    default:
      light(ctx, x, y, r * 2.4, base, alpha * .55);
      circle(ctx, x, y, r * .5, white, alpha);
      return circle(ctx, x, y, r, fine, alpha * .7, r * .18);
  }
}

/** A blow lands: a flash, a shock ring and a spray that suits the damage. */
function impact(ctx: Brush, look: MomentLook, shades: Shades, at: VisionPoint, size: number, age: number, strong: boolean, random: Random) {
  if (age < 0 || age >= 1) return;
  const spread = ease(age), fade = 1 - age ** 1.6;
  const reach = size * (strong ? 1.15 : .8);
  light(ctx, at.x, at.y, reach * (.5 + spread * .7), shades[0], fade * .7);
  light(ctx, at.x, at.y, reach * .45, shades[2], (1 - age) ** 3);
  const rings = look === "thunder" ? 3 : look === "psychic" || strong ? 2 : 1;
  for (let i = 0; i < rings; i++) {
    const wave = clamp(spread - i * .22);
    if (wave) circle(ctx, at.x, at.y, reach * wave, shades[1], (1 - wave) * fade * 1.3, size * .035);
  }
  if (look === "lightning") {
    for (let i = 0; i < 3; i++) {
      const turn = random() * tau;
      lightning(ctx, at, { x: at.x + Math.cos(turn) * reach, y: at.y + Math.sin(turn) * reach }, size * .16, fade * (1 - age), random);
    }
  }
  const count = strong ? 20 : 13;
  for (let i = 0; i < count; i++) {
    const turn = (i + random() * .7) * tau / count;
    const distance = reach * (.25 + random() * .75) * spread;
    particle(ctx, look, shades, at.x + Math.cos(turn) * distance, at.y + Math.sin(turn) * distance, size * (.035 + random() * .035), turn, age, fade * (1 - random() * .3));
  }
}

/** Where a shot ends. A miss sails past the shoulder and keeps going. */
function landing(from: VisionPoint, { at, result, size }: MomentMark, seed: number): VisionPoint {
  if (result !== "miss") return at;
  const dx = at.x - from.x, dy = at.y - from.y, length = Math.hypot(dx, dy) || 1;
  const side = seed % 2 ? size * .75 : -size * .75;
  return { x: at.x + dx / length * size * 1.4 - dy / length * side, y: at.y + dy / length * size * 1.4 + dx / length * side };
}

function projectile(ctx: Brush, look: MomentLook, shades: Shades, from: VisionPoint, to: VisionPoint, t: number, cell: number, miss: boolean, random: Random) {
  if (t <= 0 || t > 1.35) return;
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (look === "lightning") return lightning(ctx, from, along(from, to, ease(clamp(t))), Math.min(cell * .7, length * .3), 1.2 - t * .8, random);
  if (look === "radiant") {
    const tip = along(from, to, ease(clamp(t))), tail = along(from, to, clamp(t - .55));
    for (const [width, color, alpha] of [[.34, shades[0], .3], [.16, shades[1], .7], [.06, shades[2], 1]] as const) {
      streak(ctx, tail, tip, cell * width, color, alpha * (1.35 - t));
    }
    return;
  }
  const arc = Math.min(cell * .8, length * .16);
  for (let i = 16; i >= 0; i--) {
    const at = t - i * .022;
    if (at < 0 || at > 1) continue;
    const p = along(from, to, at);
    p.y -= arc * Math.sin(Math.PI * at);
    const power = (1 - i / 17) * (miss && at > .8 ? (1 - at) * 5 : 1);
    light(ctx, p.x, p.y, cell * (.14 + power * .3), shades[0], power * .42);
    circle(ctx, p.x, p.y, cell * .1 * power, i ? shades[1] : shades[2], power);
  }
}

function arrow(ctx: Brush, shades: Shades, from: VisionPoint, to: VisionPoint, t: number, cell: number, miss: boolean) {
  if (t < 0) return;
  const head = along(from, to, Math.min(1, t));
  const turn = Math.atan2(to.y - from.y, to.x - from.x);
  // A hit stays stuck for a moment. A miss is already gone.
  const alpha = t <= 1 ? 1 : miss ? 0 : clamp(1 - (t - 1) / 1.4);
  if (!alpha) return;
  if (t <= 1) streak(ctx, along(from, to, clamp(t - .3)), head, cell * .05, shades[1], .4);
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.translate(head.x, head.y);
  ctx.rotate(turn);
  streak(ctx, { x: -cell * .62, y: 0 }, { x: -cell * .06, y: 0 }, cell * .05, "#c79a5c", alpha);
  ctx.fillStyle = shades[2];
  ctx.beginPath();
  ctx.moveTo(cell * .06, 0);
  ctx.lineTo(-cell * .1, cell * .065);
  ctx.lineTo(-cell * .1, -cell * .065);
  ctx.closePath();
  ctx.fill();
  for (const side of [-1, 1]) streak(ctx, { x: -cell * .68, y: side * cell * .08 }, { x: -cell * .56, y: 0 }, cell * .035, shades[1], alpha);
  ctx.restore();
}

/** A blade crosses the front of the target. A miss cuts the air short of it. */
function slash(ctx: Brush, shades: Shades, from: VisionPoint | undefined, { at, size, result }: MomentMark, ms: number, random: Random) {
  const facing = from && Math.hypot(at.x - from.x, at.y - from.y) > 1 ? Math.atan2(at.y - from.y, at.x - from.x) : random() * tau;
  const cuts = result === "critical" ? 2 : 1;
  for (let cut = 0; cut < cuts; cut++) {
    const t = (ms - cut * 120) / 420;
    if (t <= 0 || t >= 1) continue;
    const reach = result === "miss" ? size * .95 : size * .3;
    const flip = cut || random() > .5 ? -1 : 1;
    const x = at.x - Math.cos(facing) * (reach + size * .55), y = at.y - Math.sin(facing) * (reach + size * .55);
    const radius = size * .85, sweep = 2.3, front = ease(clamp(t * 1.9));
    const fade = 1 - t ** 2;
    for (let i = 0; i < 18; i++) {
      const p = front - i * .035;
      if (p < 0) break;
      const turn = facing + flip * (p - .5) * sweep;
      const next = facing + flip * (Math.max(0, p - .04) - .5) * sweep;
      const width = size * .15 * (1 - i / 18) * Math.sin(Math.PI * clamp(p * .9 + .08));
      const a = { x: x + Math.cos(turn) * radius, y: y + Math.sin(turn) * radius };
      const b = { x: x + Math.cos(next) * radius, y: y + Math.sin(next) * radius };
      streak(ctx, a, b, width * 2.4, shades[0], fade * .28);
      streak(ctx, a, b, width, i < 5 ? shades[2] : shades[1], fade * (result === "miss" ? .45 : .95));
    }
  }
}

export function rise(ctx: Brush, look: MomentLook, shades: Shades, { at, size }: MomentMark, age: number, random: Random) {
  if (age < 0 || age >= 1) return;
  const fade = Math.sin(Math.PI * clamp(age * .9 + .1));
  light(ctx, at.x, at.y, size * .95, shades[0], fade * .55);
  circle(ctx, at.x, at.y, size * (.35 + ease(age) * .4), shades[1], fade * .8, size * .03);
  circle(ctx, at.x, at.y, size * (.72 - ease(age) * .25), shades[2], fade * .35, size * .015);
  for (let i = 0; i < 14; i++) {
    const own = clamp(age * 1.5 - random() * .5);
    const turn = i * tau / 14 + random(), distance = size * (.15 + random() * .42);
    if (own > 0 && own < 1) {
      particle(ctx, look, shades, at.x + Math.cos(turn) * distance, at.y + Math.sin(turn) * distance - own * size * .3,
        size * .05, turn, own, Math.sin(Math.PI * own));
    }
  }
}

/** Something drops for good: the light drains inward and a few wisps leave. */
export function fall(ctx: Brush, { at, size }: MomentMark, age: number, random: Random) {
  if (age < 0 || age >= 1) return;
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  light(ctx, at.x, at.y, size * (1.25 - ease(age) * .4), shadow, .85 * (1 - age));
  ctx.restore();
  circle(ctx, at.x, at.y, size * Math.max(.05, 1.2 - ease(age) * 1.1), "#ff5a5f", (1 - age) * .9, size * .04);
  for (let i = 0; i < 6; i++) {
    const own = clamp(age * 1.35 - i * .06);
    if (!own || own >= 1) continue;
    const x = at.x + (random() - .5) * size * .8 + Math.sin(own * 5 + i) * size * .12;
    const y = at.y - own * size * 1.5;
    light(ctx, x, y, size * .24, "#8fa6c9", Math.sin(Math.PI * own) * .6);
    circle(ctx, x, y, size * .035, "#eef4ff", Math.sin(Math.PI * own) * .8);
  }
}

export function portal(ctx: Brush, shades: Shades, at: VisionPoint, size: number, age: number, inward: boolean, random: Random) {
  if (age < 0 || age >= 1) return;
  const fade = Math.sin(Math.PI * clamp(age * .92 + .08));
  light(ctx, at.x, at.y, size, shades[0], fade * .6);
  for (let i = 0; i < 26; i++) {
    const turn = i * tau / 26 + random() * .4 + age * (inward ? 5 : -3);
    const distance = size * (.25 + random() * .7) * (inward ? 1 - ease(age) : ease(age));
    circle(ctx, at.x + Math.cos(turn) * distance, at.y + Math.sin(turn) * distance * .8 - (inward ? 0 : age * size * .25),
      size * (.02 + random() * .035), i % 3 ? shades[1] : shades[2], fade);
  }
}

/** A summoning circle draws itself on the floor. */
function rune(ctx: Brush, shades: Shades, at: VisionPoint, size: number, age: number) {
  if (age < 0 || age >= 1) return;
  const drawn = ease(clamp(age * 2)), fade = 1 - clamp((age - .55) / .45) ** 2;
  light(ctx, at.x, at.y, size * 1.1, shades[0], fade * .5);
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(age * .9);
  ctx.strokeStyle = shades[1];
  ctx.globalAlpha = clamp(fade);
  ctx.lineWidth = size * .03;
  for (const radius of [.92, .74]) {
    ctx.beginPath();
    ctx.arc(0, 0, size * radius, 0, tau * drawn);
    ctx.stroke();
  }
  for (const side of [0, Math.PI]) {
    ctx.beginPath();
    for (let i = 0; i <= 3; i++) ctx.lineTo(Math.cos(side + i * tau / 3) * size * .74 * drawn, Math.sin(side + i * tau / 3) * size * .74 * drawn);
    ctx.stroke();
  }
  ctx.restore();
}

/** A small campfire: embers drift up under a crescent moon. */
function camp(ctx: Brush, at: VisionPoint, size: number, age: number, random: Random) {
  if (age < 0 || age >= 1) return;
  const fade = Math.sin(Math.PI * age);
  light(ctx, at.x, at.y + size * .3, size * (1.1 + Math.sin(age * 40) * .05), momentColors.fire[0], fade * .5);
  for (let i = 0; i < 16; i++) {
    const own = (age * 2 + random()) % 1;
    circle(ctx, at.x + (random() - .5) * size * .7 + Math.sin(own * 6 + i) * size * .06, at.y + size * .4 - own * size, size * .025 * (1 - own * .5),
      momentColors.fire[i % 3 ? 1 : 2], fade * Math.sin(Math.PI * own));
  }
  const x = at.x + size * .3, y = at.y - size * (.5 + age * .25);
  light(ctx, x, y, size * .45, momentColors.arcane[1], fade * .4);
  ctx.globalAlpha = clamp(fade);
  ctx.fillStyle = momentColors.radiant[2];
  ctx.beginPath();
  ctx.arc(x, y, size * .17, .3, Math.PI * 1.5);
  ctx.arc(x + size * .08, y - size * .06, size * .15, Math.PI * 1.35, .55, true);
  ctx.closePath();
  ctx.fill();
}

function outlinePath(area: MomentArea) {
  const path = new Path2D();
  const corners = momentAreaOutline(area);
  if (corners.length) {
    corners.forEach(({ x, y }, i) => i ? path.lineTo(x, y) : path.moveTo(x, y));
    path.closePath();
  } else path.arc(area.points[0]!.x, area.points[0]!.y, area.radius, 0, tau);
  return path;
}

/** The whole footprint fills from where the spell starts, so the table can see exactly what it covered. */
function blast(ctx: Brush, look: MomentLook, shades: Shades, area: MomentArea, from: VisionPoint | undefined, age: number, cell: number, random: Random) {
  if (age < 0 || age >= 1) return;
  const corners = momentAreaOutline(area);
  const centre = corners.length ? {
    x: corners.reduce((sum, p) => sum + p.x, 0) / corners.length, y: corners.reduce((sum, p) => sum + p.y, 0) / corners.length,
  } : area.points[0]!;
  const half = corners.length ? Math.max(...corners.map((p) => Math.hypot(p.x - centre.x, p.y - centre.y))) : area.radius;
  const near = from && Math.hypot(from.x - centre.x, from.y - centre.y) < half * 1.6;
  const origin = area.shape === "polygon" ? near ? from : centre : area.points[0]!;
  const reach = Math.max(half, ...corners.map((p) => Math.hypot(p.x - origin.x, p.y - origin.y)));
  const front = ease(clamp(age * 2.4)), fade = 1 - age ** 1.9;
  const path = outlinePath(area);
  ctx.save();
  ctx.clip(path);
  light(ctx, origin.x, origin.y, reach * (.2 + front * 1.15), shades[0], fade * .8);
  light(ctx, origin.x, origin.y, reach * front * .7, shades[1], (1 - age) ** 2 * .7);
  light(ctx, origin.x, origin.y, reach * .5 * front, shades[2], (1 - age) ** 4);
  for (let i = 0; i < (look === "thunder" ? 4 : 2); i++) {
    const wave = clamp(ease(clamp(age * 1.9)) - i * .16);
    if (wave) circle(ctx, origin.x, origin.y, reach * wave, shades[2], (1 - wave) * .9, cell * .09);
  }
  if (look === "lightning") {
    const end = area.shape === "line" ? area.points[1]! : undefined;
    for (let i = 0; i < (end ? 3 : 7); i++) {
      const turn = random() * tau;
      lightning(ctx, origin, end ?? { x: origin.x + Math.cos(turn) * reach, y: origin.y + Math.sin(turn) * reach }, cell * .8, (1 - age) ** 1.4, random);
    }
  }
  const count = Math.round(Math.min(64, 26 + half / cell * 5));
  for (let i = 0; i < count; i++) {
    const turn = random() * tau, distance = Math.sqrt(random()) * half;
    const x = centre.x + Math.cos(turn) * distance, y = centre.y + Math.sin(turn) * distance;
    // Each spark waits for the front to reach it.
    const own = clamp((age - Math.hypot(x - origin.x, y - origin.y) / reach * .3) / (.45 + random() * .25));
    const r = cell * (.08 + random() * .12);
    if (own > 0 && own < 1) particle(ctx, look, shades, x, y, r, turn, own, Math.sin(Math.PI * clamp(own * .8 + .2)));
  }
  ctx.restore();
  ctx.globalAlpha = clamp(fade * front);
  ctx.strokeStyle = shades[1];
  ctx.lineWidth = cell * .06;
  ctx.stroke(path);
}

/** Coordinates are scene pixels and `cell` is one grid square. `ms` counts from when the moment arrived. */
export function paintMoment(ctx: Brush, moment: MapMoment, seed: number, ms: number, cell: number) {
  const { kind, look, from, marks, areas } = moment;
  const shades = momentColors[look];
  const lands = momentImpactMs(moment);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  if (kind === "fizzle" && from && ms < markMs) {
    const age = ms / markMs;
    portal(ctx, momentColors.steel, from, cell * .8, age, true, seeded(seed));
    circle(ctx, from.x, from.y, cell * .6 * (1 - ease(clamp(age))), shades[1], 1 - age, cell * .04);
  }
  if (kind === "step" && from) portal(ctx, shades, from, cell, ms / 520, true, seeded(seed));
  for (const { at, size } of kind === "rest" ? marks : []) camp(ctx, at, size, ms / restMs, seeded(seed));
  for (const [index, area] of (areas ?? []).entries()) {
    const random = seeded(seed + index * 97);
    const centre = area.points[0]!;
    if (from && area.shape === "circle") projectile(ctx, look, shades, from, centre, ms / lands, cell, false, random);
    else light(ctx, centre.x, centre.y, cell * 1.2, shades[1], clamp(ms / lands) * (ms < lands ? .8 : 0));
    blast(ctx, look, shades, area, from, (ms - lands) / areaMs, cell, random);
  }
  for (const [index, mark] of marks.entries()) {
    const random = seeded(seed + 31 + index * 131);
    const start = kind === "bolt" ? strikeDelay(index) : 0;
    const age = (ms - start - lands) / markMs;
    const struck = mark.result === "hit" || mark.result === "critical";
    if (kind === "swing") slash(ctx, shades, from, mark, ms, random);
    if (from && kind === "shot") arrow(ctx, shades, from, landing(from, mark, seed), ms / lands, cell, mark.result === "miss");
    if (from && kind === "bolt" && ms > start) {
      projectile(ctx, look, shades, from, landing(from, mark, seed + index), (ms - start) / lands, cell, mark.result === "miss", random);
    }
    if (kind === "rest") continue;
    if (kind === "step") portal(ctx, shades, mark.at, mark.size, age * 1.2, false, random);
    else if (kind === "arrive") {
      rune(ctx, shades, mark.at, mark.size * 1.1, ms / 1300);
      rise(ctx, look, shades, mark, (ms - 200) / 1000, random);
    } else if (mark.result === "heal" || mark.result === "touch") rise(ctx, look, shades, mark, ms / 1100, random);
    else if (struck) impact(ctx, look, shades, mark.at, mark.size, age, mark.result === "critical", random);
    if (mark.down) fall(ctx, mark, (ms - start - lands - fallDelayMs) / fallMs, random);
  }
  ctx.restore();
}
