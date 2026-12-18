import { validDoorConcealment } from "./door-visibility.js";
import { isGridType } from "./scene-grid.js";
import { exceedsSceneVisionBudget, MAX_SCENE_LIGHTS, MAX_SCENE_WALLS } from "./scene-vision-budget.js";
import type {
  Actor, EngineState, GridType, LightSource, RollableTableInput, Token, VisionPoint, Wall
} from "./types.js";

export const foundryAdapterId = "foundry-world-json-v1";
export const foundryLimits = {
  files: 30, bytes: 8 * 1024 * 1024, batchBytes: 900 * 1024, documents: 1000, selected: 250,
  dimension: 32768, tokens: 200, tiles: 100, items: 200, totalChildren: 1000, description: 8000, journal: 60_000,
} as const;

export const foundryAbilities = {
  str: "strength", dex: "dexterity", con: "constitution", int: "intelligence", wis: "wisdom", cha: "charisma"
} as const;

export const foundrySkills = {
  acr: "acrobatics", ani: "animal-handling", arc: "arcana", ath: "athletics", dec: "deception",
  his: "history", ins: "insight", itm: "intimidation", inv: "investigation", med: "medicine",
  nat: "nature", prc: "perception", prf: "performance", per: "persuasion", rel: "religion",
  slt: "sleight-of-hand", ste: "stealth", sur: "survival"
} as const;

export const foundryItemTypes = [
  "weapon", "equipment", "spell", "feat", "tool", "consumable", "loot", "container",
  "class", "subclass", "race", "background", "facility"
] as const;

export type FoundryItem = {
  name: string;
  type: typeof foundryItemTypes[number];
  quantity: number;
  matchSrd?: boolean;
  equipped?: boolean;
  prepared?: boolean;
  description?: string;
  weight?: number;
  priceGp?: number;
  level?: number;
};

type Pool = { current: number; max: number };
export type FoundryActor = {
  sourceId?: string;
  type: "character" | "npc";
  imageAssetId?: string;
  items: FoundryItem[];
  hp: Pool;
  hitDice?: Pool & { size: string };
  attributes: Partial<Record<typeof foundryAbilities[keyof typeof foundryAbilities], number>>;
  level?: number;
  class?: string;
  species?: string;
  background?: string;
  armorClass?: number;
  speed?: number;
  proficiencyBonus?: number;
  notes?: string;
  currency?: Partial<Record<"pp" | "gp" | "ep" | "sp" | "cp", number>>;
  saveProficiencies?: string[];
  skillProficiencies?: string[];
  skillExpertise?: string[];
  spellSlots?: Record<string, Pool>;
};

export type FoundryToken = Pick<Token, "name" | "x" | "y" | "width" | "height" | "rotation" | "hidden" | "locked" |
  "visionEnabled" | "visionRadius" | "disposition" | "imageAssetId"> & { actorSourceId?: string };

export type FoundryTile = VisionPoint & { width: number; height: number; imageAssetId: string; hidden: boolean; label: string };

export type FoundryScene = {
  width: number;
  height: number;
  gridType: GridType;
  gridSize: number;
  gridOrigin?: VisionPoint;
  showGrid: boolean;
  visibilityMode: "dynamic" | "fog";
  backgroundAssetId?: string;
  walls: Array<Omit<Wall, "id">>;
  lights: Array<Omit<LightSource, "id">>;
  tiles: FoundryTile[];
  tokens: FoundryToken[];
};

export type FoundryDraft = { name: string } & (
  | { kind: "actor"; data: FoundryActor }
  | { kind: "item"; data: Omit<FoundryItem, "name"> }
  | { kind: "scene"; data: FoundryScene }
  | { kind: "journal"; data: { body: string } }
  | { kind: "rollable_table"; data: Pick<RollableTableInput, "category" | "entries"> }
);

export function foundryNameKey(kind: FoundryDraft["kind"], name: string) {
  return kind + ":" + name.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

type Existing = Pick<EngineState, "scenes" | "actors" | "items" | "journals"> & Partial<Pick<EngineState, "rollableTables">>;
export function existingFoundryNames(state: Existing, campaignId: string): Set<string> {
  const names = new Set<string>();
  const add = (kind: FoundryDraft["kind"], record: Pick<Actor, "campaignId" | "name">) => {
    if (record.campaignId === campaignId) names.add(foundryNameKey(kind, record.name));
  };
  for (const scene of state.scenes) add("scene", scene);
  for (const actor of state.actors) add("actor", actor);
  for (const item of state.items) if (!item.actorId) add("item", item);
  for (const journal of state.journals) add("journal", { campaignId: journal.campaignId, name: journal.title });
  for (const table of state.rollableTables ?? []) add("rollable_table", table);
  return names;
}

type Check = (value: unknown) => boolean;
const optional = (check: Check): Check => (value) => value === undefined || check(value);
const literal = (choices: readonly string[]): Check => (value) => typeof value === "string" && choices.includes(value);
const bool: Check = (value) => typeof value === "boolean";
const range = (min: number, max: number, integer = false): Check => (value) =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value));
const list = (check: Check, limit: number, min = 0): Check => (value) =>
  Array.isArray(value) && value.length >= min && value.length <= limit && value.every(check);
const text = (max: number): Check => (value) => typeof value === "string" && value.length <= max && !!value.trim() &&
  !/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]|\b(?:javascript:|vbscript:|data:(?:[\w.+-]+\/|;|,))|!\[[^\[\]]*\]\s*\(/i.test(value);
const id: Check = (value) => typeof value === "string" && /^[a-zA-Z0-9_:-]{1,160}$/.test(value);
const exact = (keys: Record<string, Check>): Check => (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return Object.keys(record).every((key) => Object.hasOwn(keys, key)) && Object.entries(keys).every(([key, check]) => check(record[key]));
};
const sparse = (keys: string[], check: Check) => exact(Object.fromEntries(keys.map((key) => [key, optional(check)])));
const pool: Check = (value) => exact({ current: range(0, 1_000_000, true), max: range(0, 1_000_000, true) })(value)
  && (value as Pool).current <= (value as Pool).max;
const itemFields = {
  type: literal(foundryItemTypes), quantity: range(0, 1_000_000, true), matchSrd: optional(bool), equipped: optional(bool), prepared: optional(bool),
  description: optional(text(foundryLimits.description)), weight: optional(range(0, 1_000_000)),
  priceGp: optional(range(0, 1_000_000_000)), level: optional(range(0, 20, true)),
};
const actor = exact({
  sourceId: optional(id), type: literal(["character", "npc"]), imageAssetId: optional(id),
  items: list(exact({ name: text(160), ...itemFields }), foundryLimits.items),
  hp: pool, attributes: sparse(Object.values(foundryAbilities), range(1, 30, true)),
  hitDice: optional(exact({ current: range(0, 20, true), max: range(1, 20, true), size: literal(["d6", "d8", "d10", "d12"]) })),
  level: optional(range(1, 20, true)), class: optional(text(120)), species: optional(text(120)), background: optional(text(120)),
  armorClass: optional(range(0, 100, true)), speed: optional(range(0, 10000)), proficiencyBonus: optional(range(0, 30, true)),
  notes: optional(text(foundryLimits.description)), currency: optional(sparse(["pp", "gp", "ep", "sp", "cp"], range(0, 1_000_000_000, true))),
  saveProficiencies: optional(list(literal(Object.values(foundryAbilities)), 6)),
  skillProficiencies: optional(list(literal(Object.values(foundrySkills)), 18)), skillExpertise: optional(list(literal(Object.values(foundrySkills)), 18)),
  spellSlots: optional(sparse(Array.from({ length: 9 }, (_, index) => "level" + (index + 1)), pool))
});

const dimension = range(1, foundryLimits.dimension);
const position = range(0, foundryLimits.dimension);
const placement = { x: position, y: position, width: dimension, height: dimension, hidden: bool };
const scene = exact({
  width: dimension, height: dimension, gridType: isGridType, gridSize: range(1, 4096),
  gridOrigin: optional(exact({ x: range(-4096, 4096), y: range(-4096, 4096) })),
  showGrid: bool, visibilityMode: literal(["dynamic", "fog"]), backgroundAssetId: optional(id),
  walls: list(exact({
    x1: position, y1: position, x2: position, y2: position, kind: literal(["wall", "door", "window"]),
    open: optional(bool), locked: optional(bool), concealed: optional(bool), blocksVision: bool, blocksMovement: bool
  }), MAX_SCENE_WALLS),
  lights: list(exact({
    x: position, y: position, radius: range(.01, 100_000), brightRadius: range(0, 100_000), dimRadius: range(0, 100_000),
    intensity: range(0, 1), kind: literal(["light", "darkness"]), shadows: bool,
    color: (value) => typeof value === "string" && /^#[a-f\d]{6}$/i.test(value)
  }), MAX_SCENE_LIGHTS),
  tiles: list(exact({ ...placement, label: text(60), imageAssetId: id }), foundryLimits.tiles),
  tokens: list(exact({
    ...placement, name: text(160), rotation: range(0, 360), locked: bool, visionEnabled: bool, visionRadius: range(0, 100_000),
    disposition: literal(["friendly", "neutral", "hostile"]), imageAssetId: optional(id), actorSourceId: optional(id),
  }), foundryLimits.tokens),
});
const checks: Record<FoundryDraft["kind"], Check> = {
  actor, item: exact(itemFields), scene, journal: exact({ body: text(foundryLimits.journal) }),
  rollable_table: exact({ category: literal(["encounter", "loot", "rumor"]), entries: list(exact({ text: text(500), weight: range(1, 10_000, true) }), 100, 1) }),
};

/** Validate local and persisted drafts at each trust boundary. No raw source object
 * or foreign permissions, HTML, automation fields or identifiers enter engine state. */
export function checkFoundryDraft(entity: { kind: string; name: string; data: unknown }): asserts entity is FoundryDraft {
  const { kind, name, data } = entity;
  if (!Object.hasOwn(checks, kind) || !text(kind === "rollable_table" ? 100 : 160)(name) || !checks[kind as FoundryDraft["kind"]](data)) {
    throw new Error("Check the name, fields and size limits for this " + kind.replaceAll("_", " ") + ".");
  }
  if (kind !== "scene") return;
  const { width, height, walls, lights, tiles, tokens } = data as FoundryScene;
  const outside = (x: number, y: number) => x > width || y > height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || walls.some((wall) =>
    !validDoorConcealment(wall) || outside(wall.x1, wall.y1) || outside(wall.x2, wall.y2) || (wall.x1 === wall.x2 && wall.y1 === wall.y2) || (wall.open && wall.locked)) ||
    lights.some((light) => outside(light.x, light.y) || Math.max(light.brightRadius ?? 0, light.dimRadius ?? 0) !== light.radius) ||
    [...tiles, ...tokens].some((piece) => outside(piece.x + piece.width, piece.y + piece.height))) {
    throw new Error("Check the map size and placement of walls, lights, tiles and tokens.");
  }
  const sources: Token[] = tokens.map((token, index) => ({
    ...token, id: String(index), sceneId: "", metadata: {}, createdAt: "", updatedAt: ""
  }));
  if (exceedsSceneVisionBudget(walls, lights, sources)) throw new Error("This scene exceeds the vision budget. Reduce walls, lights or token vision.");
}
