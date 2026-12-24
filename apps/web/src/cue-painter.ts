import type { MomentLook, VisionPoint } from "@open-tabletop/core";
import { momentColors } from "./moment-colors.js";
import { fall, particle, portal, rise, streak } from "./moment-painter.js";
import { circle, clamp, ease, light, seeded, tau, type Brush } from "./spell-painter.js";
import type { CueKind, TableCue } from "./table-cues.js";

const gold = momentColors.radiant, dust = "#cdbb9a", smoke = "#9aa0ab";

export function cueDurationMs({ kind, squares = 0 }: Pick<TableCue, "kind" | "squares">): number {
  if (kind === "steps" || kind === "fly") return 700 + Math.min(900, squares * 90);
  return { level: 1900, roll: 1700, fall: 1100, afflict: 1000, recover: 1000, turn: 900 }[kind as string] ?? 850;
}
/** The frame to hold when motion is reduced. */
export const cueHeldMs = (cue: Pick<TableCue, "kind" | "squares">) => cueDurationMs(cue) * .42;

/** Two prints per square, one foot after the other, each fading where it fell. */
function trail(ctx: Brush, from: VisionPoint, to: VisionPoint, size: number, squares: number, ms: number, flying: boolean) {
  const travel = Math.min(900, squares * 90), length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const x = (to.x - from.x) / length, y = (to.y - from.y) / length;
  const count = Math.min(40, Math.max(2, Math.round(squares * 2)));
  for (let i = 0; i < count; i++) {
    const t = i / count, age = (ms - t * travel) / 700;
    if (age <= 0 || age >= 1) continue;
    const side = (i % 2 ? 1 : -1) * size * (flying ? .32 : .13);
    const at = { x: from.x + (to.x - from.x) * t - y * side, y: from.y + (to.y - from.y) * t + x * side };
    if (flying) streak(ctx, at, { x: at.x - x * size * .4, y: at.y - y * size * .4 }, size * .03, "#e8f2ff", (1 - age) * .6);
    else {
      light(ctx, at.x, at.y, size * (.1 + age * .16), dust, (1 - age) * .5);
      ctx.save();
      ctx.translate(at.x, at.y);
      ctx.rotate(Math.atan2(y, x));
      ctx.scale(1.7, 1);
      circle(ctx, 0, 0, size * .045, "#fff3d8", (1 - age) * .75);
      ctx.restore();
    }
  }
}

/** A closed or open padlock. */
function padlock(ctx: Brush, { x, y }: VisionPoint, size: number, age: number, open: boolean) {
  const alpha = clamp((1 - age) * 2.2), r = size * .16;
  light(ctx, x, y, size * .7, gold[0], alpha * .4);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = gold[1];
  ctx.lineWidth = r * .35;
  ctx.beginPath();
  const lift = open ? r * .7 * ease(clamp(age * 4)) : r * .7 * (1 - ease(clamp(age * 4)));
  ctx.arc(x, y - r * .5 - lift, r * .65, Math.PI, 0);
  ctx.stroke();
  ctx.fillStyle = gold[1];
  ctx.fillRect(x - r, y - r * .4, r * 2, r * 1.5);
}

function dustRing(ctx: Brush, at: VisionPoint, size: number, age: number, color: string, count: number, random: () => number) {
  for (let i = 0; i < count; i++) {
    const turn = i * tau / count + random() * .3, reach = size * (.45 + ease(age) * (.25 + random() * .3));
    light(ctx, at.x + Math.cos(turn) * reach, at.y + Math.sin(turn) * reach, size * (.08 + age * .12), color, (1 - age) * .55);
  }
}

function burst(ctx: Brush, look: MomentLook, at: VisionPoint, size: number, age: number, count: number, random: () => number) {
  const shades = momentColors[look];
  light(ctx, at.x, at.y, size * .7, shades[0], (1 - age) * .5);
  for (let i = 0; i < count; i++) {
    const turn = i * tau / count + random() * .5, reach = size * (.2 + random() * .55) * ease(age);
    particle(ctx, look, shades, at.x + Math.cos(turn) * reach, at.y + Math.sin(turn) * reach, size * .05, turn, age, 1 - age);
  }
}

/** The total rises off whoever rolled it, like a coin tossed onto the table. */
function total(ctx: Brush, { at, size = 1, text = "", tone }: TableCue, ms: number, cell: number) {
  const age = ms / 1700, pop = ease(clamp(ms / 200)), alpha = clamp((1 - age) * 3);
  const x = at!.x, y = at!.y - size * .62 - cell * .18 * ease(age), r = cell * .36 * pop;
  const color = tone === "crit" ? gold[1] : tone === "fumble" ? "#ff8a80" : "#f6ead6";
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.beginPath();
  for (let i = 0; i < 6; i++) ctx.lineTo(x + Math.sin(i * tau / 6) * r, y - Math.cos(i * tau / 6) * r);
  ctx.closePath();
  ctx.globalAlpha = alpha * .9;
  ctx.fillStyle = "#1c1420";
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = cell * .03;
  ctx.stroke();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = `700 ${Math.max(1, r * (text.length > 2 ? .72 : .95))}px "Alegreya Variable", Georgia, serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + r * .06);
  ctx.restore();
  if (tone === "crit") circle(ctx, x, y, r * (1 + ease(age) * 1.4), gold[1], (1 - age) * .8, cell * .03);
}

type Sketch = (ctx: Brush, at: VisionPoint, size: number, age: number, random: () => number) => void;
const spark = (look: MomentLook, count = 12): Sketch => (ctx, at, size, age, random) => burst(ctx, look, at, size, age, count, random);
const chevrons = (up: boolean): Sketch => (ctx, at, size, age) => {
  for (let i = 0; i < 3; i++) {
    const own = clamp(age * 1.5 - i * .15), y = at.y + (up ? -1 : 1) * size * (own * .8 - .3), w = size * .22;
    for (const side of [-1, 1]) streak(ctx, { x: at.x + side * w, y: y + (up ? w : -w) * .7 }, { x: at.x, y }, size * .05, "#cfe4ff", Math.sin(Math.PI * own) * .9);
  }
};
const door = (opening: boolean): Sketch => (ctx, at, size, age, random) => {
  light(ctx, at.x, at.y, size * (opening ? .5 + ease(age) * .8 : 1.1 - ease(age) * .8), gold[0], (1 - age) * .75);
  circle(ctx, at.x, at.y, size * (opening ? ease(age) * .8 : .8 - ease(age) * .7), gold[1], (1 - age) * .8, size * .04);
  dustRing(ctx, at, size * .6, age, dust, 8, random);
};
const pulse = (color: string): Sketch => (ctx, at, size, age) => {
  for (const wait of [0, .3]) {
    const own = clamp((age - wait) * 1.6);
    if (own > 0 && own < 1) circle(ctx, at.x, at.y, size * (.35 + ease(own) * .45), color, 1 - own, size * .06);
  }
  light(ctx, at.x, at.y, size * .7, color, (1 - age) * .5);
};

const sketches: Partial<Record<CueKind, Sketch>> = {
  rise: chevrons(true), descend: chevrons(false), open: door(true), close: door(false),
  lock: (ctx, at, size, age) => padlock(ctx, at, size, age, false),
  unlock: (ctx, at, size, age) => padlock(ctx, at, size, age, true),
  place: (ctx, at, size, age, random) => {
    circle(ctx, at.x, at.y, size * (.5 + ease(age) * .35), gold[1], (1 - age) * .7, size * .035);
    dustRing(ctx, at, size, age, dust, 14, random);
  },
  leave: (ctx, at, size, age, random) => dustRing(ctx, { x: at.x, y: at.y - age * size * .3 }, size * .7, age, smoke, 14, random),
  light: spark("fire", 14),
  douse: (ctx, at, size, age, random) => {
    for (let i = 0; i < 5; i++) light(ctx, at.x + (random() - .5) * size * .3, at.y - age * size * (.5 + random() * .5), size * (.12 + age * .2), smoke, (1 - age) * .4);
  },
  afflict: (ctx, at, size, age, random) => portal(ctx, momentColors.necrotic, at, size * .85, age, true, random),
  recover: (ctx, at, size, age, random) => portal(ctx, momentColors.life, at, size * .85, age, false, random),
  steady: pulse(momentColors.life[1]), slip: pulse("#ff5a5f"),
  fall: (ctx, at, size, age, random) => fall(ctx, { at, size, result: "hit" }, age, random),
  level: (ctx, at, size, age, random) => {
    const fade = Math.sin(Math.PI * clamp(age * .95 + .05));
    for (let i = 0; i < 10; i++) {
      const turn = i * tau / 10 + age * .8;
      streak(ctx, { x: at.x + Math.cos(turn) * size * .5, y: at.y + Math.sin(turn) * size * .5 },
        { x: at.x + Math.cos(turn) * size * (.6 + ease(age) * .7), y: at.y + Math.sin(turn) * size * (.6 + ease(age) * .7) }, size * .05, gold[1], fade * .8);
    }
    rise(ctx, "radiant", gold, { at, size: size * 1.2, result: "touch" }, age, random);
  },
  pickup: spark("radiant"), coins: spark("radiant", 18), equip: spark("steel"), use: spark("life"),
  power: (ctx, at, size, age, random) => rise(ctx, "arcane", momentColors.arcane, { at, size, result: "touch" }, age, random),
  turn: (ctx, at, size, age) => circle(ctx, at.x, at.y, size * (1.15 - ease(age) * .55), gold[1], Math.sin(Math.PI * age) * .9, size * .05),
};

/** `ms` counts from when the change was noticed. Coordinates are scene pixels. */
export function paintCue(ctx: Brush, cue: TableCue, seed: number, ms: number, cell: number) {
  const lasts = cueDurationMs(cue), { kind, at, from, size = cell, squares = 0 } = cue;
  if (!at || ms < 0 || ms >= lasts) return;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  if (kind === "roll") total(ctx, cue, ms, cell);
  else if (from) trail(ctx, from, at, size, squares, ms, kind === "fly");
  else sketches[kind]?.(ctx, at, size, ms / lasts, seeded(seed));
  ctx.restore();
}
