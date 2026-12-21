import { measureTokenRange, type Scene, type Token, type VisionPoint } from "@open-tabletop/core";
export { checkFire, type FiringLine, type FiringMode as Mode, type FiringHit as Hit, type FiringRay as Ray } from "@open-tabletop/core";

type Frame = Pick<Token, "x" | "y" | "width" | "height">;

export function rangeTo(scene: Pick<Scene, "gridType" | "gridSize" | "gridOrigin">, origin: VisionPoint, target: Frame) {
  // Area templates use a point origin and the horizontal measurement only.
  const { distance, unit } = measureTokenRange(scene, { ...origin, width: 0, height: 0 }, target);
  return { distance, unit };
}
