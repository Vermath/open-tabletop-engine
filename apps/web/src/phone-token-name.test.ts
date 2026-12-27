import { describe, expect, it } from "vitest";
import { phoneNameOffset } from "./phone-token-name.js";

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
const frame = box(25, 175, 295, 307);
const token = box(183, 251, 193, 261);
const name = { left: 143.5, top: 220, width: 89, height: 28 };
const zoom = box(88, 170, 312, 224);
const actions = box(15, 255, 107, 299);
const badges = box(176, 262, 200, 283);
const health = box(182, 250, 194, 262);

describe("phone token names", () => {
  it("leaves an unobstructed anchor where it is, including next to hidden controls", () => {
    expect(phoneNameOffset(name, token, frame, [actions, badges, health, box(160, 225, 160, 225)])).toEqual({ x: 0, y: 0 });
  });

  it("moves beside the token when its controls and conditions occupy the space above and below", () => {
    const obstacles = [actions, zoom, badges, health];
    const offset = phoneNameOffset(name, token, frame, obstacles);
    const left = name.left + offset.x, top = name.top + offset.y;
    expect(left).toBeGreaterThan(health.right);
    expect(left + name.width).toBeLessThan(frame.right);
    expect(top).toBeGreaterThan(zoom.bottom);
    expect(top + name.height).toBeLessThan(badges.top);
    expect(phoneNameOffset({ ...name, left, top }, token, frame, obstacles)).toEqual({ x: 0, y: 0 });
  });

  it("clears even fractional overlaps when zooming and keeps the entire name on the map", () => {
    const edge = box(80, 170, 295, 220.015625);
    const offset = phoneNameOffset(name, token, frame, [edge]);
    expect(name.top + offset.y).toBeGreaterThan(edge.bottom);
    const shifted = box(170, 175, 295, 307);
    const moved = phoneNameOffset(name, token, shifted, []);
    expect(name.left + moved.x).toBeGreaterThan(shifted.left);
    expect(name.left + moved.x + name.width).toBeLessThan(shifted.right);
    expect(name.top + moved.y + name.height).toBeLessThan(token.top);
  });

  it("does not pin a distant token name to the screen or force it over a full panel", () => {
    for (const bounds of [box(0, 0, 160, 307), box(160, 245, 230, 280)]) {
      expect(phoneNameOffset(name, token, bounds, [zoom])).toEqual({ x: 0, y: 0 });
    }
    expect(phoneNameOffset(name, token, frame, [frame])).toEqual({ x: 0, y: 0 });
  });

  it("moves a landscape name out from behind initiative and around neighbouring pieces", () => {
    const map = box(196, 63, 373, 196);
    const selected = box(320, 126, 330, 136);
    const plate = { left: 279, top: 98, width: 92, height: 23 };
    const initiative = box(8, 58, 370, 111);
    const others = [box(278, 119, 287, 129), box(277, 170, 286, 179), box(297, 169, 307, 179)];
    const offset = phoneNameOffset(plate, selected, map, [initiative], others);
    const x = plate.left + offset.x, y = plate.top + offset.y;
    expect(y).toBeGreaterThan(initiative.bottom);
    expect(x).toBeGreaterThan(map.left);
    expect(x + plate.width).toBeLessThan(map.right);
    expect(y + plate.height).toBeLessThan(map.bottom);
    for (const other of [selected, ...others]) {
      expect(x >= other.right || y >= other.bottom || x + plate.width <= other.left || y + plate.height <= other.top).toBe(true);
    }
  });

  it("keeps the name on a tiny fitted map even when no position avoids every piece", () => {
    const map = box(234, 116, 335, 191);
    const selected = box(303, 150, 311, 158);
    const plate = { left: 261, top: 121, width: 92, height: 23 };
    const others = [box(278, 121, 287, 130), box(279, 145, 287, 154), box(280, 175, 288, 183), box(292, 174, 300, 182)];
    const offset = phoneNameOffset(plate, selected, map, [], others);
    const x = plate.left + offset.x, y = plate.top + offset.y;
    expect(x).toBeGreaterThan(map.left);
    expect(x + plate.width).toBeLessThan(map.right);
    expect(y).toBeGreaterThan(map.top);
    expect(y + plate.height).toBeLessThanOrEqual(selected.top);
    expect(others.filter(b => b.top < y + plate.height && b.bottom > y)).toHaveLength(1);
  });

  it("uses an exact fit between adjacent pieces if there is no room for extra padding", () => {
    const map = box(0, 0, 95, 100);
    const plate = { left: 2, top: 6, width: 91, height: 20 };
    const selected = box(42, 45, 52, 55);
    const offset = phoneNameOffset(plate, selected, map, [box(0, 0, 95, 43)],
      [box(0, 55, 16, 65), box(75, 85, 95, 100)]);
    expect(plate.top + offset.y).toBe(65);
    expect(plate.left + offset.x).toBe(2);
  });

  it("finds an exact horizontal gap regardless of the order pieces are drawn", () => {
    const map = box(0, 0, 160, 28);
    const plate = { left: 16, top: -22, width: 80, height: 24 };
    const selected = box(18, 9, 30, 19);
    const others = [box(117, 7, 135, 25), box(30, 6, 37, 18)];
    for (const order of [others, [...others].reverse()]) {
      expect(phoneNameOffset(plate, selected, map, [], order)).toEqual({ x: 21, y: 24 });
    }
  });
});
