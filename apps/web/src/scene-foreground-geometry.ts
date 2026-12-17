import type { Scene, SceneForegroundTile, VisionPoint } from "@open-tabletop/core";

export type ForegroundFrame = Pick<SceneForegroundTile, "x" | "y" | "width" | "height">;
type SceneBounds = Pick<Scene, "width" | "height">;
export type ForegroundAction = "draw" | "move" | "nw" | "ne" | "sw" | "se";
export interface ForegroundDrag {
  action: ForegroundAction;
  start: VisionPoint;
  origin: ForegroundFrame;
  pointerId: number;
}

const bounded = (value: number, max: number) => Math.min(max, Math.max(0, value));

export function initialForegroundFrame(scene: SceneBounds): ForegroundFrame {
  const width = Math.max(1, Math.round(scene.width / 4));
  const height = Math.max(1, Math.round(scene.height / 4));
  return { x: Math.floor((scene.width - width) / 2), y: Math.floor((scene.height - height) / 2), width, height };
}

export function foregroundFrameValid(frame: ForegroundFrame, scene: SceneBounds): boolean {
  return frame.x >= 0 && frame.y >= 0 && frame.width >= 1 && frame.height >= 1 &&
    frame.x + frame.width <= scene.width && frame.y + frame.height <= scene.height;
}

export function foregroundFrameFromPoint(scene: SceneBounds, drag: ForegroundDrag, point: VisionPoint): ForegroundFrame {
  const { action, start, origin } = drag;
  const { x, y, width, height } = origin;
  if (action === "move") return {
    x: bounded(x + point.x - start.x, scene.width - width),
    y: bounded(y + point.y - start.y, scene.height - height),
    width, height,
  };
  // Clicking the board centres the current footprint. A drag sketches new
  // bounds, and corner handles anchor the opposite corner even across it.
  if (action === "draw" && point.x === start.x && point.y === start.y) return {
    x: bounded(point.x - width / 2, scene.width - width),
    y: bounded(point.y - height / 2, scene.height - height),
    width, height,
  };
  const anchor = action === "draw" ? start : {
    x: action.endsWith("w") ? x + width : x,
    y: action.startsWith("n") ? y + height : y,
  };
  // Keep the same grab point on a handle, even if pressed off-centre.
  const endX = bounded(action === "draw" ? point.x : (action.endsWith("w") ? x : x + width) + point.x - start.x, scene.width);
  const endY = bounded(action === "draw" ? point.y : (action.startsWith("n") ? y : y + height) + point.y - start.y, scene.height);
  const left = bounded(Math.min(anchor.x, endX), scene.width - 1);
  const top = bounded(Math.min(anchor.y, endY), scene.height - 1);
  return {
    x: left, y: top,
    width: Math.min(scene.width - left, Math.max(1, Math.abs(endX - anchor.x))),
    height: Math.min(scene.height - top, Math.max(1, Math.abs(endY - anchor.y))),
  };
}
