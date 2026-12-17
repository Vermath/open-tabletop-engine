import { exceedsSceneVisionBudget, type LightSource, type Scene, type VisionPoint, type Wall } from "@open-tabletop/core";
import { precision, type TraceFrame } from "./frame.js";
import type { TraceResult } from "./analysis.js";

type Line = Pick<Wall, "x1" | "y1" | "x2" | "y2">;
interface Proposal {
  id: string;
  score: number;
  /** An explicit edit or choice survives changes of detail. */
  include?: boolean;
}
export type ProposedLine = Proposal & Line & { kind: "wall" | "door"; open: boolean };
export type ProposedLight = Proposal & VisionPoint & { kind: "light"; radius: number; color: string };
export type ProposalItem = ProposedLine | ProposedLight;
export type Detail = "strong" | "balanced" | "fine";
export interface TraceDraft {
  items: ProposalItem[];
  enabled: Record<ProposalItem["kind"], boolean>;
  detail: Detail;
  cell: number;
  existing: number;
}

export const proposalKinds = ["wall", "door", "light"] as const;
const thresholds = {
  strong: { wall: 0.88, door: 0.88, light: 0.76 },
  balanced: { wall: 0.77, door: 0.77, light: 0.54 },
  fine: { wall: 0.56, door: 0.56, light: 0.38 },
};

export function shownItems(draft: TraceDraft) {
  return draft.items.filter((item) => item.include !== undefined || item.score >= thresholds[draft.detail][item.kind]);
}

export function includesItem(draft: TraceDraft, item: ProposalItem) {
  return item.include ?? draft.enabled[item.kind];
}

export function toggleGroup(draft: TraceDraft, kind: ProposalItem["kind"], included: boolean): TraceDraft {
  return {
    ...draft, enabled: { ...draft.enabled, [kind]: included },
    items: draft.items.map((item) => item.kind !== kind ? item : { ...item, include: undefined }),
  };
}

export function sameTraceGeometry(a: Scene, b: Scene) {
  return a.id === b.id && a.campaignId === b.campaignId && a.backgroundAssetId === b.backgroundAssetId
    && a.width === b.width && a.height === b.height && a.gridType === b.gridType && a.gridSize === b.gridSize
    && a.gridOrigin?.x === b.gridOrigin?.x && a.gridOrigin?.y === b.gridOrigin?.y;
}

/** A parallel portion of an existing segment is protected, including open
 * doors. A crossing or a shared endpoint is fine. */
export function overlapsLine(a: Line, b: Line, cell: number): boolean {
  const dx = a.x2 - a.x1, dy = a.y2 - a.y1;
  const length = Math.hypot(dx, dy);
  const other = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
  if (!length || !other) return false;
  const cosine = Math.abs(dx * (b.x2 - b.x1) + dy * (b.y2 - b.y1)) / (length * other);
  if (cosine < 0.985) return false;
  const x1 = b.x1 - a.x1, x2 = b.x2 - a.x1, y1 = b.y1 - a.y1, y2 = b.y2 - a.y1;
  const offset = Math.abs((x1 + x2) * dy - (y1 + y2) * dx) / (2 * length);
  if (offset > cell * 0.22) return false;
  const t1 = (x1 * dx + y1 * dy) / length, t2 = (x2 * dx + y2 * dy) / length;
  const shared = Math.min(length, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2));
  return shared >= Math.min(cell * 0.1, Math.min(length, other) * 0.3);
}

function overlaps(scene: Scene | undefined, item: ProposalItem, others: ProposalItem[], cell: number) {
  if (item.kind === "light") {
    const near = (light: VisionPoint) => Math.hypot(item.x - light.x, item.y - light.y) < cell * 0.48;
    return scene?.lights.some(near) || others.some((other) => other.kind === "light" && near(other));
  }
  return scene?.walls.some((wall) => overlapsLine(item, wall, cell))
    || others.some((other) => other.kind !== "light" && overlapsLine(item, other, cell));
}

/** Only pixel geometry crosses this boundary. Original objects, grid,
 * map placement, fog, tokens, pins and annotations never become editable. */
export function buildTraceDraft(scene: Scene, frame: TraceFrame, result: TraceResult, draftId: string): TraceDraft {
  const cell = precision(result.cell * frame.scaleX);
  const items: ProposalItem[] = [];
  let existing = 0;
  const propose = (item: ProposalItem) => {
    if (overlaps(scene, item, [], cell)) { existing++; return; }
    if (!overlaps(undefined, item, items, cell)) items.push(item);
  };
  const x = (n: number) => Math.min(scene.width, precision(n * frame.scaleX));
  const y = (n: number) => Math.min(scene.height, precision(n * frame.scaleY));
  for (const [i, { x1, y1, x2, y2, gap, score }] of result.segments.entries()) {
    propose({ id: `wall_${draftId}_${i}`, kind: gap ? "door" : "wall", open: gap,
      x1: x(x1), y1: y(y1), x2: x(x2), y2: y(y2), score });
  }
  for (const [i, light] of result.lights.entries()) {
    propose({ id: `light_${draftId}_${i}`, kind: "light", color: light.color,
      x: x(light.x), y: y(light.y), radius: defaultRadius(cell), score: light.score });
  }
  return { items, cell, existing, enabled: { wall: true, light: true, door: false }, detail: "balanced" };
}

export function defaultRadius(cell: number) {
  return Math.max(1, Math.min(10_000, precision(cell * 2.5)));
}

export function splitForDoor(item: ProposedLine, cell: number, id: string): ProposedLine[] {
  const length = Math.hypot(item.x2 - item.x1, item.y2 - item.y1);
  if (item.kind !== "wall" || length < 3) return [item];
  const half = Math.min(0.25, cell / (2 * length));
  const at = (ratio: number) => ({
    x: precision(item.x1 + (item.x2 - item.x1) * ratio),
    y: precision(item.y1 + (item.y2 - item.y1) * ratio),
  });
  const left = at(0.5 - half), right = at(0.5 + half);
  const part = { ...item, score: 1, include: true };
  return [
    { ...part, x2: left.x, y2: left.y },
    { ...part, id: `wall_${id}_door`, kind: "door", open: true, x1: left.x, y1: left.y, x2: right.x, y2: right.y },
    { ...part, id: `wall_${id}_end`, x1: right.x, y1: right.y },
  ];
}

export type TracePatch = Pick<Partial<Scene>, "walls" | "lights"> & { expectedUpdatedAt: string };
export interface ReviewedTrace {
  patch?: TracePatch;
  counts: Record<ProposalItem["kind"], number>;
  issue?: string;
  problemId?: string;
  count: number;
}

function issue(scene: Scene, item: ProposalItem, added: ProposalItem[], cell: number) {
  const inside = (x: number, y: number) => Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= scene.width && y >= 0 && y <= scene.height;
  const id = item.id;
  if (scene.walls.some((w) => w.id === id) || scene.lights.some((l) => l.id === id) || added.some((a) => a.id === id)) return "This feature is already present.";
  if (item.kind === "light") {
    if (!inside(item.x, item.y)) return "Position the light inside the scene.";
    if (!Number.isFinite(item.radius) || item.radius < 1 || item.radius > 10_000) return "Set the radius between 1 and 10,000 pixels.";
    if (!/^#[\da-fA-F]{6}$/.test(item.color)) return "Choose a light colour.";
  } else {
    if (!inside(item.x1, item.y1) || !inside(item.x2, item.y2)) return "Place both ends inside the scene.";
    if (Math.hypot(item.x2 - item.x1, item.y2 - item.y1) < 1) return "Move the ends at least one pixel apart.";
  }
  if (overlaps(scene, item, added, cell)) return "This feature overlaps another. Move or exclude it.";
}

/** Construct one revision-bound, undoable append. Only send arrays that
 * actually change. Never silently drop an approved but conflicting item. */
export function reviewTrace(base: Scene, current: Scene, draft: TraceDraft): ReviewedTrace {
  const included = shownItems(draft).filter((item) => includesItem(draft, item));
  const counts = { wall: 0, door: 0, light: 0 };
  for (const item of included) counts[item.kind]++;
  const result = { counts, count: included.length };
  if (!sameTraceGeometry(base, current)) return { ...result, issue: "The map or its scale changed. Reopen Trace map to start again." };
  if (base.updatedAt !== current.updatedAt) return { ...result, issue: "The scene changed. Review the latest version before adding your selections." };
  if (!included.length) return result;
  const walls: Wall[] = [];
  const lights: LightSource[] = [];
  const accepted: ProposalItem[] = [];
  for (const item of included) {
    const message = issue(current, item, accepted, draft.cell);
    if (message) return { ...result, issue: message, problemId: item.id };
    accepted.push(item);
    if (item.kind === "light") {
      const { id, x, y, color, radius } = item;
      lights.push({ id, x, y, color, radius, dimRadius: radius, brightRadius: precision(radius * 0.38), intensity: 0.36, kind: "light" });
    } else {
      const { id, x1, y1, x2, y2, kind } = item;
      walls.push({ id, x1, y1, x2, y2, kind, blocksVision: true, blocksMovement: true, ...(kind === "door" ? { open: item.open } : {}) });
    }
  }
  const patch: TracePatch = { expectedUpdatedAt: base.updatedAt };
  if (walls.length) patch.walls = [...current.walls, ...walls];
  if (lights.length) patch.lights = [...current.lights, ...lights];
  if (exceedsSceneVisionBudget(patch.walls ?? current.walls, patch.lights ?? current.lights, [])) {
    return { ...result, issue: "Too many walls or overlapping lights. Include fewer features or reduce light radii." };
  }
  return { ...result, patch };
}
