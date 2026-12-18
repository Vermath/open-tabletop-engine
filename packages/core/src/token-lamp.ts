import type { Scene, Token, TokenLamp, VisionPoint, VisionPolygon } from "./types.js";
import { computeLightVisionPolygons, tokenCenter } from "./vision.js";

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

/** Keep the part of the already occluded polygon on one side of a beam
 * boundary. A sector up to 180° is the intersection of two half planes. */
function cut(points: VisionPoint[], origin: VisionPoint, degrees: number, side: 1 | -1): VisionPoint[] {
  if (!points.length) return [];
  const radians = degrees * Math.PI / 180;
  const x = Math.cos(radians) * side, y = Math.sin(radians) * side;
  const signed = (p: VisionPoint) => (p.x - origin.x) * x + (p.y - origin.y) * y;
  const kept: VisionPoint[] = [];
  let from = points.at(-1)!;
  let a = signed(from);
  for (const to of points) {
    const b = signed(to);
    if ((a >= 0) !== (b >= 0)) {
      const t = a / (a - b);
      kept.push({ x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) });
    }
    if (b >= 0) kept.push(to);
    from = to;
    a = b;
  }
  return kept;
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
    let points = polygon.points;
    if (angle !== 360) {
      points = cut(points, origin, facing - angle / 2, 1);
      if (angle < 180) points = cut(points, origin, facing + angle / 2, -1);
    }
    return { ...polygon, points, lamp: { ...origin, animation } };
  }).filter((polygon) => polygon.points.length >= 3);
}
