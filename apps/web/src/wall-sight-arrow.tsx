import { wallBlocksVision, wallSightDirection, type Wall } from "@open-tabletop/core";

/** Arrowhead points through the line in the allowed direction. Keep the
 * middle clear of the latch or the main board's select handle. */
export function WallSightArrow({ wall, unit = 1 }: { wall: Wall; unit?: number }) {
  if (!wallBlocksVision(wall)) return null;
  const normal = wallSightDirection(wall);
  if (!normal) return null;
  const length = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
  const at = length >= unit * 90 ? .72 : .5;
  const x = wall.x1 + at * (wall.x2 - wall.x1);
  const y = wall.y1 + at * (wall.y2 - wall.y1);
  const degrees = Math.atan2(normal.y, normal.x) * 180 / Math.PI;
  return <g transform={"translate(" + x + " " + y + ") rotate(" + degrees + ") scale(" + unit + ")"}
    aria-hidden="true" data-sight-arrow={wall.blocksVisionFrom} pointerEvents="none">
    <path d="M-11,-1.8 H7 V-6.2 L16,0 7,6.2 V1.8 H-11 Z" stroke="var(--surface-0)" fill="var(--brass)" strokeWidth={1.5}
      strokeLinejoin="round" />
  </g>;
}
