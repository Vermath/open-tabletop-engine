import { tableSoundUrl } from "@open-tabletop/api-contracts/audio-cue";
import type { AudioTrack, Scene, SceneMixLayer } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import * as api from "./api.js";
import { cueFromPlayback, previewCue, starterCues, type TableCue } from "./audio-cues.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { MapSoundEditor } from "./map-sound-editor.js";
import { mixFromCue, reviewSceneMix } from "./scene-mix.js";
import { useSoundboard } from "./use-soundboard.js";
import { useWorkspaceRequests } from "./use-workspace-requests.js";
import { createVisionReconciliation } from "./vision-reconciliation.js";

const createdAt = "2026-11-12T14:00:00.000Z";
const scene: Scene = { ...createBlankCanvasDemoSnapshot(createdAt).scenes[0]!, active: true };
const music: AudioTrack = {
  id: "aud_tracks", name: "Song", kind: "music", url: "https://example.test/secret.mp3", loop: true, playing: true,
  volume: .9, campaignId: scene.campaignId, createdBy: "gm", createdAt, updatedAt: "2026-11-12T14:04:00.000Z",
};
const preset: SceneMixLayer[] = [{ kind: "music", trackId: music.id, volume: .4 }, { kind: "ambient", sound: "fire", volume: .2 }];

it("copies only sources and levels from local, quick and live mixes without transmitting titles or media URLs", () => {
  const cue: TableCue = {
    id: "local", name: "HIDDEN", weather: { kind: "storm", intensity: 55 }, destinationId: "elsewhere",
    mix: { music: { ref: music.id, volume: .4 }, ambient: { ref: tableSoundUrl("fire"), volume: .2 } },
  };
  expect(mixFromCue(cue)).toEqual(preset);
  expect(mixFromCue(cueFromPlayback([music]))).toEqual([{ kind: "music", trackId: music.id, volume: .9 }]);
  const quick = mixFromCue(starterCues[1]!);
  expect(quick).toHaveLength(3);
  expect(JSON.stringify(quick)).not.toMatch(/storm|Thunder pass|otte:|destinationId/);
});

it("reviews the current table, target revision and track clocks on every play", () => {
  const target: Scene = { ...scene, id: "vault", active: false };
  const review = reviewSceneMix(target, preset, [music], [scene, target]);
  expect(review.summary).toBe("Song 40% · Crackling fire 20%");
  expect(review.command).toEqual({
    mode: "mix", expectedPlaying: [{ trackId: music.id, expectedUpdatedAt: music.updatedAt }],
    layers: [{ trackId: music.id, expectedUpdatedAt: music.updatedAt, volume: .4 }, { sound: "fire", volume: .2 }],
    scene: { sceneId: target.id, expectedUpdatedAt: target.updatedAt, expectedActiveSceneId: scene.id, activate: true },
  });
  expect(reviewSceneMix(scene, preset, [music], [scene]).command?.scene?.activate).toBe(false);
  expect(reviewSceneMix(scene, preset, [], [scene]).command).toBeUndefined();
  expect(reviewSceneMix(scene, preset, [music], []).command).toBeUndefined();
  expect(reviewSceneMix(scene, preset, [music], [{ ...scene, updatedAt: "different" }]).command).toBeUndefined();
  expect(reviewSceneMix(scene, [], [music], [scene]).command).toBeUndefined();
});

it("uses the first audible location for private previews and reserves the server layer for table playback", () => {
  const marker: SceneMixLayer[] = [{ kind: "ambient", sound: "map", volume: .6 }];
  expect(reviewSceneMix(scene, marker, [], [scene]).issue).toContain("Place a sound");
  const ready: Scene = { ...scene, soundZones: [
    { x: 180, y: 85, radius: 200, sound: "fire", volume: 0, walls: "ignore" },
    { x: 150, y: 85, radius: 200, sound: "forge", volume: .5, walls: "ignore" },
  ] };
  const review = reviewSceneMix(ready, marker, [], [ready]);
  const preview = vi.fn();
  previewCue(preview, "Scene mix", review.command!.layers, ready);
  expect(preview).toHaveBeenCalledWith("Scene mix · at first sound", [{ sound: "forge", volume: .3 }]);
  expect(review.command?.layers).toEqual([{ sound: "map", volume: .6 }]);
});

it("offers an explicit audition and live action only to a GM with a save handler", () => {
  const saveMix = vi.fn(), play = vi.fn(), preview = vi.fn();
  const map = { ...scene, sceneMix: preset };
  const render = (enabled = true, target = map, quiet = false) => renderToStaticMarkup(<MapSoundEditor
    editor={{ scene: target, save: vi.fn(), saveMix: enabled ? saveMix : undefined }} scenes={[target]} tracks={[music]}
    active quiet={quiet} busy={false} run={vi.fn()} play={play} toggle={vi.fn()} endPreview={vi.fn()} preview={preview} />);
  expect(render(false)).not.toContain("Scene mix");
  const html = render();
  expect(html).toContain("Prepare scene mix");
  expect(html).toContain("Play scene mix");
  expect(html).toContain("Song 40%");
  expect(html).not.toContain(music.url);
  expect(render(true, { ...map, active: false })).toContain("Scene activation unavailable");
  expect(render(true, map, true)).toContain("Unmute this device");
  for (const handler of [saveMix, play, preview]) expect(handler).not.toHaveBeenCalled();
});

it("offers shared preparation only to a verified GM and checks pending scene edits and the current account before writing", async () => {
  const snapshotRef = { current: createBlankCanvasDemoSnapshot(createdAt) };
  const member = snapshotRef.current.members[0]!;
  const { campaignId, userId } = member;
  const map = snapshotRef.current.scenes[0]!;
  const realtimeSelectionRef = { current: { campaignId, userId, sceneId: map.id } };
  const refresh = vi.fn(async () => snapshotRef.current);
  const sceneDraftDirty = { current: false };
  const saveFor = (seat: api.CampaignMemberInfo) => {
    let result: ReturnType<typeof useSoundboard>["controls"]["mapEditor"];
    function Probe() {
      const requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
      result = useSoundboard({
        seat: { store: createVisionReconciliation(), userId, sceneId: map.id }, mapScene: map,
        campaignId, snapshotRef, setSnapshot: vi.fn(), realtimeSelectionRef, requests, refresh, setStatus: vi.fn(),
        canManage: true, deviceSeat: seat, sceneDraftDirty, sceneSwitch: { current: undefined },
      }).controls.mapEditor;
      return null;
    }
    renderToStaticMarkup(<Probe />);
    return result?.saveMix;
  };
  const seat: api.CampaignMemberInfo = { ...member, permissions: ["scene.read", "scene.update", "token.reveal", "campaign.update"] };
  for (const role of ["assistant_gm", "player", "observer"] as const) expect(saveFor({ ...seat, role })).toBeUndefined();
  expect(saveFor({ ...seat, active: false })).toBeUndefined();
  expect(saveFor({ ...seat, permissions: ["scene.update"] })).toBeUndefined();
  const save = saveFor(seat)!;
  const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(map);
  try {
    await save(map, preset);
    expect(patch).toHaveBeenCalledExactlyOnceWith("/api/v1/scenes/" + map.id, { expectedUpdatedAt: map.updatedAt, sceneMix: preset },
      { signal: expect.any(AbortSignal), idempotencyKey: expect.any(String) });
    sceneDraftDirty.current = true;
    await expect(save(map, [])).rejects.toThrow("pending scene edits");
    sceneDraftDirty.current = false;
    realtimeSelectionRef.current.userId = "guest";
    await expect(save(map, [])).rejects.toThrow("active map changed");
    expect(patch).toHaveBeenCalledOnce();
  } finally { patch.mockRestore(); }
});
