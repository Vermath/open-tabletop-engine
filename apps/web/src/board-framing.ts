import type { BoardRect, ZoomAnchor } from "./map-viewport-gestures.js";

type Size = Pick<BoardRect, "width" | "height">;

/** A normalized region of a board. A request frames it once, leaving wheel,
 * pinch and pan available until the region or the viewport changes. */
export interface BoardFrame extends BoardRect {
  key: string;
}

export function frameOnBoard(frame: BoardFrame, fit: Size, viewport: BoardRect): { zoom: number; anchor: ZoomAnchor } | undefined {
  if (!(fit.width > 0 && fit.height > 0 && viewport.width > 20 && viewport.height > 20 &&
    frame.width > 0 && frame.height > 0 && frame.left >= 0 && frame.top >= 0 &&
    frame.left + frame.width <= 1 && frame.top + frame.height <= 1)) return;
  return {
    zoom: Math.min((viewport.width - 20) / (fit.width * frame.width), (viewport.height - 20) / (fit.height * frame.height)),
    anchor: {
      u: frame.left + frame.width / 2, v: frame.top + frame.height / 2,
      clientX: viewport.left + viewport.width / 2, clientY: viewport.top + viewport.height / 2,
    },
  };
}
