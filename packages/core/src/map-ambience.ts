import { mapLayerLimit, soundZoneLimit, zoneSounds } from "@open-tabletop/api-contracts/audio-cue";
import { wallBlocksMovement } from "./movement-geometry.js";
import { segmentIntersectionParameter } from "./tactical.js";
import type { AmbientLayer, Scene, SceneSoundZone, VisionPoint, ZoneSound } from "./types.js";

const fields = new Set(["sound", "volume", "x", "y", "radius", "walls"]);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export function validSoundZones(value: unknown, bounds?: Pick<Scene, "width" | "height">): value is SceneSoundZone[] {
  return Array.isArray(value) && value.length <= soundZoneLimit && value.every((zone: unknown) => {
    if (!zone || typeof zone !== "object" || Array.isArray(zone) || Object.keys(zone).some((key) => !fields.has(key))) return false;
    const { sound, volume, x, y, radius, walls } = zone as Partial<SceneSoundZone>;
    return typeof sound === "string" && Object.hasOwn(zoneSounds, sound) &&
      finite(volume) && volume >= 0 && volume <= 1 && finite(radius) && radius >= 1 && radius <= 100000 &&
      finite(x) && x >= 0 && finite(y) && y >= 0 && (!bounds || (x <= bounds.width && y <= bounds.height)) &&
      (walls === "muffle" || walls === "block" || walls === "ignore");
  });
}

/** Bounded ray work even for a GM listening to an entire army. A source
 * touching a wall can be heard on both sides, as can an ear on the wall.
 * Physical barriers affect hearing independently of sight direction. */
export function mixMapAmbience(scene: Pick<Scene, "walls" | "soundZones">, listeners: readonly VisionPoint[]): AmbientLayer[] {
  if (!listeners.length || !scene.soundZones?.length) return [];
  const edges = scene.walls.filter(wallBlocksMovement).map((wall) => [
    { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }
  ] as const);
  const strongest = new Map<ZoneSound, number>();
  for (const zone of scene.soundZones) {
    let best = strongest.get(zone.sound) ?? 0;
    if (zone.volume <= best) continue;
    const ears = listeners.map((point) => ({ point, distance: Math.hypot(zone.x - point.x, zone.y - point.y) }))
      .filter((ear) => ear.distance < zone.radius).sort((a, b) => a.distance - b.distance);
    for (const { point, distance } of ears.slice(0, 32)) {
      // Smoothstep gives a shallow change at the source and at the edge.
      const t = 1 - distance / zone.radius;
      const gain = zone.volume * t * t * (3 - 2 * t);
      if (gain <= best) break;
      const obstructed = zone.walls !== "ignore" && edges.some(([a, b]) => {
        const crossing = segmentIntersectionParameter(zone, point, a, b);
        return crossing !== undefined && crossing > 0 && crossing < 1;
      });
      // Count an obstruction once, even at a corner or a split wall.
      best = Math.max(best, gain * (obstructed ? zone.walls === "muffle" ? .25 : 0 : 1));
      if (!obstructed) break;
    }
    if (best > 0) strongest.set(zone.sound, best);
  }
  // Never include a count of silent zones or information about their positions.
  return Array.from(strongest, ([sound, value]) => ({ sound, volume: Math.round(value * 100) / 100 }))
    .filter((layer) => layer.volume > 0)
    .sort((a, b) => b.volume - a.volume || a.sound.localeCompare(b.sound))
    .slice(0, mapLayerLimit);
}
