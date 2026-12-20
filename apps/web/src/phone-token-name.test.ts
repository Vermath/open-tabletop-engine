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
});
