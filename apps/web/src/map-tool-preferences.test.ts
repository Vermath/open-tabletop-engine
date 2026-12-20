import { describe, expect, it } from "vitest";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { validGeometryTools } from "./map-geometry/dialog.js";
import { reusableInk, validLayerVisibility, validMapTools } from "./map-tool-preferences.js";
import { devicePreferenceKeyForSeat } from "./table-seat.js";
import { terrainPreferences, validTerrainPreferences } from "./terrain/brush.js";

const ink = { color: "#cc3300", shape: "ring", snap: false } as const;
const settings = { ink, area: { color: "#22448A", shape: "line", snap: true }, layers: { drawing: "notes" }, visibility: "gm" };

describe("personal map tool preferences", () => {
  it("scopes preferences to verified seats and splits hidden annotation layers per map", () => {
    const member = { ...createBlankCanvasDemoSnapshot().members[0]!, active: true };
    const key = devicePreferenceKeyForSeat("annotation-layers", member, "one");
    expect(key).toContain("otte:preference:annotation-layers:v1:");
    expect(devicePreferenceKeyForSeat("annotation-layers", member, "two")).not.toBe(key);
    expect(devicePreferenceKeyForSeat("annotation-layers", { ...member, role: "player" }, "one")).not.toBe(key);
    expect(devicePreferenceKeyForSeat("map-tools", { ...member, active: false })).toBeUndefined();
    expect(devicePreferenceKeyForSeat("map-tools", { ...member, userId: "other" })).toBeUndefined();
    expect(devicePreferenceKeyForSeat("map-tools")).toBeUndefined();
    expect(validLayerVisibility({ effects: false, drawings: true, notes: true, measurement: true })).toBe(true);
    expect(validLayerVisibility({ effects: "false", drawings: true, notes: true, measurement: true })).toBe(false);
  });

  it("keeps the last non-destructive tip and discards pending labels, erasing and transmit modes", () => {
    for (const shape of ["label", "eraser"] as const) {
      expect(reusableInk(ink, { ...ink, shape, label: "Secret", temporary: true, snap: true })).toEqual({ ...ink, snap: true });
    }
    expect(validMapTools(settings)).toBe(true);
    for (const malformed of [
      { ink: { ...ink, shape: "eraser" } }, { ink: { ...ink, label: "Secret" } }, { ink: { ...ink, color: "url()" } },
      { area: { ...settings.area, formula: "2d6" } }, { layers: { template: "wrong" } }, { visibility: "all" }
    ]) expect(validMapTools({ ...settings, ...malformed })).toBe(false);
  });

  it("persists terrain material and normalized opening size without a live target or redraw action", () => {
    const terrain = terrainPreferences({ ...ink, surface: "embers", label: "Private area", temporary: false, redraw: true,
      target: { id: "private", updatedAt: "now" } });
    expect(terrain).toEqual({ ...ink, surface: "embers" });
    expect(validTerrainPreferences({ ...terrain, surface: "ember" })).toBe(false);
    expect(validTerrainPreferences(terrain)).toBe(true);
    expect(validTerrainPreferences({ ...terrain, surface: "embers", shape: "eraser" })).toBe(false);
    const tools = { grid: false, join: true, chain: false, illuminate: false, opening: 3 };
    expect(validGeometryTools(tools)).toBe(true);
    expect(validGeometryTools({ ...tools, opening: 8 })).toBe(false);
    expect(validGeometryTools({ ...tools, grid: 0 })).toBe(false);
  });
});
