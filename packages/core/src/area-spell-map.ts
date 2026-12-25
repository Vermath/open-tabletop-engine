import type { AreaSpellAim } from "@open-tabletop/api-contracts";
import { spellCube } from "./area-spell-pattern.js";
export { spellPatternPoint, spellPatternProblem } from "./area-spell-pattern.js";
import { estimateSpellCover, type AreaSpellProfile } from "./area-spell-profile.js";
export * from "./area-spell-profile.js";
import { reachesSide, spellZoneRegion, wallAreaPoints } from "./spell-zones.js";
import { templateTargets } from "./annotation-geometry.js";
import { checkFire } from "./firing-lines.js";
import { gridAreaLength, isProjectedGrid, sceneGridSize } from "./scene-grid.js";
import { FEET_PER_CELL, measureTokenRange, tokenElevation } from "./tactical.js";
import type { Scene, Token, VisionPoint } from "./types.js";
import { tokenCenter } from "./vision.js";

export function spellMapProblem(scene: Pick<Scene, "gridType">, profile: AreaSpellProfile) {
  if (scene.gridType === "gridless") return "Use a calibrated grid to measure spells in feet, or resolve this spell manually.";
  if (isProjectedGrid(scene.gridType) && ["cone", "line", "cube", "wall"].includes(profile.shape)) return "Use a manual template for a line, cone or cube on this grid.";
}

type SpellScene = Pick<Scene, "id" | "gridSize" | "gridType" | "gridOrigin" | "walls">;

/** Pass only visible tokens and barriers. The server repeats the same checks
 * against the full scene. Multiple bursts affect each token once, using its
 * least obstructed path. Partial placements are allowed during aiming. */
export function areaSpellMap(scene: SpellScene, caster: Token, profile: AreaSpellProfile, point: VisionPoint,
  tokens: readonly Token[], morePoints: readonly VisionPoint[] = [], wall: Pick<AreaSpellAim, "ring" | "flip"> = {}) {
  if (profile.shape === "wall") return wallMap(scene, caster, profile, point, tokens, morePoints[0], wall);
  if (profile.shape === "emanation") return emanationMap(scene, caster, profile, tokens);
  if (morePoints.length >= (profile.pointLimit ?? 1)) return;
  const primary = spellPart(scene, caster, profile, point, tokens);
  if (!primary) return;
  const footprints = [primary.area];
  if (!morePoints.length) return { ...primary, footprints };
  const targets = new Map(primary.targets.map(row => [row.token.id, row]));
  for (const next of morePoints) {
    const part = spellPart(scene, caster, profile, next, tokens);
    if (!part) return;
    footprints.push(part.area);
    primary.distance = Math.max(primary.distance, part.distance);
    primary.blocked ||= part.blocked;
    primary.obscured ||= part.obscured;
    primary.outOfRange ||= part.outOfRange;
    for (const row of part.targets) {
      const prior = targets.get(row.token.id);
      if (!prior || row.clear > prior.clear) targets.set(row.token.id, row);
    }
  }
  return { ...primary, targets: [...targets.values()], footprints };
}

/** The hot side comes later. Only the wall itself burns anyone as it appears. */
function wallMap(scene: SpellScene, caster: Token, profile: AreaSpellProfile, point: VisionPoint, tokens: readonly Token[],
  end: VisionPoint | undefined, { ring, flip }: Pick<AreaSpellAim, "ring" | "flip">) {
  const region = spellMapProblem(scene, profile) ? undefined
    : spellZoneRegion(scene, { id: profile.id, ...(ring ? { ring } : { end }), ...(flip && { flip }) }, point);
  if (!region) return;
  const far = !ring && end ? end : point;
  const sight = [point, far].map(at => checkFire(scene, tokenCenter(caster), [], at).aim);
  const inside = tokens.filter(token => token.sceneId === scene.id && token.layer !== "map" && !!token.actorId && region.touches(token));
  const seen = checkFire(scene, tokenCenter(caster), inside);
  const distance = Math.max(...[point, far].map(at => measureTokenRange(scene, caster, { ...at, width: 0, height: 0 }).direct!));
  const radius = 10 * sceneGridSize(scene) / FEET_PER_CELL;
  const area = ring ? { templateShape: "circle" as const, points: [point, { x: point.x + radius, y: point.y }], radius, polygon: undefined }
    : { templateShape: "cube" as const, points: [point, far], radius, polygon: wallAreaPoints(point, far, sceneGridSize(scene) / FEET_PER_CELL, flip) };
  return {
    area, footprints: [area], distance, blocked: sight.some(ray => !!ray?.physical), obscured: sight.some(ray => !!ray?.sight),
    targets: inside.map(token => ({ token, clear: 5, cover: "none" as const, visible: !!seen.lines.get(token.id)!.sight })),
    outOfRange: distance > profile.range + 1e-7,
  };
}

/** It surrounds the caster and moves along. Nobody is asked for a save until it reaches them. */
function emanationMap(scene: SpellScene, caster: Token, profile: AreaSpellProfile, tokens: readonly Token[]) {
  const center = tokenCenter(caster);
  const region = spellMapProblem(scene, profile) ? undefined : spellZoneRegion(scene, { id: profile.id, ...(profile.custom && { custom: profile.custom }) }, center, caster);
  if (region?.shape?.kind !== "circle") return;
  const { radius } = region.shape;
  const affects = profile.custom?.affects ?? profile.zone?.affects;
  const area = { templateShape: "circle" as const, points: [center, { x: center.x + radius, y: center.y }], radius, polygon: undefined };
  const inside = tokens.filter(token => token.sceneId === scene.id && token.layer !== "map" && !!token.actorId &&
    // "You and your allies" includes the caster standing in the middle.
    (token.id === caster.id ? affects === "allies" : reachesSide(affects, token, caster) && region.touches(token)));
  const seen = checkFire(scene, center, inside);
  return {
    area, footprints: [area], distance: 0, blocked: false, obscured: false, outOfRange: false,
    targets: inside.map(token => ({ token, clear: 5, cover: "none" as const, visible: !!seen.lines.get(token.id)!.sight })),
  };
}

function spellPart(scene: SpellScene, caster: Token, profile: AreaSpellProfile, point: VisionPoint, tokens: readonly Token[]) {
  if (["targets", "place", "wall", "emanation"].includes(profile.shape) || spellMapProblem(scene, profile)) return;
  const source = tokenCenter(caster);
  const pixels = sceneGridSize(scene) / FEET_PER_CELL;
  const radius = profile.length * pixels;
  const self = !profile.range;
  const cube = profile.shape === "cube" ? spellCube(caster, point, radius, profile) : undefined;
  const start = cube?.origin ?? (self ? source : point);
  const delta = { x: point.x - source.x, y: point.y - source.y };
  const length = Math.hypot(delta.x, delta.y);
  if (self && length < 1e-6) return;
  const edge = self ? { x: source.x + delta.x * radius / length, y: source.y + delta.y * radius / length }
    : { x: point.x + radius, y: point.y };
  const area = { templateShape: profile.shape as Exclude<typeof profile.shape, "targets" | "place" | "wall" | "emanation">, points: [start, edge], radius: self ? radius / 2 : radius, polygon: cube?.polygon };
  const footprints = tokens.filter(token => token.sceneId === scene.id && token.layer !== "map" && !!token.actorId &&
    reachesSide(profile.affects, token, caster) && (!(self || profile.sparesCaster) || token.id !== caster.id));
  const inside = profile.shape === "cube" ? footprints.filter(cube!.inside)
    : templateTargets(scene, { ...area, templateShape: profile.shape as "circle" }, footprints).filter(token => {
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
    const horizontal = gridAreaLength(scene, point, tokenCenter(token)) / pixels;
    return Math.hypot(Math.max(0, horizontal - overhang / pixels), tokenElevation(token)) <= profile.length;
  });
  const fromCaster = checkFire(scene, source, inside, self ? undefined : point);
  const burst = self && !cube ? fromCaster : checkFire(scene, start, inside);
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
