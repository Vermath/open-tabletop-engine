import { tableSoundFromUrl } from "@open-tabletop/api-contracts/audio-cue";
import type { AudioTrack } from "@open-tabletop/core";
import { desiredAudioStates, type DesiredAudioState } from "./audio-sync.js";
import type { ListeningPreferences } from "./audio-cues.js";

export type PlaybackStatus = "ready" | "blocked" | "unavailable" | "linked" | "files";

export interface SoundResource {
  url: string;
  release?(): void;
}

export interface PlaybackEnvironment {
  load(state: DesiredAudioState, signal: AbortSignal): Promise<SoundResource>;
  element(): HTMLAudioElement;
  report(status: PlaybackStatus): void;
  /** Includes muted listeners so captions don't depend on media permission. */
  onEffect?(track: AudioTrack): void;
  onPreviewEnded?(track: AudioTrack): void;
}

interface Voice {
  element: HTMLAudioElement;
  controller: AbortController;
  track: AudioTrack;
  resource?: SoundResource;
  status: "ready" | "loading" | "blocked" | "unavailable";
  captioned: boolean;
  gain: number;
  ramp?: ReturnType<typeof setInterval>;
}

export function linkedSite(url: string) {
  if (!/^https?:/i.test(url)) return;
  try { return new URL(url).host; } catch { return; }
}

function restriction(source: string, preferences: ListeningPreferences): "linked" | "files" | undefined {
  if (tableSoundFromUrl(source)) return;
  if (!preferences.files) return "files";
  if (!preferences.linked && linkedSite(source)) return "linked";
}

/** Each player owns one instance for a single account and campaign. */
export function createAudioPlayer(environment: PlaybackEnvironment) {
  const voices = new Map<string, Voice>();
  const retiring = new Map<Voice, ReturnType<typeof setInterval>>();
  let first = true;
  let blockedSource: "linked" | "files" | undefined;
  let lastStatus: PlaybackStatus = "ready";
  let triggers = new Map<string, string | undefined>();
  let frame: { tracks: readonly AudioTrack[]; preferences: ListeningPreferences; preview?: readonly AudioTrack[] } | undefined;

  function report() {
    const statuses = new Set([...voices.values()].map((voice) => voice.status));
    const status = statuses.has("blocked") ? "blocked" : statuses.has("unavailable") ? "unavailable" : blockedSource ?? "ready";
    if (status !== lastStatus) environment.report(status);
    lastStatus = status;
  }

  function release(voice: Voice) {
    clearInterval(voice.ramp);
    clearInterval(retiring.get(voice));
    retiring.delete(voice);
    voice.controller.abort();
    voice.element.onloadedmetadata = voice.element.onerror = voice.element.onended = null;
    voice.element.pause();
    voice.element.removeAttribute("src");
    voice.element.load();
    voice.resource?.release?.();
  }

  function retire(voice: Voice, replacing: boolean) {
    voices.delete(voice.track.id);
    if (!replacing || voice.element.paused || !voice.element.loop) return release(voice);
    clearInterval(voice.ramp);
    const gain = voice.element.volume;
    // Ease out the old bed only for a layer replacement. Mute, stop and
    // account changes always release every active or fading sound immediately.
    let remaining = 8;
    retiring.set(voice, setInterval(() => {
      if (--remaining === 0) return release(voice);
      voice.element.volume = gain * remaining / 8;
    }, 30));
  }

  function adjustGain(voice: Voice, gain: number) {
    if (gain === voice.gain) return;
    voice.gain = gain;
    clearInterval(voice.ramp);
    if (!voice.track.id.startsWith("map:") || voice.status !== "ready") {
      voice.element.volume = gain;
      return;
    }
    // A token can cross a threshold on every committed step. Interpolate
    // from the current level, even if another step arrives mid-ramp.
    const start = voice.element.volume;
    let step = 0;
    voice.ramp = setInterval(() => {
      if (++step >= 6) {
        clearInterval(voice.ramp);
        voice.element.volume = gain;
      } else voice.element.volume = start + (gain - start) * step / 6;
    }, 30);
  }

  function settled(voice: Voice, status: Exclude<Voice["status"], "loading">) {
    if (voice.controller.signal.aborted) return;
    voice.status = status;
    // Align a caption to the first audible frame or provide it as a fallback on media failure.
    if (voice.track.kind === "sfx" && !voice.captioned) {
      voice.captioned = true;
      environment.onEffect?.(voice.track);
    }
    report();
  }

  function play(voice: Voice) {
    voice.status = "loading";
    void voice.element.play().then(
      () => settled(voice, "ready"),
      (error: unknown) => settled(voice, error instanceof Error && error.name === "NotAllowedError" ? "blocked" : "unavailable"),
    );
  }

  async function start(voice: Voice, state: DesiredAudioState) {
    const { element, controller, track } = voice;
    try {
      // A newer sync can change loop while this resource is still loading.
      element.loop = state.loop;
      const resource = await environment.load(state, controller.signal);
      if (controller.signal.aborted) { resource.release?.(); return; }
      voice.resource = resource;
      element.volume = voice.gain;
      element.onloadedmetadata = () => {
        if (!element.loop || !track.startedAt || !Number.isFinite(element.duration) || element.duration <= 0) return;
        const elapsed = (Date.now() - Date.parse(track.startedAt)) / 1000;
        if (elapsed > 0.25) element.currentTime = elapsed % element.duration;
      };
      element.onerror = () => settled(voice, "unavailable");
      element.onended = () => {
        if (voices.get(track.id) !== voice) return;
        retire(voice, false);
        report();
        if (frame?.preview?.includes(track)) environment.onPreviewEnded?.(track);
      };
      element.src = resource.url;
      play(voice);
    } catch {
      settled(voice, "unavailable");
    }
  }

  function sync(tracks: readonly AudioTrack[], preferences: ListeningPreferences, preview?: readonly AudioTrack[]) {
    frame = { tracks, preferences, preview };
    const candidates = preview ?? tracks;
    const active = new Map(candidates.filter((track) => track.playing).map((track) => [track.id, track]));
    const desired = desiredAudioStates([...active.values()], preferences);
    const started = (track: AudioTrack) => (!first || preview !== undefined) &&
      (!triggers.has(track.id) || triggers.get(track.id) !== track.startedAt);
    const usable = new Map<string, DesiredAudioState>();
    blockedSource = undefined;
    for (const state of desired) {
      const track = active.get(state.trackId)!;
      const reason = restriction(state.sourceUrl, preferences);
      if ((state.volume === 0 || reason) && track.kind === "sfx") {
        // A listener can also mute while a voice is still buffering.
        if (started(track) || voices.get(track.id)?.captioned === false) environment.onEffect?.(track);
      }
      if (state.volume === 0) continue;
      if (reason) blockedSource = reason;
      else usable.set(state.trackId, state);
    }

    for (const voice of retiring.keys()) release(voice);
    for (const [id, voice] of voices) {
      const next = active.get(id);
      if (next && usable.has(id) && voice.track.url === next.url && voice.track.startedAt === next.startedAt) continue;
      const replacing = [...usable.keys()].some((key) => active.get(key)?.kind === voice.track.kind);
      retire(voice, replacing);
    }
    for (const [id, state] of usable) {
      const track = active.get(id)!;
      const voice = voices.get(id);
      if (voice) {
        voice.element.loop = state.loop;
        adjustGain(voice, state.volume);
        continue;
      }
      // One-shots belong to a start edge. Opening a table, repeating a
      // snapshot, finishing a sound, or unmuting never replays an old effect.
      if (!state.loop && !started(track)) continue;
      const next: Voice = {
        element: environment.element(), controller: new AbortController(), status: "loading", track, gain: state.volume, captioned: false,
      };
      voices.set(id, next);
      void start(next, state);
    }
    first = false;
    triggers = new Map([...tracks, ...preview ?? []].filter((track) => track.playing).map((track) => [track.id, track.startedAt]));
    report();
  }

  return {
    sync,
    resume() {
      for (const voice of voices.values()) {
        if (voice.status === "blocked") play(voice);
        else if (voice.status === "unavailable") {
          // Retry only the current private preview. Late table one-shots must stay consumed.
          if (frame?.preview?.includes(voice.track)) triggers.delete(voice.track.id);
          retire(voice, false);
        }
      }
      if (frame) sync(frame.tracks, frame.preferences, frame.preview);
    },
    close() {
      for (const voice of [...voices.values(), ...retiring.keys()]) release(voice);
      voices.clear();
      frame = undefined;
    }
  };
}
