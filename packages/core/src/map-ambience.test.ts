import { describe, expect, it } from "vitest";
import { mixMapAmbience, validSoundZones } from "./map-ambience.js";
import type { SceneSoundZone, Wall } from "./types.js";

const pool: SceneSoundZone = { sound: "stream", x: 20, y: 60, radius: 100, volume: .8, walls: "muffle" };
const wall: Wall = { id: "wall", kind: "wall", x1: 45, y1: 0, x2: 45, y2: 120, blocksVision: true, blocksMovement: true };
const halfway = { x: 70, y: 60 };
const mix = (zones = [pool], walls: Wall[] = [], listeners = [halfway]) =>
  mixMapAmbience({ walls, soundZones: zones }, listeners);

describe("positional ambience", () => {
  it("validates the exact private scene shape and source budget", () => {
    const fits = (zones: unknown) => validSoundZones(zones, { width: 100, height: 60 });
    expect(fits(Array(12).fill(pool))).toBe(true);
    expect(fits([])).toBe(true);
    expect(fits(Array(13).fill(pool))).toBe(false);
    for (const invalid of [{ volume: Infinity }, { walls: null }, { x: -1 }, { y: 60.1 }, { sound: "map" },
      { sound: "constructor" }, { radius: 0 }, { radius: 100001 }, { url: "untrusted" }, { volume: 1.1 }]) {
      expect(fits([{ ...pool, ...invalid }])).toBe(false);
    }
  });
  it("smoothly attenuates by physical distance, reporting only audible rounded gains", () => {
    const gain = (distance: number) => mix([pool], [], [{ x: pool.x + distance, y: pool.y }])[0]?.volume;
    expect([0, 25, 50, 75, 97, 100, 101].map(gain)).toEqual([.8, .68, .4, .13, undefined, undefined, undefined]);
    expect(mix([pool], [], [])).toEqual([]);
    expect(mix([], [wall])).toEqual([]);
    expect(mix([{ ...pool, volume: 0 }])).toEqual([]);
  });
  it("obeys physical barriers and open thresholds independently of sight, counting a corner once", () => {
    const door: Wall = { ...wall, kind: "door", open: true };
    const clear = [{ sound: pool.sound, volume: .4 }], muffled = [{ sound: pool.sound, volume: .1 }];
    expect(mix([pool], [door])).toEqual(clear);
    expect(mix([pool], [{ ...door, kind: "window", open: false, blocksVision: false }])).toEqual(muffled);
    expect(mix([pool], [{ ...door, open: false, concealed: true }])).toEqual(muffled);
    expect(mix([pool], [{ ...wall, blocksVisionFrom: "right" }])).toEqual(muffled);
    expect(mix([pool], [{ ...wall, blocksMovement: false }])).toEqual(clear);
    expect(mix([pool], [{ ...wall, y2: 60 }, { ...wall, id: "edge", y1: 60 }])).toEqual(muffled);
    expect(mix([pool], [{ ...wall, x1: pool.x, x2: pool.x }])).toEqual(clear);
    expect(mix([pool], [{ ...wall, x1: halfway.x, x2: halfway.x }])).toEqual(clear);
    expect(mix([{ ...pool, walls: "block" }], [wall])).toEqual([]);
    expect(mix([{ ...pool, walls: "ignore" }], [wall])).toEqual(clear);
  });
  it("picks the strongest route for each timbre and lets only three reach the listener", () => {
    const farther = { x: 20, y: 0 };
    expect(mix([pool], [wall], [halfway, farther])).toEqual([{ sound: "stream", volume: .28 }]);
    expect(mix([{ ...pool, sound: "wind" }, { ...pool, sound: "forge" }, pool, { ...pool, volume: .5 },
      { ...pool, sound: "fire" }, { ...pool, sound: "rain", volume: 1 }])).toEqual([
      { sound: "rain", volume: .5 }, { sound: "fire", volume: .4 }, { sound: "forge", volume: .4 },
    ]);
    const crowd = Array(32).fill(halfway);
    expect(mix([pool], [wall], [...crowd, farther])).toEqual([{ sound: "stream", volume: .1 }]);
    expect(mix([pool], [wall], [...crowd, pool])).toEqual([{ sound: "stream", volume: .8 }]);
  });
});
