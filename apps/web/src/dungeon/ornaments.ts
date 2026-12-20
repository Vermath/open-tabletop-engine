import {
  block, circle, glow, gold, haze, ink, line, palettes, polygon, ring, rubble, tau, tint, wood,
  type Painter, type Palette, type Point,
} from "./ink.js";
import type { DungeonPlan, Room } from "./plan.js";
import { randomStream, type RandomStream } from "./random.js";
import { themes } from "./themes.js";

function rug(ctx: Painter, palette: Palette, w: number, h: number, random: RandomStream) {
  ctx.fillStyle = palette.cloth;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = tint(gold, 0, 0.68);
  for (const inset of [0.09, 0.22]) {
    ctx.lineWidth = inset / 3;
    ctx.strokeRect(inset - w / 2, inset - h / 2, w - 2 * inset, h - 2 * inset);
  }
  for (let x = -w / 2; x < w / 2; x += 0.11) for (const sign of [-1, 1]) {
    line(ctx, [[x, sign * h / 2], [x + 0.02, sign * (h / 2 + random.next() * 0.17)]], tint(gold, -15, 0.8), 0.044);
  }
  for (const [x, y] of [[1, 1], [-1, -1], [-1, 1], [1, -1]] as const) {
    const a = (w / 2 - 0.38) * x, b = (h / 2 - 0.38) * y;
    polygon(ctx, [[a, b + 0.1], [a + 0.1, b], [a, b - 0.1], [a - 0.1, b]], gold);
  }
}

function steps(ctx: Painter, palette: Palette, random: RandomStream) {
  ctx.fillStyle = tint(ink, 0, 0.75);
  ctx.fillRect(-1.75, -1.8, 3.5, 3.6);
  for (let i = 0; i < 9; i++) {
    block(ctx, random, -1.43, 1.35 - 0.39 * i, 2.86, 0.34, palette.edge, -98 + 10 * i, 1.14);
    if (i % 2 === 1) line(ctx, [[-0.3, 1.54 - 0.39 * i], [0, 1.43 - 0.39 * i], [0.3, 1.54 - 0.39 * i]], tint(gold, 0, 0.76), 0.036);
  }
  for (const sign of [-1, 1]) {
    block(ctx, random, 1.61 * sign - 0.16, -1.88, 0.32, 3.76, palette.edge, -14, 1.3);
    for (const y of [-1.8, 1.8]) circle(ctx, sign * 1.61, y, 0.19, palette.trim, gold, 0.05);
  }
}

function compass(ctx: Painter, radius: number, palette: Palette) {
  ctx.save();
  ctx.scale(radius, radius);
  circle(ctx, 0, 0, 1, tint(palette.trim, 3, 0.89), tint(gold, -36), 0.048);
  circle(ctx, 0, 0, 0.95, undefined, tint(gold, 14), 0.009);
  circle(ctx, 0, 0, 0.82, palette.stone, tint(gold, -14), 0.024);
  for (let i = 0; i < 48; i++) {
    ctx.rotate(tau / 48);
    line(ctx, [[0, 0.856], [0, i % 6 ? 0.89 : 0.93]], gold, i % 6 ? 0.012 : 0.026);
  }
  for (let i = 0; i < 8; i++) {
    ctx.rotate(tau / 8);
    const outer = i % 2 ? 0.78 : 0.58;
    polygon(ctx, [[0, outer], [0.115, 0.24], [0, 0.03]], gold, palette.deep, 0.014);
    polygon(ctx, [[0, outer], [-0.115, 0.24], [0, 0.03]], palette.trim, palette.deep, 0.014);
  }
  circle(ctx, 0, 0, 0.15, palette.deep, gold, 0.022);
  polygon(ctx, ring(4, 0.095), tint(gold, 20));
  ctx.restore();
}

function crossing(ctx: Painter, plan: DungeonPlan, radius: number) {
  const palette = palettes[plan.theme];
  if (plan.theme === "cistern") { compass(ctx, radius, palette); return; }
  ctx.save();
  ctx.scale(radius, radius);
  circle(ctx, 0, 0, 1, palette.trim, ink, 0.03);
  if (plan.theme === "foundry") {
    circle(ctx, 0, 0, 0.94, palette.deep, tint(palette.edge, 16), 0.05);
    for (let i = 0; i < 24; i++) {
      ctx.rotate(tau / 24);
      if (!(i % 3)) line(ctx, [[0, 0], [0, 0.64]], tint(gold, -85), 0.12);
      polygon(ctx, [[-0.07, 0.68], [0.07, 0.68], [0.04, 0.86], [-0.04, 0.86]], tint(gold, -32), ink, 0.02);
    }
    circle(ctx, 0, 0, 0.62, undefined, tint(gold, -42), 0.18);
    circle(ctx, 0, 0, 0.55, undefined, gold, 0.02);
    for (const [x, y] of ring(16, 0.63)) circle(ctx, x, y, 0.036, tint(palette.edge, 16), ink, 0.012);
    polygon(ctx, ring(8, 0.304, Math.PI / 8), palette.edge, ink, 0.052);
    polygon(ctx, ring(8, 0.21, Math.PI / 8), ink, gold, 0.024);
    for (const [x, y] of ring(5, 0.1)) circle(ctx, x, y, 0.036, "#f78438");
    glow(ctx, 0, 0, 0.52, palette.water);
  } else {
    const silver = "#d7e8f6";
    circle(ctx, 0, 0, 0.95, palette.deep, silver, 0.017);
    for (const radius of [0.49, 0.75, 0.79]) circle(ctx, 0, 0, radius, undefined, tint(silver, -43), 0.009);
    for (let i = 0; i < 12; i++) {
      ctx.rotate(tau / 12);
      const r = i % 3 ? 0.67 : 0.9;
      polygon(ctx, [[0, r - 0.16], [0.046, r], [0, r + 0.06], [-0.046, r]], silver);
      circle(ctx, 0.2, 0.84, 0.014, silver);
    }
    circle(ctx, 0, 0, 0.39, silver);
    circle(ctx, 0.13, -0.1, 0.337, palette.deep);
    glow(ctx, 0, 0, 0.72, palette.water);
  }
  ctx.restore();
}

function pool(ctx: Painter, radius: number, palette: Palette, random: RandomStream, hot: boolean) {
  const sides = 16;
  polygon(ctx, ring(sides, radius + 0.27), palette.trim, ink, 0.13);
  for (let i = 0; i < sides; i++) {
    ctx.rotate(tau / sides);
    polygon(ctx, [[radius, 0], [radius + 0.29, 0], [(radius + 0.29) * 0.924, (radius + 0.29) * 0.383],
      [radius * 0.924, radius * 0.383]], tint(palette.edge, random.int(-21, 9)), palette.trim, 0.042);
  }
  const water = ctx.createRadialGradient(-0.28, -0.23, 0.01, 0, 0, radius);
  water.addColorStop(0, hot ? "#ffbb45" : tint(palette.water, -38));
  water.addColorStop(0.57, palette.water);
  water.addColorStop(1, tint(palette.water, -72));
  polygon(ctx, ring(sides, radius), water, palette.deep, 0.075);
  for (let i = 0; i < 80; i++) {
    const angle = random.next() * tau;
    const r = (0.16 + random.next() * 0.78) * radius;
    ctx.beginPath();
    ctx.arc(0, 0, r, angle, angle + random.next() * 0.64);
    ctx.lineWidth = random.next() * 0.046;
    ctx.strokeStyle = tint(hot ? "#ffdf6b" : palette.water, random.int(-70, 100), 0.68);
    ctx.stroke();
  }
  for (let i = 0; i < 17; i++) {
    const r = random.next() * radius * 0.91;
    const a = random.next() * tau;
    circle(ctx, r * Math.sin(a), r * Math.cos(a), random.next() * 0.08, tint(palette.water, 120, 0.74));
  }
}

function study(ctx: Painter, palette: Palette, random: RandomStream) {
  rug(ctx, palette, 4.7, 3.2, random);
  ctx.rotate(-0.13);
  haze(ctx, 0.13, 0.38, 2.1, ink, 0.86);
  ctx.fillStyle = ink;
  ctx.fillRect(-1.62, -0.82, 3.24, 1.64);
  for (let i = 0; i < 5; i++) block(ctx, random, -1.56, -0.77 + 0.31 * i, 3.12, 0.28, wood, random.int(-6, 15));
  ctx.fillStyle = "#cfb888";
  ctx.fillRect(-0.69, -0.52, 1.37, 1.01);
  for (const x of [-0.69, 0.69]) block(ctx, random, x - 0.055, -0.56, 0.11, 1.09, "#dec491", 3);
  const latitude: Point[] = Array.from({ length: 11 }, (_, i) => [i / 10 - 0.5, 0.31 * Math.sin(i * 0.9) + random.next() * 0.13]);
  line(ctx, latitude, palette.trim, 0.04);
  for (const x of [-1.19, 1.19]) {
    block(ctx, random, x - 0.21, -0.42, 0.42, 0.68, palette.cloth, random.int(-10, 10));
    for (const y of [-0.33, 0.18]) line(ctx, [[x - 0.2, y], [x + 0.2, y]], gold, 0.038);
  }
  circle(ctx, 1.1, 0.51, 0.12, ink, gold);
}

function store(ctx: Painter, random: RandomStream) {
  for (const [x, y] of [[-1.3, -0.6], [-0.5, -1.26], [0.2, -0.48], [1.2, 0.05], [-1.2, 0.58]] as const) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(random.next() * 0.7 - 0.35);
    haze(ctx, 0.12, 0.18, 0.96, ink, 0.9);
    if (random.next() < 0.42) {
      circle(ctx, 0, 0, 0.45, tint(wood, 16), ink, 0.09);
      circle(ctx, 0, 0, 0.36, undefined, tint(gold, -14), 0.04);
      for (const offset of [-0.16, 0.12]) line(ctx, [[-0.31, offset], [0.31, offset]], tint(wood, -38), 0.035);
    } else {
      block(ctx, random, -0.46, -0.46, 0.92, 0.92, wood, 14, 1.3);
      ctx.strokeStyle = tint(wood, -17);
      ctx.lineWidth = 0.085;
      ctx.strokeRect(-0.34, -0.34, 0.68, 0.68);
      for (const sign of [-1, 1]) line(ctx, [[-0.36, 0.36 * sign], [0.36, -0.36 * sign]], tint(gold, -28), 0.075);
    }
    ctx.restore();
  }
}

function memorials(ctx: Painter, palette: Palette, random: RandomStream) {
  for (const x of [-1.5, 1.5]) {
    haze(ctx, x + 0.13, 0.24, 1.86, ink, 0.8);
    block(ctx, random, x - 0.69, -1.48, 1.38, 2.96, palette.trim, 3, 1.3);
    block(ctx, random, x - 0.56, -1.35, 1.12, 2.7, palette.edge, -2, 1.32);
    ctx.strokeStyle = tint(palette.trim, -17);
    ctx.lineWidth = 0.035;
    ctx.strokeRect(x - 0.43, -1.2, 0.86, 2.4);
    for (const i of [-1, 1]) for (const j of [-1, 1]) circle(ctx, x + i * 0.43, j * 1.2, 0.064, gold, palette.trim);
    polygon(ctx, [[x, 1], [x - 0.09, 0.6], [x - 0.1, -0.61], [x + 0.1, -0.61], [x + 0.09, 0.6]], palette.trim, ink);
    line(ctx, [[x, -0.58], [x, -0.98]], tint(gold, -12), 0.11);
    line(ctx, [[x - 0.32, -0.54], [x + 0.32, -0.54]], gold, 0.11);
    circle(ctx, x, -1, 0.13, tint(gold, 2), palette.trim);
  }
}

function garden(ctx: Painter, plan: DungeonPlan, radius: number, random: RandomStream) {
  const palette = palettes[plan.theme];
  haze(ctx, 0, 0, radius + 0.6, palette.deep, 0.9);
  for (let i = 0; i < 68; i++) {
    const a = random.next() * tau;
    const r = random.next() * radius;
    const x = r * Math.cos(a), y = r * Math.sin(a);
    const color = tint(palette.moss, random.int(-45, 19));
    const size = 0.22 + random.next() * 0.32;
    if (plan.theme === "foundry") {
      // Cracking sulphur caps with pale hot cores.
      circle(ctx, x, y + 0.04, size * 0.7, palette.deep);
      circle(ctx, x, y, size * 0.65, color, tint(gold, -22), 0.025);
      circle(ctx, x - 0.05, y - 0.04, size * 0.24, tint(gold, 28));
    } else {
      for (let j = 0; j < 6; j++) {
        const angle = a + tau * j / 6;
        const dx = Math.cos(angle) * size, dy = Math.sin(angle) * size;
        polygon(ctx, [[x, y], [x + dx / 2 - dy * 0.23, y + dy / 2 + dx * 0.23], [x + dx, y + dy],
          [x + dx / 2 + dy * 0.14, y + dy / 2 - dx * 0.14]], color, tint(palette.deep, 0, 0.75), 0.018);
        line(ctx, [[x, y], [x + dx * 0.79, y + dy * 0.79]], tint(palette.moss, 38, 0.8), 0.019);
      }
    }
    if (i % 4 === 0) rubble(ctx, random, x, y, 0.16, palette.edge);
    if (i % 6 === 0) {
      circle(ctx, x, y, 0.122, themes[plan.theme].magic, palette.trim);
      glow(ctx, x, y, 0.6, themes[plan.theme].magic);
    }
  }
}

function altar(ctx: Painter, palette: Palette, random: RandomStream, magic: string) {
  rug(ctx, palette, 3.5, 4.5, random);
  for (let i = 0; i < 3; i++) {
    polygon(ctx, ring(8, 1.56 - 0.29 * i, Math.PI / 8), tint(palette.edge, -29 + 9 * i), ink, 0.09);
    polygon(ctx, ring(8, 1.47 - 0.29 * i, Math.PI / 8), tint(palette.trim, 18), tint(gold, -13), 0.04);
  }
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    circle(ctx, 0, 0.75, 0.06, gold);
    polygon(ctx, [[0, 0], [0, 0.54], [0.38, 0.38]], tint(magic, random.int(-90, 8)), tint(gold, 20), 0.026);
  }
  circle(ctx, 0, 0, 0.13, tint(magic, 100));
}

function decorate(ctx: Painter, plan: DungeonPlan, room: Room) {
  const palette = palettes[plan.theme];
  const random = randomStream(plan.seed + "/room/" + room.number);
  ctx.save();
  ctx.translate(room.x + room.w / 2, room.y + room.h / 2);
  const radius = Math.min(room.w, room.h);
  switch (room.role) {
    case "entry": steps(ctx, palette, random); break;
    case "hall": crossing(ctx, plan, radius * 0.317); break;
    case "pool": pool(ctx, radius * 0.29, palette, random, plan.theme === "foundry"); break;
    case "study": study(ctx, palette, random); break;
    case "stores": store(ctx, random); break;
    case "tombs": memorials(ctx, palette, random); break;
    case "chapel":
      rug(ctx, palette, Math.min(5, room.w - 1), Math.min(5.6, room.h - 1), random);
      compass(ctx, 1.74, palette);
      break;
    case "garden": garden(ctx, plan, radius * 0.31, random); break;
    case "vault": altar(ctx, palette, random, themes[plan.theme].magic); break;
  }
  ctx.restore();
}

export function furnish(ctx: Painter, plan: DungeonPlan) {
  for (const room of plan.rooms) decorate(ctx, plan, room);
  const random = randomStream("flames/" + plan.seed);
  for (const light of plan.lights) {
    const { x, y, color } = light;
    if (light.magic) { glow(ctx, x, y, 2.3, color); continue; }
    ctx.save();
    ctx.translate(x, y);
    polygon(ctx, ring(8, 0.43, Math.PI / 8), palettes[plan.theme].trim, ink, 0.067);
    circle(ctx, 0, 0, 0.27, ink, gold, 0.05);
    for (let i = 0; i < 14; i++) circle(ctx, random.next() * 0.32 - 0.16, random.next() * 0.32 - 0.16, random.next() * 0.1, tint(color, random.int(-85, 35)));
    glow(ctx, 0, 0, 3.25, color);
    circle(ctx, 0, 0, 0.088, "#fff6d5");
    ctx.restore();
  }
}
