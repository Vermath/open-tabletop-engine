import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tableSoundUrl } from "@open-tabletop/api-contracts/audio-cue";
import { movementRange, seedState, type AudioTrack, type Scene, type Token, type TokenMoveBatchResult, type VisionSnapshot } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { FileStateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const campaign = "/api/v1/campaigns/camp_demo";
const audio = campaign + "/audio";
const map = "/api/v1/scenes/scn_vault_entry";
const moves = map + "/tokens/move";

it.each(["sqlite", "json"])("restores the table mix, seat-specific proximity, visibility and checked moves from %s", async (format) => {
  const dir = mkdtempSync(join(tmpdir(), "otte-table-playback-"));
  const file = join(dir, "state." + format);
  const open = () => format === "json" ? new FileStateStore(file, { seedDemo: false }) : new SqliteStateStore(file, { seedDemo: false });
  const fixture = seedState();
  const hero = fixture.tokens[0]!;
  Object.assign(fixture.scenes[0]!, { width: 800, height: 500, gridSize: 50, gridType: "square",
    walls: [], fog: [], lights: [], difficultTerrain: [], visibilityMode: "fog" });
  Object.assign(hero, { width: 50, height: 50, x: 100, y: 100, visionRadius: 300, ownerUserIds: [player] });
  fixture.tokens = [hero];
  fixture.audioTracks = [];
  fixture.combats = [];
  let store = open();
  store.replace(fixture, { flush: true });
  const launch = () => buildApp({ store, requestLogStream: { write() {} } });
  let app = await launch();

  async function restart() {
    await app.close();
    store.close();
    store = open();
    app = await launch();
  }
  async function get<T>(url: string, user = player) {
    const reply = await app.inject({ url, headers: { "x-user-id": user } });
    expect(reply.statusCode, reply.body.slice(0, 200)).toBe(200);
    return reply.json<T>();
  }
  async function send<T>(url: string, user: string, payload: object, key: string = randomUUID()) {
    const reply = await app.inject({ method: url === map ? "PATCH" : "POST", url,
      headers: { "x-user-id": user, "idempotency-key": key }, payload });
    expect(reply.statusCode, reply.body.slice(0, 200)).toBe(200);
    return reply.json<T>();
  }
  const snapshot = () => get<{ tokens: Token[]; bundled: { audioTracks: AudioTrack[] } }>(campaign + "/snapshot");
  const vision = () => get<VisionSnapshot>(map + "/vision?includeTokens=true");
  try {
    const zones = [
      { sound: "stream", x: 275, y: 125, volume: .75, radius: 100, walls: "muffle" },
      { sound: "forge", x: 700, y: 450, volume: .9, radius: 80, walls: "block" },
    ];
    const sceneMix = [{ kind: "ambient", sound: "map", volume: .8 }, { kind: "music", sound: "harp", volume: .4 }];
    const scenePhases = [{ id: "low", name: "Low water", trigger: "At the first bell", daylight: "dusk",
      weather: { kind: "rain", intensity: 20 }, lights: [], fog: [], mix: sceneMix }];
    const scene = await send<Scene>(map, gm, { expectedUpdatedAt: (await get<Scene>(map, gm)).updatedAt, soundZones: zones, sceneMix, scenePhases });
    expect(await get<AudioTrack[]>(audio)).toHaveLength(0);
    const memory = await send<Scene>(map, gm, { expectedUpdatedAt: scene.updatedAt, mapMemory: { mode: "individual" } });
    await send(audio + "/cue", gm, {
      mode: "mix", expectedPlaying: [], layers: [{ sound: "map", volume: .8 }, { sound: "harp", volume: .4 }],
      scene: { sceneId: scene.id, expectedUpdatedAt: memory.updatedAt, expectedActiveSceneId: scene.id, activate: false, phaseId: "low" },
    });
    const active = await get<Scene>(map, gm);
    const before = await vision();
    expect(before.mapAmbience?.layers ?? []).toHaveLength(0);
    const settings = { budget: 30, dash: false, via: [] };
    const path = movementRange(active, hero, settings, before).routeTo({ x: 275, y: 125 })!;
    const command = { expectedSceneUpdatedAt: active.updatedAt,
      changes: [{ tokenId: hero.id, expectedUpdatedAt: hero.updatedAt, x: 250, y: 100 }],
      movementPlan: { ...settings, route: path.points, cost: path.cost } };
    const key = randomUUID();
    const result = await send<TokenMoveBatchResult>(moves, player, command, key);
    const reached = await vision();
    expect(reached.mapMemory?.mask).toBeDefined();
    expect(reached.mapAmbience?.layers).toEqual([{ sound: "stream", volume: .75 }]);
    const tracks = await get<AudioTrack[]>(audio);
    expect(tracks).toHaveLength(2);
    for (const sound of ["map", "harp"] as const) {
      expect(tracks.find((track) => track.url === tableSoundUrl(sound))).toMatchObject({ playing: true, startedAt: expect.any(String) });
    }

    await restart();
    expect((await get<Scene>(map, gm)).sceneMix).toEqual(sceneMix);
    expect((await get<Scene>(map)).sceneMix).toBeUndefined();
    expect((await get<Scene>(map)).scenePhases).toBeUndefined();
    expect(await get<Scene>(map, gm)).toMatchObject({ scenePhases, daylight: "dusk", weather: scenePhases[0]!.weather });
    expect((await get<Scene>(map, gm)).soundZones).toEqual(zones);
    expect((await get<Scene>(map)).soundZones).toBeUndefined();
    const restored = await snapshot();
    expect(restored.tokens).toMatchObject([{ id: hero.id, x: 250, y: 100 }]);
    expect(restored.bundled.audioTracks).toEqual(expect.arrayContaining(tracks));
    expect((await vision()).mapMemory).toEqual(reached.mapMemory);
    expect((await vision()).mapAmbience).toEqual(reached.mapAmbience);
    expect((await send<TokenMoveBatchResult>(moves, player, command, key)).undo).toEqual(result.undo);
    await send(moves, player, result.undo);
    await send(audio + "/cue", gm, {
      mode: "mix", layers: [], expectedPlaying: tracks.map(({ id, updatedAt }) => ({ trackId: id, expectedUpdatedAt: updatedAt })),
    });

    await restart();
    expect((await get<Scene>(map, gm)).sceneMix).toEqual(sceneMix);
    const stopped = await snapshot();
    expect(stopped.tokens).toMatchObject([{ id: hero.id, x: 100, y: 100 }]);
    expect(stopped.bundled.audioTracks).toEqual([]);
    expect((await vision()).mapAmbience).toBeUndefined();
    expect(await get<AudioTrack[]>(audio, gm)).toHaveLength(2);
  } finally {
    await app.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
