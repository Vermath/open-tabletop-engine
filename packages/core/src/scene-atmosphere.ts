import type { AssetVideoMetadata, SceneDaylight, SceneWeather } from "./types.js";

export function isSceneDaylight(value: unknown): value is SceneDaylight {
  return value === "day" || value === "dusk" || value === "night";
}

export const sceneWeatherKinds = ["rain", "snow", "mist", "embers", "storm"] as const satisfies readonly SceneWeather["kind"][];

export function isSceneWeather(value: unknown): value is SceneWeather {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === 2 && "kind" in value && sceneWeatherKinds.some((kind) => kind === value.kind)
    && "intensity" in value && typeof value.intensity === "number" && Number.isInteger(value.intensity)
    && value.intensity >= 1 && value.intensity <= 100;
}

/** Keep the original scene asset byte limit even when a host allows larger library files. */
export const mapVideoLimits = { bytes: 25 * 1024 * 1024, dimension: 4096, pixels: 4096 * 2304, durationMs: 300_000 } as const;

export function isMapVideoMimeType(value: unknown): value is "video/webm" | "video/mp4" {
  return value === "video/webm" || value === "video/mp4";
}

export function isMapVideoMetadata(value: unknown): value is AssetVideoMetadata {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 3
    || !("width" in value) || !("height" in value) || !("durationMs" in value)) return false;
  const dimension = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0 && n <= mapVideoLimits.dimension;
  return dimension(value.width) && dimension(value.height) && value.width * value.height <= mapVideoLimits.pixels
    && typeof value.durationMs === "number" && Number.isInteger(value.durationMs)
    && value.durationMs > 0 && value.durationMs <= mapVideoLimits.durationMs;
}
