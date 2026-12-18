import { block, circle, gold, haze, ink, line, palettes, polygon, rubble, tint, wood, type Painter } from "./ink.js";
import type { DungeonPlan, Edge, Segment } from "./plan.js";
import { randomStream, type RandomStream } from "./random.js";

function bedrock(ctx: Painter, plan: DungeonPlan, random: RandomStream) {
  const { width, height, theme } = plan;
  const palette = palettes[theme];
  ctx.fillStyle = palette.deep;
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < width * height; i++) {
    const x = random.next() * width, y = random.next() * height;
    const r = 0.2 + random.next() * 1.25;
    polygon(ctx, [[x, y], [x + r * 0.38, y - r * 0.26], [x + r, y - r * 0.8], [x + r * 0.86, y + r * 0.12], [x + r * 0.42, y + r * 0.35]],
      tint(palette.deep, random.int(-9, 11), 0.8), tint(ink, 0, 0.3), 0.025);
  }
  for (let i = 0; i < 100; i++) {
    let x = random.next() * width, y = random.next() * height;
    for (let j = 0; j < 18; j++) {
      const u = x + random.next() * 0.8 - 0.25, v = y - random.next() * 0.55;
      const vein = theme === "foundry" && i % 6 === 0;
      line(ctx, [[x, y], [u, v]], vein ? tint(palette.water, -20, 0.68) : tint(ink, 0, 0.5), vein ? 0.024 : 0.06);
      if (vein && j % 4 === 0) haze(ctx, x, y, 1.2, palette.water, 0.24);
      x = u;
      y = v;
    }
  }
}

export function drawFloor(ctx: Painter, plan: DungeonPlan) {
  const { width, theme, floor } = plan;
  bedrock(ctx, plan, randomStream("bedrock/" + plan.seed));
  const palette = palettes[theme];
  const random = randomStream("paving/" + plan.seed);
  for (const [i, value] of floor.entries()) {
    if (!value) continue;
    const x = i % width, y = Math.floor(i / width);
    ctx.fillStyle = tint(palette.stone, -43);
    ctx.fillRect(x, y, 1, 1);
    const shift = random.int(-10, 10) - (value === 1 ? 10 : 0);
    block(ctx, random, x + 0.026, y + 0.026, 0.948, 0.948, palette.stone, shift, 0.58);
    if (random.next() < 0.18) {
      const dx = random.next() * 0.6 + 0.2;
      line(ctx, [[x + dx, y], [x + dx + 0.07, y + 0.2], [x + dx - 0.06, y + 0.27], [x + dx + 0.1, y + random.next() * 0.5 + 0.36]],
        tint(palette.stone, shift - 52, 0.57), 0.022);
    }
    if (random.next() < 0.08) {
      haze(ctx, x, y + 0.4, random.next() + 0.6, palette.trim, 0.6);
      for (let n = 0; n < 12; n++) circle(ctx, x + random.next(), y + random.next(), random.next() * 0.045, tint(palette.edge, -18, 0.65));
    }
  }
}

function masonry(ctx: Painter, wall: Edge, plan: DungeonPlan, random: RandomStream) {
  const palette = palettes[plan.theme];
  const vertical = wall.x1 === wall.x2;
  const length = vertical ? wall.y2 - wall.y1 : wall.x2 - wall.x1;
  ctx.save();
  ctx.translate(wall.x1, wall.y1);
  if (vertical) ctx.rotate(Math.PI / 2);
  ctx.scale(1, wall.outside * (vertical ? -1 : 1));
  const shade = ctx.createLinearGradient(0, -1.3, 0, 1.3);
  shade.addColorStop(0, tint(ink, 0, 0));
  shade.addColorStop(0.35, tint(ink, 0, 0.44));
  shade.addColorStop(0.5, tint(ink, 0, 0.88));
  shade.addColorStop(0.77, tint(ink, 0, 0.76));
  shade.addColorStop(1, tint(ink, 0, 0));
  ctx.fillStyle = shade;
  ctx.fillRect(-0.2, -1.3, length + 0.4, 2.6);
  for (let i = 0; i < length * 9; i++) {
    const along = random.next() * length;
    const loose = random.next() < 0.18;
    if (!loose) ctx.globalAlpha = 0.52;
    rubble(ctx, random, along, loose ? -0.13 - random.next() * 0.35 : 0.55 + random.next() ** 2 * 0.85,
      (loose ? 0.04 : 0.08) + random.next() * (loose ? 0.06 : 0.2), loose ? palette.stone : palette.trim);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = ink;
  ctx.fillRect(-0.07, -0.13, length + 0.14, 0.8);
  const courses = Math.max(1, Math.round(length / 0.83));
  const step = length / courses;
  for (let i = 0; i < courses; i++) {
    const x = i * step;
    block(ctx, random, x + 0.01, -0.08, step - 0.02, 0.14, palette.trim, random.int(-15, 12), 0.82);
    block(ctx, random, x + 0.024, 0.1, step - 0.048, 0.5, palette.edge, random.int(-22, 10), 1.1);
    if (random.next() < 0.11) {
      for (let j = 0; j < 9; j++) circle(ctx, x + random.next() * step, 0.48 + random.next() * 0.32, 0.045 + random.next() * 0.125, tint(palette.moss, random.int(-22, 18), 0.68));
    }
  }
  for (let x = 2.5; x < length - 1; x += 3.5) {
    block(ctx, random, x - 0.24, -0.21, 0.48, 0.98, palette.trim, 14, 1.32);
    block(ctx, random, x - 0.15, -0.13, 0.3, 0.8, palette.edge, -2, 1);
    circle(ctx, x, 0.25, 0.06, gold, ink, 0.03);
  }
  ctx.restore();
}

/** A sill with two bronze jambs. The live door leaf belongs to the scene
 * layer, so opening a door never leaves a painted barrier in the passage. */
function sill(ctx: Painter, door: Segment, plan: DungeonPlan, random: RandomStream) {
  const palette = palettes[plan.theme];
  ctx.save();
  ctx.translate(door.x1, door.y1);
  if (door.x1 === door.x2) ctx.rotate(Math.PI / 2);
  ctx.fillStyle = ink;
  ctx.fillRect(0, -0.27, 2, 0.54);
  for (let j = 0; j < 7; j++) block(ctx, random, j * 2 / 7 + 0.01, -0.23, 2 / 7 - 0.02, 0.46, wood, random.int(5, 24), 0.84);
  for (const side of [-1, 1]) line(ctx, [[0, 0.17 * side], [2, 0.17 * side]], gold, 0.042);
  for (const x of [0, 2]) {
    block(ctx, random, x - 0.19, -0.42, 0.38, 0.84, palette.trim, -10, 1.4);
    block(ctx, random, x - 0.13, -0.32, 0.26, 0.64, gold, -24, 1);
    circle(ctx, x, 0, 0.08, ink);
  }
  ctx.restore();
}

export function drawWalls(ctx: Painter, plan: DungeonPlan) {
  const random = randomStream("mortar/" + plan.seed);
  for (const edge of plan.walls) masonry(ctx, edge, plan, random);
  for (const door of plan.doors) sill(ctx, door, plan, random);
}

/** Multi-scale value noise adds soft mineral veins beneath a finer grain.
 * Interpolate each band into a half-size field shared by all channels. */
export function weatherStone(ctx: Painter, seed: string) {
  const { width, height } = ctx.canvas;
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  const cols = Math.ceil(width / 2), rows = Math.ceil(height / 2);
  const field = new Float32Array(cols * rows);
  const { next } = randomStream("weather/" + seed);
  for (const [step, amplitude] of [[2, 15], [6, 14], [21, 20], [55, 20], [123, 25]] as const) {
    const stride = Math.ceil(cols / step) + 1;
    const band = Float32Array.from({ length: stride * (Math.ceil(rows / step) + 1) }, () => amplitude * (next() - 0.5));
    for (let y = 0; y < rows; y++) {
      const line = Math.floor(y / step) * stride;
      const v = y % step / step;
      for (let x = 0; x < cols; x++) {
        const corner = line + Math.floor(x / step), u = x % step / step;
        const top = band[corner]! * (1 - u) + band[corner + 1]! * u;
        const bottom = band[corner + stride]! * (1 - u) + band[corner + stride + 1]! * u;
        const index = y * cols + x;
        field[index] = field[index]! + top * (1 - v) + bottom * v;
      }
    }
  }
  for (let y = 0, k = 0; y < height; y++) for (let x = 0; x < width; x++, k += 4) {
    const noise = field[(y >> 1) * cols + (x >> 1)]!;
    const roughness = Math.min(1, 0.14 + (data[k]! + data[k + 1]! + data[k + 2]!) / 280);
    const amount = (noise + (next() - 0.5) * 22) * roughness;
    data[k] = data[k]! + amount;
    data[k + 1] = data[k + 1]! + amount * 0.94;
    data[k + 2] = data[k + 2]! + amount * 0.84;
  }
  ctx.putImageData(image, 0, 0);
}
