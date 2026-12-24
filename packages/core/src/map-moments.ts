import type { Scene, VisionPoint } from "./types.js";

/** What a committed attack, spell or heal looks like on the map. The server
 * writes one per viewer after the game has already changed. Clients can't send
 * them, nothing stores them, and they carry no names, rolls or hit points. */
export const momentKinds = ["swing", "shot", "bolt", "burst", "glow", "step", "arrive", "fizzle", "rest"] as const;
export const momentLooks = [
  "fire", "frost", "lightning", "thunder", "acid", "poison", "radiant", "necrotic", "psychic", "force", "life", "arcane", "steel",
] as const;
export const momentResults = ["hit", "critical", "miss", "heal", "touch"] as const;
export type MomentKind = typeof momentKinds[number];
export type MomentLook = typeof momentLooks[number];
export type MomentResult = typeof momentResults[number];

/** One creature the moment reached. `size` is the width of its token in scene pixels. */
export interface MomentMark { at: VisionPoint; size: number; result: MomentResult; down?: true }
export interface MomentArea { shape: "circle" | "cone" | "line" | "polygon"; points: VisionPoint[]; radius: number }
export interface MapMoment {
  kind: MomentKind;
  look: MomentLook;
  sceneId: string;
  /** Left out when this viewer can't see who acted. */
  from?: VisionPoint;
  marks: MomentMark[];
  areas?: MomentArea[];
}
export interface LiveMapMoment { channel: "table.moment"; campaignId: string; id: string; moment: MapMoment }

export const maxMomentMarks = 48;
export const maxMomentAreas = 10;

const damageLooks: Record<string, MomentLook> = {
  fire: "fire", cold: "frost", lightning: "lightning", thunder: "thunder", acid: "acid", poison: "poison",
  radiant: "radiant", necrotic: "necrotic", psychic: "psychic", force: "force",
};

/** Mixed damage such as "piercing/poison" takes the look of its first magical part. */
export function damageLook(damageType: unknown, fallback: MomentLook = "steel"): MomentLook {
  if (typeof damageType !== "string") return fallback;
  for (const word of damageType.toLowerCase().split(/[^a-z]+/)) if (Object.hasOwn(damageLooks, word)) return damageLooks[word]!;
  return fallback;
}

const spellLooks: Record<string, MomentLook> = {
  "web": "steel", "grease": "steel", "entangle": "life", "conjure-animals": "life", "insect-plague": "poison",
  "misty-step": "arcane", "spiritual-weapon": "radiant", "moonbeam": "radiant",
};

/** Webs and vines deal no damage, so their color comes from the spell itself. */
export function spellLook(spellId: string | undefined, damageType?: unknown): MomentLook {
  return spellId && Object.hasOwn(spellLooks, spellId) ? spellLooks[spellId]! : damageLook(damageType, "arcane");
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

function point(value: unknown): VisionPoint | undefined {
  if (!record(value)) return;
  const { x, y } = value;
  return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
}

function each<T>(value: unknown, limit: number, read: (row: Record<string, unknown>) => T | undefined): T[] | undefined {
  if (!Array.isArray(value) || value.length > limit) return;
  const rows: T[] = [];
  for (const entry of value) {
    const row = record(entry) && read(entry);
    if (!row) return;
    rows.push(row);
  }
  return rows;
}

/** Rebuild a moment from the wire. Anything unexpected drops the whole animation. */
export function parseMapMoment(input: unknown): MapMoment | undefined {
  if (!record(input) || typeof input.sceneId !== "string" || !input.sceneId) return;
  const kind = momentKinds.find((name) => name === input.kind);
  const look = momentLooks.find((name) => name === input.look);
  const marks = each<MomentMark>(input.marks, maxMomentMarks, (row) => {
    const at = point(row.at);
    const result = momentResults.find((name) => name === row.result);
    return at && result && positive(row.size) ? { at, result, size: row.size, ...(row.down === true && { down: true as const }) } : undefined;
  });
  const areas = input.areas === undefined ? [] : each<MomentArea>(input.areas, maxMomentAreas, (row) => {
    const shape = (["circle", "cone", "line", "polygon"] as const).find((name) => name === row.shape);
    const points = each<VisionPoint>(row.points, 32, point);
    return shape && points && points.length >= (shape === "polygon" ? 3 : 2) && positive(row.radius) ? { shape, points, radius: row.radius } : undefined;
  });
  const from = input.from === undefined ? undefined : point(input.from);
  if (!kind || !look || !marks || !areas || (input.from !== undefined && !from)) return;
  if (!marks.length && !areas.length && !(kind === "fizzle" && from)) return;
  return { kind, look, sceneId: input.sceneId, marks, ...(from && { from }), ...(areas.length > 0 && { areas }) };
}

/** Milliseconds until a moment lands. Damage numbers wait for it. */
export function momentImpactMs({ kind, from, look }: Pick<MapMoment, "kind" | "from" | "look">): number {
  switch (kind) {
    case "swing": return 220;
    case "shot": return from ? 340 : 0;
    case "bolt": return !from ? 0 : look === "lightning" ? 160 : 460;
    case "burst": return look === "lightning" ? 140 : 380;
    case "step": return 300;
    default: return 0;
  }
}

/** Corners of an area in scene pixels. A circle has none. */
export function momentAreaOutline(area: MomentArea): VisionPoint[] {
  const [a, b] = area.points;
  if (area.shape === "polygon") return area.points;
  if (area.shape === "circle" || !a || !b) return [];
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy) || 1;
  const nx = -dy / length, ny = dx / length;
  // A cone is as wide as it is long. A line keeps its own width.
  const half = area.shape === "cone" ? length / 2 : area.radius;
  const side = (p: VisionPoint, by: number) => ({ x: p.x + nx * by, y: p.y + ny * by });
  return area.shape === "cone" ? [a, side(b, half), side(b, -half)] : [side(a, half), side(b, half), side(b, -half), side(a, -half)];
}

export function momentFitsScene(moment: MapMoment, scene: Pick<Scene, "id">): boolean {
  return moment.sceneId === scene.id;
}
