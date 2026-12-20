import type { Scene, VisionPoint, VisionPolygon } from "./types.js";

export function isPointInsideVisionPolygon(point: VisionPoint, polygon: VisionPolygon | VisionPoint[]): boolean {
  return contains(point, Array.isArray(polygon) ? polygon : polygon.points);
}

function contains(point: VisionPoint, points: VisionPoint[], edges?: readonly number[]): boolean {
  if (points.length < 3) return false;
  let inside = false;
  const count = edges?.length ?? points.length;
  for (let position = 0; position < count; position += 1) {
    const index = edges ? edges[position]! : position;
    const a = points[index]!;
    const b = points[(index + 1) % points.length]!;
    // Only nearby edges can be within the half-pixel tolerance. Check
    // those and count horizontal ray crossings in the same pass.
    if (point.y < Math.min(a.y, b.y) - 1 || point.y > Math.max(a.y, b.y) + 1) continue;
    if (point.x >= Math.min(a.x, b.x) - 1 && point.x <= Math.max(a.x, b.x) + 1 &&
        distanceToSegment(point, a, b) <= 0.5) return true;
    const crosses = b.y > point.y !== a.y > point.y && point.x < ((a.x - b.x) * (point.y - b.y)) / (a.y - b.y) + b.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

export function isPointInsideVisionPolygons(point: VisionPoint, polygons: VisionPolygon[]): boolean {
  return polygons.some((polygon) => isPointInsideVisionPolygon(point, polygon));
}

interface SceneSample {
  visibilityMode?: Scene["visibilityMode"];
  fogActive: boolean;
  polygons: readonly VisionPolygon[];
}

/** Applies the same visibility rules to server disclosure and player map sampling. */
export function isPointVisibleInSceneVision(point: VisionPoint, options: SceneSample): boolean {
  return sampleVisibility(point, options);
}

/** A planner may exclude polygon edges entirely above or below the
 * segment it is sampling. Each retained index still uses the original
 * polygon's two endpoints, never a line joining disconnected edges. */
export function sampleVisibility(point: VisionPoint, options: SceneSample, edges?: readonly (readonly number[] | undefined)[]): boolean {
  const containing = options.polygons.filter((polygon, index) => contains(point, polygon.points, edges?.[index]));
  if (containing.some((polygon) => polygon.source === "fog" && polygon.mode === "hide")) return false;
  const ownedVision = containing.filter((polygon) => polygon.source === "token");
  const darkness = containing.filter((polygon) => polygon.lightingEffect === "darkness");
  if (!visionSensesBypassDarkness(ownedVision, darkness)) return false;
  if (options.visibilityMode === "dynamic") {
    if (ownedVision.length === 0) return false;
    return ownedVision.some((polygon) => visionSenseBypassesAmbientDarkness(polygon.senseType)) ||
      containing.some((polygon) => polygon.source === "light" && polygon.lightingEffect !== "darkness");
  }
  return !options.fogActive || containing.some((polygon) => polygon.source !== "light" && polygon.mode !== "hide");
}

export function visionSenseBypassesAmbientDarkness(senseType: VisionPolygon["senseType"]): boolean {
  return senseType === "darkvision" || senseType === "blindsight" || senseType === "tremorsense" || senseType === "truesight";
}

export function visionSensesBypassDarkness(visionPolygons: ReadonlyArray<Pick<VisionPolygon, "senseType">>, darknessPolygons: ReadonlyArray<Pick<VisionPolygon, "magical">>): boolean {
  if (darknessPolygons.length === 0) return true;
  const bypassesMagical = visionPolygons.some((polygon) => polygon.senseType === "blindsight" || polygon.senseType === "tremorsense" || polygon.senseType === "truesight");
  return bypassesMagical || (!darknessPolygons.some((polygon) => polygon.magical) && visionPolygons.some((polygon) => polygon.senseType === "darkvision"));
}

export function distanceToSegment(point: VisionPoint, a: VisionPoint, b: VisionPoint): number {
  const lengthSquared = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  if (lengthSquared === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / lengthSquared));
  return Math.hypot(point.x - (a.x + (b.x - a.x) * t), point.y - (a.y + (b.y - a.y) * t));
}
