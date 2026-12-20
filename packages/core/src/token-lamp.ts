import type { Scene, SceneForegroundTile, Token, TokenLamp, VisionPolygon } from "./types.js";
import { clipVisionSector, computeLightVisionPolygons, foregroundContains, isPointVisibleInSceneVision, tokenCenter } from "./vision.js";

export const MAX_LAMP_RADIUS = 4096;
const fields = new Set(["lit", "ownerControl", "brightRadius", "dimRadius", "angle", "facing", "color", "animation"]);

export function isTokenLamp(value: unknown): value is TokenLamp {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !fields.has(key))) return false;
  const lamp = value as TokenLamp;
  return typeof lamp.lit === "boolean" && typeof lamp.ownerControl === "boolean" &&
    Number.isFinite(lamp.brightRadius) && lamp.brightRadius >= 0 && lamp.brightRadius <= lamp.dimRadius &&
    Number.isFinite(lamp.dimRadius) && lamp.dimRadius >= 1 && lamp.dimRadius <= MAX_LAMP_RADIUS &&
    Number.isFinite(lamp.angle) && ((lamp.angle >= 15 && lamp.angle <= 180) || lamp.angle === 360) &&
    Number.isFinite(lamp.facing) && lamp.facing >= 0 && lamp.facing < 360 &&
    typeof lamp.color === "string" && /^#[\da-f]{6}$/i.test(lamp.color) &&
    (lamp.animation === "none" || lamp.animation === "pulse" || lamp.animation === "flicker");
}

/** Light shares the wall and door ray caster with scene lights. It never
 * becomes vision, and hidden or private pieces never act as emitters. */
export function computeLampPolygons(scene: Pick<Scene, "width" | "height" | "walls">, token: Token): VisionPolygon[] {
  const lamp = token.lamp;
  if (!lamp?.lit || token.hidden || (token.layer ?? "player") !== "player" || !isTokenLamp(lamp)) return [];
  const origin = tokenCenter(token);
  if (!Number.isFinite(origin.x + origin.y)) return [];
  const { animation, angle, facing, brightRadius, dimRadius, color } = lamp;
  // This placeholder is replaced by an ordinal per recipient. The token ID
  // never appears on light polygons or in their point sampling diagnostics.
  return computeLightVisionPolygons(scene, {
    id: "carried", ...origin, radius: dimRadius, brightRadius, dimRadius, color, intensity: 0.42,
  }).map((polygon) => {
    const points = clipVisionSector(polygon.points, origin, angle, facing);
    return { ...polygon, points, lamp: { ...origin, animation } };
  }).filter((polygon) => polygon.points.length >= 3);
}

/** Compute wall shadows once per light and request, before projection to individual seats. */
export function lampFrames(scene: Scene, tokens: readonly Token[]) {
  const frames: VisionPolygon[][] = [];
  for (const token of tokens) {
    if (token.sceneId !== scene.id || !token.lamp?.lit) continue;
    const frame = computeLampPolygons(scene, token);
    if (frame.length) frames.push(frame);
  }
  return frames;
}

interface Viewer {
  visibilityMode: Scene["visibilityMode"];
  fogActive: boolean;
  polygons: VisionPolygon[];
  covered: readonly SceneForegroundTile[];
}

/** The source itself must be visible by this seat's live rules with the
 * lamp switched on. Do not send geometry, identifiers or even a gap in the
 * numbering for a light carried behind a closed door, roof, or fog curtain. */
export function visibleLamps(frames: readonly VisionPolygon[][], viewer?: Viewer): VisionPolygon[] {
  const result: VisionPolygon[] = [];
  let number = 0;
  for (const frame of frames) {
    const origin = frame[0]?.lamp;
    if (!origin) continue;
    if (viewer && (viewer.covered.some((tile) => foregroundContains(tile, origin)) ||
        !isPointVisibleInSceneVision(origin, {
          visibilityMode: viewer.visibilityMode, fogActive: viewer.fogActive, polygons: [...viewer.polygons, ...frame],
        }))) continue;
    const sourceId = "carried-" + ++number;
    for (const polygon of frame) {
      result.push({ ...polygon, id: sourceId + "-" + polygon.lightLevel, sourceId });
    }
  }
  return result;
}
