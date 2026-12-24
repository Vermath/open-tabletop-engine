import type { AreaSpellProfile } from "./area-spell-profile.js";
import { checkFire } from "./firing-lines.js";
import { sceneGridOrigin, sceneGridSize, snapTokenCenterToGrid } from "./scene-grid.js";
import { FEET_PER_CELL, measureTokenRange, tokenElevation } from "./tactical.js";
import type { Scene, Token, VisionPoint } from "./types.js";
import { tokenCenter } from "./vision.js";

type Ground = Pick<Scene, "id" | "width" | "height" | "gridType" | "gridSize" | "gridOrigin" | "walls">;
type Frame = Pick<Token, "x" | "y" | "width" | "height">;

const slack = 1e-6;
const overlaps = (a: Frame, b: Frame) => a.x + a.width - slack > b.x && b.x + b.width - slack > a.x &&
  a.y + a.height - slack > b.y && b.y + b.height - slack > a.y;

/** Pieces someone could be standing on. Drawn scenery and labels don't take up room. */
function taken(scene: Ground, tokens: readonly Token[], frame: Frame, elevation: number, ignore: string | undefined) {
  return tokens.some((token) => token.sceneId === scene.id && token.id !== ignore && token.layer !== "map" &&
    Math.abs(tokenElevation(token) - elevation) < FEET_PER_CELL && overlaps(token, frame));
}

const cornerFrame = (center: VisionPoint, size: Pick<Token, "width" | "height">): Frame =>
  ({ x: center.x - size.width / 2, y: center.y - size.height / 2, width: size.width, height: size.height });

/** A Large piece fills four whole squares, so its corner follows the grid and not its middle. */
function squareCenter(scene: Ground, point: VisionPoint, size: Pick<Token, "width" | "height">): VisionPoint {
  if (scene.gridType !== "square") return snapTokenCenterToGrid(scene, point, size);
  const cell = sceneGridSize(scene), origin = sceneGridOrigin(scene);
  const axis = (value: number, start: number, length: number, limit: number) => {
    const corner = start + Math.round((value - length / 2 - start) / cell) * cell;
    return Math.max(0, Math.min(limit - length, corner)) + length / 2;
  };
  return { x: axis(point.x, origin.x, size.width, scene.width), y: axis(point.y, origin.y, size.height, scene.height) };
}

export interface SpellPlacement extends Frame {
  center: VisionPoint;
  distance: number;
  problem?: string;
}

/** Where a teleport ends or a summoned piece appears: a free square in range and in sight. */
export function spellPlacement(scene: Ground, caster: Token, profile: AreaSpellProfile, point: VisionPoint, tokens: readonly Token[]): SpellPlacement {
  const side = (profile.size ?? FEET_PER_CELL) * sceneGridSize(scene) / FEET_PER_CELL;
  const size = profile.piece === "caster" ? caster : { width: side, height: side };
  const center = squareCenter(scene, point, size);
  const frame = cornerFrame(center, size);
  const distance = measureTokenRange(scene, { ...caster, elevation: 0 }, { ...center, width: 0, height: 0 }).direct ?? Infinity;
  const { aim } = checkFire(scene, tokenCenter(caster), [], center);
  const problem = distance > profile.range + slack ? `Choose a square within ${profile.range} ft.`
    : aim?.sight ? "Choose a square the caster can see."
      : taken(scene, tokens, frame, tokenElevation(caster), profile.piece === "caster" ? caster.id : undefined) ||
        (profile.piece === "caster" && overlaps(caster, frame)) ? "Choose an empty square." : undefined;
  return { ...frame, center, distance, ...(problem && { problem }) };
}

/** Straight away from the blast, as far as the way is clear. A wall, the
 * map's edge or another creature stops the push early. */
export function pushedAway(scene: Ground, token: Token, from: VisionPoint, feet: number, tokens: readonly Token[]): { feet: number; x: number; y: number } | undefined {
  const start = tokenCenter(token);
  const dx = start.x - from.x, dy = start.y - from.y;
  const longest = scene.gridType === "square" ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.hypot(dx, dy);
  if (longest < slack) return;
  const cell = sceneGridSize(scene);
  let reached: { feet: number; x: number; y: number } | undefined;
  for (let squares = 1; squares * FEET_PER_CELL <= feet + slack; squares++) {
    const move = (part: number) => scene.gridType === "square" ? Math.round(part / longest * squares) * cell : part / longest * squares * cell;
    const wanted = { x: start.x + move(dx), y: start.y + move(dy) };
    const center = scene.gridType === "square" ? wanted : snapTokenCenterToGrid(scene, wanted, token);
    const frame = cornerFrame(center, token);
    if (frame.x < -slack || frame.y < -slack || frame.x + frame.width > scene.width + slack || frame.y + frame.height > scene.height + slack) break;
    if (checkFire(scene, start, [], center).aim?.physical || taken(scene, tokens, frame, tokenElevation(token), token.id)) break;
    reached = { feet: squares * FEET_PER_CELL, x: frame.x, y: frame.y };
  }
  return reached;
}
