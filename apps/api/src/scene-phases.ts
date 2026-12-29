import { isDeepStrictEqual } from "node:util";
import { validSceneMix, type AudioCueLayer, type ScenePhase } from "@open-tabletop/api-contracts/audio-cue";
import {
  exceedsSceneVisionBudget, fogPresetFitsScene, isSceneDaylight, isSceneWeather, MAX_SCENE_FOG_REGIONS,
  MAX_SCENE_LIGHTS, SceneVisionBudgetError, type Scene, type Token,
} from "@open-tabletop/core";
import { normalizeLightSourcePatch } from "./request-patches.js";
import { isRecord } from "./route-input.js";

export const phaseError = "Choose up to 16 distinct phases with a name, trigger, daylight, weather, valid lights and fog inside the map, and a sound mix.";

type Surface = Pick<Scene, "width" | "height">;
const id = /^[a-zA-Z0-9_.-]{1,200}$/;
const lightKeys = new Set(["id", "x", "y", "radius", "brightRadius", "dimRadius", "color", "intensity", "kind", "magical", "animation", "shadows"]);
const fogKeys = new Set(["id", "x", "y", "radius", "hidden", "shape", "mode", "points"]);

function identified(rows: unknown, limit: number): rows is Record<string, unknown>[] {
  if (!Array.isArray(rows) || rows.length > limit) return false;
  const seen = new Set<string>();
  for (const row of rows) {
    if (!isRecord(row) || typeof row.id !== "string" || !id.test(row.id) || seen.has(row.id)) return false;
    seen.add(row.id);
  }
  return true;
}

export function validPhases(value: unknown, map: Surface): value is ScenePhase[] {
  if (!identified(value, 16)) return false;
  return value.every((phase) => {
    if (Object.keys(phase).length !== 8 || typeof phase.name !== "string" || !phase.name.trim() || phase.name.length > 72 ||
        typeof phase.trigger !== "string" || !phase.trigger.trim() || phase.trigger.length > 360 ||
        !isSceneDaylight(phase.daylight) || !(phase.weather === null || isSceneWeather(phase.weather)) || !validSceneMix(phase.mix) ||
        !identified(phase.lights, MAX_SCENE_LIGHTS) || !identified(phase.fog, MAX_SCENE_FOG_REGIONS)) return false;
    for (const light of phase.lights) {
      if (Object.keys(light).some((key) => !lightKeys.has(key)) ||
          typeof light.x !== "number" || light.x < 0 || light.x > map.width ||
          typeof light.y !== "number" || light.y < 0 || light.y > map.height ||
          typeof light.radius !== "number" || typeof light.color !== "string" ||
          (light.shadows !== undefined && typeof light.shadows !== "boolean") ||
          "error" in normalizeLightSourcePatch(light)) return false;
    }
    if (phase.fog.some((region) => Object.keys(region).some((key) => !fogKeys.has(key)) ||
        (region.points !== undefined && (!Array.isArray(region.points) ||
          !region.points.every((point) => isRecord(point) && Object.keys(point).length === 2))))) return false;
    return !phase.fog.length || fogPresetFitsScene(map, phase.fog as unknown as Scene["fog"]);
  });
}

/** The order of layers can differ between the editor and the soundboard.
 * planAudioCue checks every track revision and rejects duplicate layers. */
export function matchesPhaseMix(phase: ScenePhase, layers: AudioCueLayer[]) {
  return phase.mix.length === layers.length && phase.mix.every((preset) => layers.some((layer) =>
    layer.volume === preset.volume && ("trackId" in preset
      ? "trackId" in layer && preset.trackId === layer.trackId
      : "sound" in layer && preset.sound === layer.sound)));
}

type Geometry = Pick<Scene, "fog" | "lights" | "walls">;
function unmanaged(map: Geometry, phases: ScenePhase[]) {
  const lights = new Set(phases.flatMap((phase) => phase.lights.map((item) => item.id)));
  const fog = new Set(phases.flatMap((phase) => phase.fog.map((item) => item.id)));
  return { lights: map.lights.filter((item) => !lights.has(item.id)), fog: map.fog.filter((item) => !fog.has(item.id)) };
}

function checkBudget(map: Geometry, phase: ScenePhase, extra: Pick<Scene, "lights" | "fog">, tokens: Token[], sceneId?: string) {
  if (phase.fog.length + extra.fog.length > MAX_SCENE_FOG_REGIONS ||
      exceedsSceneVisionBudget(map.walls, [...phase.lights, ...extra.lights], tokens, sceneId)) throw new SceneVisionBudgetError();
}

export function checkPhaseBudgets(map: Geometry, phases: ScenePhase[], tokens: Token[], sceneId?: string) {
  const extra = unmanaged(map, phases);
  for (const phase of phases) checkBudget(map, phase, extra, tokens, sceneId);
}

/** Recheck current token vision and manual edits on every use. Clone the
 * targets so a later edit cannot mutate a preset through a live object. */
export function phaseChange(scene: Scene, phase: ScenePhase, tokens: Token[]) {
  const extra = unmanaged(scene, scene.scenePhases ?? []);
  checkBudget(scene, phase, extra, tokens, scene.id);
  const next = {
    daylight: phase.daylight, weather: phase.weather ?? undefined,
    lights: [...structuredClone(phase.lights), ...extra.lights],
    fog: [...structuredClone(phase.fog), ...extra.fog],
  };
  if (scene.daylight !== next.daylight || !isDeepStrictEqual(scene.weather, next.weather) ||
      !isDeepStrictEqual(scene.lights, next.lights) || !isDeepStrictEqual(scene.fog, next.fog)) return next;
}
