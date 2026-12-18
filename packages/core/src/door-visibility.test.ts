import { describe, expect, it } from "vitest";
import { publicDoorWalls, setDoorConcealed, validDoorConcealment } from "./door-visibility.js";
import { wallBlocksMovement } from "./movement-geometry.js";
import type { Wall } from "./types.js";
import { validWallSight, wallBlocksSightFrom, wallBlocksVision } from "./vision.js";

const line = (id: string, y1: number, y2: number): Wall => ({
  id, x1: 100, y1, x2: 100, y2, kind: "wall", blocksMovement: true, blocksVision: true,
});
const closed: Wall = {
  ...line("smuggler", 40, 80), kind: "door", playerAccess: "operate", open: false, locked: true, concealed: true,
};
const visible = (walls: Wall[]) => publicDoorWalls(walls, (_, index) => "span-" + index);

describe("secret passages", () => {
  it("closes the span and removes directional sight without changing the intended access", () => {
    const door: Wall = { ...closed, locked: false, open: true, concealed: undefined,
      blocksMovement: false, blocksVisionFrom: "left" };
    const hidden = setDoorConcealed(door, true);
    expect(hidden).toEqual({ ...closed, locked: false });
    expect(hidden).not.toHaveProperty("blocksVisionFrom");
    expect(validDoorConcealment(hidden)).toBe(true);
    expect(setDoorConcealed(closed, false)).toMatchObject({ kind: "door", playerAccess: "operate", locked: true, open: false });
    expect(setDoorConcealed(closed, false)).not.toHaveProperty("concealed");
    expect(setDoorConcealed(line("plain", 40, 80), true)).not.toHaveProperty("concealed");
    expect(door.open).toBe(true);
  });

  it("joins connected plain walls in either orientation and never emits door fields, extra keys or seam endpoints", () => {
    const input = [line("a", 40, 20), { ...closed, note: "Bell" }, line("b", 120, 80),
      line("c", 20, 0), { ...closed, id: "secret-b", y1: 120, y2: 170 }];
    const snapshot = structuredClone(input);
    const walls = visible(input);
    expect(walls).toEqual([line("span-1", 0, 170)]);
    expect(input).toEqual(snapshot);
    expect(visible(walls)).toBe(walls);
    expect(visible([{ ...closed, y1: 80, y2: 40 }, line("old", 0, 40)])).toEqual([line("span-0", 80, 0)]);
    expect(visible([{ ...closed, x1: 40, x2: 80 }, { ...line("diagonal", 80, 100), x1: 80 }]))
      .toEqual([{ ...line("span-0", 40, 100), x1: 40 }]);
  });

  it("preserves every intentional gap, turn, screen and visible door", () => {
    const ordinary = line("side", 80, 100);
    for (const extra of [
      { ...ordinary, y1: 80.001 }, { ...ordinary, x2: 101 }, { ...ordinary, blocksVision: false },
      { ...ordinary, blocksMovement: false }, { ...ordinary, blocksVisionFrom: "left" as const },
      { ...ordinary, kind: "door" as const }, { ...ordinary, kind: "window" as const },
    ]) expect(visible([closed, extra])).toEqual([line("span-0", 40, 80), extra]);
  });

  it("keeps an invalid imported secret solid until the GM repairs it", () => {
    expect(validDoorConcealment({ ...closed, kind: "wall" })).toBe(false);
    expect(validDoorConcealment({ ...closed, blocksVisionFrom: "left" })).toBe(false);
    expect(validDoorConcealment({ ...closed, y2: 40.5 })).toBe(false);
    for (const invalid of [{ open: true }, { blocksVision: false }, { blocksMovement: false }]) {
      expect(validDoorConcealment({ ...closed, ...invalid })).toBe(false);
    }
    const malformed: Wall = { ...closed, open: true, locked: false, blocksVision: false, blocksMovement: false, blocksVisionFrom: "right" };
    expect(validWallSight(malformed)).toBe(false);
    expect(wallBlocksVision(malformed)).toBe(true);
    expect(wallBlocksMovement(malformed)).toBe(true);
    const a = { x: 60, y: 60 }, b = { x: 140, y: 60 };
    expect(wallBlocksSightFrom(malformed, a, b)).toBe(true);
    expect(wallBlocksSightFrom(malformed, b, a)).toBe(true);
  });
});
