import type { AreaSpellCover } from "@open-tabletop/api-contracts";
import { templateTargets } from "./annotation-geometry.js";
import { checkFire } from "./firing-lines.js";
import { isProjectedGrid, sceneGridSize } from "./scene-grid.js";
import { FEET_PER_CELL, measureTokenRange, tokenElevation } from "./tactical.js";
import type { Item, Scene, Token, VisionPoint } from "./types.js";
import { tokenCenter } from "./vision.js";

export interface AreaSpellProfile {
  id: string;
  shape: "circle" | "cone" | "line";
  length: number;
  range: number;
  level: number;
  ability: string;
  half: boolean;
  damageType: string;
  evocation: boolean;
  /** Vertical cylinder from the ground. */
  height?: number;
}

export const moonbeamProfile: AreaSpellProfile = {
  id: "moonbeam", shape: "circle", length: 5, height: 40, range: 120, level: 2, half: true,
  ability: "constitution", damageType: "radiant", evocation: true,
};

const supported = ["moonbeam", "acid-splash", "burning-hands", "shatter", "fireball", "lightning-bolt", "cone-of-cold"];

/** Restrict this workflow to supported, single-type SRD areas. Use the
 * sheet's actual area, range and save. Other spells retain their usual actions. */
export function areaSpellProfile(item: Pick<Item, "systemId" | "type" | "data">): AreaSpellProfile | undefined {
  const data = item.data;
  const id = data.compendiumId ?? data.compendiumEntryId;
  if (item.systemId !== "dnd-5e-srd" || item.type !== "spell" || typeof id !== "string" || !supported.includes(id)
      || data.action !== "action" || data.atWill || data.noSpellSlotRequired
      || typeof data.level !== "number" || !Number.isInteger(data.level) || data.level < 0 || data.level > 9
      || typeof data.damageFormula !== "string" || typeof data.damageType !== "string"
      || typeof data.range !== "string") return;
  const save = data.save as { ability?: unknown; success?: unknown } | undefined;
  if (save?.ability !== "dexterity" && save?.ability !== "constitution") return;
  if (id === "moonbeam") {
    const area = data.area as { shape?: unknown; radiusFt?: unknown; heightFt?: unknown } | undefined;
    if (area?.shape !== "cylinder" || area.radiusFt !== 5 || area.heightFt !== 40 || save.ability !== "constitution" ||
        data.level !== 2 || data.range !== "120 ft" || data.concentration !== true || data.damageType !== "radiant") return;
    return moonbeamProfile;
  }
  if (data.concentration || typeof data.area !== "string") return;
  const match = /^(\d{1,3})-foot(-radius sphere| cone| line, 5 feet wide)$/.exec(data.area);
  if (!match || !Number(match[1])) return;
  const shape = match[2] === "-radius sphere" ? "circle" : match[2] === " cone" ? "cone" : "line";
  const range = shape === "circle" ? Number(/^(\d{1,3}) ft$/.exec(data.range)?.[1]) : 0;
  if (shape === "circle" ? !range : data.range !== "self") return;
  return {
    id, shape, length: Number(match[1]), range, level: data.level, ability: save.ability,
    half: save.success === "half", damageType: data.damageType, evocation: data.school === "evocation",
  };
}

/** Advisory estimate. A GM can adjudicate barriers, creatures or furnishings
 * that the scene walls and the five sampled rays do not model. */
export function estimateSpellCover(clear: number): AreaSpellCover {
  return clear === 0 ? "total" : clear === 1 ? "three-quarters" : clear <= 3 ? "half" : "none";
}

export function spellMapProblem(scene: Pick<Scene, "gridType">, profile: AreaSpellProfile) {
  if (scene.gridType === "gridless") return "Use a calibrated grid to measure spells in feet, or resolve this spell manually.";
  if (isProjectedGrid(scene.gridType) && profile.shape !== "circle") return "Use a manual template for a line or cone on this grid.";
}

/** Pass only the tokens and barriers visible to this seat. The server repeats
 * the same test against the full scene. Sphere centers are at ground level.
 * A self cone or line travels horizontally at the caster's elevation. */
export function areaSpellMap(scene: Pick<Scene, "id" | "gridSize" | "gridType" | "gridOrigin" | "walls">,
  caster: Token, profile: AreaSpellProfile, point: VisionPoint, tokens: readonly Token[]) {
  if (spellMapProblem(scene, profile)) return;
  const source = tokenCenter(caster);
  const pixels = sceneGridSize(scene) / FEET_PER_CELL;
  const radius = profile.length * pixels;
  const self = profile.shape !== "circle";
  const start = self ? source : point;
  const delta = { x: point.x - source.x, y: point.y - source.y };
  const length = Math.hypot(delta.x, delta.y);
  if (self && length < 1e-6) return;
  const edge = self ? { x: source.x + delta.x * radius / length, y: source.y + delta.y * radius / length }
    : { x: point.x + radius, y: point.y };
  const area = { templateShape: profile.shape, points: [start, edge], radius: self ? radius / 2 : radius };
  const footprints = tokens.filter(token => token.layer !== "map" && !!token.actorId && (!self || token.id !== caster.id));
  const inside = templateTargets(scene, area, footprints).filter(token => {
    if (self) {
      const dz = Math.abs(tokenElevation(token) - tokenElevation(caster));
      const center = tokenCenter(token);
      const forward = ((center.x - source.x) * delta.x + (center.y - source.y) * delta.y) / length;
      if (forward <= 0) return false;
      if (profile.shape === "line") return dz <= FEET_PER_CELL / 2;
      const lateral = Math.abs((center.y - source.y) * delta.x - (center.x - source.x) * delta.y) / length;
      return Math.hypot(lateral, dz * pixels) <= forward / 2 + Math.max(token.width, token.height) / 2;
    }
    if (profile.height !== undefined) return tokenElevation(token) >= 0 && tokenElevation(token) <= profile.height;
    if (!tokenElevation(token)) return true;
    const overhang = Math.max(0, Math.max(token.width, token.height) - (isProjectedGrid(scene.gridType) ? scene.gridSize : 0)) / 2;
    const horizontal = measureTokenRange(scene, { ...point, width: 0, height: 0 }, token).distance;
    return Math.hypot(Math.max(0, horizontal - overhang / pixels), tokenElevation(token)) <= profile.length;
  });
  const fromCaster = checkFire(scene, source, inside, self ? undefined : point);
  const burst = self ? fromCaster : checkFire(scene, start, inside);
  const targets = inside.map(token => {
    const clear = burst.lines.get(token.id)!.physical;
    return { token, clear, cover: estimateSpellCover(clear), visible: !!fromCaster.lines.get(token.id)!.sight };
  });
  const distance = self ? 0 : measureTokenRange(scene, caster, { ...point, width: 0, height: 0 }).direct!;
  return {
    area, targets, distance, blocked: !!fromCaster.aim?.physical || burst.onWall,
    obscured: !!fromCaster.aim?.sight, outOfRange: distance > profile.range + 1e-7,
  };
}
