import type { AudioCueCommand, AudioCueLayer } from "@open-tabletop/api-contracts";
import { createTimestamped, type AudioTrack, type Scene } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { normalizeAudioTrackUrl, soundSourceAvailable } from "./audio-cue-plan.js";
import { MemoryStateStore } from "./store.js";

const original = new MemoryStateStore().state;
let store: MemoryStateStore;
const campaignId = "camp_demo";
const url = "/api/v1/campaigns/camp_demo/audio";
const gm = { "x-user-id": "usr_demo_gm" };
const player = { "x-user-id": "usr_demo_player" };
const music: AudioTrack = createTimestamped("aud", {
  campaignId, name: "Kitchen strings", createdBy: gm["x-user-id"], url: "/audio/strings.wav",
  kind: "music", playing: false, volume: 0.55, loop: true
});
const other: AudioTrack = { ...music, id: "private", name: "UNCUED_SECRET", url: "/audio/secret.wav" };
const base = original.scenes.find((row) => row.id === "scn_vault_entry")!;
const destination: Scene = { ...base, name: "Library", active: false, id: "scn_cue", activationHistory: [], metadata: { notes: "GM_ONLY_DESTINATION" } };
const layers: AudioCueLayer[] = [{ sound: "rain", volume: 0.55 }, { sound: "drums", volume: 0.4 }, { sound: "thunder", volume: 0.6 }];

let app: Awaited<ReturnType<typeof buildApp>>;
beforeEach(async () => {
  const data = structuredClone(original);
  data.scenes.push(structuredClone(destination));
  data.audioTracks.push({ ...music }, { ...other }, { ...music, id: "elsewhere", campaignId: "camp_elsewhere", playing: true });
  store = new MemoryStateStore(data);
  app = await buildApp({ store });
});
afterEach(async () => { await app?.close(); });

function tracks() {
  return store.state.audioTracks.filter((track) => track.campaignId === campaignId && track.playing);
}
function revisions() {
  return tracks().map((track) => ({ trackId: track.id, expectedUpdatedAt: track.updatedAt }));
}
function send(payload: object, key?: string, headers = gm) {
  return app.inject({
    method: "POST", url: url + "/cue",
    headers: key ? { ...headers, "idempotency-key": "audio-cue:" + key } : headers, payload
  });
}

describe("soundboard cues", () => {
  it("reconciles a live layer change for both listeners without retriggering or stopping unrelated tracks", async () => {
    const patch = async (id: string, changes: Partial<AudioTrack>) => {
      const expectedUpdatedAt = store.state.audioTracks.find(row => row.id === id)!.updatedAt;
      const response = await app.inject({ method: "PATCH", url: "/api/v1/audio/" + id,
        headers: { ...gm, "idempotency-key": crypto.randomUUID() }, payload: { ...changes, expectedUpdatedAt } });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<AudioTrack>();
    };
    const first = await patch(music.id, { playing: true });
    await patch(other.id, { kind: "ambient" });
    await patch(other.id, { kind: "music" });
    expect(tracks().map(row => row.id)).toEqual([music.id]);
    const live = await patch(other.id, { kind: "ambient", playing: true });
    expect(tracks()).toHaveLength(2);
    const moved = await patch(other.id, { kind: "music" });
    expect(moved.startedAt).toBe(live.startedAt);
    expect(tracks().map(row => row.id)).toEqual([other.id]);
    const stopped = store.state.audioTracks.find(row => row.id === music.id)!;
    expect(stopped.startedAt).toBeUndefined();
    expect(stopped.updatedAt).not.toBe(first.updatedAt);
    for (const headers of [gm, player]) {
      const list = await app.inject({ method: "GET", url, headers });
      expect(list.json<AudioTrack[]>().filter(track => track.playing).map(track => track.id)).toEqual([other.id]);
    }
    await patch(music.id, { kind: "sfx", playing: true });
    await patch(other.id, { kind: "sfx" });
    expect(tracks()).toHaveLength(2);
    expect(store.state.audioTracks.find(row => row.id === "elsewhere")!.playing).toBe(true);
  });

  it("rejects unauthorized, malformed, missing or stale references before touching the live scene", async () => {
    const scene = { sceneId: destination.id, expectedUpdatedAt: destination.updatedAt, expectedActiveSceneId: base.id, activate: true };
    const valid = { mode: "mix", layers, expectedPlaying: [], scene };
    expect((await send(valid, "no-access", player)).statusCode).toBe(403);
    expect((await send(valid)).statusCode).toBe(400);
    const invalid = [
      { ...valid, layers: [{ sound: "unknown", volume: 0.4 }] },
      { ...valid, layers: [{ sound: "rain", volume: 1.01 }] },
      { ...valid, layers: [{ url: "https://example.test/a.mp3", volume: 0.1 }] },
      { ...valid, layers: [layers[0], layers[0]] },
      { ...valid, scene: { ...scene, weather: { kind: "rain", intensity: 101 } } },
      { ...valid, mode: "play" },
      { ...valid, name: "Private cue name" },
    ];
    for (const [index, command] of invalid.entries()) {
      const response = await send(command, "invalid-" + index);
      expect(response.statusCode, response.body).toBe(400);
    }
    const stale = [
      { ...valid, layers: [{ trackId: "elsewhere", expectedUpdatedAt: music.updatedAt, volume: 0.3 }] },
      { ...valid, layers: [{ trackId: music.id, expectedUpdatedAt: "2000-01-01T01:00:00.000Z", volume: 0.3 }] },
      { ...valid, scene: { ...scene, expectedUpdatedAt: "2000-01-01T01:00:00.000Z" } },
      { ...valid, scene: { ...scene, expectedActiveSceneId: null } },
      { ...valid, scene: { ...scene, activate: false } },
    ];
    for (const [index, command] of stale.entries()) {
      const response = await send(command, "stale-" + index);
      expect(response.statusCode, response.body).toBe(409);
      expect(response.body).not.toContain("GM_ONLY_DESTINATION");
    }
    expect(tracks()).toHaveLength(0);
    expect(store.state.scenes.find((row) => row.active)?.id).toBe(base.id);
  });

  it("atomically transitions the table, advances a playlist, retriggers effects once and stops the whole mix", async () => {
    const input: AudioCueCommand = {
      mode: "mix", layers, expectedPlaying: [],
      scene: {
        sceneId: destination.id, expectedUpdatedAt: destination.updatedAt, expectedActiveSceneId: base.id, activate: true,
        weather: { kind: "storm", intensity: 40 }
      }
    };
    const response = await send(input, "thunder-pass");
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual({ playing: 3, activated: true, weatherChanged: true });
    expect(tracks()).toHaveLength(3);
    const firstStart = tracks()[0]!.startedAt;
    expect(firstStart).toBeTruthy();
    expect(tracks().every((track) => track.startedAt === firstStart)).toBe(true);
    const scene = store.state.scenes.find((row) => row.id === destination.id)!;
    expect(scene).toMatchObject({ active: true, weather: { kind: "storm", intensity: 40 } });
    expect(scene.activationHistory?.at(-1)?.previousActiveSceneId).toBe(base.id);
    expect(scene.sceneEditHistory?.at(-1)?.kind).toBe("scene.weather");
    const replay = await send(input, "thunder-pass");
    expect(replay.headers["idempotency-replayed"]).toBe("true");
    expect(store.state.auditLogs.filter((row) => row.action === "audio.cue")).toHaveLength(1);
    const playerList = await app.inject({ method: "GET", url, headers: player });
    expect(playerList.json()).toHaveLength(3);
    expect(playerList.body).not.toContain("UNCUED_SECRET");
    expect(playerList.body).not.toContain(destination.id);

    const stale = revisions();
    const again = await send({ mode: "mix", layers, expectedPlaying: stale }, "thunder-once-more");
    expect(again.statusCode, again.body).toBe(200);
    expect(tracks().find((track) => track.kind === "sfx")!.startedAt).not.toBe(firstStart);
    expect(tracks().filter((track) => track.kind !== "sfx").every((track) => track.startedAt === firstStart)).toBe(true);
    const before = structuredClone(tracks());
    const staleStop = await send({ mode: "mix", layers: [], expectedPlaying: stale }, "old-stop");
    expect(staleStop.statusCode).toBe(409);
    expect(tracks()).toEqual(before);

    const step = await send({
      mode: "play", expectedPlaying: revisions(),
      layers: [{ trackId: music.id, expectedUpdatedAt: music.updatedAt, volume: 0.7 }]
    }, "strings-next");
    expect(step.statusCode, step.body).toBe(200);
    expect(tracks()).toContainEqual(expect.objectContaining({ id: music.id, playing: true, volume: 0.7 }));
    expect(tracks()).toContainEqual(expect.objectContaining({ kind: "ambient", startedAt: firstStart }));
    expect(tracks().filter((track) => track.kind === "music")).toHaveLength(1);
    const stopped = await send({ mode: "mix", layers: [], expectedPlaying: revisions() }, "stop");
    expect(stopped.json()).toEqual({ playing: 0, activated: false, weatherChanged: false });
    expect((await app.inject({ method: "GET", url, headers: player })).json()).toEqual([]);
    expect(store.state.audioTracks.find((track) => track.id === "elsewhere")?.playing).toBe(true);
    expect(store.state.scenes.find((row) => row.id === destination.id)?.weather?.kind).toBe("storm");
    const clear = await send({
      mode: "mix", layers: [], expectedPlaying: [],
      scene: { sceneId: scene.id, expectedUpdatedAt: scene.updatedAt, expectedActiveSceneId: scene.id, activate: false, weather: null }
    }, "clear");
    expect(clear.json()).toMatchObject({ activated: false, weatherChanged: true });
    expect(store.state.scenes.find((row) => row.id === destination.id)?.weather).toBeUndefined();
  });

  it("accepts a managed sound only if it is available in this campaign", () => {
    const asset = createTimestamped("asset", {
      id: "sound", campaignId, url: "/api/v1/assets/sound/blob", name: "Organ", mimeType: "audio/wav", sizeBytes: 68
    });
    expect(soundSourceAvailable(asset.url, campaignId, [asset])).toBe(true);
    expect(soundSourceAvailable(asset.url, campaignId, [{ ...asset, campaignId: "another" }])).toBe(false);
    expect(soundSourceAvailable(asset.url, campaignId, [{ ...asset, mimeType: "image/png" }])).toBe(false);
    expect(soundSourceAvailable(asset.url, campaignId, [{ ...asset, lifecycle: { status: "deleted" } }])).toBe(false);
    expect(normalizeAudioTrackUrl("//example.test/a.mp3")).toBeUndefined();
    expect(normalizeAudioTrackUrl("otte:sound/fire")).toBeUndefined();
  });
});
