import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { realtimeConnectionIdentity, realtimeUiLabel, startRealtimeConnection, type RealtimeSocketLike } from "./realtime-connection.js";

const navigationSource = readFileSync(resolve(__dirname, "workspace-navigation.tsx"), "utf8").replace(/\r\n/g, "\n");
const appSource = readFileSync(resolve(__dirname, "App.tsx"), "utf8").replace(/\r\n/g, "\n");

const liveSource = readFileSync(resolve(__dirname, "use-live-connection.ts"), "utf8").replace(/\r\n/g, "\n");

class FakeRealtimeSocket implements RealtimeSocketLike {
  binaryType: BinaryType = "blob";
  readyState: number = WebSocket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  readonly send = vi.fn();
  readonly close = vi.fn(() => {
    this.onclose?.();
  });
}

describe("realtime connection", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps dismissals and one-shot effects on the socket that opened them", () => {
    vi.useFakeTimers();
    const first = new FakeRealtimeSocket();
    const second = new FakeRealtimeSocket();
    const factory = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const open = vi.fn();
    const stop = startRealtimeConnection({
      apiBase: "", origin: "https://table.example.test", campaignId: "game", sessionToken: "test",
      socketFactory: factory, onMessage: vi.fn(), onOpen: open
    });
    first.onopen!();
    const signal = { kind: "reaction", reaction: "love" };
    const stale = open.mock.calls[0]![0];
    expect(stale.sendSignal(signal)).toBe(true);
    expect(first.send).toHaveBeenLastCalledWith(JSON.stringify({ type: "table.signal", signal }));
    expect(stale.sendCall({ action: "join" })).toBe(true);
    expect(first.send).toHaveBeenLastCalledWith(JSON.stringify({ type: "table.call", command: { action: "join" } }));
    first.onclose!();
    vi.advanceTimersByTime(1000);
    second.onopen!();
    expect(stale.sendSignal(signal)).toBe(false);
    expect(stale.sendCall({ action: "join" })).toBe(false);
    stale.dismissPresentation("stale");
    expect(second.send).toHaveBeenCalledTimes(1);
    second.send.mockImplementationOnce(() => { throw new Error("closed"); });
    expect(open.mock.calls[1]![0].sendSignal(signal)).toBe(false);
    expect(second.close).toHaveBeenCalledOnce();
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not announce a connection after the very first heartbeat failed", () => {
    vi.useFakeTimers();
    const socket = new FakeRealtimeSocket();
    socket.send.mockImplementation(() => { throw new Error("closed"); });
    const onOpen = vi.fn();
    const onUnavailable = vi.fn();
    const stop = startRealtimeConnection({
      apiBase: "", origin: "https://table.example.test", campaignId: "game", sessionToken: "test",
      socketFactory: () => socket, onMessage: vi.fn(), onOpen, onUnavailable
    });
    socket.onopen!();
    expect(onOpen).not.toHaveBeenCalled();
    expect(onUnavailable).toHaveBeenCalledOnce();
    stop();
  });

  it("starts recovery when the browser withholds a closing transport's close event", () => {
    vi.useFakeTimers();
    const first = new FakeRealtimeSocket();
    const second = new FakeRealtimeSocket();
    const factory = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const onOpen = vi.fn();
    const onUnavailable = vi.fn();
    const onMessage = vi.fn();
    const stop = startRealtimeConnection({
      apiBase: "", origin: "https://table.example.test", campaignId: "game", sessionToken: "test",
      socketFactory: factory, onMessage, onOpen, onUnavailable, heartbeatIntervalMs: 15_000,
    });

    first.onopen!();
    expect(first.send).toHaveBeenCalledOnce();
    first.readyState = WebSocket.CLOSING;
    vi.advanceTimersByTime(15_000);
    expect(first.send).toHaveBeenCalledOnce();
    expect(onUnavailable).toHaveBeenCalledOnce();
    expect(factory).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1_000);
    second.onopen!();
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ reconnected: true }));

    // A pending close can arrive after a new socket has already connected.
    first.onmessage!({ data: "stale" });
    first.onclose!();
    second.onmessage!({ data: "current" });
    vi.advanceTimersByTime(15_000);
    expect(onMessage.mock.calls).toEqual([["current"]]);
    expect(second.send).toHaveBeenCalledTimes(2);
    expect(factory).toHaveBeenCalledTimes(2);
    expect(onUnavailable).toHaveBeenCalledOnce();
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([WebSocket.CLOSING, WebSocket.CLOSED])("rejects sends immediately in socket state %i", (state) => {
    vi.useFakeTimers();
    const socket = new FakeRealtimeSocket();
    const onOpen = vi.fn();
    const onUnavailable = vi.fn();
    const stop = startRealtimeConnection({
      apiBase: "", origin: "https://table.example.test", campaignId: "game", sessionToken: "test",
      socketFactory: () => socket, onMessage: vi.fn(), onOpen, onUnavailable,
    });
    socket.onopen!();
    socket.readyState = state;
    const { sendCall, sendSignal } = onOpen.mock.calls[0]![0];
    expect(sendCall({ action: "join" })).toBe(false);
    expect(sendSignal({ kind: "reaction", reaction: "love" })).toBe(false);
    expect(socket.send).toHaveBeenCalledOnce();
    expect(onUnavailable).toHaveBeenCalledOnce();
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("recovers an OPEN but silent connection only after two unanswered heartbeats", () => {
    vi.useFakeTimers();
    const first = new FakeRealtimeSocket();
    const second = new FakeRealtimeSocket();
    const factory = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const onUnavailable = vi.fn();
    const onOpen = vi.fn();
    const stop = startRealtimeConnection({
      apiBase: "", origin: "https://table.example.test", campaignId: "game", sessionToken: "test",
      socketFactory: factory, onMessage: vi.fn(), onOpen, onUnavailable,
    });
    first.onopen!();
    first.onmessage!({ data: "snapshot" });
    vi.advanceTimersByTime(44_999);
    expect(first.send).toHaveBeenCalledTimes(3);
    expect(onUnavailable).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onUnavailable).toHaveBeenCalledOnce();
    expect(first.close).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1_000);
    second.onopen!();
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ reconnected: true }));
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps a responsive local table connected through delayed replies and offline browser hints", () => {
    vi.useFakeTimers();
    const socket = new FakeRealtimeSocket();
    const onUnavailable = vi.fn();
    const stop = startRealtimeConnection({
      apiBase: "", origin: "https://table.example.test", campaignId: "game", sessionToken: "test",
      socketFactory: () => socket, onMessage: vi.fn(), onUnavailable,
    });
    vi.stubGlobal("navigator", { onLine: false });
    try {
      socket.onopen!();
      for (let i = 0; i < 5; i++) {
        vi.advanceTimersByTime(29_999);
        socket.onmessage!({ data: "presence.updated" });
        vi.advanceTimersByTime(1);
      }
      expect(onUnavailable).not.toHaveBeenCalled();
      expect(socket.send).toHaveBeenCalledTimes(11);
      expect(socket.close).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      stop();
    }
  });

  it("delivers legacy relay bytes and text in order, then resyncs on malformed UTF-8", () => {
    const socket = new FakeRealtimeSocket();
    const onMessage = vi.fn();
    const onUnavailable = vi.fn();
    const stop = startRealtimeConnection({
      apiBase: "", origin: "https://table.example.test", campaignId: "game", sessionToken: "test",
      socketFactory: () => socket, onMessage, onUnavailable
    });
    expect(socket.binaryType).toBe("arraybuffer");
    socket.onopen!();
    const messages = ['{"type":"presence.snapshot"}', '{"sequence":1,"text":"Mêlée 🎲"}', '{"sequence":2}'];
    const bytes = new TextEncoder();
    for (const [index, data] of messages.entries()) {
      socket.onmessage!({ data: index === 2 ? data : bytes.encode(data).buffer });
    }
    socket.onmessage!({ data: new Uint8Array([0xff]).buffer });
    socket.onmessage!({ data: '{"sequence":4}' });
    expect(onMessage.mock.calls.flat()).toEqual(messages);
    expect(onUnavailable).toHaveBeenCalledOnce();
    expect(socket.close).toHaveBeenCalledOnce();
    stop();
  });

  it("publishes presence immediately and keeps the active scene current", async () => {
    vi.useFakeTimers();
    const sockets: FakeRealtimeSocket[] = [];
    let activeSceneId = "scene-one";
    const stop = startRealtimeConnection({
      apiBase: "",
      origin: "http://table.example.test",
      campaignId: "camp_demo",
      sessionToken: "ots_test",
      heartbeatIntervalMs: 1_000,
      activeSceneId: () => activeSceneId,
      socketFactory: () => {
        const socket = new FakeRealtimeSocket();
        sockets.push(socket);
        return socket;
      },
      onMessage: vi.fn(),
    });

    sockets[0]!.onopen?.();
    expect(sockets[0]!.send).toHaveBeenLastCalledWith(JSON.stringify({ type: "presence.heartbeat", sceneId: "scene-one" }));

    activeSceneId = "scene-two";
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sockets[0]!.send).toHaveBeenLastCalledWith(JSON.stringify({ type: "presence.heartbeat", sceneId: "scene-two" }));

    stop();
    const countAfterStop = sockets[0]!.send.mock.calls.length;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sockets[0]!.send).toHaveBeenCalledTimes(countAfterStop);
  });

  it("reconnects after socket errors using exponential backoff", async () => {
    vi.useFakeTimers();
    const sockets: FakeRealtimeSocket[] = [];
    const reconnectDelays: number[] = [];
    const socketFactory = vi.fn(() => {
      const socket = new FakeRealtimeSocket();
      sockets.push(socket);
      return socket;
    });

    const stop = startRealtimeConnection({
      apiBase: "",
      origin: "http://table.example.test",
      campaignId: "camp_demo",
      sessionToken: "ots_test",
      socketFactory,
      onMessage: vi.fn(),
      onReconnectScheduled: (delayMs) => reconnectDelays.push(delayMs)
    });

    expect(socketFactory).toHaveBeenCalledTimes(1);
    sockets[0]!.onerror?.();

    expect(reconnectDelays).toEqual([1_000]);
    expect(socketFactory).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(999);
    expect(socketFactory).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(socketFactory).toHaveBeenCalledTimes(2);

    sockets[1]!.onerror?.();
    expect(reconnectDelays).toEqual([1_000, 2_000]);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(socketFactory).toHaveBeenCalledTimes(3);

    stop();
  });

  it("resets reconnect backoff after a successful open", async () => {
    vi.useFakeTimers();
    const sockets: FakeRealtimeSocket[] = [];
    const reconnectDelays: number[] = [];
    const socketFactory = vi.fn(() => {
      const socket = new FakeRealtimeSocket();
      sockets.push(socket);
      return socket;
    });

    const stop = startRealtimeConnection({
      apiBase: "",
      origin: "http://table.example.test",
      campaignId: "camp_demo",
      sessionToken: "ots_test",
      socketFactory,
      onMessage: vi.fn(),
      onReconnectScheduled: (delayMs) => reconnectDelays.push(delayMs)
    });

    sockets[0]!.onerror?.();
    await vi.advanceTimersByTimeAsync(1_000);
    sockets[1]!.onopen?.();
    sockets[1]!.onerror?.();

    expect(reconnectDelays).toEqual([1_000, 1_000]);

    stop();
  });

  it("identifies every socket opened after the first attempt as a reconnect", async () => {
    vi.useFakeTimers();
    const sockets: FakeRealtimeSocket[] = [];
    const opens: boolean[] = [];
    const stop = startRealtimeConnection({
      apiBase: "",
      origin: "http://table.example.test",
      campaignId: "camp_demo",
      sessionToken: "ots_test",
      socketFactory: () => {
        const socket = new FakeRealtimeSocket();
        sockets.push(socket);
        return socket;
      },
      onMessage: vi.fn(),
      onOpen: ({ reconnected }) => opens.push(reconnected)
    });

    sockets[0]!.onopen?.();
    sockets[0]!.onerror?.();
    await vi.advanceTimersByTimeAsync(1_000);
    sockets[1]!.onopen?.();

    expect(opens).toEqual([false, true]);
    stop();
  });

  it("ignores a queued message from a socket after that socket errors", () => {
    vi.useFakeTimers();
    const sockets: FakeRealtimeSocket[] = [];
    const onMessage = vi.fn();
    const stop = startRealtimeConnection({
      apiBase: "",
      origin: "http://table.example.test",
      campaignId: "camp_demo",
      sessionToken: "ots_test",
      socketFactory: () => {
        const socket = new FakeRealtimeSocket();
        sockets.push(socket);
        return socket;
      },
      onMessage
    });

    sockets[0]!.onopen?.();
    sockets[0]!.onerror?.();
    sockets[0]!.onmessage?.({ data: "late-from-errored-socket" });

    expect(onMessage).not.toHaveBeenCalled();
    stop();
  });

  it("delivers current-socket messages while ignoring a replaced socket", async () => {
    vi.useFakeTimers();
    const sockets: FakeRealtimeSocket[] = [];
    const onMessage = vi.fn();
    const stop = startRealtimeConnection({
      apiBase: "",
      origin: "http://table.example.test",
      campaignId: "camp_demo",
      sessionToken: "ots_test",
      socketFactory: () => {
        const socket = new FakeRealtimeSocket();
        sockets.push(socket);
        return socket;
      },
      onMessage
    });

    sockets[0]!.onerror?.();
    await vi.advanceTimersByTimeAsync(1_000);
    sockets[1]!.onopen?.();
    sockets[0]!.onmessage?.({ data: "stale" });
    sockets[1]!.onmessage?.({ data: "current" });

    expect(onMessage).toHaveBeenCalledTimes(1);
    expect(onMessage).toHaveBeenCalledWith("current");
    stop();
  });

  it("keeps realtime identity scoped to the campaign instead of scene selection", () => {
    const firstScene = realtimeConnectionIdentity({
      blankCanvasDemoOpen: false,
      campaignId: "camp_demo",
      sessionToken: "ots_test",
      userId: "usr_demo_gm",
      sessionEpoch: 1,
      sceneId: "scn_vault"
    });
    const secondScene = realtimeConnectionIdentity({
      blankCanvasDemoOpen: false,
      campaignId: "camp_demo",
      sessionToken: "ots_test",
      userId: "usr_demo_gm",
      sessionEpoch: 1,
      sceneId: "scn_cavern"
    });

    expect(secondScene).toBe(firstScene);
    expect(realtimeConnectionIdentity({ blankCanvasDemoOpen: false, campaignId: "camp_other", sessionToken: "ots_test", userId: "usr_demo_gm", sessionEpoch: 1, sceneId: "scn_cavern" })).not.toBe(firstScene);
    expect(realtimeConnectionIdentity({ blankCanvasDemoOpen: false, campaignId: "camp_demo", sessionToken: "ots_test", userId: "usr_other", sessionEpoch: 1 })).not.toBe(firstScene);
    expect(realtimeConnectionIdentity({ blankCanvasDemoOpen: false, campaignId: "camp_demo", sessionToken: "ots_test", userId: "usr_demo_gm", sessionEpoch: 2 })).not.toBe(firstScene);
    expect(realtimeConnectionIdentity({ blankCanvasDemoOpen: true, campaignId: "camp_demo", sessionToken: "ots_test", userId: "usr_demo_gm", sessionEpoch: 1, sceneId: "scn_vault" })).toBeNull();
  });

  it("never presents a reconnecting socket as connected", () => {
    expect(realtimeUiLabel("idle")).toBe("Ready");
    expect(realtimeUiLabel("connecting")).toBe("Connecting");
    expect(realtimeUiLabel("connected")).toBe("Connected");
    expect(realtimeUiLabel("reconnecting")).toBe("Reconnecting");
    expect(realtimeUiLabel("syncing")).toBe("Syncing");
    expect(liveSource).toMatch(/onUnavailable: \(\) => \{\s*if \(cancelled\) return;\s*setRealtimeUiState\("reconnecting"\);/);
    expect(liveSource).toContain('setRealtimeUiState("syncing")');
    expect(liveSource).toContain("await realtimeHandlers.onOpen(true)");
    expect(appSource).toContain('inert={realtimeUiState === "syncing" ? true : undefined}');
    expect(navigationSource).toContain('data-connection-state={realtimeUiState} role="status" aria-live="polite"');
    expect(appSource).not.toContain('status.toLowerCase().includes("realtime")');
  });
});
