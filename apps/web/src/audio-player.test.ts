import { afterEach, describe, expect, it, vi } from "vitest";
import type { AudioTrack } from "@open-tabletop/core";
import { createAudioPlayer, linkedSite, type PlaybackEnvironment, type SoundResource } from "./audio-player.js";

const at = "2026-08-23T09:00:00.000Z";
const later = "2026-08-23T09:00:10.000Z";
const music: AudioTrack = {
  campaignId: "demo", id: "harp", name: "Harp", playing: true, createdAt: at, updatedAt: at, startedAt: at,
  createdBy: "gm", kind: "music", loop: true, volume: 0.5, url: "otte:sound/harp",
};
const effect: AudioTrack = { ...music, kind: "sfx", id: "horn", url: "otte:sound/horn", name: "Horn", loop: false };
const preferences = { muted: false, linked: false, files: true, masterVolume: 0.8 };
const tick = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

function setup(options: { load?: PlaybackEnvironment["load"]; play?: () => Promise<void> } = {}) {
  const elements: HTMLAudioElement[] = [];
  const report = vi.fn();
  const release = vi.fn();
  const play = vi.fn(options.play ?? (() => Promise.resolve()));
  const load = vi.fn<PlaybackEnvironment["load"]>(options.load ?? (async (state) => ({ url: state.url, release })));
  function element() {
    const entry = {
      play, pause: vi.fn(), load: vi.fn(), removeAttribute: vi.fn(), paused: false,
      duration: 7, currentTime: 0, volume: 1, loop: false, src: "",
    } as unknown as HTMLAudioElement;
    elements.push(entry);
    return entry;
  }
  return { ...createAudioPlayer({ load, report, element }), elements, play, load, release, report };
}

afterEach(() => vi.useRealTimers());

describe("table audio playback", () => {
  it("smoothly follows a moving listener without restarting and cancels every gain change on mute", async () => {
    vi.useFakeTimers();
    const manager = setup();
    const bed: AudioTrack = { ...music, id: "map:mixer:stream", kind: "ambient", url: "otte:sound/stream", volume: 1 };
    manager.sync([bed], preferences);
    await tick();
    const audio = manager.elements[0]!;
    expect(audio.volume).toBe(.8);
    manager.sync([{ ...bed, volume: .25 }], preferences);
    vi.advanceTimersByTime(90);
    expect(audio.volume).toBeCloseTo(.5);
    manager.sync([bed], preferences);
    vi.advanceTimersByTime(180);
    expect(audio.volume).toBe(.8);
    manager.sync([{ ...bed, volume: .1 }], preferences);
    vi.advanceTimersByTime(30);
    manager.sync([bed], { ...preferences, muted: true });
    expect(manager.play).toHaveBeenCalledOnce();
    expect(audio.pause).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    manager.close();
  });

  it("does no media work for stopped, muted, volume-zero or disallowed tracks", async () => {
    const manager = setup();
    const linked = { ...music, url: "https://music.example.test/song.mp3" };
    manager.sync([{ ...music, playing: false }], preferences);
    manager.sync([music], { ...preferences, muted: true });
    manager.sync([music], { ...preferences, masterVolume: 0 });
    manager.sync([{ ...music, volume: 0 }], preferences);
    manager.sync([linked], { ...preferences, files: false });
    expect(manager.report).toHaveBeenLastCalledWith("files");
    manager.sync([linked], preferences);
    expect(manager.report).toHaveBeenLastCalledWith("linked");
    expect(linkedSite(linked.url)).toBe("music.example.test");
    expect(manager.load).not.toHaveBeenCalled();
    expect(manager.elements).toHaveLength(0);
    manager.sync([linked], { ...preferences, linked: true });
    await tick();
    expect(manager.play).toHaveBeenCalledOnce();
    manager.sync([music], { ...preferences, files: false });
    await tick();
    expect(manager.play).toHaveBeenCalledTimes(2);
    manager.close();
    expect(manager.release).toHaveBeenCalledTimes(2);
  });

  it("seeks loops by start time and keeps the active media through reminted delivery links and volume edits", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse(later));
    const manager = setup();
    const file = { ...music, url: "/api/v1/assets/song/blob", deliveryUrl: "https://audio.example.test/song?sig=one" };
    manager.sync([file], preferences);
    await tick();
    const audio = manager.elements[0]!;
    expect(audio).toMatchObject({ src: file.deliveryUrl, loop: true, volume: 0.4 });
    audio.onloadedmetadata?.(new Event("loadedmetadata"));
    expect(audio.currentTime).toBe(3);
    const reminted = { ...file, updatedAt: later, volume: 0.25, deliveryUrl: "https://audio.example.test/song?sig=two" };
    manager.sync([reminted], preferences);
    expect(audio).toMatchObject({ src: file.deliveryUrl, volume: 0.2 });
    expect(manager.load).toHaveBeenCalledOnce();
    manager.sync([reminted], { ...preferences, muted: true });
    expect(audio.pause).toHaveBeenCalledOnce();
    expect(manager.release).toHaveBeenCalledOnce();
    manager.sync([reminted], preferences);
    await tick();
    expect(manager.elements[1]!.src).toBe(reminted.deliveryUrl);
    manager.sync([], preferences);
    expect(manager.release).toHaveBeenCalledTimes(2);
    manager.close();
  });

  it("plays an effect on its start edge and never from initial hydration, refresh, completion or local unmute", async () => {
    const manager = setup();
    manager.sync([effect], preferences);
    manager.sync([{ ...effect, updatedAt: later }], preferences);
    expect(manager.load).not.toHaveBeenCalled();
    const triggered = { ...effect, startedAt: later };
    manager.sync([triggered], preferences);
    await tick();
    expect(manager.play).toHaveBeenCalledOnce();
    manager.sync([triggered], preferences);
    manager.elements[0]!.onended?.(new Event("ended"));
    manager.sync([triggered], preferences);
    manager.sync([effect], { ...preferences, muted: true });
    manager.sync([effect], preferences);
    await tick();
    expect(manager.play).toHaveBeenCalledOnce();
    manager.sync([triggered], preferences);
    await tick();
    expect(manager.play).toHaveBeenCalledTimes(2);
    manager.close();
  });

  it("previews a private effect locally and consumes any shared effects that arrive mid-preview", async () => {
    const manager = setup();
    const preview = [{ ...effect, id: "local:horn" }];
    manager.sync([], preferences, preview);
    await tick();
    manager.sync([effect], preferences, preview);
    manager.sync([effect], preferences);
    await tick();
    expect(manager.play).toHaveBeenCalledOnce();
    expect(manager.release).toHaveBeenCalledOnce();
    manager.close();
  });

  it("fades the outgoing music bed during a replacement but stops both immediately on mute", async () => {
    vi.useFakeTimers();
    const manager = setup();
    manager.sync([music], preferences);
    await tick();
    const changed = { ...music, id: "choir", url: "otte:sound/choir" };
    manager.sync([changed], preferences);
    await tick();
    vi.advanceTimersByTime(120);
    expect(manager.elements[0]!.volume).toBeCloseTo(0.2);
    expect(manager.elements[1]!.volume).toBeCloseTo(0.4);
    manager.sync([changed], { ...preferences, muted: true });
    expect(manager.release).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    manager.close();
  });

  it("cancels a delayed load on account exit and releases a result that resolves late", async () => {
    let finish!: (resource: SoundResource) => void;
    const delayed = new Promise<SoundResource>((resolve) => { finish = resolve; });
    const manager = setup({ load: () => delayed });
    manager.sync([music], preferences);
    manager.close();
    expect(manager.load.mock.calls[0]![1].aborted).toBe(true);
    finish({ url: "blob:old", release: manager.release });
    await tick();
    expect(manager.release).toHaveBeenCalledOnce();
    expect(manager.play).not.toHaveBeenCalled();
    expect(manager.report).not.toHaveBeenCalled();
  });

  it("lets a listener explicitly resume a blocked clip and retry unavailable files", async () => {
    const failure = Object.assign(new Error("Interact first"), { name: "NotAllowedError" });
    const manager = setup();
    manager.play.mockRejectedValueOnce(failure);
    manager.sync([music], preferences);
    await tick();
    expect(manager.report).toHaveBeenLastCalledWith("blocked");
    manager.resume();
    await tick();
    expect(manager.report).toHaveBeenLastCalledWith("ready");
    expect(manager.play).toHaveBeenCalledTimes(2);
    expect(manager.load).toHaveBeenCalledOnce();
    manager.elements[0]!.onerror?.(new Event("error"));
    expect(manager.report).toHaveBeenLastCalledWith("unavailable");
    manager.resume();
    await tick();
    expect(manager.report).toHaveBeenLastCalledWith("ready");
    expect(manager.load).toHaveBeenCalledTimes(2);
    manager.close();
  });
});
