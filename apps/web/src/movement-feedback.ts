import type { Scene, Token, VisionPoint } from "@open-tabletop/core";
import { useLayoutEffect, useRef } from "react";
import { useMapMotion } from "./scene-motion.js";

/** Percentage keyframes preserve calibration and the existing visual
 * footprint even while the responsive map resizes after a preview closes. */
export function routeKeyframes(
  scene: Pick<Scene, "width" | "height">,
  points: readonly VisionPoint[],
  displayedWidthPercent: number,
  displayedHeightPercent: number,
): Keyframe[] {
  let length = 0;
  const frames = points.map(({ x, y }, index) => {
    const previous = points[index - 1];
    if (previous) length += Math.hypot(x - previous.x, y - previous.y);
    return {
      left: 100 * x / scene.width - displayedWidthPercent / 2 + "%",
      top: 100 * y / scene.height - displayedHeightPercent / 2 + "%",
      distance: length,
    };
  });
  return frames.map(({ left, top, distance }) => ({ left, top, offset: distance / (length || 1) }));
}

/** Animate only a confirmed local route. Other seats get the ordinary
 * visibility-filtered endpoint, never a trail across unseen positions. */
export function useRouteFeedback(
  userId: string, board: HTMLDivElement, scene: Scene, token: Token, points?: VisionPoint[],
) {
  const piece = useRef<HTMLElement | null>(null);
  const presented = useRef(false);
  const mode = useMapMotion(userId, Boolean(points));
  useLayoutEffect(() => {
    const node = board.querySelector<HTMLElement>('[data-token-id="' + CSS.escape(token.id) + '"]');
    if (!node) return;
    piece.current = node;
    node.dataset.movementReview = "true";
    return () => { delete node.dataset.movementReview; piece.current = null; };
  }, [board, token.id]);
  useLayoutEffect(() => {
    const node = piece.current;
    const end = points?.at(-1);
    if (presented.current || !node?.animate || !points || !end ||
      Math.abs(end.x - token.x - token.width / 2) > 1e-8 || Math.abs(end.y - token.y - token.height / 2) > 1e-8) return;
    presented.current = true;
    if (mode !== "playing") return;
    const frames = routeKeyframes(scene, points, parseFloat(node.style.width), parseFloat(node.style.height));
    const animation = node.animate(frames, { duration: Math.min(950, Math.max(220, (frames.length - 1) * 125)), easing: "linear" });
    return () => animation.cancel();
  }, [mode, points, scene.width, scene.height, token.x, token.y, token.width, token.height]);
}
