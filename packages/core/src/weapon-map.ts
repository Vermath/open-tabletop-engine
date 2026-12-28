import type { DndWeaponTargetingInput } from "@open-tabletop/api-contracts";
import { estimateSpellCover } from "./area-spell-profile.js";
import { checkFire } from "./firing-lines.js";
import { gridCellAt, gridStepCount, sceneGridSize } from "./scene-grid.js";
import { FEET_PER_CELL, tokenElevation } from "./tactical.js";
import type { CoverLevel, Item, Scene, Token, VisionPoint } from "./types.js";
import { tokenCenter } from "./vision.js";

type Mode = NonNullable<DndWeaponTargetingInput["mode"]>;
export interface WeaponRange { mode: Mode; normal: number; maximum: number }

/** The host and planner use the owned item, never a client-supplied range.
 * A spear can either strike within reach or use its listed Thrown range. */
export function weaponRanges(item: Pick<Item, "data">): WeaponRange[] {
  const { weaponKind, range, properties } = item.data;
  const has = (property: string) => Array.isArray(properties) &&
    properties.some(p => typeof p === "string" && p.trim().toLowerCase() === property);
  const modes: WeaponRange[] = [];
  if (weaponKind === "melee") {
    const reach = has("reach") ? 10 : 5;
    modes.push({ mode: "melee", normal: reach, maximum: reach });
  }
  const kind = weaponKind === "ranged" ? "ranged" : weaponKind === "melee" && has("thrown") ? "thrown" : undefined;
  const match = typeof range === "string" && /^(?:range\s+)?([1-9]\d{0,3})(?:\s*\/\s*([1-9]\d{0,3}))?(?:\s*(?:ft\.?|feet))?$/i.exec(range.trim());
  if (kind && match) {
    const normal = Number(match[1]), maximum = Number(match[2] ?? match[1]);
    if (maximum >= normal) modes.push({ mode: kind, normal, maximum });
  }
  return modes;
}

/** Stat blocks distinguish Reach from range in one line. A form, target
 * restriction or other unsupported qualifier needs a table ruling. */
export function monsterAttackRanges(value: unknown): WeaponRange[] {
  if (typeof value !== "string" || value.length > 96) return [];
  const text = value.trim();
  const reach = /^reach\s+([1-9]\d{0,2})\s*(?:ft\.?|feet)(?:\s+or\s+(.+))?$/i.exec(text);
  const modes: WeaponRange[] = [];
  if (reach) {
    modes.push({ mode: "melee", normal: Number(reach[1]), maximum: Number(reach[1]) });
    if (!reach[2]) return modes;
  }
  const range = reach?.[2] ?? text;
  if (!/(?:ft\.?|feet)$/i.test(range)) return [];
  const [ranged] = weaponRanges({ data: { weaponKind: "ranged", range } });
  if (!ranged || (ranged.maximum <= 10 && !/^range\s/i.test(range))) return [];
  return [...modes, ranged];
}

type Grid = Pick<Scene, "gridSize" | "gridOrigin" | "gridType">;

/** Grid combat counts diagonal neighbors and each occupied square. On
 * projected maps use the scene's calibrated axial or diamond coordinates.
 * Callers reject gridless scenes, which have no scale in feet. */
export function weaponDistance(scene: Grid, source: Token, target: Token, point: VisionPoint = tokenCenter(target)): number {
  const center = tokenCenter(source);
  const cell = sceneGridSize(scene);
  const offset = (a: number, b: number) => (Math.max(cell, a) + Math.max(cell, b)) / 2 - cell;
  let cells: number;
  if (scene.gridType === "square") {
    cells = Math.max(Math.abs(center.x - point.x) - offset(source.width, target.width),
      Math.abs(center.y - point.y) - offset(source.height, target.height)) / cell;
  } else {
    // Match projected spell zones. A token already occupies its centre
    // cell, so only its footprint beyond that cell extends its reach.
    const occupied = offset(Math.max(source.width, source.height), Math.max(target.width, target.height));
    cells = Math.max(0, gridStepCount(scene, gridCellAt(scene, center), gridCellAt(scene, point)) - occupied / cell);
  }
  const ft = Math.max(cells * FEET_PER_CELL, Math.abs(tokenElevation(target) - tokenElevation(source)));
  return Math.round(ft * 1e6) / 1e6;
}

/** A directional GM ruling supersedes estimated physical cover. Opaque
 * barriers can also block sight, independently of physical cover. */
export function weaponCover(scene: Pick<Scene, "walls" | "coverOverrides">, source: Token, target: Token) {
  const fire = checkFire(scene, tokenCenter(source), [target]);
  const line = fire.lines.get(target.id)!;
  const override = scene.coverOverrides?.find(row => row.sourceTokenId === source.id && row.targetTokenId === target.id);
  const estimated = estimateSpellCover(line.physical);
  const level: CoverLevel = override?.level ?? (estimated === "three-quarters" ? "three_quarters" : estimated);
  const bonus = level === "half" ? 2 : level === "three_quarters" ? 5 : 0;
  return {
    level, bonus, clear: line.physical, manual: Boolean(override), onWall: fire.onWall && !override,
    lineOfSight: line.rays.some(ray => !ray.sight && (!ray.physical || !!override)),
  } as const;
}

export function describeWeaponPath(
  range: WeaponRange, distance: number, cover: ReturnType<typeof weaponCover>,
) {
  const label = range.mode === "melee" ? range.maximum + " ft reach"
    : (range.mode === "thrown" ? "Thrown " : "Range ") + range.normal +
      (range.normal === range.maximum ? "" : "/" + range.maximum) + " ft";
  const obstruction = cover.level === "total" ? "total cover" : cover.level === "none" ? "no cover"
    : (cover.level === "half" ? "half cover" : "three-quarters cover") + " (+" + cover.bonus + " AC)";
  return Math.round(distance * 100) / 100 + " ft · " + label + " · " + (cover.manual ? "GM ruling · " : "") + obstruction;
}
