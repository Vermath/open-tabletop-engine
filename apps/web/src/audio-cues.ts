import { tableSoundFromUrl, tableSounds, tableSoundUrl, type AudioCueCommand, type AudioCueLayer, type TableSound } from "@open-tabletop/api-contracts/audio-cue";
import { isSceneWeather, mixMapAmbience, type AudioTrack, type AudioTrackKind, type Scene, type SceneWeather } from "@open-tabletop/core";
import { tableStorageKey } from "./table-path.js";

export const audioKinds = ["music", "ambient", "sfx"] as const;
export const kindNames = { music: "Music", ambient: "Ambience", sfx: "Effect" };
export const maxLocalCues = 30;
export const maxPlaylists = 20;
export const maxSteps = 60;
export const allSounds = Object.keys(tableSounds) as TableSound[];

interface Source {
  /** A campaign track ID or a reserved local instrument. Never a delivery URL. */
  ref: string;
  volume: number;
}
export interface TableCue {
  id: string;
  name: string;
  mix: Partial<Record<AudioTrackKind, Source>>;
  weather?: SceneWeather | null;
  destinationId?: string;
}
export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  next: number;
}
export interface AudioDesk {
  cues: TableCue[];
  playlists: Playlist[];
}
export interface ListeningPreferences {
  masterVolume: number;
  muted: boolean;
  linked: boolean;
  files: boolean;
  mapSounds?: boolean;
}

function localSound(sound: TableSound, volume: number): Source {
  return { ref: tableSoundUrl(sound), volume };
}

export const starterCues: readonly TableCue[] = [
  { id: "inn", name: "Fireside", mix: { music: localSound("harp", 0.55), ambient: localSound("fire", 0.45), sfx: localSound("bell", 0.4) } },
  { id: "storm", name: "Thunder pass", mix: { music: localSound("drums", 0.5), ambient: localSound("rain", 0.5), sfx: localSound("thunder", 0.6) }, weather: { kind: "storm", intensity: 40 } },
  { id: "vault", name: "Sunken halls", mix: { music: localSound("choir", 0.4), ambient: localSound("cave", 0.5), sfx: localSound("horn", 0.4) }, weather: { kind: "mist", intensity: 32 } },
  { id: "ice", name: "Winter watch", mix: { music: localSound("glass", 0.45), ambient: localSound("wind", 0.4), sfx: localSound("shimmer", 0.4) }, weather: { kind: "snow", intensity: 45 } },
];

export function deskKey(campaignId: string, userId: string) {
  return tableStorageKey("otte:audio:" + JSON.stringify([campaignId, userId]));
}

function load(key: string): unknown {
  try {
    const value = window.localStorage.getItem(key);
    if (value && value.length <= 512_000) return JSON.parse(value);
  } catch { /* Private browsing can disable local storage. */ }
}

export function rememberAudio(key: string, value: ListeningPreferences | AudioDesk) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function volume(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}
function trackId(value: unknown): value is string {
  return typeof value === "string" && /^[\w.-]{1,200}$/.test(value);
}
function titled(value: unknown) {
  return record(value) && trackId(value.id) && typeof value.name === "string" && value.name.trim().length > 0 && value.name.length <= 60;
}

export function isCue(value: unknown): value is TableCue {
  if (!record(value) || !titled(value) || !record(value.mix)) return false;
  if (value.destinationId !== undefined && !trackId(value.destinationId)) return false;
  if (value.weather != null && !isSceneWeather(value.weather)) return false;
  return Object.entries(value.mix).every(([kind, source]) => {
    if (!audioKinds.some((item) => item === kind) || !record(source) || !volume(source.volume) || typeof source.ref !== "string") return false;
    const sound = tableSoundFromUrl(source.ref);
    return sound ? tableSounds[sound].kind === kind : trackId(source.ref);
  });
}

export function isPlaylist(value: unknown): value is Playlist {
  return record(value) && titled(value) && Array.isArray(value.trackIds) && value.trackIds.length > 0 &&
    value.trackIds.length <= maxSteps && value.trackIds.every(trackId) &&
    typeof value.next === "number" && Number.isInteger(value.next) && value.next >= 0 && value.next < value.trackIds.length;
}

export function readAudioDesk(key: string): AudioDesk {
  const stored = load(key);
  return {
    cues: record(stored) && Array.isArray(stored.cues) ? stored.cues.filter(isCue).slice(0, maxLocalCues) : [],
    playlists: record(stored) && Array.isArray(stored.playlists) ? stored.playlists.filter(isPlaylist).slice(0, maxPlaylists) : []
  };
}

export function readListeningPreferences(key: string, saveData: boolean, previous?: ListeningPreferences): ListeningPreferences {
  const stored = load(key);
  const settings = record(stored) ? stored : {};
  const prefs: ListeningPreferences = {
    masterVolume: volume(settings.masterVolume) ? settings.masterVolume : 0.8,
    muted: settings.muted === true,
    linked: settings.linked === true,
    files: typeof settings.files === "boolean" ? settings.files : !saveData,
    ...(settings.mapSounds === false && { mapSounds: false }),
  };
  // Clearing storage must never make an already open table louder or start
  // fetching files. Stay silent until the listener opts back in.
  if (!record(stored) && previous) {
    prefs.muted = previous.muted || previous.masterVolume < prefs.masterVolume ||
      (!previous.files && prefs.files) || previous.mapSounds === false;
  }
  return prefs;
}

export function cueFromPlayback(tracks: readonly AudioTrack[]): TableCue {
  const mix: TableCue["mix"] = {};
  for (const track of tracks) {
    if (track.playing) mix[track.kind] = { ref: tableSoundFromUrl(track.url) ? track.url : track.id, volume: track.volume };
  }
  return { id: "", name: "", mix };
}

function selectSource(ref: string, kind: AudioTrackKind, tracks: readonly AudioTrack[]) {
  const sound = tableSoundFromUrl(ref);
  if (sound && tableSounds[sound].kind === kind) return { sound, name: tableSounds[sound].name };
  const track = tracks.find((item) => item.id === ref && item.kind === kind && !tableSoundFromUrl(item.url));
  if (track) return { track, name: track.name };
}

export function cueDetails(cue: TableCue, tracks: readonly AudioTrack[], scenes: readonly Scene[]) {
  const parts: string[] = [];
  const layers: AudioCueLayer[] = [];
  let issue = "";
  for (const kind of audioKinds) {
    const source = cue.mix[kind];
    if (!source) continue;
    const choice = selectSource(source.ref, kind, tracks);
    if (!choice) { issue = "A track is missing. Edit this cue to choose a replacement."; continue; }
    parts.push(choice.name);
    layers.push(choice.sound
      ? { sound: choice.sound, volume: source.volume }
      : { trackId: choice.track!.id, expectedUpdatedAt: choice.track!.updatedAt, volume: source.volume });
  }
  const destination = scenes.find((scene) => scene.id === cue.destinationId);
  const active = scenes.find((scene) => scene.active);
  const target = destination ?? active;
  const map = layers.some((layer) => "sound" in layer && layer.sound === "map");
  if (map && !target?.soundZones?.some((zone) => zone.volume)) issue = "Place a sound in Map before using map ambience.";
  if (cue.destinationId && !destination) issue = "The destination is unavailable. Edit this cue to choose a scene.";
  if (cue.weather !== undefined && !target) issue = "Choose a scene to change the weather.";
  if (!layers.length && !issue && !destination && cue.weather === undefined) issue = "Choose a sound, a destination or weather.";
  const scene = (map || destination || cue.weather !== undefined) && target ? {
    sceneId: target.id, expectedUpdatedAt: target.updatedAt, expectedActiveSceneId: active?.id ?? null,
    activate: Boolean(destination), ...(cue.weather === undefined ? {} : { weather: cue.weather })
  } : undefined;
  return { issue, destination, parts, layers, scene };
}

export function audioCommand(tracks: readonly AudioTrack[], change: Omit<AudioCueCommand, "expectedPlaying">): AudioCueCommand {
  const expectedPlaying = tracks.filter((track) => track.playing).map((track) => ({
    trackId: track.id, expectedUpdatedAt: track.updatedAt
  }));
  return { ...change, expectedPlaying };
}

export function playTrackCommand(tracks: readonly AudioTrack[], track: AudioTrack) {
  return audioCommand(tracks, { mode: "play", layers: [{ trackId: track.id, expectedUpdatedAt: track.updatedAt, volume: track.volume }] });
}

/** Private auditions use the first audible source on the reviewed map.
 * The table still receives its own per-seat server mix on explicit play. */
export function previewCue(
  preview: (label: string, layers: AudioCueLayer[]) => void, name: string, layers: AudioCueLayer[], target?: Scene,
) {
  if (!layers.some((layer) => "sound" in layer && layer.sound === "map")) return preview(name, layers);
  const first = target?.soundZones?.find((zone) => zone.volume > 0);
  if (target && first) preview(name + " · at first sound", layers.flatMap<AudioCueLayer>((layer) =>
    "sound" in layer && layer.sound === "map" ? mixMapAmbience(target, [first]).map((item) =>
      ({ sound: item.sound, volume: item.volume * layer.volume })) : [layer]));
}

export function previewTracks(layers: AudioCueLayer[], tracks: readonly AudioTrack[], at: string): AudioTrack[] {
  return layers.map((layer): AudioTrack => {
    if ("sound" in layer) {
      const sound = tableSounds[layer.sound];
      return {
        id: "local:" + layer.sound, ...sound, url: tableSoundUrl(layer.sound), campaignId: "", createdBy: "",
        startedAt: at, playing: true, loop: sound.kind !== "sfx", volume: layer.volume, updatedAt: at, createdAt: at,
      };
    }
    const track = tracks.find((item) => item.id === layer.trackId && item.updatedAt === layer.expectedUpdatedAt);
    if (!track) throw new Error("A track changed. Reopen the cue to check your selection.");
    return { ...track, id: "local:" + track.id, playing: true, volume: layer.volume, startedAt: at };
  });
}
