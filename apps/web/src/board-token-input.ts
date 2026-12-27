import { tokenCenter, type Scene, type Token, type VisionPoint } from "@open-tabletop/core";
import type { ComponentProps, RefObject } from "react";
import type { SceneCanvas } from "./scene-canvas.js";
import type { createTokenPointer } from "./board-token-motion.js";
import {
  boundedDelta, boundedTokenCoordinates, checkTokenFrame, finishedTokenDragChanges, keyboardTokenPositions, movementLimits,
  tokenFrame, tokenFrameChanged, tokenResizeFrameFromPoint, type TokenFrame, type TokenFrameOverrides,
  type TokenGridScene, type TokenMovePersistenceChange, type TokenResizeHandle,
} from "./board-token-geometry.js";
import { errorMessage } from "./sheet-format.js";
import { touchTapTolerancePx } from "./map-viewport-gestures.js";

type TokenPointer = ReturnType<typeof createTokenPointer>;
type KeyboardNudge = { token: Token; target: VisionPoint };
export type KeyboardMoveFrame = { frame: TokenFrame; zoom: number };
type Press = Pick<PointerEvent, "button" | "pointerId" | "clientX" | "clientY" | "shiftKey" | "metaKey" | "ctrlKey" | "stopPropagation" | "preventDefault"> & {
  pointerType?: string;
  currentTarget: Pick<Element, "setPointerCapture">;
};

interface TokenInput {
  props: Pick<ComponentProps<typeof SceneCanvas>,
    "readOnly" | "canMoveToken" | "canResizeToken" | "fogBrushMode" | "annotationTool" | "zoom" |
    "onSelect" | "onMoved" | "onTokenMovePersist" | "onTokenResizePersist" | "onTokenResizeCommit"
  > & { scene: TokenGridScene };
  tokenPointer: TokenPointer;
  tokens: Token[];
  calibrationActive: boolean;
  movementLocks: ReadonlySet<string>;
  activeLayerTokenIds: ReadonlySet<string>;
  selectedTokenIdSet: ReadonlySet<string>;
  pointerSelectedTokenRef: RefObject<string | null>;
  keyboardMovePendingRef: RefObject<boolean>;
  keyboardMoveFrameRef: RefObject<KeyboardMoveFrame | undefined>;
  tokenFrameOverrides: TokenFrameOverrides;
  setTokenFrameOverrides(update: (overrides: TokenFrameOverrides) => TokenFrameOverrides): void;
  setKeyboardStatus(message: string): void;
  currentKeyboardToken(): Token | undefined;
  currentRetryToken(id: string): Token | undefined;
  setKeyboardCursor(point: VisionPoint | ((current: VisionPoint) => VisionPoint)): void;
  boardPoint(x: number, y: number, options?: { clamp?: boolean }): VisionPoint | undefined;
  runAction(label: string, action: () => Promise<void>): void;
}

/** These handlers use the latest rendered permissions and share a pointer across renders. */
export function tokenInteractions(input: TokenInput) {
  const {
    props, tokens, tokenPointer, pointerSelectedTokenRef, activeLayerTokenIds, selectedTokenIdSet,
    boardPoint, setKeyboardStatus, setTokenFrameOverrides, keyboardMovePendingRef,
  } = input;

  function renderedTokenFrame(token: Token) {
    return input.tokenFrameOverrides[token.id] ?? tokenFrame(token);
  }

  function active(id: string) {
    return !props.readOnly && !input.calibrationActive && !props.fogBrushMode && !props.annotationTool && activeLayerTokenIds.has(id);
  }

  function groupFor(token: Token, additive = false) {
    if (additive || selectedTokenIdSet.size < 2 || !selectedTokenIdSet.has(token.id)) return [token];
    return tokens.filter((item) => selectedTokenIdSet.has(item.id) && activeLayerTokenIds.has(item.id));
  }

  function locked(ids: string[]) {
    if (!ids.some((id) => input.movementLocks.has(id))) return false;
    setKeyboardStatus("The GM locked a selected token. Select an unlocked piece to move.");
    return true;
  }

  function saveFrames(label: string, sources: Token[], frames: TokenFrameOverrides, persist: () => Promise<unknown>, keyboard?: KeyboardNudge & { success: string }) {
    let retry = false;
    let restoredCursor: VisionPoint | undefined;
    void input.runAction(label, async () => {
      // Retry runs this same closure. Validate the entire group before displaying
      // any of its saved destinations or replacing a later gesture.
      if (retry) {
        for (const token of sources) checkTokenFrame(token, input.currentRetryToken(token.id));
      }
      retry = true;
      if (keyboard) {
        keyboardMovePendingRef.current = true;
        setKeyboardStatus(label);
        const frame = frames[keyboard.token.id];
        const selected = input.currentKeyboardToken()?.id === keyboard.token.id;
        input.keyboardMoveFrameRef.current = frame && selected ? { frame, zoom: props.zoom } : undefined;
        const previous = restoredCursor;
        if (selected && previous) input.setKeyboardCursor((current) => current === previous ? keyboard.target : current);
      }
      setTokenFrameOverrides((overrides) => ({ ...overrides, ...frames }));
      try {
        await persist();
        await props.onMoved();
        if (keyboard) setKeyboardStatus(keyboard.success);
      } catch (error) {
        setTokenFrameOverrides((overrides) => {
          const next = { ...overrides };
          // A later gesture may already have replaced this speculative position.
          for (const [id, frame] of Object.entries(frames)) if (next[id] === frame) delete next[id];
          return next;
        });
        if (keyboard) {
          if (input.keyboardMoveFrameRef.current?.frame === frames[keyboard.token.id]) input.keyboardMoveFrameRef.current = undefined;
          const selected = input.currentKeyboardToken();
          if (selected?.id === keyboard.token.id && selected.sceneId === keyboard.token.sceneId) {
            // A later gesture can land on the same coordinates with its own cursor.
            const centre = tokenCenter(selected);
            restoredCursor = centre;
            input.setKeyboardCursor((current) => current === keyboard.target ? centre : current);
          }
          setKeyboardStatus(`${label} failed: ${errorMessage(error)}. Use Retry to try again.`);
        }
        throw error;
      } finally {
        if (keyboard) keyboardMovePendingRef.current = false;
      }
    });
  }

  function saveMoves(changes: TokenMovePersistenceChange[], keyboard?: KeyboardNudge) {
    const count = changes.length;
    if (!count) return;
    const name = count === 1 ? changes[0]!.token.name : `${count} selected tokens`;
    const frames = Object.fromEntries(changes.map(({ token, position }) => [token.id, { ...renderedTokenFrame(token), ...position }]));
    const success = count === 1 ? `${name} moved` : `${count} tokens moved`;
    saveFrames(`Move ${name}${keyboard ? " with keyboard" : ""}`, changes.map(({ token }) => token), frames,
      () => props.onTokenMovePersist(changes), keyboard && { ...keyboard, success });
  }

  function nudgeToken(token: Token, delta: VisionPoint) {
    if (!props.canMoveToken || !active(token.id)) return;
    const group = groupFor(token);
    if (locked(group.map(({ id }) => id))) return;
    const frames = group.map((item) => ({ id: item.id, ...renderedTokenFrame(item) }));
    const positions = keyboardTokenPositions(props.scene, frames, delta);
    const changes = group
      .map((item) => ({ token: item, position: positions[item.id]! }))
      .filter(({ token: item, position }) => item.x !== position.x || item.y !== position.y);
    if (!changes.length) {
      setKeyboardStatus("Selected token is at the map edge");
      return;
    }
    props.onSelect(token.id, { preserveExisting: selectedTokenIdSet.has(token.id) });
    const anchor = positions[token.id]!;
    const target = tokenCenter({ ...renderedTokenFrame(token), ...anchor });
    input.setKeyboardCursor(target);
    saveMoves(changes, { token, target });
  }

  function capture(token: Token, event: Press) {
    pointerSelectedTokenRef.current = token.id;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function startTokenDrag(token: Token, event: Press) {
    if (event.button !== 0 || !props.canMoveToken || !active(token.id)) return;
    const point = boardPoint(event.clientX, event.clientY);
    if (!point) return;
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    const group = groupFor(token, additive);
    if (locked(group.map(({ id }) => id))) {
      event.stopPropagation();
      return;
    }
    const origins = Object.fromEntries(group.map((item) => [item.id, renderedTokenFrame(item)]));
    const frame = origins[token.id]!;
    const start = boundedTokenCoordinates(props.scene, frame, frame.x, frame.y);
    tokenPointer.start(props.scene, {
      tokenId: token.id,
      pointerId: event.pointerId,
      touchStart: event.pointerType === "touch" ? { x: event.clientX, y: event.clientY } : undefined,
      offsetX: point.x - start.x,
      offsetY: point.y - start.y,
      startX: start.x,
      startY: start.y,
      ...start,
      origins,
      limits: movementLimits(props.scene, Object.values(origins)),
      selectionOptions: { additive, preserveExisting: selectedTokenIdSet.has(token.id) && selectedTokenIdSet.size > 1 },
    });
    capture(token, event);
  }

  function moveTokenDrag(clientX: number, clientY: number, pointerId: number) {
    const current = tokenPointer.drag;
    if (!current || current.pointerId !== pointerId) return;
    // A tap can drift by several CSS pixels. At overview scale that can span
    // a whole cell. Once a drag starts, keep tracking even back at the origin.
    const tap = current.touchStart;
    if (tap && Math.hypot(clientX - tap.x, clientY - tap.y) <= touchTapTolerancePx) return;
    const point = boardPoint(clientX, clientY);
    if (!point) return;
    const delta = boundedDelta(current.limits ?? movementLimits(props.scene, Object.values(current.origins)), {
      x: point.x - current.offsetX - current.startX,
      y: point.y - current.offsetY - current.startY,
    });
    const x = current.startX + delta.x, y = current.startY + delta.y;
    if (current.x !== x || current.y !== y) tokenPointer.move({ ...current, touchStart: undefined, x, y });
  }

  function cancelTokenDrag(pointerId: number) {
    if (tokenPointer.drag?.pointerId !== pointerId) return;
    pointerSelectedTokenRef.current = null;
    tokenPointer.clear();
  }

  function finishTokenDrag(pointerId: number) {
    const current = tokenPointer.drag;
    if (!current || current.pointerId !== pointerId) return;
    tokenPointer.clear();
    const ids = Object.keys(current.origins);
    if (!props.canMoveToken || !ids.every(active) || locked(ids) || !tokens.some(({ id }) => id === current.tokenId)) return;
    // Opening the inspector may shift the board, so resolve the final position first.
    const changes = finishedTokenDragChanges(props.scene, tokens, current);
    props.onSelect(current.tokenId, current.selectionOptions);
    saveMoves(changes);
  }

  function startTokenResize(token: Token, handle: TokenResizeHandle, event: Press) {
    if (event.button !== 0 || !props.canResizeToken || !active(token.id)) return;
    const origin = renderedTokenFrame(token);
    tokenPointer.start(props.scene, {
      tokenId: token.id, pointerId: event.pointerId, handle, origin, frame: origin,
      selectionOptions: { preserveExisting: selectedTokenIdSet.has(token.id) },
    });
    capture(token, event);
  }

  function moveTokenResize(clientX: number, clientY: number, pointerId: number): boolean {
    const current = tokenPointer.resize;
    if (!current || current.pointerId !== pointerId) return false;
    const point = boardPoint(clientX, clientY, { clamp: true });
    if (point) {
      const frame = tokenResizeFrameFromPoint(props.scene, current.origin, current.handle, point);
      if (tokenFrameChanged(current.frame, frame)) tokenPointer.move({ ...current, frame });
    }
    return true;
  }

  function cancelTokenResize(pointerId: number) {
    if (tokenPointer.resize?.pointerId !== pointerId) return;
    pointerSelectedTokenRef.current = null;
    tokenPointer.clear();
  }

  function finishTokenResize(pointerId: number) {
    const current = tokenPointer.resize;
    if (!current || current.pointerId !== pointerId) return;
    tokenPointer.clear();
    const token = tokens.find(({ id }) => id === current.tokenId);
    if (!token || !props.canResizeToken || !active(token.id)) return;
    props.onSelect(token.id, current.selectionOptions);
    const before = tokenFrame(token), after = current.frame;
    if (!tokenFrameChanged(before, after)) return;
    saveFrames(`Resize ${token.name}`, [token], { [token.id]: after }, async () => {
      await props.onTokenResizePersist(token, after);
      props.onTokenResizeCommit([{ tokenId: token.id, before, after }]);
    });
  }

  return {
    renderedTokenFrame, nudgeToken, startTokenDrag, moveTokenDrag, cancelTokenDrag, finishTokenDrag,
    startTokenResize, moveTokenResize, cancelTokenResize, finishTokenResize,
  };
}

interface RecentreInput {
  selectedViewportToken: Token | undefined;
  tokenPointer: TokenPointer;
  scene: Pick<Scene, "width" | "height">;
  zoom: number;
  keyboardMoveFrameRef: RefObject<KeyboardMoveFrame | undefined>;
  skipTokenRecentreRef: RefObject<boolean>;
  zoomAnchorRef?: RefObject<unknown>;
  boardRef: RefObject<Pick<HTMLElement, "clientWidth" | "clientHeight" | "offsetLeft" | "offsetTop" | "clientLeft" | "clientTop"> | null>;
  viewportRef: RefObject<Pick<HTMLElement, "clientWidth" | "clientHeight" | "scrollWidth" | "scrollHeight" | "scrollLeft" | "scrollTop" | "scrollTo"> | null>;
  renderedTokenFrame(token: Token): TokenFrame;
  clock: { requestAnimationFrame(callback: () => void): number; cancelAnimationFrame(id: number): void };
}

export function scheduleTokenRecentre(input: RecentreInput) {
  const { selectedViewportToken: token, skipTokenRecentreRef, tokenPointer, viewportRef, boardRef, renderedTokenFrame, scene, clock } = input;
  const keyboard = input.keyboardMoveFrameRef.current;
  input.keyboardMoveFrameRef.current = undefined;
  // A wheel or pinch zoom keeps the point under the pointer fixed; do not pull the view back to the selection.
  const zoomedAtPointer = skipTokenRecentreRef.current;
  skipTokenRecentreRef.current = false;
  if (zoomedAtPointer || !token || tokenPointer.drag || tokenPointer.resize) return;
  const frame = clock.requestAnimationFrame(() => {
    // A turn-order jump may have already framed both participants while
    // the selection was waiting for the inspector to finish closing.
    if (tokenPointer.drag || tokenPointer.resize || input.zoomAnchorRef?.current) return;
    const viewport = viewportRef.current;
    const board = boardRef.current;
    if (!viewport || !board || board.clientWidth <= 0 || board.clientHeight <= 0) return;
    const visibleFrame = renderedTokenFrame(token);
    // Scroll offsets start at the viewport, while tokens start inside the
    // board border. Use the same coordinates when deciding and when panning.
    const tokenCenterX = board.offsetLeft + board.clientLeft + ((visibleFrame.x + visibleFrame.width / 2) / scene.width) * board.clientWidth;
    const tokenCenterY = board.offsetTop + board.clientTop + ((visibleFrame.y + visibleFrame.height / 2) / scene.height) * board.clientHeight;
    const compactViewport = viewport.clientWidth < 360 || viewport.clientHeight < 220;
    // Keep the map still only for the exact nudge just confirmed. Check the
    // whole piece against the middle half of the view after any manual pan.
    if (!compactViewport && keyboard?.zoom === input.zoom && keyboard.frame === visibleFrame && !tokenFrameChanged(token, visibleFrame)) {
      const x = tokenCenterX - viewport.scrollLeft;
      const y = tokenCenterY - viewport.scrollTop;
      const halfWidth = visibleFrame.width * board.clientWidth / scene.width / 2;
      const halfHeight = visibleFrame.height * board.clientHeight / scene.height / 2;
      if (Math.abs(x - viewport.clientWidth / 2) + halfWidth <= viewport.clientWidth / 4 &&
          Math.abs(y - viewport.clientHeight / 2) + halfHeight <= viewport.clientHeight / 4) return;
    }
    const maxScrollLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    const maxScrollTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    const targetViewportX = compactViewport ? viewport.clientWidth * 0.24 : viewport.clientWidth / 2;
    const targetViewportY = compactViewport ? Math.max(36, viewport.clientHeight * 0.22) : viewport.clientHeight / 2;
    viewport.scrollTo({
      left: Math.min(maxScrollLeft, Math.max(0, tokenCenterX - targetViewportX)),
      top: Math.min(maxScrollTop, Math.max(0, tokenCenterY - targetViewportY)),
      behavior: "auto"
    });
  });
  return () => clock.cancelAnimationFrame(frame);
}
