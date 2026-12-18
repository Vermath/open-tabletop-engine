import type { Scene, Token } from "@open-tabletop/core";
import { useSyncExternalStore } from "react";
import type { TokenDragDraft, TokenFrame, TokenResizeDraft } from "./scene-canvas.js";

type MapSize = Pick<Scene, "width" | "height" | "gridSize">;
type Draft = TokenDragDraft | TokenResizeDraft;
type Listener = () => void;

export const tokenVisualScale = 0.92;
export const largeTokenVisualScale = 0.96;

export function tokenVisualScaleFor(token: Pick<Token, "width" | "height">, gridSize: number) {
  const largestSideInCells = Math.max(token.width, token.height) / Math.max(1, gridSize);
  return largestSideInCells > 1.1 ? largeTokenVisualScale : tokenVisualScale;
}

/** The token art has a small inset. Auras and movement use the full frame. */
export function tokenPosition(scene: MapSize, frame: TokenFrame) {
  const scale = tokenVisualScaleFor(frame, scene.gridSize);
  const width = frame.width * scale, height = frame.height * scale;
  return {
    left: (frame.x + (frame.width - width) / 2) / scene.width * 100,
    top: (frame.y + (frame.height - height) / 2) / scene.height * 100,
    width: width / scene.width * 100,
    height: height / scene.height * 100,
  };
}

export function previewFrame(draft: Draft | undefined, id: string): TokenFrame | undefined {
  if (!draft) return;
  if ("frame" in draft) return draft.tokenId === id ? draft.frame : undefined;
  const origin = draft.origins[id];
  if (!origin) return;
  return { ...origin, x: origin.x + draft.x - draft.startX, y: origin.y + draft.y - draft.startY };
}

export interface TokenMotion {
  readonly scene: MapSize;
  readonly moving: boolean;
  includes(tokenId: string): boolean;
  subscribe(listener: Listener): () => void;
  snapshot(): Draft;
}

/**
 * SceneCanvas tracks the lifetime of a gesture. Its changing coordinates
 * belong only to the moving buttons and their aura layer. Keep the latest
 * draft synchronously available to pointerup, even before React has painted.
 */
export function createTokenPointer(changed: (motion?: TokenMotion) => void) {
  let active: TokenMotion & { update(next: Draft): void } | undefined;
  return {
    get drag() {
      const draft = active?.snapshot();
      return draft && "origins" in draft ? draft : null;
    },
    get resize() {
      const draft = active?.snapshot();
      return draft && "frame" in draft ? draft : null;
    },
    start(scene: MapSize, initial: Draft) {
      const listeners = new Set<Listener>();
      let current = initial;
      active = {
        scene: { width: scene.width, height: scene.height, gridSize: scene.gridSize },
        moving: "origins" in initial,
        includes: (id) => "origins" in initial ? Object.hasOwn(initial.origins, id) : initial.tokenId === id,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        snapshot: () => current,
        update(next) {
          current = next;
          for (const listener of listeners) listener();
        },
      };
      changed(active);
    },
    move(next: Draft) {
      active?.update(next);
    },
    clear() {
      if (!active) return;
      active = undefined;
      changed();
    },
  };
}

const idle = () => undefined;
const ignore = () => idle;

export function useTokenMotion(motion: TokenMotion | undefined) {
  return useSyncExternalStore(motion?.subscribe ?? ignore, motion?.snapshot ?? idle, idle);
}
