import { tableSoundUrl } from "@open-tabletop/api-contracts/audio-cue";
import type { AudioTrack, MapAmbience, Scene, SceneSoundZone, VisionSnapshot } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cueDetails, cueFromPlayback, readListeningPreferences, rememberAudio } from "./audio-cues.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { describeMix, listeningTracks, mapLayerUrl, useAudibleMap, type AudioSeat } from "./map-audio.js";
import type { CampaignMemberInfo } from "./api.js";
import { privateMapDraftKey } from "./private-map-draft-key.js";
import { writeLocalDraft } from "./local-draft-storage.js";
import { MapSoundEditor, isSoundDraft } from "./map-sound-editor.js";
import { createVisionReconciliation } from "./vision-reconciliation.js";

const at = "2026-10-15T00:00:00.000Z";
const marker: AudioTrack = { id: "map-layer", name: "Map ambience", url: mapLayerUrl,
  campaignId: "camp", createdBy: "gm", kind: "ambient", loop: true, volume: .5, playing: true, createdAt: at, updatedAt: at, startedAt: at };
const zone: SceneSoundZone = { x: 120, y: 100, radius: 200, volume: .6, walls: "muffle", sound: "forge" };
const mix: MapAmbience = { trackUpdatedAt: at, layers: [{ sound: "stream", volume: .7 }, { sound: "fire", volume: .2 }] };
const view: VisionSnapshot = { sceneId: "floor", userId: "seat", fogActive: false, polygons: [], mapAmbience: mix };
const scene: Scene = { ...createBlankCanvasDemoSnapshot(at).scenes[0]!, active: true, soundZones: [zone] };

afterEach(() => vi.unstubAllGlobals());

describe("local map audio", () => {
  it("skips disabled lookups and uses the first playing, audible map track", () => {
    const read = vi.fn(() => mapLayerUrl);
    const seat = { store: createVisionReconciliation(), userId: view.userId, sceneId: view.sceneId, vision: view };
    const tracks = [
      { ...marker, playing: false, updatedAt: "stopped" },
      { ...marker, volume: 0, updatedAt: "silent" },
      { ...marker, get url() { return read(); } },
      { ...marker, updatedAt: "another" },
    ];
    function Probe({ enabled }: { enabled: boolean }) {
      return <span>{useAudibleMap(seat, tracks, enabled)?.trackUpdatedAt}</span>;
    }
    expect(renderToStaticMarkup(<Probe enabled={false} />)).toBe("<span></span>");
    expect(read).not.toHaveBeenCalled();
    expect(renderToStaticMarkup(<Probe enabled />)).toContain(at);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("can only expand an audible layer for the signed-in seat, current floor and exact active cue revision", () => {
    const store = createVisionReconciliation();
    const seat: AudioSeat = { store, userId: view.userId, sceneId: view.sceneId, vision: view };
    function Probe({ source, enabled }: { source: AudioSeat; enabled: boolean }) {
      const current = useAudibleMap(source, [marker], enabled);
      return <span>{current && describeMix(current.layers)}</span>;
    }
    const render = (source = seat, enabled = true) => renderToStaticMarkup(<Probe source={source} enabled={enabled} />);
    expect(render()).toContain("Running water 70% · Crackling fire 20%");
    for (const output of [render({ ...seat, userId: "visitor" }), render({ ...seat, sceneId: "gone" }), render(seat, false),
      render({ ...seat, vision: { ...view, mapAmbience: { ...mix, trackUpdatedAt: "old" } } })]) expect(output).toBe("<span></span>");
    store.publish(view, { ...view, mapAmbience: undefined });
    expect(render()).toBe("<span></span>");
    expect(render({ ...seat, vision: { ...view } })).toContain("Running water 70%");
  });
  it("retains the live clock and music, never asks for media from the map marker and scales both levels", () => {
    const harp: AudioTrack = { ...marker, id: "song", kind: "music", url: tableSoundUrl("harp") };
    const unchanged = [harp];
    expect(listeningTracks(unchanged, mix)).toBe(unchanged);
    expect(listeningTracks([harp, marker])).toEqual([harp]);
    expect(listeningTracks([{ ...marker, playing: false }], mix)).toEqual([]);
    expect(listeningTracks([{ ...marker, updatedAt: "old" }], mix)).toEqual([]);
    const output = listeningTracks([harp, marker], mix);
    expect(output).toMatchObject([
      harp,
      { url: tableSoundUrl("stream"), id: "map:map-layer:stream", loop: true, volume: .35, startedAt: at },
      { url: tableSoundUrl("fire"), id: "map:map-layer:fire", loop: true, volume: .1, startedAt: at },
    ]);
  });
  it("persists only the local decision to turn off proximity sound", () => {
    const entries = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: entries.get.bind(entries), setItem: entries.set.bind(entries) } });
    const prefs = readListeningPreferences("key", true);
    expect(rememberAudio("key", { ...prefs, mapSounds: false })).toBe(true);
    expect(readListeningPreferences("key", true)).toEqual({ ...prefs, mapSounds: false });
    expect(readListeningPreferences("other", true)).toEqual(prefs);
  });
  it("recovers only the current GM's private sound inputs and blocks stale or out-of-bounds edits", () => {
    const entries = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (key: string) => entries.get(key) ?? null, setItem: entries.set.bind(entries) } });
    const member = (id: string): CampaignMemberInfo => ({
      id, campaignId: scene.campaignId, userId: "gm", role: "gm", active: true,
      permissions: ["campaign.update", "scene.read", "scene.update", "token.reveal"],
      user: { id: "gm", displayName: "Host", email: "test@example.com" }, createdAt: scene.createdAt, updatedAt: scene.updatedAt,
    });
    const key = privateMapDraftKey("map-sounds", scene, member("gm"))!;
    const draft = { revision: scene.updatedAt, zones: [{ ...zone, sound: "stream" }], selected: 0 };
    const render = (seatId = "gm", map = scene) => renderToStaticMarkup(<MapSoundEditor
      editor={{ scene: map, deviceSeat: member(seatId), save: vi.fn() }} active quiet={false} busy={false}
      run={vi.fn()} play={vi.fn()} toggle={vi.fn()} tracks={[]} endPreview={vi.fn()} preview={vi.fn()} />);
    expect(writeLocalDraft(key, draft)).toBe(true);
    expect(render()).toContain("Draft restored from this device");
    expect(render()).toContain("Running water 60%");
    expect(render("other")).toContain("Distant forge 60%");
    expect(render("gm", { ...scene, createdAt: "copy" })).not.toContain("Draft restored");
    expect(render("gm", { ...scene, updatedAt: "changed" })).toContain("Reload sounds");
    expect(render("gm", { ...scene, width: 40 })).toContain("Reload sounds");
    expect(render("gm", { ...scene, updatedAt: "changed" })).not.toContain("Running water 60%");
    expect(isSoundDraft({ ...draft, selected: -1 })).toBe(false);
    expect(isSoundDraft({ ...draft, zones: [null] })).toBe(false);
    expect(isSoundDraft({ ...draft, zones: [{ ...zone, url: "/private" }] })).toBe(false);
    expect(isSoundDraft({ ...draft, zones: [] })).toBe(true);
    expect(isSoundDraft(undefined)).toBe(false);
  });
  it("requires an authored destination and never stores its private sources inside a reusable cue", () => {
    const cue = cueFromPlayback([marker]);
    const dormant = { ...scene, id: "unprepared", soundZones: [] };
    expect(cueDetails(cue, [marker], [dormant]).issue).toContain("Place a sound");
    const ready = cueDetails(cue, [marker], [scene]);
    expect(ready.issue).toBe("");
    expect(ready.scene).toEqual({ sceneId: scene.id, expectedUpdatedAt: scene.updatedAt, expectedActiveSceneId: scene.id, activate: false });
    expect(ready.layers).toEqual([{ sound: "map", volume: .5 }]);
    expect(cueDetails({ ...cue, destinationId: scene.id }, [marker], [dormant, { ...scene, active: false }]).scene)
      .toMatchObject({ sceneId: scene.id, expectedActiveSceneId: "unprepared", activate: true });
    expect(JSON.stringify(cue)).not.toContain("forge");
  });
  it("shows the GM an accessible private listening probe, with play available only for a prepared live map", () => {
    const render = (map: Scene, active = true) => renderToStaticMarkup(<MapSoundEditor
      editor={{ scene: map, save: vi.fn() }} active={active} quiet={false} busy={false}
      run={vi.fn()} play={vi.fn()} toggle={vi.fn()} tracks={[]} endPreview={vi.fn()} preview={vi.fn()} />);
    expect(render(scene, false)).toBe("");
    const html = render(scene);
    for (const label of ["Map sound placement", "Listen here", "Listen privately", "Distant forge 60%", "Play map ambience"]) {
      expect(html).toContain(label);
    }
    expect(render({ ...scene, active: false })).not.toContain("Play map ambience");
    expect(render({ ...scene, soundZones: [] })).not.toContain("Play map ambience");
  });
});
