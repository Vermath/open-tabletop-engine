import type { Actor, Scene, Token } from "@open-tabletop/core";
import { createElement, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { cueSound } from "./cue-sounds.js";
import { effects } from "./effect-samples.js";
import { createInterfaceSoundPlayer, defaultInterfaceSounds, interfaceTurnKey, useInterfaceSounds } from "./interface-sounds.js";

describe("interface sounds", () => {
  it("tracks owned health while muted without rescanning unchanged placements", () => {
    const readScene = vi.fn(() => "map");
    const tokens = [{ get sceneId() { return readScene(); }, actorId: "hero", layer: "map" } as Token];
    const actors: Actor[] = [{ id: "hero", ownerUserId: "player", campaignId: "camp", name: "Hero",
      type: "character", systemId: "generic-fantasy", createdAt: "", updatedAt: "", permissions: {}, data: { hp: { current: 4, max: 5 } } }];
    const reads: number[] = [];
    function Probe() {
      const [step, advance] = useState(0);
      useInterfaceSounds({ preferences: undefined, muted: step === 0, masterVolume: 1,
        actors, tokens, userId: "player", scene: { id: step < 2 ? "map" : "other" } as Scene, onSettingsChange: vi.fn() });
      reads.push(readScene.mock.calls.length);
      if (step < 2) advance(step + 1);
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    expect(reads).toEqual([1, 1, 2]);
  });

  it("defaults to a quiet enabled setting", () => {
    expect(defaultInterfaceSounds.enabled).toBe(true);
    expect(defaultInterfaceSounds.volume).toBeLessThan(0.3);
  });
  it("leaves the audio context unopened when a cue is muted or gesture-gated", () => {
    const create = vi.fn(() => { throw new Error("unexpected audio context"); });
    const player = createInterfaceSoundPlayer(create);
    player.play("ping", 0.2, false);
    player.play("dice", 0, true);
    player.layers(cueSound([{ kind: "steps" }]), 0);
    player.layers([], 0.2);
    expect(create).not.toHaveBeenCalled();
  });
  it("unlocks silently once and reuses the same output device for the confirmed move", () => {
    const start = vi.fn();
    const createGain = vi.fn(() => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }));
    const audio = {
      state: "suspended", currentTime: 5,
      resume: vi.fn(async () => { audio.state = "running"; }),
      close: vi.fn(async () => { audio.state = "closed"; }),
      createBufferSource: () => ({ playbackRate: { value: 1 }, connect: (to: GainNode) => to, start }),
      createGain,
    };
    const create = vi.fn(() => audio as unknown as AudioContext);
    const player = createInterfaceSoundPlayer(create);
    player.unlock();
    player.unlock();
    expect(audio.resume).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
    const steps = () => player.layers(cueSound([{ kind: "steps", squares: 2 }]), .2, {} as AudioBuffer);
    steps();
    expect(create).toHaveBeenCalledOnce();
    expect(start.mock.calls).toEqual([[5.01, ...effects.step], [5.01 + .15, ...effects.step]]);
    const [output, first, second] = createGain.mock.results.map(result => result.value);
    expect(first.gain.value).toBeCloseTo(.2 * .65 * .48);
    expect(first.connect).toHaveBeenCalledWith(output);
    expect(second.connect).toHaveBeenCalledWith(output);
    // A scene or file preference change silences queued steps without opening
    // a gesture-blocked context for the next remote move.
    player.silence();
    expect(output.disconnect).toHaveBeenCalledOnce();
    expect(audio.close).not.toHaveBeenCalled();
    steps();
    expect(create).toHaveBeenCalledOnce();
    expect(output.connect).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledTimes(4);
    player.close();
    expect(audio.close).toHaveBeenCalledOnce();
  });
  it("allows touchend to retry an unlock that is still blocked after pointerup", () => {
    const resume = vi.fn(() => new Promise<void>(() => {}));
    const create = vi.fn(() => ({ state: "suspended", resume }) as unknown as AudioContext);
    const player = createInterfaceSoundPlayer(create);
    player.unlock();
    player.unlock();
    expect(create).toHaveBeenCalledOnce();
    expect(resume).toHaveBeenCalledTimes(2);
  });
  it("keeps the pitch, timing and gain of interface tones on the shared output", () => {
    const createGain = vi.fn(() => ({
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(), disconnect: vi.fn(),
    }));
    const createOscillator = vi.fn(() => ({
      type: "", frequency: { value: 0 }, start: vi.fn(), stop: vi.fn(), connect: vi.fn(),
    }));
    const player = createInterfaceSoundPlayer(() => ({
      state: "running", currentTime: 2, createGain, createOscillator,
    }) as unknown as AudioContext);
    player.play("hurt", .25, true);
    const [output, first, second] = createGain.mock.results.map(result => result.value);
    expect(createOscillator).toHaveBeenCalledTimes(2);
    const [low, lower] = createOscillator.mock.results.map(result => result.value);
    expect(low.type).toBe("triangle");
    expect(low.frequency.value).toBe(110);
    expect(lower.frequency.value).toBe(73);
    expect(low.start).toHaveBeenCalledWith(2.015);
    expect(lower.start).toHaveBeenCalledWith(2.015 + .03);
    expect(lower.stop).toHaveBeenCalledWith(2.015 + .03 + .16);
    expect(first.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(.25 * .13, 2.015 + .008);
    expect(first.connect).toHaveBeenCalledWith(output);
    expect(second.connect).toHaveBeenCalledWith(output);
  });
  it("drops remote steps on a fresh suspended output until the next gesture", () => {
    const start = vi.fn();
    const create = vi.fn(() => ({
      state: "suspended", currentTime: 0,
      resume: () => new Promise<void>(() => {}),
      close: async () => {},
      createGain: () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }),
      createBufferSource: () => ({ playbackRate: { value: 1 }, connect: (to: GainNode) => to, start }),
    }) as unknown as AudioContext);
    const player = createInterfaceSoundPlayer(create, () => true);
    const move = () => player.layers(cueSound([{ kind: "steps", squares: 2 }]), .2, {} as AudioBuffer);
    player.unlock();
    player.close();
    move();
    move();
    player.unlock();
    expect(create).toHaveBeenCalledTimes(2);
    expect(start).not.toHaveBeenCalled();
    // The new drag can finish while the gesture-initiated resume is still pending.
    move();
    expect(start).toHaveBeenCalledTimes(2);
  });
  it("retries a failed unlock and reopens after mute or backgrounding", () => {
    const resume = vi.fn(async () => {});
    const close = vi.fn(async () => {});
    const create = vi.fn(() => ({ state: "suspended", resume, close }) as unknown as AudioContext)
      .mockImplementationOnce(() => { throw new Error("Output unavailable"); });
    const player = createInterfaceSoundPlayer(create);
    player.unlock();
    expect(resume).not.toHaveBeenCalled();
    player.unlock();
    player.close();
    player.unlock();
    expect(create).toHaveBeenCalledTimes(3);
    expect(resume).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledOnce();
  });
  it("recognizes a new player turn without replaying cues on roster reindexing", () => {
    const before = { id: "combat", round: 2, turnIndex: 1 };
    const reindexed = { ...before, turnIndex: 0 };
    const combatant = { id: "current-player" };
    expect(interfaceTurnKey(reindexed, combatant)).toBe(interfaceTurnKey(before, combatant));
    expect(interfaceTurnKey({ ...reindexed, round: 3 }, combatant)).not.toBe(interfaceTurnKey(before, combatant));
    expect(interfaceTurnKey(reindexed, { id: "next-player" })).not.toBe(interfaceTurnKey(before, combatant));
  });
});
