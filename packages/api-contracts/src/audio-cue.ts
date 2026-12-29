import type { AudioTrackKind, FogRegion, LightSource, SceneDaylight, SceneWeather, VisionPoint } from "./domain-types.js";

/** The map layer uses generated audio only. No private track URL or label
 * is needed to render a seat's mix. */
export const zoneSounds = {
  fire: { kind: "ambient", name: "Crackling fire" },
  rain: { kind: "ambient", name: "Steady rain" },
  cave: { kind: "ambient", name: "Cave drops" },
  wind: { kind: "ambient", name: "Mountain wind" },
  stream: { kind: "ambient", name: "Running water" },
  forge: { kind: "ambient", name: "Distant forge" },
} as const;

export type ZoneSound = keyof typeof zoneSounds;
export type AmbientLayer = { sound: ZoneSound; volume: number };
export interface SceneSoundZone extends AmbientLayer, VisionPoint {
  radius: number;
  walls: "muffle" | "block" | "ignore";
}

export interface MapAmbience {
  /** Mix against this exact revision of the playing map layer. */
  trackUpdatedAt: string;
  layers: AmbientLayer[];
}

/** Original, locally generated instruments. Only stable identifiers cross the wire. */
export const tableSounds = {
  harp: { kind: "music", name: "Lantern harp" },
  drums: { kind: "music", name: "Marching drums" },
  choir: { kind: "music", name: "Distant choir" },
  glass: { kind: "music", name: "Glass bells" },
  ...zoneSounds,
  map: { kind: "ambient", name: "Map ambience" },
  bell: { kind: "sfx", name: "Bronze bell" },
  thunder: { kind: "sfx", name: "Rolling thunder" },
  horn: { kind: "sfx", name: "Signal horn" },
  shimmer: { kind: "sfx", name: "Magic chime" },
} as const satisfies Record<string, { kind: AudioTrackKind; name: string }>;

export type TableSound = keyof typeof tableSounds;

/** One layer of a GM-prepared scene mix. Track revisions are reviewed at
 * play time. Scene data never contains an audio URL or a private cue name. */
export type SceneMixLayer = { kind: AudioTrackKind; volume: number } & ({ sound: TableSound } | { trackId: string });

/** A private GM cue for a live scene. Only the selected geometry and current audio become public. */
export interface ScenePhase {
  id: string;
  name: string;
  trigger: string;
  daylight: SceneDaylight;
  weather: SceneWeather | null;
  lights: LightSource[];
  fog: FogRegion[];
  mix: SceneMixLayer[];
}

const mixTrackPattern = "^[a-zA-Z0-9_.-]{1,200}$";
const mixTrackId = new RegExp(mixTrackPattern);

export function validSceneMix(value: unknown): value is SceneMixLayer[] {
  if (!Array.isArray(value) || value.length > 3) return false;
  const seen = new Set<AudioTrackKind>();
  for (const source of value) {
    if (!source || typeof source !== "object" || Array.isArray(source) || Object.keys(source).length !== 3) return false;
    const { kind, volume } = source;
    if ((kind !== "music" && kind !== "ambient" && kind !== "sfx") || seen.has(kind) ||
        !Number.isFinite(volume) || volume < 0 || volume > 1) return false;
    seen.add(kind);
    if (Object.hasOwn(source, "sound")) {
      if (typeof source.sound !== "string" || !Object.hasOwn(tableSounds, source.sound) ||
          tableSounds[source.sound as TableSound].kind !== kind) return false;
    } else if (typeof source.trackId !== "string" || !mixTrackId.test(source.trackId)) return false;
  }
  return true;
}

export function tableSoundUrl(sound: TableSound): string {
  return "otte:sound/" + sound;
}

export function tableSoundFromUrl(url: string): TableSound | undefined {
  if (!url.startsWith("otte:sound/")) return;
  const key = url.slice("otte:sound/".length);
  return Object.hasOwn(tableSounds, key) ? key as TableSound : undefined;
}

interface AudioRevision {
  trackId: string;
  expectedUpdatedAt: string;
}

/** Cues never contain URLs or future playlist entries. */
export type AudioCueLayer = ({ sound: TableSound } | AudioRevision) & { volume: number };

export interface AudioCueScene {
  sceneId: string;
  expectedUpdatedAt: string;
  expectedActiveSceneId: string | null;
  activate: boolean;
  /** Use a saved phase on the active scene. Requires mix mode, activate false and no weather override. */
  phaseId?: string;
  /** Omit to retain the current weather, null to clear. */
  weather?: SceneWeather | null;
}

export interface AudioCueCommand {
  /** A mix replaces all layers. A single play starts or restarts one layer. */
  mode: "mix" | "play";
  expectedPlaying: AudioRevision[];
  layers: AudioCueLayer[];
  scene?: AudioCueScene;
}

export interface AudioCueResult {
  playing: number;
  activated: boolean;
  weatherChanged: boolean;
}

const id = { type: "string", minLength: 1, maxLength: 200 };
const revision = { type: "string", format: "date-time" };
const track = { trackId: id, expectedUpdatedAt: revision };
const volume = { type: "number", minimum: 0, maximum: 1 };
const mixKind = { type: "string", enum: ["music", "ambient", "sfx"] };
export const sceneMixSchema = {
  type: "array", maxItems: 3, items: { $ref: "#/components/schemas/SceneMixLayer" },
  description: "GM-only preset. One source per kind. An empty array clears the preset without changing playback.",
} as const;
export const scenePhasesSchema = {
  type: "array", maxItems: 16, items: { $ref: "#/components/schemas/ScenePhase" },
  description: "Private GM scene phases with unique IDs. An empty array clears the presets without changing the current map or audio.",
} as const;
const phaseId = { ...id, pattern: mixTrackPattern };
const layer = { sound: { type: "string", enum: Object.keys(zoneSounds) }, volume };
const position = { type: "number", minimum: 0 };
export const soundZoneLimit = 12;
export const mapLayerLimit = 3;
export const soundZonesSchema = {
  type: "array", maxItems: soundZoneLimit, items: { $ref: "#/components/schemas/SceneSoundZone" },
  description: "GM-only scene ambience. Supply an empty array to clear the sound zones."
} as const;

export const audioCueSchemas = {
  ScenePhase: {
    type: "object", additionalProperties: false,
    required: ["id", "name", "trigger", "daylight", "weather", "lights", "fog", "mix"],
    properties: {
      id: phaseId,
      name: { type: "string", minLength: 1, maxLength: 72 },
      trigger: { type: "string", minLength: 1, maxLength: 360 },
      daylight: { $ref: "#/components/schemas/SceneDaylight" },
      weather: { anyOf: [{ $ref: "#/components/schemas/SceneWeather" }, { type: "null" }] },
      lights: { type: "array", maxItems: 256, items: { $ref: "#/components/schemas/LightSource" } },
      fog: { type: "array", maxItems: 5000, items: { $ref: "#/components/schemas/FogRegion" } },
      mix: { type: "array", maxItems: 3, items: { $ref: "#/components/schemas/SceneMixLayer" } },
    },
  },
  SceneMixLayer: {
    oneOf: [
      { type: "object", additionalProperties: false, required: ["kind", "sound", "volume"],
        properties: { kind: mixKind, sound: { type: "string", enum: Object.keys(tableSounds) }, volume } },
      { type: "object", additionalProperties: false, required: ["kind", "trackId", "volume"],
        properties: { kind: mixKind, trackId: { ...id, pattern: mixTrackPattern }, volume } },
    ] as const,
  },
  SceneSoundZone: {
    type: "object", additionalProperties: false,
    required: ["x", "y", "sound", "volume", "radius", "walls"],
    properties: {
      ...layer, x: position, y: position, radius: { type: "number", minimum: 1, maximum: 100000 },
      walls: { type: "string", enum: ["muffle", "block", "ignore"] },
    }
  },
  MapAmbience: {
    type: "object", additionalProperties: false, required: ["trackUpdatedAt", "layers"],
    properties: {
      trackUpdatedAt: revision,
      layers: { type: "array", minItems: 1, maxItems: mapLayerLimit, items: {
        type: "object", additionalProperties: false, required: ["sound", "volume"], properties: layer
      } },
    },
  },
  AudioCueCommand: {
    type: "object", additionalProperties: false, required: ["mode", "expectedPlaying", "layers"],
    properties: {
      mode: { type: "string", enum: ["mix", "play"] },
      expectedPlaying: {
        type: "array", description: "Exact set of currently playing track IDs and their revisions.",
        items: { type: "object", additionalProperties: false, required: Object.keys(track), properties: track }
      },
      layers: {
        type: "array", maxItems: 3,
        description: "At most one source per kind. An empty mix stops playback. Play requires a single source.",
        items: { oneOf: [
          { type: "object", additionalProperties: false, required: ["sound", "volume"],
            properties: { sound: { type: "string", enum: Object.keys(tableSounds) }, volume } },
          { type: "object", additionalProperties: false, required: ["trackId", "expectedUpdatedAt", "volume"],
            properties: { ...track, volume } }
        ] }
      },
      scene: {
        type: "object", additionalProperties: false, required: ["sceneId", "expectedUpdatedAt", "expectedActiveSceneId", "activate"],
        properties: {
          sceneId: id, expectedUpdatedAt: revision, expectedActiveSceneId: { anyOf: [id, { type: "null" }] },
          activate: { type: "boolean" },
          phaseId: { ...phaseId, description: "A saved phase on the active map. Send its exact mix and track revisions, activate false and no weather override." },
          weather: { anyOf: [{ $ref: "#/components/schemas/SceneWeather" }, { type: "null" }] }
        }
      }
    }
  },
  AudioCueResult: {
    type: "object", additionalProperties: false, required: ["playing", "activated", "weatherChanged"],
    properties: {
      playing: { type: "integer", minimum: 0 }, activated: { type: "boolean" }, weatherChanged: { type: "boolean" }
    }
  }
};
