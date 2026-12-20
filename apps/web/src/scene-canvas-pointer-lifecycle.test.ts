import type { Token, VisionPoint } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { scenePointFromClient } from "./board-geometry.js";
import type { TokenFrame, TokenFrameOverrides } from "./board-token-geometry.js";
import { scheduleTokenRecentre, tokenInteractions, type KeyboardMoveFrame } from "./board-token-input.js";
import { createTokenPointer, previewFrame, tokenPosition, type TokenMotion } from "./board-token-motion.js";

function token(id: string, x = 208.5, y = 206.5): Token {
  return { id, sceneId: "scene", name: id, x, y, width: 50, height: 50, rotation: 0, disposition: "friendly", layer: "player", metadata: {} } as Token;
}
function harness(tokens = [token("hero")], selectedTokenIds: string[] = []) {
  const scene = { id: "scene", width: 1000, height: 800, gridSize: 50, gridType: "gridless" as const };
  const rect = { left: 100, top: 60, width: 750, height: 600 };
  const onMotion = vi.fn<(motion?: TokenMotion) => void>();
  const tokenPointer = createTokenPointer(onMotion);
  const pointerSelectedTokenRef = { current: null as string | null };
  const skipTokenRecentreRef = { current: false };
  const frames: Array<() => void> = [];
  const pending: Promise<unknown>[] = [];
  let retry!: () => Promise<void>;
  const onSelect = vi.fn(() => { rect.left = -185; }); // Opening the inspector shifts the board 285 screen pixels.
  const onTokenMovePersist = vi.fn(async () => undefined);
  const onTokenResizePersist = vi.fn(async () => undefined);
  const scrollTo = vi.fn();
  const scope = {
    tokens, props: {
      scene, zoom: 0.75, selectedTokenIds, canMoveToken: true, canResizeToken: true, readOnly: false,
      fogBrushMode: null, annotationTool: null, onSelect, onTokenMovePersist, onTokenResizePersist,
      onTokenResizeCommit: vi.fn(), onMoved: vi.fn(async () => undefined),
    },
    calibrationActive: false, activeLayerTokenIds: new Set(tokens.map((item) => item.id)), selectedTokenIdSet: new Set(selectedTokenIds),
    movementLocks: new Set<string>(), setKeyboardStatus: vi.fn(),
    tokenPointer, onMotion, pointerSelectedTokenRef, skipTokenRecentreRef, tokenFrameOverrides: {} as TokenFrameOverrides,
    setTokenFrameOverrides(update: (current: TokenFrameOverrides) => TokenFrameOverrides): void { scope.tokenFrameOverrides = update(scope.tokenFrameOverrides); },
    boardRef: { current: { getBoundingClientRect: () => ({ ...rect }), clientWidth: rect.width, clientHeight: rect.height,
      offsetLeft: 12, offsetTop: 12, clientLeft: 1, clientTop: 1 } },
    viewportRef: { current: { clientWidth: 400, clientHeight: 300, scrollWidth: 1000, scrollHeight: 800, scrollLeft: 0, scrollTop: 0, scrollTo } },
    selectedViewportToken: tokens[0],
    currentKeyboardToken(): Token | undefined { return scope.selectedViewportToken; },
    currentRetryToken(id: string): Token | undefined {
      return scope.props.readOnly || scope.tokenFrameOverrides[id] ? undefined : scope.tokens.find((item) => item.id === id);
    },
    keyboardCursor: { x: 0, y: 0 } as VisionPoint,
    setKeyboardCursor(point: VisionPoint | ((current: VisionPoint) => VisionPoint)): void {
      scope.keyboardCursor = typeof point === "function" ? point(scope.keyboardCursor) : point;
    },
    keyboardMovePendingRef: { current: false },
    keyboardMoveFrameRef: { current: undefined as KeyboardMoveFrame | undefined },
    runAction(_label: string, action: () => Promise<void>) { retry = action; pending.push(action()); },
    clock: { requestAnimationFrame(callback: () => void) { frames.push(callback); return frames.length; }, cancelAnimationFrame: vi.fn() },
    boardPoint(x: number, y: number, options?: { clamp?: boolean }) {
      return scenePointFromClient(rect, scene, x, y, options);
    },
  };
  const handlers = tokenInteractions(scope);
  function scheduleRecenter() {
    return scheduleTokenRecentre({ ...scope, scene, zoom: scope.props.zoom, renderedTokenFrame: handlers.renderedTokenFrame });
  }
  function pointer(x: number, y: number, modifiers: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean } = {}) {
    return {
      button: 0, pointerId: 1, clientX: 100 + x * 0.75, clientY: 60 + y * 0.75,
      shiftKey: false, ctrlKey: false, metaKey: false, ...modifiers,
      currentTarget: { setPointerCapture: vi.fn() }, preventDefault: vi.fn(), stopPropagation: vi.fn(),
    };
  }
  return { ...handlers, scope, scheduleRecenter, pointer, tokens, tokenPointer, onMotion, pointerSelectedTokenRef, skipTokenRecentreRef, frames, onSelect, onTokenMovePersist, onTokenResizePersist, scrollTo, flush: () => Promise.all(pending), retry: () => retry() };
}

describe("pointer selection and viewport layout", () => {
  it("delivers 32 in-flight frames only to subscribers and keeps token and aura centres aligned", async () => {
    const board = harness([token("first"), token("second", 300, 250), token("still", 550, 600)], ["first", "second"]);
    const first = board.tokens[0]!;
    const down = board.pointer(first.x + 25, first.y + 25);
    board.startTokenDrag(first, down);
    expect(down.currentTarget.setPointerCapture).toHaveBeenCalledExactlyOnceWith(1);
    const preview = board.onMotion.mock.calls[0]![0]!;
    expect(board.tokens.filter(({ id }) => preview.includes(id))).toEqual(board.tokens.slice(0, 2));
    const painted = vi.fn(() => {
      const frame = previewFrame(preview.snapshot(), "second")!;
      const art = tokenPosition(board.scope.props.scene, frame);
      expect((art.left + art.width / 2) / 100 * preview.scene.width).toBeCloseTo(frame.x + frame.width / 2);
      expect(previewFrame(preview.snapshot(), "still")).toBeUndefined();
    });
    const unsubscribe = preview.subscribe(painted);
    for (let i = 1; i <= 32; i++) board.moveTokenDrag(down.clientX + i * 3, down.clientY, 1);
    expect(painted).toHaveBeenCalledTimes(32);
    expect(board.onMotion).toHaveBeenCalledTimes(1);
    expect(board.onTokenMovePersist).not.toHaveBeenCalled();
    unsubscribe();
    board.moveTokenDrag(down.clientX + 99, down.clientY, 1);
    expect(painted).toHaveBeenCalledTimes(32);
    board.finishTokenDrag(1);
    await board.flush();
    expect(board.onMotion).toHaveBeenCalledTimes(2);
    expect(board.onMotion.mock.calls[1]![0]).toBeUndefined();
    expect(board.onTokenMovePersist).toHaveBeenCalledOnce();
    expect(board.onTokenMovePersist).toHaveBeenCalledWith([
      { token: first, position: { x: first.x + 132, y: first.y } },
      { token: board.tokens[1], position: { x: 432, y: 250 } },
    ]);
  });

  it("refuses a GM-locked piece or group before dragging, and rechecks a lock applied mid-drag", async () => {
    const hero = token("hero");
    const companion = token("companion", 300, 250);
    const board = harness([hero, companion], [hero.id, companion.id]);
    board.scope.props.canResizeToken = false;
    board.scope.movementLocks.add(companion.id);
    const down = board.pointer(hero.x + 25, hero.y + 25);
    board.startTokenDrag(hero, down);
    expect(board.tokenPointer.drag).toBeNull();
    expect(down.currentTarget.setPointerCapture).not.toHaveBeenCalled();
    expect(board.scope.setKeyboardStatus).toHaveBeenCalledWith(expect.stringContaining("locked"));
    board.startTokenDrag(companion, board.pointer(companion.x + 25, companion.y + 25, { shiftKey: true }));
    expect(board.tokenPointer.drag).toBeNull();
    board.scope.movementLocks.clear();
    board.startTokenDrag(hero, down);
    board.moveTokenDrag(down.clientX + 45, down.clientY, 1);
    board.scope.movementLocks.add(companion.id);
    board.finishTokenDrag(1);
    await board.flush();
    expect(board.onTokenMovePersist).not.toHaveBeenCalled();
    expect(board.tokenPointer.drag).toBeNull();
  });

  it("uses one optimistic save for a keyboard group and rolls it back on failure", async () => {
    const board = harness([token("first", 10, 10), token("second", 900, 10)], ["first", "second"]);
    const first = board.tokens[0]!;
    board.onTokenMovePersist.mockRejectedValueOnce(new Error("offline"));
    board.nudgeToken(first, { x: 120, y: 0 });
    expect(board.scope.keyboardMovePendingRef.current).toBe(true);
    expect(board.scope.keyboardCursor).toEqual({ x: 85, y: 35 });
    expect(board.scope.tokenFrameOverrides.first?.x).toBe(60);
    expect(board.scope.tokenFrameOverrides.second?.x).toBe(950);
    expect(board.onTokenMovePersist).toHaveBeenCalledExactlyOnceWith([
      { token: first, position: { x: 60, y: 10 } },
      { token: board.tokens[1], position: { x: 950, y: 10 } },
    ]);
    await expect(board.flush()).rejects.toThrow("offline");
    expect(board.scope.keyboardMovePendingRef.current).toBe(false);
    expect(board.scope.keyboardMoveFrameRef.current).toBeUndefined();
    expect(board.scope.tokenFrameOverrides).toEqual({});
    expect(board.scope.keyboardCursor).toEqual({ x: 35, y: 35 });
    expect(board.scope.setKeyboardStatus).toHaveBeenLastCalledWith(expect.stringContaining("Use Retry"));
  });

  it("restores the current token centre when the nudge was rejected after a remote change", async () => {
    const board = harness([token("hero", 100, 100)], ["hero"]);
    board.onTokenMovePersist.mockRejectedValueOnce(new Error("conflict"));
    board.nudgeToken(board.tokens[0]!, { x: 50, y: 0 });
    board.scope.selectedViewportToken = token("hero", 120, 160);
    await expect(board.flush()).rejects.toThrow("conflict");
    expect(board.scope.keyboardCursor).toEqual({ x: 145, y: 185 });
  });

  it.each(["selection", "gesture"] as const)("leaves a later %s alone when an earlier keyboard nudge fails", async (change) => {
    const board = harness([token("hero", 100, 100), token("second", 150, 100)], ["hero"]);
    board.onTokenMovePersist.mockRejectedValueOnce(new Error("offline"));
    board.nudgeToken(board.tokens[0]!, { x: 50, y: 0 });
    if (change === "selection") board.scope.selectedViewportToken = board.tokens[1];
    else board.scope.setKeyboardCursor({ x: 175, y: 125 }); // Same location, new gesture.
    const later = board.scope.keyboardCursor;
    await expect(board.flush()).rejects.toThrow("offline");
    expect(board.scope.keyboardCursor).toBe(later);
  });

  it("preserves a later speculative frame if an earlier move fails", async () => {
    const board = harness();
    const hero = board.tokens[0]!;
    board.onTokenMovePersist.mockRejectedValueOnce(new Error("conflict"));
    board.nudgeToken(hero, { x: 50, y: 0 });
    const later = { x: 500, y: 450, width: 50, height: 50 };
    board.scope.tokenFrameOverrides[hero.id] = later;
    await expect(board.flush()).rejects.toThrow("conflict");
    expect(board.scope.tokenFrameOverrides[hero.id]).toBe(later);
    await expect(board.retry()).rejects.toThrow("A token changed");
    expect(board.scope.tokenFrameOverrides[hero.id]).toBe(later);
    expect(board.onTokenMovePersist).toHaveBeenCalledOnce();
  });

  it("keeps the keyboard cursor on the preview across repeated attempts, rolling it back on each failure", async () => {
    const board = harness([token("hero", 100, 100)], ["hero"]);
    board.onTokenMovePersist.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
    board.nudgeToken(board.tokens[0]!, { x: 50, y: 0 });
    await expect(board.flush()).rejects.toThrow("offline");
    expect(board.scope.keyboardCursor).toEqual({ x: 125, y: 125 });
    const failed = board.retry();
    expect(board.scope.keyboardCursor).toEqual({ x: 175, y: 125 });
    expect(board.scope.tokenFrameOverrides.hero?.x).toBe(150);
    await expect(failed).rejects.toThrow("offline");
    expect(board.scope.keyboardCursor).toEqual({ x: 125, y: 125 });
    expect(board.scope.tokenFrameOverrides).toEqual({});
    await board.retry();
    expect(board.scope.keyboardCursor).toEqual({ x: 175, y: 125 });
    expect(board.onSelect).toHaveBeenCalledOnce();
    expect(board.onTokenMovePersist).toHaveBeenCalledTimes(3);
  });

  it.each(["selection", "gesture"] as const)("does not take back a later %s when retrying a keyboard move", async (change) => {
    const board = harness([token("hero", 100, 100), token("second")], ["hero"]);
    board.onTokenMovePersist.mockRejectedValueOnce(new Error("offline"));
    board.nudgeToken(board.tokens[0]!, { x: 50, y: 0 });
    await expect(board.flush()).rejects.toThrow("offline");
    if (change === "selection") board.scope.selectedViewportToken = board.tokens[1];
    else board.scope.setKeyboardCursor({ ...board.scope.keyboardCursor });
    const later = board.scope.keyboardCursor;
    await board.retry();
    expect(board.scope.keyboardCursor).toBe(later);
    expect(board.onSelect).toHaveBeenCalledOnce();
    expect(board.onTokenMovePersist).toHaveBeenCalledTimes(2);
  });

  it.each(["moved", "resized", "removed"] as const)("refuses the whole retry before showing a preview if a companion was %s", async (change) => {
    const board = harness([token("hero", 100, 100), token("second")], ["hero", "second"]);
    board.onTokenMovePersist.mockRejectedValueOnce(new Error("offline"));
    board.nudgeToken(board.tokens[0]!, { x: 50, y: 0 });
    await expect(board.flush()).rejects.toThrow("offline");
    const second = board.tokens[1]!;
    if (change === "removed") board.tokens.pop();
    else board.tokens[1] = { ...second, ...(change === "moved" ? { y: 310 } : { width: 80 }) };
    const retry = board.retry();
    expect(board.scope.tokenFrameOverrides).toEqual({});
    await expect(retry).rejects.toThrow("A token changed");
    expect(board.scope.keyboardCursor).toEqual({ x: 125, y: 125 });
    expect(board.scope.keyboardMovePendingRef.current).toBe(false);
    expect(board.onTokenMovePersist).toHaveBeenCalledOnce();
  });

  it("does not retry a resize from an old origin or record it in undo", async () => {
    const board = harness([token("hero", 100, 100)], ["hero"]);
    const hero = board.tokens[0]!;
    board.onTokenResizePersist.mockRejectedValueOnce(new Error("offline"));
    board.startTokenResize(hero, "se", board.pointer(150, 150));
    const end = board.pointer(200, 220);
    board.moveTokenResize(end.clientX, end.clientY, 1);
    board.finishTokenResize(1);
    await expect(board.flush()).rejects.toThrow("offline");
    board.tokens[0] = { ...hero, x: 230 };
    await expect(board.retry()).rejects.toThrow("A token changed");
    expect(board.scope.tokenFrameOverrides).toEqual({});
    expect(board.onTokenResizePersist).toHaveBeenCalledOnce();
    expect(board.scope.props.onTokenResizeCommit).not.toHaveBeenCalled();
  });

  it("blocks movement without permission and rechecks the seat before releasing a gesture", () => {
    const board = harness();
    const hero = board.tokens[0]!;
    const down = board.pointer(hero.x + 25, hero.y + 25);
    board.scope.props.canMoveToken = false;
    board.startTokenDrag(hero, down);
    board.nudgeToken(hero, { x: 50, y: 0 });
    expect(down.currentTarget.setPointerCapture).not.toHaveBeenCalled();
    board.scope.props.canMoveToken = true;
    board.startTokenDrag(hero, down);
    board.moveTokenDrag(down.clientX + 30, down.clientY, 1);
    board.scope.props.readOnly = true;
    board.finishTokenDrag(1);
    expect(board.tokenPointer.drag).toBeNull();
    expect(board.onTokenMovePersist).not.toHaveBeenCalled();
    expect(board.onSelect).not.toHaveBeenCalled();
  });

  it("saves the pointer delta before selection opens the inspector", async () => {
    const board = harness();
    const hero = board.tokens[0]!;
    const down = board.pointer(hero.x + 25, hero.y + 25);
    board.startTokenDrag(hero, down);
    expect(board.onSelect).not.toHaveBeenCalled();
    board.moveTokenDrag(down.clientX + 39, down.clientY + 36, 1);
    board.finishTokenDrag(1);
    await board.flush();
    expect(board.onTokenMovePersist).toHaveBeenCalledExactlyOnceWith([{ token: hero, position: { x: 260.5, y: 254.5 } }]);
    expect(board.onSelect).toHaveBeenCalledExactlyOnceWith(hero.id, { additive: false, preserveExisting: false });
    expect(board.pointerSelectedTokenRef.current).toBe(hero.id);
    expect(board.tokenPointer.drag).toBeNull();
  });

  it("separates slight touch drift from intentional dragging in screen pixels", async () => {
    const board = harness();
    const hero = board.tokens[0]!;
    const down = { ...board.pointer(hero.x + 25, hero.y + 25), pointerType: "touch" };
    board.startTokenDrag(hero, down);
    board.moveTokenDrag(down.clientX + 4, down.clientY + 5, 1);
    board.finishTokenDrag(1);
    expect(board.onSelect).toHaveBeenCalledOnce();
    expect(board.onTokenMovePersist).not.toHaveBeenCalled();

    const drag = harness([hero]);
    drag.startTokenDrag(hero, down);
    drag.moveTokenDrag(down.clientX + 27, down.clientY, 1);
    drag.moveTokenDrag(down.clientX + 3, down.clientY, 1);
    drag.finishTokenDrag(1);
    await drag.flush();
    expect(drag.onTokenMovePersist).toHaveBeenCalledExactlyOnceWith([
      { token: hero, position: { x: hero.x + 4, y: hero.y } },
    ]);
  });

  it("selects a plain click without saving or snapping the token", async () => {
    const board = harness();
    const hero = board.tokens[0]!;
    board.startTokenDrag(hero, board.pointer(hero.x + 25, hero.y + 25));
    board.finishTokenDrag(1);
    await board.flush();
    expect(board.onSelect).toHaveBeenCalledExactlyOnceWith(hero.id, { additive: false, preserveExisting: false });
    expect(board.onTokenMovePersist).not.toHaveBeenCalled();
  });

  it.each(["shiftKey", "ctrlKey", "metaKey"] as const)("retains %s selection on pointer completion", (modifier) => {
    const board = harness([token("first"), token("second", 300, 250)], ["first"]);
    const second = board.tokens[1]!;
    board.startTokenDrag(second, board.pointer(second.x + 25, second.y + 25, { [modifier]: true }));
    expect(board.onSelect).not.toHaveBeenCalled();
    board.finishTokenDrag(1);
    expect(board.onSelect).toHaveBeenCalledExactlyOnceWith(second.id, { additive: true, preserveExisting: false });
  });

  it("keeps selected groups together and preserves their selection", async () => {
    const board = harness([token("first"), token("second", 268.5, 206.5)], ["first", "second"]);
    const first = board.tokens[0]!;
    const down = board.pointer(first.x + 25, first.y + 25);
    board.startTokenDrag(first, down);
    board.moveTokenDrag(down.clientX + 39, down.clientY + 36, 1);
    board.finishTokenDrag(1);
    await board.flush();
    expect(board.onTokenMovePersist).toHaveBeenCalledExactlyOnceWith([
      { token: first, position: { x: 260.5, y: 254.5 } },
      { token: board.tokens[1], position: { x: 320.5, y: 254.5 } },
    ]);
    expect(board.onSelect).toHaveBeenCalledExactlyOnceWith(first.id, { additive: false, preserveExisting: true });
  });

  it("finishes resize coordinates before reopening the inspector", async () => {
    const board = harness([token("hero", 100, 100)], ["hero"]);
    const hero = board.tokens[0]!;
    board.startTokenResize(hero, "se", board.pointer(150, 150));
    expect(board.onSelect).not.toHaveBeenCalled();
    const end = board.pointer(200, 220);
    board.moveTokenResize(end.clientX, end.clientY, 1);
    board.finishTokenResize(1);
    await board.flush();
    expect(board.onTokenResizePersist).toHaveBeenCalledExactlyOnceWith(hero, { x: 100, y: 100, width: 100, height: 120 });
    expect(board.onSelect).toHaveBeenCalledExactlyOnceWith(hero.id, { preserveExisting: true });
  });

  it("selects a motionless resize handle without changing a selected group or saving", () => {
    const board = harness([token("hero", 100, 100), token("companion", 200, 100)], ["hero", "companion"]);
    const hero = board.tokens[0]!;
    board.startTokenResize(hero, "se", board.pointer(150, 150));
    board.finishTokenResize(1);
    expect(board.onSelect).toHaveBeenCalledExactlyOnceWith(hero.id, { preserveExisting: true });
    expect(board.onTokenResizePersist).not.toHaveBeenCalled();
    expect(board.pointerSelectedTokenRef.current).toBe(hero.id);
  });

  it("does not select cancelled gestures or tokens removed before completion", () => {
    const board = harness();
    const hero = board.tokens[0]!;
    board.startTokenDrag(hero, board.pointer(hero.x + 25, hero.y + 25));
    board.cancelTokenDrag(1);
    expect(board.pointerSelectedTokenRef.current).toBeNull();
    board.startTokenResize(hero, "se", board.pointer(hero.x + 50, hero.y + 50));
    board.cancelTokenResize(1);
    expect(board.pointerSelectedTokenRef.current).toBeNull();
    board.startTokenDrag(hero, board.pointer(hero.x + 25, hero.y + 25));
    board.tokens.splice(0);
    board.finishTokenDrag(1);
    expect(board.onSelect).not.toHaveBeenCalled();
    expect(board.onTokenMovePersist).not.toHaveBeenCalled();
    expect(board.onTokenResizePersist).not.toHaveBeenCalled();
  });

  it.each(["drag", "resize"] as const)("blocks scheduled recentering during %s and centers the displayed result afterward", (gesture) => {
    const board = harness();
    const hero = board.tokens[0]!;
    board.scheduleRecenter();
    expect(board.frames).toHaveLength(1);
    if (gesture === "drag") board.startTokenDrag(hero, board.pointer(hero.x + 25, hero.y + 25));
    else board.startTokenResize(hero, "se", board.pointer(hero.x + 50, hero.y + 50));
    board.frames[0]!();
    board.scheduleRecenter();
    expect(board.frames).toHaveLength(1);
    expect(board.scrollTo).not.toHaveBeenCalled();
    if (gesture === "drag") board.cancelTokenDrag(1);
    else board.cancelTokenResize(1);
    board.scope.tokenFrameOverrides[hero.id] = { x: 600, y: 400, width: 80, height: 60 } satisfies TokenFrame;
    board.scheduleRecenter();
    board.frames[1]!();
    expect(board.scrollTo).toHaveBeenCalledExactlyOnceWith({ left: 293, top: 185.5, behavior: "auto" });
  });

  it("keeps the camera still for repeated confirmed nudges in the middle of the view", async () => {
    const board = harness([token("hero", 200, 150)], ["hero"]);
    for (const dx of [50, -50, 50]) {
      const hero = board.scope.selectedViewportToken!;
      board.nudgeToken(hero, { x: dx, y: 0 });
      await board.flush();
      board.scope.selectedViewportToken = { ...hero, x: hero.x + dx };
      board.scheduleRecenter();
      board.frames.at(-1)!();
    }
    expect(board.onTokenMovePersist).toHaveBeenCalledTimes(3);
    expect(board.scrollTo).not.toHaveBeenCalled();
    board.scheduleRecenter(); // Each nudge applies to just one confirmation.
    board.frames.at(-1)!();
    expect(board.scrollTo).toHaveBeenCalledOnce();
  });

  it.each(["selection", "edge", "pan", "resize", "zoom", "compact"] as const)(
    "still centers a nudged token after a change to %s", async (change) => {
      const hero = token("hero", change === "edge" ? 290 : 200, 150);
      const board = harness([hero, token("second")], ["hero"]);
      if (change === "selection") board.scope.selectedViewportToken = board.tokens[1];
      board.nudgeToken(hero, { x: 50, y: 0 });
      await board.flush();
      board.scope.selectedViewportToken = { ...hero, x: hero.x + 50, width: change === "resize" ? 60 : hero.width };
      if (change === "zoom") board.scope.props.zoom = 1;
      if (change === "compact") board.scope.viewportRef.current.clientWidth = 340;
      board.scheduleRecenter();
      // The centre remains in the middle half but the piece now crosses its left boundary.
      if (change === "pan") board.scope.viewportRef.current.scrollLeft = 115;
      board.frames[0]!();
      expect(board.scrollTo).toHaveBeenCalledOnce();
    }
  );

  it("places selections clear of compact screen controls and clamps to the map", () => {
    const board = harness([token("hero", 600, 400)]);
    Object.assign(board.scope.viewportRef.current, { clientWidth: 320, clientHeight: 170 });
    board.scheduleRecenter();
    board.frames[0]!();
    const { left, top } = board.scrollTo.mock.calls[0]![0];
    expect(left).toBeCloseTo(12 + 1 + 625 * 0.75 - 320 * 0.24);
    expect(top).toBeCloseTo(12 + 1 + 425 * 0.75 - 170 * 0.22);
    board.scope.tokenFrameOverrides.hero = { x: 0, y: 0, width: 50, height: 50 };
    board.scheduleRecenter();
    board.frames[1]!();
    expect(board.scrollTo).toHaveBeenLastCalledWith({ left: 0, top: 0, behavior: "auto" });
  });

  it("does not pull the view back to the selected token after a pointer-anchored zoom", () => {
    const board = harness();
    board.skipTokenRecentreRef.current = true;
    board.scheduleRecenter();
    expect(board.frames).toHaveLength(0);
    expect(board.skipTokenRecentreRef.current).toBe(false);
    board.scheduleRecenter(); // The skip applies to one zoom only.
    expect(board.frames).toHaveLength(1);
  });
});
