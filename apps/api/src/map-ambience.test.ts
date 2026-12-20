import { Socket } from "node:net";
import { tableSoundUrl } from "@open-tabletop/api-contracts/audio-cue";
import {
  createTimestamped, makeArchive, seedState, type Scene, type SceneSoundZone, type VisionSnapshot,
} from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { mergeArchive } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player", ranger = "usr_demo_ranger";
const map = "/api/v1/scenes/scn_vault_entry", campaign = "/api/v1/campaigns/camp_demo", audio = campaign + "/audio";
const stream: SceneSoundZone = { sound: "stream", x: 125, y: 225, radius: 200, volume: .8, walls: "muffle" };
const forge: SceneSoundZone = { sound: "forge", x: 625, y: 225, radius: 200, volume: .65, walls: "block" };
const silent: SceneSoundZone = { sound: "cave", x: 425, y: 400, radius: 40, volume: 1, walls: "ignore" };
const setup = [stream, forge, silent];
function fixture() {
  const state = seedState();
  state.users.push({ ...state.users.find((row) => row.id === player)!, id: ranger, email: "ranger@example.test" });
  state.members.push({ ...state.members.find((row) => row.userId === player)!, id: "mem_ranger", userId: ranger });
  state.organizationMembers.push({ ...state.organizationMembers.find((row) => row.userId === player)!, id: "orgmem_ranger", userId: ranger });
  Object.assign(state.scenes[0]!, { width: 800, height: 500, walls: [], fog: [], lights: [], gridSize: 50, visibilityMode: "fog" });
  const hero = state.tokens[0]!;
  Object.assign(hero, { x: 100, y: 200, width: 50, height: 50 });
  state.tokens.push(
    { ...hero, id: "scout", name: "Scout", actorId: undefined, ownerUserIds: [ranger], x: 600 },
    { ...hero, id: "smith", name: "Smith", actorId: undefined, ownerUserIds: [], x: 400, y: 375 },
    { ...hero, id: "unseen", name: "Secret", actorId: undefined, ownerUserIds: [player], x: 400, y: 375, hidden: true },
    { ...hero, id: "prop", name: "Prop", actorId: undefined, ownerUserIds: [player], x: 400, y: 375, layer: "gm" },
  );
  return state;
}

let app: Awaited<ReturnType<typeof buildApp>>;
let store: MemoryStateStore;
const scene = () => store.state.scenes[0]!;
const hero = () => store.state.tokens[0]!;
const get = (url: string, userId = player) => app.inject({ url, headers: { "x-user-id": userId } });
const command = (url: string, payload: object, userId = gm, method: "PATCH" | "POST" = "POST", key: string = crypto.randomUUID()) =>
  app.inject({ method, url, payload, headers: { "x-user-id": userId, "idempotency-key": key } });
const edit = (soundZones: unknown, userId = gm, key?: string) =>
  command(map, { expectedUpdatedAt: scene().updatedAt, soundZones }, userId, "PATCH", key);
const undo = (userId = gm) => command(map + "/undo", { expectedUpdatedAt: scene().updatedAt }, userId);
const mapTrack = () => store.state.audioTracks.find((track) => track.url === tableSoundUrl("map"))!;
const playing = () => store.state.audioTracks.filter((track) => track.playing).map((track) =>
  ({ trackId: track.id, expectedUpdatedAt: track.updatedAt }));
const cue = () => ({
  mode: "play", layers: [{ sound: "map", volume: .8 }], expectedPlaying: playing(),
  scene: { sceneId: scene().id, expectedUpdatedAt: scene().updatedAt, expectedActiveSceneId: scene().id, activate: false },
});
const play = async () => {
  const sent = await command(audio + "/cue", cue());
  expect(sent.statusCode, sent.body).toBe(200);
};
const view = async (userId = player) => {
  const response = await get(map + "/vision?includeTokens=true", userId);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<VisionSnapshot>().mapAmbience;
};
const hidden = (wire: string) => expect(wire).not.toMatch(/"soundZones"|"sceneEditHistory"|"sound":"cave"|"walls":"muffle"/);

describe("map ambience at the table", () => {
  beforeEach(async () => {
    store = new MemoryStateStore(fixture());
    app = await buildApp({ store, requestLogStream: { write() {} } });
    await app.ready();
  });
  afterEach(async () => { await app.close(); });

  it("keeps dormant sources private across reads, player preview, broadcasts and delegated edits", async () => {
    const socket = new Socket();
    const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + player, wsUpgradeContext(socket));
    const events: string[] = [];
    ws.on("message", (message: unknown) => { if (JSON.parse(String(message)).type === "scene.updated") events.push(String(message)); });
    try {
      const saved = await edit(setup);
      expect(saved.statusCode, saved.body).toBe(200);
      expect(saved.json<Scene>().soundZones).toEqual(setup);
      await expect.poll(() => events.length).toBe(1);
      hidden(events[0]!);
    } finally { ws.terminate(); socket.destroy(); }
    for (const response of [await get(map), await get(campaign + "/scenes"), await get(campaign + "/snapshot"),
      await get(map + "/player-preview?userId=" + player, gm), await get(campaign + "/table-display", gm)]) {
      expect(response.statusCode, response.body.slice(0, 140)).toBe(200);
      hidden(response.body);
      expect(response.body).not.toContain("mapAmbience");
    }
    expect(await view()).toBeUndefined();
    expect(await view(gm)).toBeUndefined();
    scene().permissions = { [player]: ["scene.update", "scene.read"] };
    expect((await edit([], player)).statusCode).toBe(403);
    expect((await undo(player)).statusCode).toBe(403);
    const approved = await command(map, { name: "New name", expectedUpdatedAt: scene().updatedAt }, player, "PATCH");
    expect(approved.statusCode, approved.body).toBe(200);
    hidden(approved.body);
    expect(scene().soundZones).toEqual(setup);
  });

  it("pins the reviewed live scene, preserves music and respects silence, cue replacement and Stop all", async () => {
    expect((await command(audio + "/cue", cue())).statusCode).toBe(400);
    const stale = cue();
    expect((await edit(setup)).statusCode).toBe(200);
    expect((await command(audio + "/cue", stale)).statusCode).toBe(409);
    expect((await command(audio + "/cue", { ...cue(), scene: undefined })).statusCode).toBe(400);
    expect((await command(audio + "/cue", cue(), player)).statusCode).toBe(403);
    const music = await command(audio + "/cue", { mode: "play", layers: [{ sound: "harp", volume: .5 }], expectedPlaying: [] });
    expect(music.statusCode, music.body).toBe(200);
    const ongoing = structuredClone(playing()[0]);
    await play();
    expect(playing()).toContainEqual(ongoing);
    expect(await view()).toEqual({ trackUpdatedAt: mapTrack().updatedAt, layers: [{ sound: "stream", volume: .8 }] });
    const replacement = await command(audio + "/cue", { mode: "play", layers: [{ sound: "fire", volume: .5 }], expectedPlaying: playing() });
    expect(replacement.statusCode, replacement.body).toBe(200);
    expect(await view()).toBeUndefined();
    const marker = mapTrack();
    const restart = await command("/api/v1/audio/" + marker.id, { expectedUpdatedAt: marker.updatedAt, playing: true }, gm, "PATCH");
    expect(restart.statusCode).toBe(400);
    await play();
    const stop = await command(audio + "/cue", { mode: "mix", layers: [], expectedPlaying: playing() });
    expect(stop.statusCode).toBe(200);
    expect(await view()).toBeUndefined();
    expect(playing()).toHaveLength(0);
    expect((await get(campaign + "/snapshot")).body).not.toMatch(/"mapAmbience"|otte:sound\/map/);
  });

  it("sends only an anonymous gain per audible instrument, even during combat and ownership changes", async () => {
    scene().soundZones = setup;
    hero().locked = true;
    const combat = createTimestamped("combat", {
      campaignId: scene().campaignId, active: true, round: 3, turnIndex: 1,
      combatants: [{ id: "a", tokenId: hero().id, name: "Hero", initiative: 14, defeated: false },
        { id: "b", tokenId: "scout", name: "Ranger", initiative: 9, defeated: false }],
    });
    store.state.combats.push(structuredClone(combat));
    await play();
    const brook = { sound: "stream", volume: .8 }, smithy = { sound: "forge", volume: .65 };
    expect((await view(gm))?.layers).toEqual([brook, smithy]);
    expect((await view(ranger))?.layers).toEqual([smithy]);
    expect((await view())?.layers).toEqual([brook]);
    const snapshot = await get(campaign + "/snapshot");
    const preview = await get(map + "/player-preview?userId=" + player, gm);
    const display = await get(campaign + "/table-display", gm);
    for (const response of [snapshot, preview, display, await get(audio)]) {
      expect(response.statusCode).toBe(200);
      hidden(response.body);
      expect(response.body).not.toContain('"sound":"forge"');
    }
    expect(snapshot.json().vision.mapAmbience).toEqual(await view());
    expect(preview.json().snapshot.vision.mapAmbience).toEqual(await view());
    expect(display.body).not.toContain("mapAmbience");
    expect(store.state.combats[0]).toEqual(combat);
    hero().ownerUserIds = [];
    expect((await view())?.layers).toEqual([brook]);
    hero().actorId = undefined;
    expect(await view()).toBeUndefined();
    store.state.members.find((row) => row.userId === ranger)!.role = "observer";
    expect(await view(ranger)).toBeUndefined();
    expect(await view(gm)).toBeUndefined();
  });

  it("uses committed movement, rechecks physical doors and supports undo, including clearing the last sound", async () => {
    scene().soundZones = [stream];
    await play();
    const move = async (x: number) => command(map + "/tokens/move", { expectedSceneUpdatedAt: scene().updatedAt,
      changes: [{ tokenId: hero().id, x, y: 200, expectedUpdatedAt: hero().updatedAt }] }, player);
    const moved = await move(200);
    expect(moved.statusCode, moved.body).toBe(200);
    expect((await view())?.layers).toEqual([{ sound: "stream", volume: .4 }]);
    scene().walls = [{ id: "door", x1: 175, y1: 100, x2: 175, y2: 400, blocksMovement: true, blocksVision: false, kind: "door", open: false }];
    expect((await view())?.layers).toEqual([{ sound: "stream", volume: .1 }]);
    const opened = await command(map + "/walls/door", { open: true, expectedUpdatedAt: scene().updatedAt }, gm, "PATCH");
    expect(opened.statusCode, opened.body).toBe(200);
    expect((await view())?.layers).toEqual([{ sound: "stream", volume: .4 }]);
    expect((await edit([])).statusCode).toBe(200);
    expect(await view()).toBeUndefined();
    expect((await undo()).statusCode).toBe(200);
    expect((await view())?.layers).toEqual([{ sound: "stream", volume: .4 }]);
    expect((await move(350)).statusCode).toBe(200);
    expect(await view()).toBeUndefined();
    expect((await move(100)).statusCode).toBe(200);
    expect((await view())?.layers).toEqual([{ sound: "stream", volume: .8 }]);
  });

  it("checks sound placement, replacement and archive history without disclosing the draft", async () => {
    const revision = scene().updatedAt;
    const missing = await app.inject({ method: "PATCH", url: map, payload: { soundZones: setup, expectedUpdatedAt: revision },
      headers: { "x-user-id": gm } });
    expect(missing.statusCode).toBe(400);
    expect((await command(map, { soundZones: setup }, gm, "PATCH")).statusCode).toBe(400);
    for (const invalid of [[{ ...stream, x: 1000 }], [...setup, { ...silent, url: "bad" }], Array(13).fill(stream),
      [{ ...stream, sound: "map" }], [{ ...stream, walls: "maybe" }]]) expect((await edit(invalid)).statusCode).toBe(400);
    expect((await edit(setup)).statusCode).toBe(200);
    const stale = await command(map, { soundZones: [], expectedUpdatedAt: revision }, gm, "PATCH");
    expect(stale.statusCode).toBe(409);
    expect(scene().soundZones).toEqual(setup);
    const crop = await command(map, { width: 400, expectedUpdatedAt: scene().updatedAt }, gm, "PATCH");
    expect(crop.statusCode).toBe(400);
    expect((await edit([forge])).statusCode).toBe(200);
    const history = structuredClone(scene().sceneEditHistory);
    const archive = makeArchive(store.state, scene().campaignId);
    const check = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 10_000_000 });
    expect(check()).toMatchObject({ ok: true });
    scene().soundZones = undefined;
    mergeArchive(store.state, structuredClone(archive));
    expect(scene().soundZones).toEqual([forge]);
    hidden((await get(map)).body);
    const archived = archive.data.scenes[0]!;
    archived.soundZones = [{ ...stream, radius: -1 }];
    expect(check()).toMatchObject({ ok: false });
    archived.soundZones = setup;
    archived.sceneEditHistory = history;
    expect(check()).toMatchObject({ ok: true });
    archived.sceneEditHistory!.at(-1)!.state.soundZones = [{ ...forge, x: -1 }];
    expect(check()).toMatchObject({ ok: false });
  });

  it("follows actual arrivals between linked floors without surfacing prepared copies", async () => {
    scene().soundZones = [stream];
    const cellar = { ...scene(), id: "cellar", name: "Hidden basement", active: false,
      soundZones: [{ ...forge, x: 425, radius: 400 }] };
    store.state.scenes.push(cellar);
    store.state.tokens.push({ ...hero(), id: "prepared", name: "Stand-in", sceneId: cellar.id, x: 400, actorId: undefined, ownerUserIds: [player] });
    const linkId = "paired-stairs";
    const entry = { x: 50, y: 150, width: 150, height: 150, label: "Steps down" };
    const pair = await command(map + "/levels", {
      action: "connect", linkId, audience: "players", kind: "stairs", entry, exit: { ...entry, x: 450, label: "Steps up" },
      destinationSceneId: cellar.id, expectedUpdatedAt: scene().updatedAt, expectedDestinationUpdatedAt: cellar.updatedAt,
    });
    expect(pair.statusCode, pair.body).toBe(200);
    await play();
    const downstairs = "/api/v1/scenes/" + cellar.id + "/vision";
    expect((await get(downstairs, gm)).json().mapAmbience).toBeUndefined();
    const crossed = await command(map + "/levels", { action: "travel", linkId, expectedUpdatedAt: scene().updatedAt,
      tokens: [{ id: hero().id, expectedUpdatedAt: hero().updatedAt }] }, player);
    expect(crossed.statusCode, crossed.body).toBe(200);
    const mix = (await get(downstairs)).json<VisionSnapshot>().mapAmbience;
    expect(mix?.layers[0]?.sound).toBe("forge");
    expect(mix?.layers[0]?.volume).toBeLessThan(forge.volume);
    expect(await view(gm)).toBeUndefined();
    expect((await get(downstairs, ranger)).statusCode).toBe(404);
  });
});
