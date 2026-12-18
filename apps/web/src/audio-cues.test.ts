import { afterEach, describe, expect, it, vi } from "vitest";
import { tableSoundUrl } from "@open-tabletop/api-contracts/audio-cue";
import type { AudioTrack, Scene } from "@open-tabletop/core";
import {
  audioCommand, cueDetails, cueFromPlayback, deskKey, isCue, isPlaylist, maxLocalCues, maxPlaylists, maxSteps,
  playTrackCommand, previewTracks, readAudioDesk, readListeningPreferences, rememberAudio, starterCues, type Playlist, type TableCue,
} from "./audio-cues.js";

const now = "2026-10-15T00:00:00.000Z";
const later = "2026-10-15T01:00:00.000Z";
const track: AudioTrack = {
  id: "song_1", name: "Old pipes", url: "/api/v1/assets/asset_pipes/blob", campaignId: "camp", createdBy: "gm",
  kind: "music", loop: true, volume: 0.6, playing: false, createdAt: now, updatedAt: now,
};
const live = { id: "courtyard", active: true, updatedAt: now } as Scene;
const next = { id: "cellar", active: false, updatedAt: later } as Scene;
const cue: TableCue = { id: "cue_1", name: "Surprise", mix: {
  music: { ref: track.id, volume: 0.4 }, sfx: { ref: tableSoundUrl("horn"), volume: 0.8 },
}, destinationId: next.id, weather: null };
const playlist: Playlist = { id: "list_1", name: "Act 1", next: 0, trackIds: [track.id] };

afterEach(() => vi.unstubAllGlobals());

describe("private audio desk", () => {
  it("isolates preferences, drafts and position by campaign and seat", () => {
    const entries = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: entries.get.bind(entries), setItem: entries.set.bind(entries) } });
    const key = deskKey("a:b", "c");
    const prefs = { masterVolume: 0.4, muted: true, linked: true, files: true };
    const desk = { cues: [cue], playlists: [playlist] };
    expect(rememberAudio(key + ":listen", prefs)).toBe(true);
    expect(rememberAudio(key + ":desk", desk)).toBe(true);
    expect(readListeningPreferences(key + ":listen", true)).toEqual(prefs);
    expect(readAudioDesk(key + ":desk")).toEqual(desk);
    for (const separate of [deskKey("a:b", "d"), deskKey("a", "b:c"), deskKey("e", "c")]) {
      expect(readListeningPreferences(separate + ":listen", true)).toEqual({ masterVolume: 0.8, muted: false, linked: false, files: false });
      expect(readAudioDesk(separate + ":desk")).toEqual({ cues: [], playlists: [] });
    }
  });

  it("handles blocked, oversized or malformed browser storage", () => {
    const getItem = vi.fn(() => "{corrupt");
    vi.stubGlobal("window", { localStorage: { getItem, setItem() { throw new Error("Quota"); } } });
    expect(rememberAudio("key", { cues: [], playlists: [] })).toBe(false);
    expect(readAudioDesk("key")).toEqual({ cues: [], playlists: [] });
    getItem.mockReturnValue(JSON.stringify({ muted: "on", files: 1, linked: 1, masterVolume: 2 }));
    expect(readListeningPreferences("key", true)).toEqual({ muted: false, files: false, linked: false, masterVolume: 0.8 });
    getItem.mockReturnValue(JSON.stringify({ cues: [cue], padding: "x".repeat(512_000) }));
    expect(readAudioDesk("key").cues).toEqual([]);
    getItem.mockReturnValue(JSON.stringify({ cues: [null, ...Array(maxLocalCues + 1).fill(cue)], playlists: [0, ...Array(maxPlaylists + 1).fill(playlist)] }));
    expect(readAudioDesk("key").cues).toHaveLength(maxLocalCues);
    expect(readAudioDesk("key").playlists).toHaveLength(maxPlaylists);
  });

  it("accepts only known layers and scoped references with bounded volume, weather and position", () => {
    expect(isCue(cue)).toBe(true);
    expect(isCue({ ...cue, weather: { kind: "mist", intensity: 101 } })).toBe(false);
    for (const ref of [tableSoundUrl("wind"), "https://example.test/track", "/api/v1/assets/private/blob", "otte:sound/unknown"]) {
      expect(isCue({ ...cue, mix: { music: { ref, volume: 1 } } })).toBe(false);
    }
    expect(isCue({ ...cue, mix: { music: { ref: track.id, volume: NaN } } })).toBe(false);
    expect(isPlaylist(playlist)).toBe(true);
    expect(isPlaylist({ ...playlist, trackIds: Array(maxSteps + 1).fill(track.id) })).toBe(false);
    expect(isPlaylist({ ...playlist, trackIds: ["//external"] })).toBe(false);
    expect(isPlaylist({ ...playlist, next: 1 })).toBe(false);
  });
});

describe("cue planning", () => {
  it("produces versioned commands without local cue names, playlist names, media URLs or signed links", () => {
    const music = { ...track, deliveryUrl: "https://cdn.example.test/private", playing: true };
    const { issue, layers, scene } = cueDetails(cue, [music], [live, next]);
    expect(issue).toBe("");
    const expected = { trackId: music.id, expectedUpdatedAt: music.updatedAt };
    expect(audioCommand([music], { mode: "mix", layers, scene })).toEqual({
      mode: "mix", expectedPlaying: [expected], layers: [{ ...expected, volume: 0.4 }, { sound: "horn", volume: 0.8 }],
      scene: { sceneId: next.id, expectedUpdatedAt: later, expectedActiveSceneId: live.id, activate: true, weather: null }
    });
    expect(playTrackCommand([], music)).toEqual({ mode: "play", layers: [{ ...expected, volume: 0.6 }], expectedPlaying: [] });
    expect(cueFromPlayback([music])).toEqual({ id: "", name: "", mix: { music: { ref: music.id, volume: 0.6 } } });
  });

  it("does not silently play a partial or missing cue", () => {
    expect(cueDetails(cue, [], [live, next]).issue).toContain("track is missing");
    expect(cueDetails(cue, [{ ...track, kind: "ambient" }], [live, next]).issue).toContain("track is missing");
    expect(cueDetails(cue, [track], [live]).issue).toContain("destination is unavailable");
    expect(cueDetails({ ...cue, destinationId: undefined }, [track], []).issue).toContain("Choose a scene");
    expect(cueDetails({ id: "", name: "", mix: {} }, [track], [live]).issue).toContain("Choose a sound");
  });

  it("previews only the sound selection, without mutating tracks or scene state", () => {
    const { layers } = cueDetails(cue, [track], [live, next]);
    const [song, effect] = previewTracks(layers, [track], later);
    expect(song).toMatchObject({ id: "local:" + track.id, url: track.url, startedAt: later, playing: true, volume: 0.4 });
    expect(effect).toMatchObject({ id: "local:horn", playing: true, loop: false, kind: "sfx", startedAt: later });
    expect(track.playing).toBe(false);
    expect(next.active).toBe(false);
    expect(() => previewTracks(layers, [{ ...track, updatedAt: later }], later)).toThrow("A track changed");
  });

  it("builds all twelve local sounds and applies optional weather only to the live scene", () => {
    const previews = starterCues.flatMap((item) => {
      expect(isCue(item)).toBe(true);
      const { layers, scene, issue } = cueDetails(item, [], [next, live]);
      expect(issue).toBe("");
      if (item.weather) expect(scene).toMatchObject({ sceneId: live.id, activate: false, weather: item.weather });
      expect(cueDetails({ ...item, weather: undefined }, [], [next, live]).scene).toBeUndefined();
      const tracks = previewTracks(layers, [], later);
      expect(cueFromPlayback(tracks).mix).toEqual(item.mix);
      return tracks;
    });
    expect(new Set(previews.map((item) => item.url)).size).toBe(12);
  });
});
