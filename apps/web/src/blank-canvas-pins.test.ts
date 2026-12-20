import type { SceneMapPin } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { createBlankCanvasDemoSnapshot, editBlankCanvasPin } from "./blank-canvas-demo.js";

describe("Blank Canvas map pins", () => {
  const scene = createBlankCanvasDemoSnapshot("2026-01-01T01:00:00.000Z").scenes[0]!;
  const pin: SceneMapPin = { id: "pin", label: "1. Coal steps", x: 120, y: 180, audience: "gm", targetType: "journal", targetId: "key" };

  it("adds, moves and removes a pin without changing the base scene", () => {
    const added = editBlankCanvasPin(scene, scene, pin);
    const moved = editBlankCanvasPin(added, added, { ...pin, x: 300 });
    expect(scene.mapPins ?? []).toEqual([]);
    expect(added.mapPins).toEqual([pin]);
    expect(moved.mapPins).toEqual([{ ...pin, x: 300 }]);
    expect(editBlankCanvasPin(moved, moved, { remove: pin.id }).mapPins).toEqual([]);
    expect(() => editBlankCanvasPin(moved, scene, pin)).toThrow("scene changed");
  });

  it("rejects off-board pins and stale scene identities", () => {
    expect(() => editBlankCanvasPin(scene, scene, { ...pin, y: NaN })).toThrow("inside");
    expect(() => editBlankCanvasPin(scene, scene, { ...pin, x: scene.width + 1 })).toThrow("inside");
    expect(() => editBlankCanvasPin(scene, { ...scene, id: "another" }, pin)).toThrow("scene changed");
    expect(() => editBlankCanvasPin({ ...scene, campaignId: "real" }, scene, pin)).toThrow("scene changed");
  });
});
