import { dnd5eSpellUsesAttack } from "@open-tabletop/api-contracts/dnd-spells";
import type { AreaSpellAim, AreaSpellCover, AreaSpellUnit } from "@open-tabletop/api-contracts";
import { spellCube } from "./area-spell-pattern.js";
export { spellPatternPoint, spellPatternProblem } from "./area-spell-pattern.js";
import { alliedPieces, spellZoneRegion, spellZoneRule, stayingSpellProfile, wallAreaPoints, type SpellZoneRule } from "./spell-zones.js";
import { templateTargets } from "./annotation-geometry.js";
import { checkFire } from "./firing-lines.js";
import { gridAreaLength, isProjectedGrid, sceneGridSize } from "./scene-grid.js";
import { FEET_PER_CELL, measureTokenRange, tokenElevation } from "./tactical.js";
import type { Item, Scene, Token, VisionPoint } from "./types.js";
import { tokenCenter } from "./vision.js";

export interface AreaSpellProfile {
  id: string;
  shape: "circle" | "cone" | "line" | "cube" | "targets" | "emanation" | "wall" | "place";
  pointLimit?: number;
  unit?: AreaSpellUnit;
  singleSave?: "touch" | "sight";
  melee?: boolean;
  reminder?: string;
  length: number;
  range: number;
  level: number;
  ability: string;
  half: boolean;
  damageType: string;
  components?: Array<{ damageType: string; dice: number; faces: number; increase: number }>;
  evocation: boolean;
  /** Vertical cylinder from the ground. */
  height?: number;
  /** Set when the casting itself asks nobody for a save. The area does its work later. */
  onCast?: "none";
  /** No damage at all, only a save. */
  harmless?: true;
  condition?: "restrained" | "prone";
  sparesCaster?: true;
  /** What "place" puts down, and how many feet across it is. */
  piece?: "caster" | "summon";
  size?: number;
  /** What stays on the map afterwards. */
  zone?: SpellZoneRule;
}

export const moonbeamProfile: AreaSpellProfile = {
  id: "moonbeam", shape: "circle", length: 5, height: 40, range: 120, level: 2, half: true,
  ability: "constitution", damageType: "radiant", evocation: true,
};

const supported = ["moonbeam", "acid-splash", "burning-hands", "shatter", "fireball", "lightning-bolt", "cone-of-cold", "circle-of-death", "freezing-sphere"];

const attacks = new Set(["fire-bolt", "chill-touch", "starry-wisp", "eldritch-blast", "poison-spray", "ray-of-sickness",
  "scorching-ray", "guiding-bolt", "ray-of-frost", "shocking-grasp"]);
const saveSpells = {
  "sacred-flame": { level: 0, range: 60, damageType: "radiant", formula: "1d8", ability: "dexterity" },
  "inflict-wounds": { level: 1, range: 5, damageType: "necrotic", formula: "2d10", ability: "constitution" },
  "blight": { level: 4, range: 30, damageType: "necrotic", formula: "8d8", ability: "constitution" },
} as const;
const reminders = new Map([
  ["sacred-flame", "A visible creature makes a Dexterity save without a bonus from half or three-quarters cover."],
  ["blight", "A visible Plant creature automatically fails. Resolve withering nonmagical plants without creature sheets separately."],
  ["thunderwave", "Creatures that fail are pushed 10 ft. Move loose objects yourself. The boom carries 300 ft."],
  ["fire-storm", "Arrange two to ten cubes. Each needs a neighbour along a face. Check unattended flammable objects."],
  ["meteor-swarm", "Choose four distinct points the caster can see. Each creature saves once. Check unattended objects and ignition."],
  ["circle-of-death", "Check for powdered black pearl worth at least 500 GP. The spell requires it without consuming it."],
  ["freezing-sphere", "Immediate burst. Rule on frozen water and trapped swimmers at the table. Use a manual cast to hold the globe."],
  ["sunburst", "Use Scheduled effects for end-of-turn CON saves. Track Blinded outside initiative manually and dispel darkness spells in the area."],
  ["ice-storm", "In initiative the ground stays difficult until the end of the caster’s next turn."],
  ["starry-wisp", "On a hit the target also sheds Dim Light in a 10-foot radius until the end of the caster’s next turn."],
]);

/** Use total character level for cantrips and the slot actually spent for leveled spells. */
export function directedSpellCount(profile: AreaSpellProfile, slotLevel: number, characterLevel: number) {
  switch (profile.unit) {
    case "dart": return slotLevel + 2;
    case "ray": return slotLevel + 1;
    case "beam": return characterLevel >= 17 ? 4 : characterLevel >= 11 ? 3 : characterLevel >= 5 ? 2 : 1;
    default: return 1;
  }
}

const cylinders = {
  "ice-storm": {
    level: 4, length: 20, range: 300, upcast: "1d10 bludgeoning",
    components: [
      { damageType: "bludgeoning", dice: 2, faces: 10, increase: 1 },
      { damageType: "cold", dice: 4, faces: 6, increase: 0 },
    ],
  },
  "flame-strike": {
    level: 5, length: 10, range: 60, upcast: "1d6 fire + 1d6 radiant",
    components: [
      { damageType: "fire", dice: 5, faces: 6, increase: 1 },
      { damageType: "radiant", dice: 5, faces: 6, increase: 1 },
    ],
  },
};

export function areaSpellComponents(profile: AreaSpellProfile, level: number) {
  return profile.components?.map(({ damageType, dice, faces, increase }) => ({
    damageType, formula: (dice + (level - profile.level) * increase) + "d" + faces,
  }));
}

/** Use the actual item's action, range, area and save. Other spells retain their usual actions. */
export function areaSpellProfile(item: Pick<Item, "systemId" | "type" | "data">): AreaSpellProfile | undefined {
  const data = item.data;
  const id = data.compendiumId ?? data.compendiumEntryId;
  if (item.systemId !== "dnd-5e-srd" || item.type !== "spell" || typeof id !== "string"
      || data.atWill || data.noSpellSlotRequired
      || typeof data.level !== "number" || !Number.isInteger(data.level) || data.level < 0 || data.level > 9) return;
  const stays = stayingSpellProfile(id, data);
  if (stays) return stays;
  if (data.action !== "action" || typeof data.damageFormula !== "string" || typeof data.range !== "string") return;
  const save = data.save as { ability?: unknown; success?: unknown } | undefined;
  if (id === "ice-storm" || id === "flame-strike") {
    const { range, length, level, upcast, components } = cylinders[id];
    const breakdown = data.damageBreakdown as Record<string, unknown> | undefined;
    if (data.concentration || save?.ability !== "dexterity" || save.success !== "half" || data.level !== level ||
        data.range !== range + " ft" || data.area !== length + "-foot-radius, 40-foot-high cylinder" ||
        data.upcastFormula !== upcast || !breakdown || Object.keys(breakdown).length !== 2 ||
        components.some(c => breakdown[c.damageType] !== c.dice + "d" + c.faces) ||
        data.damageFormula !== components.map(c => c.dice + "d" + c.faces).join("+")) return;
    return {
      id, shape: "circle", range, length, height: 40, level, ability: save.ability, half: true, components,
      damageType: components.map(c => c.damageType).join(" + "), evocation: data.school === "evocation", reminder: reminders.get(id),
      ...(id === "ice-storm" && { zone: spellZoneRule(id) }),
    };
  }
  if (typeof data.damageType !== "string") return;
  if (id === "sacred-flame" || id === "inflict-wounds" || id === "blight") {
    const { level, range, damageType, formula, ability } = saveSpells[id];
    const touch = id === "inflict-wounds";
    if (data.concentration || data.level !== level || data.range !== (touch ? "touch" : range + " ft") ||
        data.damageFormula !== formula || data.damageType !== damageType || save?.ability !== ability ||
        save.success !== (level ? "half" : undefined)) return;
    return {
      id, shape: "targets", singleSave: touch ? "touch" : "sight", length: 0, range, level, ability,
      half: level > 0, damageType, evocation: data.school === "evocation", reminder: reminders.get(id),
    };
  }
  const darts = id === "magic-missile";
  if (darts || attacks.has(id)) {
    const melee = data.range === "touch";
    const range = melee ? 5 : Number(/^(\d{1,3}) ft$/.exec(data.range)?.[1]);
    if (!range || data.concentration || (darts ? data.automaticHit !== true : !dnd5eSpellUsesAttack(data))) return;
    if (darts && (data.level !== 1 || data.dartCount !== 3 || data.damageFormula !== "3d4+3" || data.damageType !== "force")) return;
    if (id === "scorching-ray" && (data.level !== 2 || data.rayCount !== 3 || data.damageFormula !== "2d6")) return;
    if (id === "eldritch-blast" && (data.level !== 0 || data.damageFormula !== "1d10")) return;
    return {
      id, shape: "targets", unit: darts ? "dart" : id === "scorching-ray" ? "ray" : id === "eldritch-blast" ? "beam" : "attack",
      melee, length: 0, range, level: data.level, evocation: data.school === "evocation", half: false,
      damageType: data.damageType, ability: darts ? "automatic" : "attack", reminder: reminders.get(id),
    };
  }
  if (id === "meteor-swarm") {
    const area = data.area as { shape?: unknown; radiusFt?: unknown } | undefined;
    if (data.concentration || data.level !== 9 || data.range !== "1 mile" || data.pointCount !== 4 || !data.affectedOnlyOnce ||
        area?.shape !== "sphere" || area.radiusFt !== 40 || data.damageFormula !== "20d6" || data.secondaryDamageFormula !== "20d6" ||
        data.damageType !== "fire" || data.secondaryDamageType !== "bludgeoning" ||
        save?.ability !== "dexterity" || save.success !== "half") return;
    return {
      id, shape: "circle", pointLimit: 4, range: 5280, length: 40, level: 9, ability: save.ability, half: true,
      components: ["fire", "bludgeoning"].map(damageType => ({ damageType, dice: 20, faces: 6, increase: 0 })),
      damageType: "fire + bludgeoning", evocation: data.school === "evocation", reminder: reminders.get(id),
    };
  }
  if (id === "fire-storm" || id === "thunderwave") {
    const self = id === "thunderwave";
    const ability = self ? "constitution" : "dexterity";
    if (data.concentration || save?.success !== "half" || save.ability !== ability ||
        data.level !== (self ? 1 : 7) || data.range !== (self ? "self" : "150 ft") ||
        data.damageType !== (self ? "thunder" : "fire") || data.damageFormula !== (self ? "2d8" : "7d10") ||
        (self ? data.area !== "15-foot cube" || data.upcastFormula !== "1d8" :
          data.cubeCount !== 10 || data.area !== "up to ten contiguous 10-foot cubes")) return;
    return {
      id, shape: "cube", ...(!self && { pointLimit: 10 }), range: self ? 0 : 150, length: self ? 15 : 10,
      level: data.level, half: true, ability, damageType: data.damageType,
      evocation: data.school === "evocation", reminder: reminders.get(id),
    };
  }
  if (id === "sunburst") {
    const area = data.area as { shape?: unknown; radiusFt?: unknown } | undefined;
    if (data.concentration || data.level !== 8 || data.range !== "150 ft" || data.damageType !== "radiant" ||
        data.damageFormula !== "12d6" || area?.shape !== "sphere" || area.radiusFt !== 60 ||
        save?.ability !== "constitution" || save.success !== "half" || data.condition !== "Blinded" ||
        data.conditionDuration !== "1 minute" || data.repeatSave !== "end of each target turn") return;
    return { id, shape: "circle", length: 60, range: 150, level: 8, ability: "constitution", damageType: "radiant",
      half: true, evocation: data.school === "evocation", reminder: reminders.get(id) };
  }
  if (!supported.includes(id)) return;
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
    half: save.success === "half", damageType: data.damageType, evocation: data.school === "evocation", reminder: reminders.get(id),
  };
}

/** Advisory estimate. A GM can adjudicate barriers, creatures or furnishings
 * that the scene walls and the five sampled rays do not model. */
export function estimateSpellCover(clear: number): AreaSpellCover {
  return clear === 0 ? "total" : clear === 1 ? "three-quarters" : clear <= 3 ? "half" : "none";
}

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
  const region = spellMapProblem(scene, profile) ? undefined : spellZoneRegion(scene, { id: profile.id }, center, caster);
  if (region?.shape?.kind !== "circle") return;
  const { radius } = region.shape;
  const area = { templateShape: "circle" as const, points: [center, { x: center.x + radius, y: center.y }], radius, polygon: undefined };
  const inside = tokens.filter(token => token.sceneId === scene.id && token.layer !== "map" && !!token.actorId &&
    (!profile.zone?.sparesAllies || !alliedPieces(token, caster)) && region.touches(token));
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
  const footprints = tokens.filter(token => token.sceneId === scene.id && token.layer !== "map" && !!token.actorId && (!(self || profile.sparesCaster) || token.id !== caster.id));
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
