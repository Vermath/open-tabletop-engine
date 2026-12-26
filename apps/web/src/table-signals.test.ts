import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTableSignals } from "./table-signals.js";

const signal = { kind: "reaction", reaction: "cheer" } as const;
const envelope = { channel: "table.signal", campaignId: "camp", id: "id", userId: "somebody", displayName: "Luz", signal };
describe("one-shot controls", () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("remembers mute per player and still works when device storage is unavailable", () => {
    createTableSignals("camp", "user", vi.fn()).mute(true);
    expect(createTableSignals("camp", "user", vi.fn()).state().muted).toBe(true);
    expect(createTableSignals("camp", "other", vi.fn()).state().muted).toBe(false);
    vi.stubGlobal("localStorage", undefined);
    const temporary = createTableSignals("camp", "user", vi.fn());
    temporary.mute(true);
    expect(temporary.state().muted).toBe(true);
  });

  it("delivers only echoed marks and clears them on mute without queuing a resend", () => {
    const table = createTableSignals("camp", "user", vi.fn());
    const listener = vi.fn();
    const send = vi.fn(() => true);
    const sketch = { kind: "sketch", sceneId: "s", points: [{ x: 4, y: 4 }, { x: 6, y: 8 }], color: "#abcdef" } as const;
    const message = { ...envelope, signal: { ...sketch, points: [...sketch.points] } };
    table.subscribe(listener);
    table.connect(send);
    table.send(message.signal);
    expect(listener).not.toHaveBeenCalled();
    table.receive({ ...message, signal: { ...sketch, color: "red" } });
    table.receive({ ...message, campaignId: "other" });
    table.receive(message, true);
    expect(listener).not.toHaveBeenCalled();
    table.receive(message);
    table.mute(true);
    expect(table.send(message.signal)).toBe(false);
    table.receive(message);
    table.mute(false);
    expect(listener.mock.calls).toEqual([[message], [null]]);
    expect(send).toHaveBeenCalledExactlyOnceWith(message.signal);
  });

  it("plays a resolved blow once, and never for a muted, resyncing or different table", () => {
    const table = createTableSignals("camp", "user", vi.fn());
    const listener = vi.fn();
    const stop = table.subscribeMoments(listener);
    const moment = { kind: "swing", look: "steel", sceneId: "s", marks: [{ at: { x: 1, y: 1 }, size: 50, result: "hit" }] };
    const message = { channel: "table.moment", campaignId: "camp", id: "fx", moment };
    expect(table.receive(message)).toBe(true);
    table.connect(() => true);
    table.receive(message, true);
    table.receive({ ...message, campaignId: "other" });
    table.receive({ ...message, moment: { ...moment, look: "glitter" } });
    table.mute(true);
    table.receive(message);
    table.mute(false);
    expect(listener).not.toHaveBeenCalled();
    expect(table.landsIn("s")).toBe(0);
    expect(table.receive(message)).toBe(true);
    expect(listener.mock.calls).toEqual([[message]]);
    expect(table.landsIn("s")).toBeGreaterThan(0);
    expect(table.landsIn("elsewhere")).toBe(0);
    stop();
    table.receive(message);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("never queues feedback through a reconnect, resync, mute or new identity", () => {
    const status = vi.fn();
    const table = createTableSignals("camp", "user", status);
    const listener = vi.fn();
    const stop = table.subscribe(listener);
    const send = vi.fn(() => true);
    expect(table.send(signal)).toBe(false);
    table.connect(send);
    expect(table.receive({ channel: "presence" })).toBe(false);
    expect(table.receive(envelope, true)).toBe(true);
    expect(table.receive({ ...envelope, campaignId: "other" })).toBe(true);
    expect(table.receive({ ...envelope, signal: { kind: "other" } })).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    table.aim({ sceneId: "test", effect: "fire" });
    expect(table.send(signal)).toBe(true);
    expect(table.state().aim).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
    table.receive(envelope);
    expect(listener).toHaveBeenCalledWith(envelope);
    table.receive({ channel: "table.signal.rejected", reason: "wait", campaignId: "camp" });
    expect(status).toHaveBeenLastCalledWith(expect.stringMatching(/beat/));
    table.mute(true);
    table.receive(envelope);
    expect(listener).toHaveBeenLastCalledWith(null);
    expect(table.send(signal)).toBe(false);
    table.mute(false);
    table.aim({ sceneId: "test", effect: "void" });
    table.disconnect();
    table.receive(envelope);
    expect(table.state()).toEqual({ connected: false, muted: false, aim: undefined });
    expect(listener.mock.calls).toEqual([[envelope], [null], [null]]);
    expect(send).toHaveBeenCalledExactlyOnceWith(signal);
    stop();
    table.connect(send);
    table.receive(envelope);
    expect(listener).toHaveBeenCalledTimes(3);
  });
});
