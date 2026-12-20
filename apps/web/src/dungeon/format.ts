import type { Scene, SceneMapPin, UniversalVttImportInput } from "@open-tabletop/core";
import type { DungeonPlan, Segment } from "./plan.js";

export const dungeonSoftware = "OpenTabletop Dungeon Builder v1";

export function dungeonRoomNumber(scene: Partial<Pick<Scene, "metadata">>, pin: SceneMapPin) {
  const source = scene.metadata?.universalVtt;
  if (pin.audience !== "gm" || pin.targetType !== "journal" || !source || typeof source !== "object" ||
      !("software" in source) || source.software !== dungeonSoftware) return undefined;
  return /^([1-9]\d?)\. /.exec(pin.label)?.[1];
}

/** A renamed pin or a restructured journal falls back to opening the full article. */
export function dungeonRoomNote(body: string, label: string) {
  const heading = label + "\n";
  const parts = body.replace(/\r\n/g, "\n").split(/\n\n(?=[1-9]\d?\. )/);
  return parts.find((part) => part.startsWith(heading))?.slice(heading.length).trim();
}

/** The portable file contains only public artwork and playable geometry.
 * A seed and its GM notes belong solely to the optional private room key. */
export function dungeonDocument(plan: DungeonPlan, cell: number, image: string) {
  const endpoints = ({ x1, y1, x2, y2 }: Segment) => [{ x: x1, y: y1 }, { x: x2, y: y2 }];
  return JSON.stringify({
    format: 0.3, software: dungeonSoftware,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: plan.width, y: plan.height }, pixels_per_grid: cell },
    line_of_sight: plan.walls.map(endpoints),
    portals: plan.doors.map((door) => ({ bounds: endpoints(door), closed: true })),
    lights: plan.lights.map(({ x, y, range, color, intensity }) => ({ position: { x, y }, range, color, intensity, shadows: true })),
    image,
  });
}

export function dungeonRoomKey(plan: DungeonPlan, cell: number): NonNullable<UniversalVttImportInput["gmRoomKey"]> {
  return {
    introduction: plan.introduction,
    rooms: plan.rooms.map(({ x, y, w, h, label, note }) => ({ x: (x + w / 2) * cell, y: (y + h / 2) * cell, label, note })),
  };
}

export function usableSeed(input: string) {
  return input.trim().length > 0 && input.length <= 48 && !/[\u0000-\u001f\u007f]/.test(input);
}

export function rollSeed() {
  const nouns = ["KESTREL", "HAZEL", "TALON", "WILLOW", "QUARTZ", "FERN", "NIGHTJAR", "KITE", "ROWAN", "WREN"];
  const bytes = crypto.getRandomValues(new Uint32Array(2));
  return nouns[bytes[0]! % nouns.length] + "-" + String(bytes[1]! % 10000).padStart(4, "0");
}
