import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boardCaptureRequestDecision, characterTransferNotice, createRealtimeHandlers, realtimeRefreshDebounceMs, workspaceSelectionMatches } from "./realtime-refresh";

describe("character transfer notices", () => {
  it("requests a response only from the target of a pending transfer", () => {
    const transfer = { toUserId: "player", status: "pending" };
    const created = { type: "character.transfer.created", payload: transfer };
    expect(characterTransferNotice(created, "player")).toContain("Manage > Account");
    expect(characterTransferNotice(created, "gm")).toBe("Character ownership transfer updated");
    expect(characterTransferNotice({ type: "actor.transfer.created", payload: { transfer } }, "player")).toContain("Manage > Account");
    expect(characterTransferNotice({ type: "character.transfer.resolved", payload: { ...transfer, status: "accepted" } }, "player"))
      .toBe("Character ownership transfer updated");
    expect(characterTransferNotice({ type: "actor.updated", payload: transfer }, "player")).toBeUndefined();
  });
});

describe("workspaceSelectionMatches", () => {
  it("rejects results from a previously selected campaign or user", () => {
    const current = { campaignId: "campaign_b", userId: "user_b" };

    expect(workspaceSelectionMatches({ campaignId: "campaign_b", userId: "user_b" }, current)).toBe(true);
    expect(workspaceSelectionMatches({ campaignId: "campaign_a", userId: "user_b" }, current)).toBe(false);
    expect(workspaceSelectionMatches({ campaignId: "campaign_b", userId: "user_a" }, current)).toBe(false);
  });
});

describe("createRealtimeHandlers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("coalesces realtime message bursts into one debounced refresh", async () => {
    const refresh = vi.fn(async () => undefined);
    const handleBoardCaptureEvent = vi.fn(() => false);
    const setStatus = vi.fn();
    const handlers = createRealtimeHandlers({
      refresh,
      handleBoardCaptureEvent,
      setStatus,
      onRefreshError: () => setStatus("Realtime refresh failed")
    });

    handlers.onMessage("event-1");
    handlers.onMessage("event-2");
    handlers.onMessage("event-3");

    expect(handleBoardCaptureEvent).toHaveBeenCalledTimes(3);
    expect(refresh).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(realtimeRefreshDebounceMs - 1);
    expect(refresh).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(1);

    handlers.dispose();
  });

  it("does not schedule a refresh when board capture handles the realtime event", async () => {
    const refresh = vi.fn(async () => undefined);
    const handleBoardCaptureEvent = vi.fn(() => true);
    const applyRealtimeEvent = vi.fn(() => "applied" as const);
    const handlers = createRealtimeHandlers({
      refresh,
      handleBoardCaptureEvent,
      applyRealtimeEvent,
      setStatus: vi.fn(),
      onRefreshError: vi.fn()
    });

    handlers.onMessage(JSON.stringify({ type: "agent.boardCaptureRequested", payload: { requestId: "capture_1" } }));

    await vi.advanceTimersByTimeAsync(realtimeRefreshDebounceMs);
    expect(handleBoardCaptureEvent).toHaveBeenCalledTimes(1);
    expect(applyRealtimeEvent).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();

    handlers.dispose();
  });

  it("does not reload a snapshot after an event was applied authoritatively", async () => {
    const refresh = vi.fn(async () => undefined);
    const handleBoardCaptureEvent = vi.fn(() => false);
    const applyRealtimeEvent = vi.fn(() => "applied" as const);
    const handlers = createRealtimeHandlers({
      refresh,
      handleBoardCaptureEvent,
      applyRealtimeEvent,
      setStatus: vi.fn(),
      onRefreshError: vi.fn()
    });

    handlers.onMessage("raw-event");

    expect(handleBoardCaptureEvent).toHaveBeenCalledWith("raw-event");
    expect(applyRealtimeEvent).toHaveBeenCalledWith("raw-event");
    expect(refresh).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(realtimeRefreshDebounceMs);
    expect(refresh).not.toHaveBeenCalled();

    handlers.dispose();
  });

  it("coalesces targeted reconciliation scopes and lets a snapshot supersede them", async () => {
    const refresh = vi.fn(async () => undefined);
    const reconcile = vi.fn(async () => undefined);
    const results = ["vision", "lore", "vision", "snapshot", "lore"] as const;
    const applyRealtimeEvent = vi.fn(() => results[applyRealtimeEvent.mock.calls.length - 1] ?? "ignored");
    const handlers = createRealtimeHandlers({
      refresh,
      reconcile,
      handleBoardCaptureEvent: vi.fn(() => false),
      applyRealtimeEvent,
      setStatus: vi.fn(),
      onRefreshError: vi.fn()
    });

    for (let index = 0; index < results.length; index += 1) handlers.onMessage({ index });
    await vi.advanceTimersByTimeAsync(realtimeRefreshDebounceMs);

    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(reconcile).toHaveBeenCalledWith(["snapshot"]);
    expect(refresh).not.toHaveBeenCalled();

    handlers.dispose();
  });

  it("keeps a full read on schedule during sustained movement and cancels it on disposal", async () => {
    const reconcile = vi.fn(async () => undefined);
    const handlers = createRealtimeHandlers({
      refresh: vi.fn(async () => undefined),
      reconcile,
      handleBoardCaptureEvent: () => false,
      applyRealtimeEvent: event => event === "scene.activated" ? "snapshot" : event === "world.updated" ? "lore" : "vision",
      setStatus: vi.fn(),
      onRefreshError: vi.fn()
    });

    const interval = realtimeRefreshDebounceMs / 5;
    for (let round = 0; round < 2; round++) {
      handlers.onMessage("scene.activated");
      for (const event of ["token.moved", "world.updated", "scene.activated", "token.moved"]) {
        await vi.advanceTimersByTimeAsync(interval);
        handlers.onMessage(event);
      }
      expect(reconcile).toHaveBeenCalledTimes(round);
      await vi.advanceTimersByTimeAsync(interval);
      expect(reconcile).toHaveBeenNthCalledWith(round + 1, ["snapshot"]);
    }

    handlers.onMessage("token.moved");
    handlers.onMessage("world.updated");
    await vi.advanceTimersByTimeAsync(realtimeRefreshDebounceMs);
    expect(reconcile).toHaveBeenNthCalledWith(3, ["vision", "lore"]);

    handlers.onMessage("scene.activated");
    handlers.dispose();
    await vi.advanceTimersByTimeAsync(realtimeRefreshDebounceMs);
    expect(reconcile).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the existing debounced refresh behavior when no realtime fast path is provided", async () => {
    const refresh = vi.fn(async () => undefined);
    const handlers = createRealtimeHandlers({
      refresh,
      handleBoardCaptureEvent: vi.fn(() => false),
      setStatus: vi.fn(),
      onRefreshError: vi.fn()
    });

    handlers.onMessage({ type: "actor.updated" });

    await vi.advanceTimersByTimeAsync(realtimeRefreshDebounceMs);
    expect(refresh).toHaveBeenCalledTimes(1);

    handlers.dispose();
  });

  it("preserves realtime status transitions", async () => {
    const setStatus = vi.fn();
    const handlers = createRealtimeHandlers({
      refresh: vi.fn(async () => undefined),
      handleBoardCaptureEvent: vi.fn(() => false),
      setStatus,
      onRefreshError: vi.fn()
    });

    await handlers.onOpen();
    const updateStatus = setStatus.mock.calls[0]?.[0] as (current: string) => string;
    expect(updateStatus("Loading campaign")).toBe("Realtime connected");
    expect(updateStatus("API offline at http://127.0.0.1:4000")).toBe("Realtime connected");
    expect(updateStatus("Synced")).toBe("Synced");

    handlers.onError();
    expect(setStatus).toHaveBeenLastCalledWith("Realtime unavailable");

    handlers.dispose();
  });

  it("authoritatively refreshes every successful reconnect, including reconnects that may have missed stable AI events", async () => {
    const refresh = vi.fn(async () => undefined);
    const handlers = createRealtimeHandlers({
      refresh,
      handleBoardCaptureEvent: vi.fn(() => false),
      setStatus: vi.fn(),
      onRefreshError: vi.fn()
    });

    await handlers.onOpen(true);
    await handlers.onOpen(true);

    expect(refresh).toHaveBeenCalledTimes(2);
    handlers.dispose();
  });
});

describe("boardCaptureRequestDecision", () => {
  it("ignores non-board-capture realtime messages", () => {
    expect(boardCaptureRequestDecision(JSON.stringify({ type: "actor.updated", payload: { requestId: "capture_1" } }), "scene_live")).toEqual({ handled: false });
    expect(boardCaptureRequestDecision("not-json", "scene_live")).toEqual({ handled: false });
  });

  it("accepts a live request for the mounted scene", () => {
    const decision = boardCaptureRequestDecision(
      JSON.stringify({
        type: "agent.boardCaptureRequested",
        payload: { requestId: "capture_1", sceneId: "scene_live", expiresAt: "2026-07-05T12:00:00.000Z" }
      }),
      "scene_live",
      Date.parse("2026-07-05T11:59:00.000Z")
    );

    expect(decision).toEqual({ handled: true, requestId: "capture_1", sceneId: "scene_live" });
  });

  it("rejects a request for a different scene", () => {
    const decision = boardCaptureRequestDecision(
      { type: "agent.boardCaptureRequested", payload: { requestId: "capture_1", sceneId: "scene_requested" } },
      "scene_live"
    );

    expect(decision).toEqual({
      handled: true,
      requestId: "capture_1",
      sceneId: "scene_live",
      error: "Requested board scene is not open in this web client."
    });
  });

  it("rejects expired board capture requests", () => {
    const decision = boardCaptureRequestDecision(
      JSON.stringify({
        type: "agent.boardCaptureRequested",
        payload: { requestId: "capture_1", sceneId: "scene_live", expiresAt: "2026-07-05T12:00:00.000Z" }
      }),
      "scene_live",
      Date.parse("2026-07-05T12:00:00.000Z")
    );

    expect(decision).toEqual({
      handled: true,
      requestId: "capture_1",
      sceneId: "scene_live",
      error: "Board capture request expired before this web client could process it."
    });
  });
});
