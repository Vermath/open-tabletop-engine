import { momentImpactMs, type MapCast, type MapMoment } from "@open-tabletop/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cueSound } from "./cue-sounds.js";
import { effects, loadEffects, playRecording, recording } from "./effect-samples.js";
import { castSound, momentSound } from "./moment-sounds.js";
import { castMs, fallDelayMs, strikeDelay } from "./moment-timing.js";

const from = { x: 10, y: 20 }, to = { x: 40, y: 60 };
const spell: MapCast = { kind: "effect", effect: "fire", from, to, sceneId: "scene" };

describe("recorded effects", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps neighbouring recordings separate and refuses a short or cancelled decode", async () => {
    let end = 0;
    for (const [offset, duration] of Object.values(effects)) {
      expect(offset).toBeGreaterThan(end);
      end = offset + duration;
    }
    const controller = new AbortController();
    const decode = vi.fn().mockResolvedValueOnce({ duration: end - .1 }).mockResolvedValue({ duration: end });
    class Context { decodeAudioData = decode; }
    vi.stubGlobal("window", { OfflineAudioContext: Context });
    vi.stubGlobal("OfflineAudioContext", Context);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new ArrayBuffer(1))));
    expect(await loadEffects(controller.signal)).toBeUndefined();
    expect(await loadEffects(controller.signal)).toEqual({ duration: end });
    const pending = loadEffects(controller.signal);
    controller.abort();
    expect(await pending).toBeUndefined();
    expect(decode).toHaveBeenCalledTimes(2);
  });

  it("schedules only the requested segment and releases both audio nodes", () => {
    const gain = { gain: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() };
    const source = { playbackRate: { value: 1 }, connect: () => gain, disconnect: vi.fn(), start: vi.fn(), onended: null as null | (() => void) };
    const context = { createBufferSource: () => source, createGain: () => gain } as unknown as AudioContext;
    const row = recording("lock", [], .25, .8, 1.25);
    playRecording(context, {} as AudioBuffer, row, 4, .5);
    expect(source.start).toHaveBeenCalledExactlyOnceWith(4.25, ...effects.lock);
    expect(source.playbackRate.value).toBe(1.25);
    expect(row.lasts).toBeCloseTo(effects.lock[1] / 1.25);
    expect(gain.gain.value).toBeCloseTo(.5 * .8 * .65);
    source.onended?.();
    expect(source.disconnect).toHaveBeenCalledOnce();
    expect(gain.disconnect).toHaveBeenCalledOnce();
  });

  it("follows every manual cast, with no launch on point effects or instant lightning", () => {
    expect(castSound(spell)).toMatchObject([{ effect: "cast", at: 0 }, { effect: "fire", at: .32 * castMs / 1000 }]);
    expect(castSound({ ...spell, effect: "lightning" })).toMatchObject([{ effect: "lightning", at: .12 * castMs / 1000 }]);
    for (const [effect, expected] of [["frost", "frost"], ["bloom", "heal"], ["void", "void"], ["lightning", "lightning"]] as const) {
      expect(castSound({ ...spell, effect, to: from })).toMatchObject([{ effect: expected, at: 0 }]);
    }
  });

  it("times a fall and a critical hit to the actual projectile, skips a miss and bounds mass attacks", () => {
    const hit = { result: "hit", at: to, size: 40 } as const;
    const moment: MapMoment = { kind: "bolt", look: "frost", from, sceneId: "s",
      marks: [hit, { ...hit, result: "miss" }, { ...hit, result: "critical", down: true }] };
    const at = momentImpactMs(moment) / 1000;
    const critical = at + strikeDelay(2) / 1000;
    expect(momentSound(moment)).toMatchObject([
      { effect: "cast", at: 0 }, { effect: "frost", at }, { effect: "frost", at: critical },
      { effect: "thunder", at: critical }, { effect: "fall", at: critical + fallDelayMs / 1000 },
    ]);
    expect(momentSound({ ...moment, marks: Array(36).fill(hit) })).toHaveLength(5);
    expect(momentSound({ ...moment, kind: "shot", from: undefined, marks: [hit] })).toMatchObject([{ effect: "frost", at: 0 }]);
  });

  it("deduplicates a party moving together without announcing hidden steps or extra rolls", () => {
    const moved = cueSound([{ kind: "steps", squares: 4, quiet: true }, { kind: "steps", squares: 2 }, { kind: "steps", squares: 2 },
      { kind: "open" }, { kind: "open" }, { kind: "coins" }, { kind: "close" }, { kind: "handout" }, { kind: "roll" }]);
    expect(moved).toMatchObject([{ effect: "step", at: 0 }, { effect: "step", at: .15 },
      { effect: "open" }, { effect: "coins" }, { effect: "close" }]);
  });
});
