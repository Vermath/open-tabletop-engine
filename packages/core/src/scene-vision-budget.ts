import type { EngineState, LightSource, Scene, Token, Wall } from "./types.js";
import { isTokenLamp } from "./token-lamp.js";
import { tokenCenter } from "./vision.js";

// Import previews check the same geometry before persistent IDs are assigned.
type WallGeometry = Omit<Wall, "id">;
type LightGeometry = Omit<LightSource, "id">;

export const MAX_SCENE_WALLS = 512;
export const MAX_SCENE_LIGHTS = 256;
const MAX_RAY_SEGMENT_CHECKS = 2_000_000;

export function tokenVisionPolygonCount(token: Pick<Token, "visionEnabled" | "visionRadius" | "dimVisionRadius" | "brightVisionRadius" | "senses">): number {
  if (!token.visionEnabled) return 0;
  const dim = token.dimVisionRadius && token.dimVisionRadius > 0 ? token.dimVisionRadius : (token.visionRadius ?? 0);
  const bright = token.brightVisionRadius ?? 0;
  return Number(dim > 0 || bright > 0) + Number(bright > 0 && bright < dim) + (token.senses?.length ?? 0);
}

function sourceWork(walls: readonly WallGeometry[], x: number, y: number, radius: number, polygons: number): number {
  // The core ray caster culls segments beyond radius + 1. Count every segment whose
  // bounding box overlaps the enclosing square, including walls crossing the square.
  const reach = radius + 1;
  let segments = 4; // Scene edges always participate.
  for (const wall of walls) {
    if (Math.max(wall.x1, wall.x2) < x - reach || Math.min(wall.x1, wall.x2) > x + reach ||
        Math.max(wall.y1, wall.y2) < y - reach || Math.min(wall.y1, wall.y2) > y + reach) continue;
    segments++;
  }
  // Each polygon scans the walls once, then tests 128 base directions and up to
  // six directions per segment. Each in-range endpoint uses three rays.
  // Out-of-range endpoints use one each, leaving room for circle crossings.
  return polygons * (walls.length + segments * (128 + 6 * segments));
}

export function exceedsSceneVisionBudget(walls: readonly WallGeometry[], lights: readonly LightGeometry[], tokens: readonly Token[], sceneId?: string, proposedTokens: readonly Token[] = []): boolean {
  if (walls.length > MAX_SCENE_WALLS || lights.length > MAX_SCENE_LIGHTS) return true;
  let work = 0;
  for (const light of lights) {
    const radius = Math.max(light.radius ?? 0, light.brightRadius ?? 0, light.dimRadius ?? 0);
    work += sourceWork(light.shadows === false ? [] : walls, light.x, light.y, radius, 2) + walls.length;
    if (work > MAX_RAY_SEGMENT_CHECKS) return true;
  }
  const replaced = new Set(proposedTokens.map((token) => token.id));
  let lightCount = lights.length;
  function chargeToken(token: Token): boolean {
    // Charge lit lamps even when hidden. Revealing a piece must never
    // introduce extra work that its last position check did not reserve.
    if (token.lamp?.lit && isTokenLamp(token.lamp)) {
      if (++lightCount > MAX_SCENE_LIGHTS) return true;
      const center = tokenCenter(token);
      work += sourceWork(walls, center.x, center.y, token.lamp.dimRadius, 2);
      if (work > MAX_RAY_SEGMENT_CHECKS) return true;
    }
    const polygons = tokenVisionPolygonCount(token);
    if (!polygons) return false;
    if ((token.senses?.length ?? 0) > 10) return true;
    const radius = Math.max(token.visionRadius ?? 0, token.brightVisionRadius ?? 0, token.dimVisionRadius ?? 0, ...(token.senses ?? []).map((sense) => sense.range));
    const center = tokenCenter(token);
    work += sourceWork(walls, center.x, center.y, radius, polygons);
    return work > MAX_RAY_SEGMENT_CHECKS;
  }
  return tokens.some((token) => (sceneId === undefined || token.sceneId === sceneId) && !replaced.has(token.id) && chargeToken(token)) || proposedTokens.some(chargeToken);
}

export class SceneVisionBudgetError extends Error {
  constructor() {
    super("Scene exceeds the vision geometry budget. Reduce walls, lights, or token vision sources.");
  }
}

/**
 * Validate a batch as one projected board, including retained local pieces
 * on a partially restored scene. Group once so large archives stay linear
 * in the number of scenes and pieces before the per-scene geometry check.
 */
export function assertSceneVisionBudgetForChanges(
  state: Pick<EngineState, "scenes" | "tokens">,
  scenes: readonly Scene[],
  tokens: readonly Token[],
): void {
  if (!scenes.length && !tokens.length) return;
  const affected = new Set([...scenes.map(scene => scene.id), ...tokens.map(token => token.sceneId)]);
  const boards = new Map(state.scenes.filter(scene => affected.has(scene.id)).map(scene => [scene.id, scene]));
  for (const scene of scenes) boards.set(scene.id, scene);
  const replaced = new Set(tokens.map(token => token.id));
  const placed = new Map<string, Token[]>();
  function place(token: Token) {
    if (!affected.has(token.sceneId)) return;
    const group = placed.get(token.sceneId);
    if (group) group.push(token);
    else placed.set(token.sceneId, [token]);
  }
  for (const token of state.tokens) if (!replaced.has(token.id)) place(token);
  for (const token of tokens) place(token);
  for (const scene of boards.values()) {
    if (exceedsSceneVisionBudget(scene.walls ?? [], scene.lights ?? [], placed.get(scene.id) ?? [])) {
      throw new SceneVisionBudgetError();
    }
  }
}
