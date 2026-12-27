import { afterEach, describe, expect, it, vi } from "vitest";
import { iosEffectOutput } from "./ios-effect-output.js";
import { createInterfaceSoundPlayer } from "./interface-sounds.js";

function fixture() {
  const track = { readyState: "live", stop: vi.fn() };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  const sink = { stream };
  const element = {
    setAttribute: vi.fn(), srcObject: null, paused: false,
    pause: vi.fn(() => { element.paused = true; }),
    play: vi.fn(async () => { element.paused = false; }),
  };
  vi.stubGlobal("Audio", class { constructor() { return element; } });
  const input = { connect: vi.fn(), start: vi.fn() };
  const audio = {
    destination: {}, sampleRate: 48000, createMediaStreamDestination: () => sink,
    createBufferSource: () => input, createBuffer: vi.fn(),
  };
  const route = vi.fn();
  const output = iosEffectOutput(audio as unknown as AudioContext, route)!;
  return { element, track, stream, sink, audio, output, route, input };
}

describe("iOS effect output", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keeps direct sound until media starts, releases idle playback and reuses the same element", async () => {
    vi.useFakeTimers();
    const { element, track, stream, sink, audio, output, route, input } = fixture();
    output.start(true);
    expect(element.srcObject).toBe(stream);
    expect(audio.createBuffer).toHaveBeenCalledWith(1, 6000, 48000);
    expect(input.connect).toHaveBeenCalledWith(sink);
    expect(input.start).toHaveBeenCalledBefore(element.play);
    expect(element.play).toHaveBeenCalledOnce();
    expect(route).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(route).toHaveBeenLastCalledWith(sink);
    output.start(false);
    expect(element.play).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(3100);
    expect(element.pause).toHaveBeenCalledOnce();
    expect(route).toHaveBeenLastCalledWith(audio.destination);
    output.start(true);
    expect(element.play).toHaveBeenCalledOnce();
    output.start(false);
    await Promise.resolve();
    expect(element.play).toHaveBeenCalledTimes(2);
    expect(route).toHaveBeenLastCalledWith(sink);
    output.close();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(element.srcObject).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retries a pending pointerup during touchend and ignores late settlement", async () => {
    const { element, sink, output, route } = fixture();
    let reject!: () => void;
    element.play.mockImplementationOnce(() => new Promise<void>((_, fail) => { reject = () => fail(new Error("blocked")); }));
    output.start(true);
    output.start(true);
    await Promise.resolve();
    expect(route).toHaveBeenLastCalledWith(sink);
    reject();
    await Promise.resolve();
    expect(route).toHaveBeenCalledOnce();
    output.close();
  });

  it("retains the direct destination on rejection and cannot reconnect after mute", async () => {
    const { element, output, route } = fixture();
    element.play.mockRejectedValueOnce(new Error("blocked"));
    output.start(true);
    await Promise.resolve();
    expect(route).not.toHaveBeenCalled();
    output.start(true);
    output.close();
    await Promise.resolve();
    expect(route).not.toHaveBeenCalled();
  });

  it("starts a silent frame in the gesture and replaces a running but frozen device", () => {
    vi.useFakeTimers();
    const start = vi.fn();
    const frame = new Float32Array(1);
    const tick = { connect: vi.fn(), start, disconnect: vi.fn(), buffer: null };
    const device = () => ({
      state: "running", sampleRate: 48000, currentTime: 0, destination: {}, close: vi.fn(async () => {}),
      createBufferSource: () => tick, createBuffer: vi.fn(() => frame),
    });
    const a = device(), b = device();
    const open = vi.fn(() => b as unknown as AudioContext).mockReturnValueOnce(a as unknown as AudioContext);
    const player = createInterfaceSoundPlayer(open, () => true, true);
    player.unlock();
    expect(a.createBuffer).toHaveBeenCalledWith(1, 1, 48000);
    expect(tick.buffer).toBe(frame);
    expect(tick.connect).toHaveBeenCalledWith(a.destination);
    expect(start).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1600);
    expect(a.close).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
    player.unlock();
    expect(open).toHaveBeenCalledTimes(2);
    b.currentTime = 0.5;
    vi.advanceTimersByTime(1600);
    expect(b.close).not.toHaveBeenCalled();
    player.close();
    expect(b.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
