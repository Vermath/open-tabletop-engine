import { isPointInsideVisionPolygon, type DifficultTerrainRegion, type TerrainSurface, type VisionPoint } from "@open-tabletop/core";

export const surfaces = {
  water: ["Water", "#197d97"],
  rubble: ["Rubble", "#887359"],
  roots: ["Roots", "#59753e"],
  ice: ["Ice", "#66b2ca"],
  mud: ["Mud", "#976240"],
  embers: ["Embers", "#9e3526"],
  plain: ["Tint", "#d97706"],
} as const satisfies Record<TerrainSurface, [string, string]>;

export function surfaceLabel(surface: TerrainSurface) {
  return surface === "plain" ? "Difficult terrain" : surfaces[surface][0];
}

/** A saved region closes the last edge implicitly. Keep the 64 vertex
 * budget for actual corners and reject a line or a backtracked gesture. */
export function terrainOutline(raw: VisionPoint[]) {
  const points = raw.filter((p, index) => {
    const before = raw[index - 1];
    return !before || before.x !== p.x || before.y !== p.y;
  });
  const first = points[0], last = points.at(-1);
  if (first && last && first.x === last.x && first.y === last.y) points.pop();
  if (points.length < 3 || points.length > 64) return;
  let area = 0;
  for (const [i, p] of points.entries()) {
    const next = points[(i + 1) % points.length]!;
    area += p.x * next.y - next.x * p.y;
  }
  return Math.abs(area) >= .001 ? points : undefined;
}

/** The last region is painted on top, just as in the board renderer. */
export function terrainAt(regions: DifficultTerrainRegion[] | undefined, point: VisionPoint) {
  if (!regions) return;
  for (let i = regions.length - 1; i >= 0; i--) {
    const region = regions[i]!;
    if (isPointInsideVisionPolygon(point, region.points)) return region;
  }
}
