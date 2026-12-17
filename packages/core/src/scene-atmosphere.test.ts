import { describe, expect, it } from "vitest";
import { isMapVideoMetadata, isMapVideoMimeType, isSceneWeather, mapVideoLimits, sceneWeatherKinds } from "./scene-atmosphere.js";

describe("scene atmosphere", () => {
  it("recognizes only named weather and an exact percentage", () => {
    for (const kind of sceneWeatherKinds) {
      expect(isSceneWeather({ kind, intensity: 1 })).toBe(true);
      expect(isSceneWeather({ kind, intensity: 100 })).toBe(true);
    }
    for (const intensity of [0, 1.2, 101, "12", false, null, Number.NaN, Infinity]) {
      expect(isSceneWeather({ kind: "rain", intensity })).toBe(false);
    }
    for (const kind of ["snowstorm", "clear", "animated", "Rain", {}, null]) {
      expect(isSceneWeather({ kind, intensity: 12 })).toBe(false);
    }
    expect(isSceneWeather({ kind: "rain", intensity: 12, metadata: {} })).toBe(false);
  });

  it("bounds both axes, pixel area, duration and file size", () => {
    expect(mapVideoLimits.bytes).toBe(25 * 1024 * 1024);
    const maximum = { width: 4096, height: 2304, durationMs: 300_000 };
    expect(isMapVideoMetadata(maximum)).toBe(true);
    expect(isMapVideoMetadata({ ...maximum, width: 2304, height: 4096 })).toBe(true);
    for (const change of [{ width: 0 }, { height: 2305 }, { width: 4097, height: 1 }, { width: 1, height: 4097 },
      { width: 100.5 }, { durationMs: 300_001 }, { durationMs: 0 }, { durationMs: Infinity }, { source: "other" }]) {
      expect(isMapVideoMetadata({ ...maximum, ...change })).toBe(false);
    }
    for (const type of ["video/webm", "video/mp4"]) expect(isMapVideoMimeType(type)).toBe(true);
    for (const type of ["video/x-msvideo", "audio/mp4", "video/mp4.html", "video", null]) expect(isMapVideoMimeType(type)).toBe(false);
  });
});
