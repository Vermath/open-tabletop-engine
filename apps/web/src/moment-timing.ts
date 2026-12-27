import type { MapCast } from "@open-tabletop/core";

/** Several darts or rays leave one after another. The picture, the sound and
 * the numbers all wait for the same landing. */
export const strikeDelay = (index: number) => Math.min(900, index * 110);

/** Manual map effects use a fraction of the cast, distinct from combat moments. */
export const castMs = 1450;
export const fallDelayMs = 220;
export function castFlight({ from, to, effect }: MapCast): number {
  return Math.hypot(to.x - from.x, to.y - from.y) < 1 ? 0 : effect === "lightning" ? .12 : .32;
}
