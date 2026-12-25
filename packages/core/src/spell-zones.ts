import type { CombatZoneSpell } from "@open-tabletop/api-contracts";
import { templateTargets } from "./annotation-geometry.js";
import type { AreaSpellProfile } from "./area-spell-profile.js";
import { squareHolds } from "./area-spell-pattern.js";
import { gridAreaLength, isProjectedGrid, sceneGridSize } from "./scene-grid.js";
import { distanceToSegment } from "./vision-sampling.js";
import { FEET_PER_CELL, tokenElevation } from "./tactical.js";
import type { DifficultTerrainRegion, Scene, Token, VisionPoint } from "./types.js";
import { tokenCenter } from "./vision.js";

/** What a spell keeps doing after it has been cast. */
export interface SpellZoneRule {
  rounds: number;
  concentration: boolean;
  /** Moments that ask the GM for saves: a creature arrives, starts its turn there or ends it there. */
  triggers: ReadonlyArray<"entry" | "start" | "end">;
  /** Touching a finished Wall of Fire allows no save. */
  automatic?: true;
  terrain?: true;
  /** Every arrival asks, and so does ending the turn. Most areas ask a creature only once per turn. */
  everyTime?: true;
  follows?: "caster" | "summon";
  /** One side only. The GM can still spare or add someone in the review. */
  affects?: "allies" | "enemies";
  /** Moving it onto a creature counts only when the caster can see that creature. */
  strikesSeen?: true;
  /** Feet it rolls away from its caster at the start of each of their turns. */
  drift?: number;
  /** Over at the end of the caster's next turn. */
  untilNextTurn?: true;
}

interface StayingSpell {
  level: number;
  action?: "bonus";
  /** Range text on the item. */
  range: string;
  area?: string;
  ability?: string;
  damage?: string;
  profile: Pick<AreaSpellProfile, "shape" | "length" | "range"> & Partial<AreaSpellProfile>;
}

const minute = 10, tenMinutes = 100, hour = 600;

const staying: Record<string, StayingSpell> = {
  "web": {
    level: 2, range: "60 ft", area: "20-foot cube", ability: "dexterity",
    profile: { shape: "cube", length: 20, range: 60, onCast: "none", condition: "restrained",
      zone: { rounds: hour, concentration: true, triggers: ["entry", "start"], terrain: true } },
  },
  "entangle": {
    level: 1, range: "90 ft", area: "20-foot square", ability: "strength",
    profile: { shape: "cube", length: 20, range: 90, height: 0, condition: "restrained", sparesCaster: true,
      zone: { rounds: minute, concentration: true, triggers: [], terrain: true } },
  },
  "grease": {
    level: 1, range: "60 ft", area: "10-foot square", ability: "dexterity",
    profile: { shape: "cube", length: 10, range: 60, height: 0, condition: "prone",
      zone: { rounds: minute, concentration: false, triggers: ["entry", "end"], terrain: true, everyTime: true } },
  },
  "spirit-guardians": {
    level: 3, range: "self", area: "15-foot emanation", ability: "wisdom", damage: "3d8",
    profile: { shape: "emanation", length: 15, range: 0, half: true, onCast: "none",
      reminder: "The caster’s side is left alone. Everyone else moves at half Speed inside.",
      zone: { rounds: tenMinutes, concentration: true, triggers: ["entry", "end"], follows: "caster", affects: "enemies" } },
  },
  "wall-of-fire": {
    level: 4, range: "120 ft", ability: "dexterity", damage: "5d8",
    profile: { shape: "wall", length: 60, range: 120, height: 20, half: true,
      reminder: "The wall is opaque. Add a sight-blocking wall to the map if that matters.",
      zone: { rounds: minute, concentration: true, triggers: ["entry", "end"], automatic: true } },
  },
  "conjure-animals": {
    level: 3, range: "60 ft", ability: "dexterity", damage: "3d10",
    profile: { shape: "place", length: 10, range: 60, onCast: "none", piece: "summon", size: 10,
      zone: { rounds: tenMinutes, concentration: true, triggers: ["entry", "end"], follows: "summon", affects: "enemies", strikesSeen: true } },
  },
  "spiritual-weapon": {
    level: 2, action: "bonus", range: "60 ft",
    profile: { shape: "place", length: 0, range: 60, onCast: "none", piece: "summon", size: 5,
      zone: { rounds: minute, concentration: true, triggers: [], follows: "summon" } },
  },
  "misty-step": {
    level: 2, action: "bonus", range: "self",
    profile: { shape: "place", length: 0, range: 30, onCast: "none", piece: "caster" },
  },
  "cloudkill": {
    level: 5, range: "120 ft", area: "20-foot-radius sphere", ability: "constitution", damage: "5d8",
    profile: { shape: "circle", length: 20, range: 120, half: true, reminder: "The fog is Heavily Obscured. A strong wind disperses it.",
      zone: { rounds: tenMinutes, concentration: true, triggers: ["entry", "end"], drift: 10 } },
  },
  "insect-plague": {
    level: 5, range: "300 ft", area: "20-foot-radius sphere", ability: "constitution", damage: "4d10",
    profile: { shape: "circle", length: 20, range: 300, half: true,
      zone: { rounds: tenMinutes, concentration: true, triggers: ["entry", "end"], terrain: true } },
  },
};

const iceStorm: SpellZoneRule = { rounds: 2, concentration: false, triggers: [], terrain: true, untilNextTurn: true };

const own = <T>(table: Record<string, T>, id: string): T | undefined => Object.hasOwn(table, id) ? table[id] : undefined;

export function spellZoneRule(spell: string | CombatZoneSpell): SpellZoneRule | undefined {
  if (typeof spell === "object" && spell.custom) {
    const { rule, affects } = spell.custom;
    return rule && { ...rule, ...(affects && { affects }) };
  }
  const id = typeof spell === "string" ? spell : spell.id;
  return id === "ice-storm" ? iceStorm : own(staying, id)?.profile.zone;
}

/** Read the numbers off the item. A changed spell keeps its ordinary action on the sheet. */
export function stayingSpellProfile(id: string, data: Record<string, unknown>): AreaSpellProfile | undefined {
  const spell = own(staying, id);
  if (!spell) return;
  const save = data.save as { ability?: unknown; success?: unknown } | undefined;
  if (data.level !== spell.level || data.range !== spell.range || data.action !== (spell.action ?? "action") ||
      (spell.area && data.area !== spell.area) || (spell.damage && data.damageFormula !== spell.damage) ||
      save?.ability !== spell.ability || (spell.damage && (save?.success === "half") !== !!spell.profile.half) ||
      (!!spell.profile.zone && !!data.concentration !== spell.profile.zone.concentration)) return;
  if (id === "misty-step" && data.teleportsFt !== 30) return;
  return {
    id, level: spell.level, half: false, evocation: data.school === "evocation",
    ability: spell.ability ?? "automatic",
    // Creatures only save against these, so there is no type to resist.
    damageType: !spell.damage ? "force" : id === "spirit-guardians" ? "radiant" : String(data.damageType),
    ...(!spell.damage && { harmless: true as const }),
    ...spell.profile,
  };
}

/** On the same side of the fight. Two neutral pieces only count as friends when
 * someone plays both, so an unmarked bystander still gets asked about. */
export function alliedPieces(a: Token, b: Token): boolean {
  return a.id === b.id || (a.disposition === b.disposition &&
    (a.disposition !== "neutral" || !!a.ownerUserIds?.some((id) => b.ownerUserIds?.includes(id))));
}

export function reachesSide(affects: "allies" | "enemies" | undefined, token: Token, caster: Token): boolean {
  return !affects || alliedPieces(token, caster) === (affects === "allies");
}

type MapGrid = Pick<Scene, "id" | "gridType" | "gridSize" | "gridOrigin">;

/** Enough to draw the area. The rules below decide who is in it. */
export type SpellZoneShape =
  | { kind: "circle"; center: VisionPoint; radius: number }
  | { kind: "polygon"; points: VisionPoint[] }
  | { kind: "wall"; points: [VisionPoint, VisionPoint]; heat: VisionPoint[] }
  | { kind: "ring"; center: VisionPoint; radius: number; heat: [number, number] };

export interface SpellZoneRegion {
  shape?: SpellZoneShape;
  /** A creature is inside, or the wall runs through it. */
  touches(token: Token): boolean;
  /** Ending a turn here counts. Only a Wall of Fire reaches further than it touches. */
  holds(token: Token): boolean;
}

const slack = 1e-6;
const pixels = (scene: MapGrid, feet: number) => feet * sceneGridSize(scene) / FEET_PER_CELL;
const reach = (token: Pick<Token, "width" | "height">) => Math.max(token.width, token.height) / 2;

export function wallAreaPoints(from: VisionPoint, to: VisionPoint, depth: number, flip = false): VisionPoint[] {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const side = flip ? -depth : depth;
  const nx = -(to.y - from.y) / length * side, ny = (to.x - from.x) / length * side;
  return [from, to, { x: to.x + nx, y: to.y + ny }, { x: from.x + nx, y: from.y + ny }];
}

/** What an emanation left behind needs to know about the creature it came from, in feet. */
export function emanationOrigin(scene: MapGrid, token: Token) {
  return { body: reach(token) / pixels(scene, 1), elevation: tokenElevation(token) };
}

/** The area where it stands right now. `center` moves with the piece it follows,
 * so the same rule can also be asked about any step along the way. */
export function spellZoneRegion(scene: MapGrid, spell: CombatZoneSpell, center: VisionPoint, anchor?: Token): SpellZoneRegion | undefined {
  const profile = spell.custom ?? own(staying, spell.id)?.profile ?? (spell.id === "ice-storm" ? { shape: "circle", length: 20, height: 40 } as const : undefined);
  if (!profile) return;
  const length = pixels(scene, profile.length);
  const same = (inside: SpellZoneRegion["holds"], shape?: SpellZoneShape): SpellZoneRegion => ({ touches: inside, holds: inside, ...(shape && { shape }) });
  if (!length) return same(() => false);
  if (profile.shape === "emanation" || profile.shape === "place") {
    const origin = anchor ? undefined : spell.custom?.origin;
    if (!anchor && !origin) return;
    const projected = isProjectedGrid(scene.gridType);
    const body = anchor ? reach(anchor) : pixels(scene, origin!.body);
    const base = anchor ? tokenElevation(anchor) : origin!.elevation;
    const inside = (token: Token) => {
      // An aura that helps your own side reaches you too.
      if (token.id === anchor?.id) return spell.custom?.affects === "allies";
      const rise = pixels(scene, tokenElevation(token) - base);
      const at = tokenCenter(token);
      const gap = projected
        ? gridAreaLength(scene, center, at) - Math.max(0, body - scene.gridSize / 2) - Math.max(0, reach(token) - scene.gridSize / 2)
        : Math.hypot(at.x - center.x, at.y - center.y) - body - reach(token);
      return Math.hypot(Math.max(0, gap), rise) < length + (projected ? slack : -slack);
    };
    return same(inside, { kind: "circle", center, radius: length + (projected ? 0 : body) });
  }
  if (profile.shape === "cube") {
    const inside = (token: Token) => squareHolds(center, length, profile.height ?? profile.length, token);
    const half = length / 2;
    return same(inside, { kind: "polygon", points: [[-half, -half], [half, -half], [half, half], [-half, half]].map(([x, y]) => ({ x: center.x + x!, y: center.y + y! })) });
  }
  if (profile.shape === "wall") {
    const depth = pixels(scene, 10);
    const tall = (token: Token) => tokenElevation(token) >= 0 && tokenElevation(token) <= (profile.height ?? 0);
    if (spell.ring) {
      const away = (token: Token) => { const at = tokenCenter(token); return Math.hypot(at.x - center.x, at.y - center.y); };
      const touches = (token: Token) => tall(token) && Math.abs(away(token) - depth) < reach(token) - slack;
      // The ring is only 10 feet from wall to centre, so its hot inside is all of it.
      return {
        touches, shape: { kind: "ring", center, radius: depth, heat: spell.flip ? [depth, depth * 2] : [0, depth] },
        holds: token => touches(token) || (tall(token) && (spell.flip
          ? away(token) > depth && away(token) - reach(token) < depth * 2 - slack : away(token) < depth)),
      };
    }
    if (!spell.end) return;
    const { end, flip } = spell;
    const [a, b, , back] = wallAreaPoints(center, end, 1, flip) as [VisionPoint, VisionPoint, VisionPoint, VisionPoint];
    const normal = { x: back.x - a.x, y: back.y - a.y };
    const run = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const along = { x: (b.x - a.x) / run, y: (b.y - a.y) / run };
    // Standing beside a wall that follows the grid is not standing in it.
    const touches = (token: Token) => tall(token) && distanceToSegment(tokenCenter(token), a, b) < reach(token) - slack;
    return {
      touches, shape: { kind: "wall", points: [center, end], heat: wallAreaPoints(center, end, depth, flip) },
      holds: token => {
        if (touches(token)) return true;
        const at = tokenCenter(token), body = reach(token) - slack;
        const side = (at.x - a.x) * normal.x + (at.y - a.y) * normal.y;
        const lengthwise = (at.x - a.x) * along.x + (at.y - a.y) * along.y;
        return tall(token) && side > 0 && side - body < depth && lengthwise > -body && lengthwise < run + body;
      },
    };
  }
  const area = { templateShape: "circle" as const, points: [center, { x: center.x + length, y: center.y }], radius: length };
  return same((token) => {
    if (!templateTargets(scene, area, [token]).length) return false;
    const height = tokenElevation(token);
    if (profile.height !== undefined) return height >= 0 && height <= profile.height;
    if (!height) return true;
    const across = isProjectedGrid(scene.gridType) ? Math.max(0, reach(token) - scene.gridSize / 2) : reach(token);
    return Math.hypot(Math.max(0, gridAreaLength(scene, center, tokenCenter(token)) - across), pixels(scene, height)) <= length + slack;
  }, { kind: "circle", center, radius: length });
}

/** Everyone standing somewhere else looks at the same piece through this. */
export function pieceAt(token: Token, center: VisionPoint): Token {
  return { ...token, x: center.x - token.width / 2, y: center.y - token.height / 2 };
}

function* steps(scene: MapGrid, from: VisionPoint, to: VisionPoint) {
  const count = Math.min(480, Math.ceil(4 * Math.hypot(to.x - from.x, to.y - from.y) / sceneGridSize(scene)));
  for (let i = 1; i < count; i++) yield { x: from.x + (to.x - from.x) * i / count, y: from.y + (to.y - from.y) * i / count };
}

/** An ordinary drag only tells where a piece arrived. A checked route also
 * finds a creature that ran straight through. */
export function crossesZone(
  scene: MapGrid, region: SpellZoneRegion, token: Token, before: VisionPoint, checked?: readonly VisionPoint[],
): boolean {
  let prior = before;
  let inside = region.touches(pieceAt(token, before));
  for (const point of checked?.length ? [...checked, tokenCenter(token)] : [tokenCenter(token)]) {
    if (checked?.length) {
      for (const step of steps(scene, prior, point)) {
        const now = region.touches(pieceAt(token, step));
        if (now && !inside) return true;
        inside = now;
      }
    }
    const now = region.touches(pieceAt(token, point));
    if (now && !inside) return true;
    inside = now;
    prior = point;
  }
  return false;
}

/** The area came to them. Someone who was in it all along hasn't been reached again. */
export function sweptByZone(
  scene: MapGrid, regionAt: (center: VisionPoint) => SpellZoneRegion | undefined,
  path: { from: VisionPoint; to: VisionPoint; checked?: readonly VisionPoint[] },
  pieces: readonly Token[], movedFrom: ReadonlyMap<string, VisionPoint> = new Map(),
): Token[] {
  const start = regionAt(path.from), end = regionAt(path.to);
  if (!start || !end) return [];
  const way: SpellZoneRegion[] = [];
  let prior = path.from;
  for (const point of path.checked?.length ? [...path.checked, path.to] : []) {
    for (const step of steps(scene, prior, point)) way.push(regionAt(step)!);
    way.push(regionAt(point)!);
    prior = point;
  }
  return pieces.filter((token) => {
    if (token.sceneId !== scene.id || token.layer === "map" || !token.actorId) return false;
    const before = movedFrom.get(token.id);
    if (start.touches(before ? pieceAt(token, before) : token)) return false;
    return end.touches(token) || (!before && way.some((region) => region.touches(token)));
  });
}

type ShownZone = { id: string; sceneId: string; point?: VisionPoint; spell?: CombatZoneSpell };

/** The map as walkers find it, with webs, ice and auras in the way. */
export function walkedScene<S extends MapGrid & { difficultTerrain?: DifficultTerrainRegion[] }>(scene: S, zones: readonly ShownZone[] = [], tokens: readonly Token[] = []): S {
  const slow = zoneTerrain(scene, zones, tokens);
  return slow.length ? { ...scene, difficultTerrain: [...scene.difficultTerrain ?? [], ...slow] } : scene;
}

/** Ground that moves along with a piece never slows that piece. */
export interface ZoneTerrain extends DifficultTerrainRegion { followsTokenId?: string }

/** Webs and ice slow walkers down. Movement measures them like painted terrain.
 * An area that follows someone lies around the piece in `tokens`. */
export function zoneTerrain(scene: MapGrid, zones: readonly ShownZone[], tokens: readonly Token[] = []): ZoneTerrain[] {
  return zones.flatMap(({ id, sceneId, point, spell }) => {
    if (sceneId !== scene.id || !point || !spell || !spellZoneRule(spell)?.terrain) return [];
    const anchor = spell.anchorTokenId ? tokens.find((token) => token.id === spell.anchorTokenId && token.sceneId === scene.id) : undefined;
    if (spell.anchorTokenId && !anchor) return [];
    const shape = spellZoneRegion(scene, spell, anchor ? tokenCenter(anchor) : point, anchor)?.shape;
    if (shape?.kind !== "circle" && shape?.kind !== "polygon") return [];
    const points = shape.kind === "polygon" ? shape.points : Array.from({ length: 48 }, (_, i) => ({
      x: shape.center.x + shape.radius * Math.cos(i * Math.PI / 24), y: shape.center.y + shape.radius * Math.sin(i * Math.PI / 24),
    }));
    return [{ id, sceneId, label: spell.id, points, createdByUserId: "", createdAt: "", updatedAt: "", ...(anchor && { followsTokenId: anchor.id }) }];
  });
}
