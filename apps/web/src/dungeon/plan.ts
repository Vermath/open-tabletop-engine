import type { VisionPoint } from "@open-tabletop/core";
import { randomStream, type RandomStream } from "./random.js";
import { stories, themes, type Role, type Theme } from "./themes.js";

interface Chamber {
  slot: number;
  x: number;
  y: number;
  w: number;
  h: number;
  cut: number;
}
export interface Room extends Chamber {
  role: Role;
  number: number;
  label: string;
  note: string;
}
export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
/** Sign of the outside cell on the perpendicular axis. */
export interface Edge extends Segment { outside: -1 | 1 }
export interface Lamp extends VisionPoint { color: string; range: number; intensity: number; magic: boolean }
export interface DungeonPlan {
  seed: string;
  theme: Theme;
  name: string;
  introduction: string;
  width: number;
  height: number;
  /** Zero is stone, one a passage, and larger values identify a chamber. */
  floor: Uint8Array;
  rooms: Room[];
  walls: Edge[];
  doors: Segment[];
  lights: Lamp[];
}
type Link = readonly [number, number];

function links(slots: number[]) {
  return slots.flatMap((a) => slots.filter((b) => b === a + 3 || (a % 3 !== 2 && b === a + 1)).map((b): Link => [a, b]));
}

function distances(entry: number, paths: Link[]) {
  const hops = new Map([[entry, 0]]);
  for (const [from, distance] of hops) {
    for (const [a, b] of paths) {
      if (a !== from && b !== from) continue;
      const next = a === from ? b : a;
      if (!hops.has(next)) hops.set(next, distance + 1);
    }
  }
  return hops;
}

/** Random spanning tree with at least one extra route. The most distant
 * outer room gets the objective. The central crossing stays on the map. */
function routes(random: RandomStream) {
  const entry = random.pick([0, 2, 6, 8]);
  let slots = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  const count = random.int(7, 9);
  for (const id of random.shuffle(slots)) {
    if (slots.length === count) break;
    if (id === entry || id === 4) continue;
    const rest = slots.filter((slot) => slot !== id);
    const edges = links(rest);
    if (edges.length >= rest.length && distances(entry, edges).size === rest.length) slots = rest;
  }
  const all = random.shuffle(links(slots));
  const reached = new Set([entry]);
  const paths: Link[] = [];
  while (reached.size < slots.length) {
    const link = all.find(([a, b]) => reached.has(a) !== reached.has(b))!;
    reached.add(link[0]).add(link[1]);
    paths.push(link);
  }
  paths.push(...all.filter((link) => !paths.includes(link)).slice(0, random.int(1, 2)));
  const hops = distances(entry, paths);
  const ordered = random.shuffle(slots).sort((a, b) => hops.get(a)! - hops.get(b)!);
  const vault = ordered.filter((slot) => slot !== 4).at(-1)!;
  return { paths, entry, vault, ordered: [...ordered.filter((slot) => slot !== vault), vault] };
}

function chamber(slot: number, widths: number[], heights: number[], random: RandomStream): Chamber {
  const col = slot % 3, row = Math.floor(slot / 3);
  const w = random.int(slot === 4 ? 10 : 7, widths[col]! - 3);
  const h = random.int(slot === 4 ? 8 : 6, heights[row]! - 3);
  const cut = random.pick([0, 0, 1, 1, 2]);
  // Leave two cells at each sector midpoint available to join a neighbour.
  const place = (spans: number[], index: number, size: number) => {
    const start = spans.slice(0, index).reduce((a, b) => a + b, 0);
    const span = spans[index]!, middle = Math.floor(span / 2);
    return start + random.int(Math.max(1, middle + 1 + cut - size), Math.min(span - 1 - size, middle - 1 - cut));
  };
  return { slot, x: place(widths, col, w), y: place(heights, row, h), w, h, cut };
}

export function floorAt(plan: Pick<DungeonPlan, "width" | "height" | "floor">, x: number, y: number) {
  return x >= 0 && y >= 0 && x < plan.width && y < plan.height ? plan.floor[y * plan.width + x]! : 0;
}

function carvePassage(a: Chamber, b: Chamber, carve: (x: number, y: number) => void, random: RandomStream): Segment {
  const east = a.slot + 1 === b.slot;
  const from = east ? a.x + a.w : a.y + a.h, to = east ? b.x : b.y;
  const low = (room: Chamber) => (east ? room.y : room.x) + room.cut;
  const high = (room: Chamber) => (east ? room.y + room.h : room.x + room.w) - room.cut;
  const across = random.int(Math.max(low(a), low(b)), Math.min(high(a), high(b)) - 2);
  for (let i = from; i < to; i++) for (let j = across; j < across + 2; j++) {
    if (east) carve(i, j);
    else carve(j, i);
  }
  const threshold = random.pick([from, to]);
  return east ? { x1: threshold, x2: threshold, y1: across, y2: across + 2 }
    : { y1: threshold, y2: threshold, x1: across, x2: across + 2 };
}

/** Merge consecutive cell boundaries on the same side of a wall. A door is
 * always between two floor cells and never covered by a blocking segment. */
function outline(plan: DungeonPlan) {
  for (const vertical of [false, true]) {
    const count = vertical ? plan.width : plan.height;
    const span = vertical ? plan.height : plan.width;
    for (let at = 1; at < count; at++) {
      let from = 0, previous = 0;
      for (let i = 0; i <= span; i++) {
        const left = vertical ? floorAt(plan, at - 1, i) : floorAt(plan, i, at - 1);
        const right = vertical ? floorAt(plan, at, i) : floorAt(plan, i, at);
        const side = Number(!!left) - Number(!!right);
        if (side === previous) continue;
        if (previous) {
          const outside = previous > 0 ? 1 : -1;
          plan.walls.push(vertical ? { outside, x1: at, y1: from, x2: at, y2: i } : { outside, x1: from, y1: at, x2: i, y2: at });
        }
        previous = side;
        from = i;
      }
    }
  }
}

function placeLamps(plan: DungeonPlan, random: RandomStream) {
  const palette = themes[plan.theme];
  for (const room of plan.rooms) {
    const { x, y, w, h, role, cut } = room;
    const magic = role === "pool" || role === "vault" || role === "chapel";
    if (magic) plan.lights.push({ x: x + w / 2, y: y + h / 2, color: palette.magic, range: 5.2, intensity: 0.24, magic: true });
    const offsets = random.pick([[-1, 1], [1, -1]] as const);
    const two = role === "entry" || role === "hall" || w * h >= 76;
    for (let i = 0; i < (two ? 2 : 1); i++) {
      const left = offsets[i] === -1;
      const top = i === 0;
      const targetX = x + (left ? cut : w - 1 - cut), targetY = y + (top ? 0 : h - 1);
      let best = Infinity, chosen: VisionPoint | undefined;
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
        if (floorAt(plan, i, j) !== room.number + 1) continue;
        const neighbors = [floorAt(plan, i - 1, j), floorAt(plan, i + 1, j), floorAt(plan, i, j - 1), floorAt(plan, i, j + 1)];
        if (!neighbors.includes(0) || neighbors.includes(1)) continue;
        const score = (i - targetX) ** 2 + (j - targetY) ** 2;
        if (score >= best) continue;
        chosen = { x: i + 0.5, y: j + 0.5 };
        best = score;
      }
      if (chosen) plan.lights.push({ ...chosen, color: palette.light, range: 5.8, intensity: 0.29, magic: false });
    }
  }
}

export function planDungeon(seed: string, theme: Theme): DungeonPlan {
  const random = randomStream("layout-v1/" + seed);
  const { paths, entry, vault, ordered } = routes(random);
  const widths = [random.int(12, 15), random.int(15, 18), random.int(12, 15)];
  const heights = [random.int(10, 12), random.int(12, 14), random.int(10, 12)];
  const width = widths.reduce((a, b) => a + b), height = heights.reduce((a, b) => a + b);
  const story = stories[theme];
  const suffix = randomStream("name/" + seed).pick(["Lost Hours", "Silent Bells", "Broken Oaths", "Seven Keys", "Fallen Stars", "Glass Wings", "Whispers", "Last Light"]);
  const plan: DungeonPlan = {
    seed, theme, width, height, name: story.title + suffix, floor: new Uint8Array(width * height),
    introduction: story.hook + "\n\n" + themes[theme].title + " · Seed " + seed,
    rooms: [], walls: [], doors: [], lights: [],
  };
  const sideRoles = random.shuffle<Role>(["pool", "study", ...random.shuffle<Role>(["tombs", "garden", "chapel", "stores"]).slice(0, ordered.length - 5)]);
  for (const [index, slot] of ordered.entries()) {
    const role = slot === entry ? "entry" : slot === vault ? "vault" : slot === 4 ? "hall" : sideRoles.pop()!;
    const [title, note] = story[role];
    const room = { ...chamber(slot, widths, heights, random), number: index + 1, role, label: (index + 1) + ". " + title, note };
    plan.rooms.push(room);
    for (let j = 0; j < room.h; j++) for (let i = 0; i < room.w; i++) {
      if (Math.min(i, room.w - 1 - i) + Math.min(j, room.h - 1 - j) < room.cut) continue;
      plan.floor[(room.y + j) * width + room.x + i] = index + 2;
    }
  }
  const carve = (x: number, y: number) => { plan.floor[y * width + x] = 1; };
  const arches: Segment[] = [];
  for (const [a, b] of paths) {
    const from = plan.rooms.find((r) => r.slot === a)!, to = plan.rooms.find((r) => r.slot === b)!;
    const door = carvePassage(from, to, carve, random);
    if (a === vault || b === vault || (a !== entry && b !== entry && random.next() < 0.68)) plan.doors.push(door);
    else if (a !== entry && b !== entry) arches.push(door);
  }
  plan.doors.push(...arches.slice(0, Math.max(0, 3 - plan.doors.length)));
  outline(plan);
  placeLamps(plan, random);
  return plan;
}
