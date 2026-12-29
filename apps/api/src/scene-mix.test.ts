import { Socket } from "node:net";
import { tableSoundUrl, type SceneMixLayer, type ScenePhase } from "@open-tabletop/api-contracts/audio-cue";
import { createTimestamped, makeArchive, seedState, type AudioTrack, type Scene } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { archiveForExportScope, archiveForImportScope, archiveWithRegeneratedIds, mergeArchive } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { prepareSceneDuplication } from "./scene-duplication.js";
import { reviewSceneMixImport } from "./scene-mix.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", partner = "usr_conductor", player = "usr_demo_player";
const campaignId = "camp_demo";
const campaign = "/api/v1/campaigns/" + campaignId, map = "/api/v1/scenes/scn_vault_entry";
const solo: SceneMixLayer[] = [{ kind: "music", sound: "choir", volume: .45 }];
const prepared: SceneMixLayer[] = [...solo, { kind: "ambient", trackId: "aud_hollow", volume: .72 }];
const original: AudioTrack = createTimestamped("aud", {
  id: "aud_hollow", campaignId, name: "Private cavern", url: "/api/v1/assets/cavern/blob", createdBy: gm,
  kind: "ambient", volume: .8, playing: false, loop: true,
});

let app: Awaited<ReturnType<typeof buildApp>>;
let store: MemoryStateStore;
const scene = () => store.state.scenes[0]!;
const source = () => store.state.audioTracks[0]!;
const get = (url: string, userId = player) => app.inject({ url, headers: { "x-user-id": userId } });
const send = (url: string, payload: object, userId = gm, method: "PATCH" | "POST" = "POST", key: string = crypto.randomUUID()) =>
  app.inject({ method, url, payload, headers: { "x-user-id": userId, "idempotency-key": "mix-" + key } });
const edit = (sceneMix: unknown, userId = gm) => send(map, { expectedUpdatedAt: scene().updatedAt, sceneMix }, userId, "PATCH");
const undo = (userId = gm) => send(map + "/undo", { expectedUpdatedAt: scene().updatedAt }, userId);
const hidden = (wire: string) => expect(wire).not.toMatch(/"sceneMix"|"scenePhases"|hidden bell|"sceneEditHistory"|"sound":"choir"/);
const playing = () => store.state.audioTracks.filter((track) => track.playing);
const play = () => ({
  mode: "mix", expectedPlaying: [], layers: [{ sound: "choir", volume: .45 },
    { trackId: source().id, expectedUpdatedAt: source().updatedAt, volume: .72 }],
  scene: { sceneId: scene().id, expectedActiveSceneId: scene().id, expectedUpdatedAt: scene().updatedAt, activate: false },
});

const tide: ScenePhase = {
  id: "tide", name: "Tide comes in", trigger: "After the hidden bell rings", daylight: "night",
  weather: { kind: "storm", intensity: 70 }, lights: [{ id: "flame", x: 60, y: 70, radius: 20, color: "#ffaa00" }],
  fog: [{ id: "shroud", x: 80, y: 80, radius: 40, hidden: false, mode: "reveal" }], mix: prepared,
};
const dawn: ScenePhase = { id: "dawn", name: "Dawn", trigger: "At rest", daylight: "day", weather: null, lights: [], fog: [], mix: [] };
const savePhases = (scenePhases: unknown, userId = gm) => send(map, { expectedUpdatedAt: scene().updatedAt, scenePhases }, userId, "PATCH");
const cue = campaign + "/audio/cue";
const phaseCue = () => {
  const command = play();
  return { ...command, scene: { ...command.scene, phaseId: tide.id } };
};

describe("GM-prepared scene mix", () => {
  beforeEach(async () => {
    const state = seedState();
    state.users.push({ ...state.users.find((row) => row.id === player)!, id: partner, email: "conductor@example.test" });
    state.members.push({ ...state.members.find((row) => row.userId === player)!, id: "mem_conductor", userId: partner, role: "gm" });
    state.organizationMembers.push({ ...state.organizationMembers.find((row) => row.userId === player)!, id: "orgmem_conductor", userId: partner });
    state.audioTracks = [structuredClone(original), { ...original, id: "aud_extra", name: "Other", url: "/audio/other.wav" }];
    state.assets.push(createTimestamped("asset", {
      id: "cavern", campaignId, name: "Cavern", url: original.url, mimeType: "audio/wav", sizeBytes: 64,
    }));
    store = new MemoryStateStore(state);
    app = await buildApp({ store, requestLogStream: { write() {} } });
    await app.ready();
  });
  afterEach(async () => { await app.close(); });

  it("changes only phase-controlled lights and fog, weather, daylight and sound together and leaves later fog strokes alone", async () => {
    const lamp = { id: "manualLamp", x: 40, y: 60, radius: 20, color: "#00aaff" };
    const blind = { id: "manualFog", x: 80, y: 80, radius: 10, hidden: false, mode: "hide" as const };
    const walls = structuredClone(scene().walls);
    Object.assign(scene(), { lights: [lamp], fog: [blind], daylight: "day" });
    expect((await savePhases([tide, dawn])).statusCode).toBe(200);
    expect(scene().fog).toEqual([blind]);
    expect(playing()).toHaveLength(0);
    const command = phaseCue();
    command.layers.reverse();
    const result = await send(cue, command, partner, "POST", "bell");
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json()).toMatchObject({ playing: 2, activated: false, weatherChanged: true });
    expect(scene().updatedAt).not.toBe(command.scene.expectedUpdatedAt);
    expect(scene().lights).toEqual([...tide.lights, lamp]);
    expect(scene().fog).toEqual([...tide.fog, blind]);
    expect(scene().weather).toEqual(tide.weather);
    expect(scene().daylight).toBe("night");
    expect(scene().walls).toEqual(walls);
    expect(scene().sceneEditHistory?.at(-1)?.fogAfterHash).toBeTruthy();
    expect((await send(cue, command, partner, "POST", "bell")).headers["idempotency-replayed"]).toBe("true");
    expect(scene().sceneEditHistory).toHaveLength(2);
    expect(scene().lights[0]).not.toBe(scene().scenePhases![0]!.lights[0]);
    const silence = { ...phaseCue(), expectedPlaying: playing().map(({ id, updatedAt }) => ({ trackId: id, expectedUpdatedAt: updatedAt })),
      layers: [], scene: { ...phaseCue().scene, phaseId: dawn.id } };
    expect((await send(cue, silence)).statusCode).toBe(200);
    expect(playing()).toHaveLength(0);
    expect(scene().lights).toEqual([lamp]);
    expect(scene().fog).toEqual([blind]);
    expect(scene().weather).toBeUndefined();
    expect(scene().daylight).toBe("day");
    expect((await undo()).statusCode).toBe(200);
    expect(scene().fog).toEqual([...tide.fog, blind]);
    expect(scene().lights).toEqual([...tide.lights, lamp]);
    expect(playing()).toHaveLength(0);
    scene().fog.push({ ...blind, id: "laterFog", x: 300 });
    expect((await undo()).statusCode).toBe(409);
  });

  it("rejects invalid phase definitions, stale or mismatched cues and over-budget lighting before any playback", async () => {
    for (const bad of [
      [tide, tide], Array.from({ length: 17 }, (_, i) => ({ ...tide, id: String(i) })),
      [{ ...tide, trigger: "  " }], [{ ...tide, name: "a".repeat(73) }], [{ ...tide, extra: true }],
      [{ ...tide, mix: [{ kind: "music", trackId: original.id, volume: .5 }] }],
      [{ ...tide, lights: [{ ...tide.lights[0], x: -1 }] }], [{ ...tide, fog: [null] }],
      [{ ...tide, fog: [{ ...tide.fog[0], shape: "polygon", points: [] }] }],
    ]) expect((await savePhases(bad)).statusCode).toBe(400);
    expect((await savePhases([tide, dawn])).statusCode).toBe(200);
    expect((await savePhases([], player)).statusCode).toBe(403);
    const command = phaseCue();
    const before = structuredClone(scene());
    for (const wrong of [
      { ...command, mode: "play" }, { ...command, layers: [] },
      { ...command, layers: command.layers.map((layer) => ({ ...layer, volume: .1 })) },
      { ...command, layers: [command.layers[0], { ...command.layers[1], expectedUpdatedAt: "2022-01-01T00:00:00Z" }] },
      ...[{ phaseId: "missing" }, { activate: true }, { weather: null }, { expectedActiveSceneId: "gone" },
        { expectedUpdatedAt: "2022-01-01T00:00:00Z" }].map((values) => ({ ...command, scene: { ...command.scene, ...values } })),
    ]) expect([400, 409]).toContain((await send(cue, wrong)).statusCode);
    expect((await send(cue, command, player)).statusCode).toBe(403);
    expect(scene()).toEqual(before);
    const lights = Array.from({ length: 256 }, (_, i) => ({ ...tide.lights[0]!, id: "later" + i, shadows: false }));
    expect((await send(map, { lights, expectedUpdatedAt: scene().updatedAt }, gm, "PATCH")).statusCode).toBe(200);
    expect((await send(cue, phaseCue())).statusCode).toBe(422);
    expect(scene().lights).toHaveLength(256);
    expect(playing()).toHaveLength(0);
  });

  it("preserves phase-only audio dependencies across duplication, export, archive copy and clear/undo", async () => {
    scene().fog = structuredClone(tide.fog);
    scene().lights = structuredClone(tide.lights);
    expect((await savePhases([tide])).statusCode).toBe(200);
    const library = "/api/v1/audio/" + original.id;
    expect((await send(library, { kind: "music", expectedUpdatedAt: source().updatedAt }, gm, "PATCH")).statusCode).toBe(409);
    const copy = prepareSceneDuplication(store.state, campaignId, {
      expectedUpdatedAt: store.state.campaigns[0]!.updatedAt, operationId: "phase-copy",
      sources: [{ sceneId: scene().id, expectedUpdatedAt: scene().updatedAt }],
    }).scenes[0]!;
    expect(copy.scenePhases![0]!.fog).toEqual(copy.fog);
    expect(copy.scenePhases![0]!.lights).toEqual(copy.lights);
    expect(copy.lights[0]!.id).not.toBe(tide.lights[0]!.id);
    const archive = makeArchive(store.state, campaignId);
    const result = archiveForExportScope(archive, { scope: "selected_collections", collections: ["scenes"], version: "0.2.0", redaction: "portable" });
    if (!result.ok) throw new Error(result.error);
    const independent = archiveWithRegeneratedIds(result.archive, { userId: gm, organizationId: "org_demo", independent: true });
    const check = () => validateCampaignArchiveShape(independent, { maxAssetBytes: 10_000_000 });
    expect(check()).toMatchObject({ ok: true });
    expect(independent.data.audioTracks).toHaveLength(1);
    const trackId = independent.data.audioTracks[0]!.id;
    expect(trackId).not.toBe(original.id);
    const entry = independent.data.scenes.find((row) => row.scenePhases?.length)!;
    expect(entry.scenePhases![0]!.mix[1]).toMatchObject({ trackId });
    entry.scenePhases![0]!.mix[1] = { kind: "ambient", volume: .5, trackId: "wrong" };
    expect(check()).toMatchObject({ ok: false });
    expect((await savePhases([])).statusCode).toBe(200);
    expect(scene().scenePhases).toBeUndefined();
    const historyOnly = makeArchive(store.state, campaignId);
    expect(reviewSceneMixImport(store, player, historyOnly)).toBe("forbidden");
    expect((await undo()).json<Scene>().scenePhases).toEqual([tide]);
  });

  it("shares prep with a second GM and hides it from all player views, delegated edits and replay after demotion", async () => {
    const message = { expectedUpdatedAt: scene().updatedAt, sceneMix: prepared, scenePhases: [tide] };
    const save = () => send(map, message, partner, "PATCH", "conduct");
    const socket = new Socket();
    const ws = await app.injectWS("/api/v1/realtime?campaignId=" + campaignId + "&userId=" + player, wsUpgradeContext(socket));
    const events: string[] = [];
    ws.on("message", (body: unknown) => { if (JSON.parse(String(body)).type === "scene.updated") events.push(String(body)); });
    try {
      const first = await save();
      expect(first.statusCode, first.body).toBe(200);
      expect(first.json<Scene>().sceneMix).toEqual(prepared);
      expect(first.json<Scene>().scenePhases).toEqual([tide]);
      const replay = await save();
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json<Scene>().sceneMix).toEqual(prepared);
      expect(scene().sceneEditHistory).toHaveLength(1);
      await expect.poll(() => events.length).toBe(1);
      hidden(events[0]!);
    } finally { ws.terminate(); socket.destroy(); }
    expect((await get(map, gm)).json<Scene>().sceneMix).toEqual(prepared);
    expect(playing()).toHaveLength(0);
    for (const response of [await get(map), await get(campaign + "/scenes"), await get(campaign + "/snapshot"),
      await get(map + "/player-preview?userId=" + player, gm), await get(campaign + "/table-display", gm)]) {
      expect(response.statusCode, response.body.slice(0, 144)).toBe(200);
      hidden(response.body);
      expect(response.body).not.toMatch(/aud_hollow|Private cavern/);
    }
    const co = store.state.members.find((seat) => seat.userId === partner)!;
    co.role = "assistant_gm";
    store.state.permissionGrants.push(createTimestamped("grant", {
      campaignId, subjectType: "user", subjectId: partner, permissions: ["campaign.update", "token.reveal"],
    }));
    expect((await send(cue, phaseCue(), partner)).statusCode).toBe(403);
    const retry = await save();
    expect([403, 409]).toContain(retry.statusCode);
    expect(retry.headers["idempotency-replayed"]).toBeUndefined();
    hidden(retry.body);
    hidden((await get(map, partner)).body);
    expect((await edit([], partner)).statusCode).toBe(403);
    expect((await get(campaign + "/export", partner)).statusCode).toBe(403);
    scene().permissions = { [player]: ["scene.update", "scene.read"] };
    expect((await edit([], player)).statusCode).toBe(403);
    expect((await undo(player)).statusCode).toBe(403);
    const rename = { name: "A hall", expectedUpdatedAt: scene().updatedAt };
    for (let i = 0; i < 2; i++) {
      const result = await send(map, rename, player, "PATCH", "rename");
      expect(result.statusCode, result.body).toBe(200);
      hidden(result.body);
    }
    expect(scene().sceneMix).toEqual(prepared);
  });

  it("keeps revisions, playback, clearing and undo independent including when a source has been retired", async () => {
    const previous = scene().updatedAt;
    expect((await send(map, { sceneMix: solo }, gm, "PATCH")).statusCode).toBe(400);
    expect((await app.inject({ url: map, method: "PATCH", payload: { sceneMix: solo, expectedUpdatedAt: previous },
      headers: { "x-user-id": gm } })).statusCode).toBe(400);
    expect((await edit(prepared)).statusCode).toBe(200);
    expect((await send(map, { sceneMix: [], expectedUpdatedAt: previous }, partner, "PATCH")).statusCode).toBe(409);
    const stale = play();
    expect((await edit(solo)).statusCode).toBe(200);
    const endpoint = campaign + "/audio/cue";
    expect((await send(endpoint, stale)).statusCode).toBe(409);
    expect((await undo(partner)).json<Scene>().sceneMix).toEqual(prepared);
    const oldTrack = play();
    const track = "/api/v1/audio/" + original.id;
    const remove = () => app.inject({ method: "DELETE", url: track, query: { expectedUpdatedAt: source().updatedAt },
      headers: { "x-user-id": gm, "idempotency-key": crypto.randomUUID() } });
    expect((await send(track, { kind: "music", expectedUpdatedAt: source().updatedAt }, gm, "PATCH")).statusCode).toBe(409);
    expect((await remove()).statusCode).toBe(409);
    expect((await send(track, { name: "Ice cavern", expectedUpdatedAt: source().updatedAt }, gm, "PATCH")).statusCode).toBe(200);
    expect((await send(endpoint, oldTrack)).statusCode).toBe(409);
    expect(playing()).toHaveLength(0);
    const approved = play();
    const start = () => send(endpoint, approved, partner, "POST", "concert");
    const result = await start();
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json()).toMatchObject({ playing: 2, activated: false, weatherChanged: false });
    const started = structuredClone(playing());
    expect((await start()).headers["idempotency-replayed"]).toBe("true");
    expect((await edit([])).json<Scene>().sceneMix).toBeUndefined();
    expect(playing()).toEqual(started);
    expect((await undo()).json<Scene>().sceneMix).toEqual(prepared);
    expect(playing()).toEqual(started);
    expect((await edit([])).statusCode).toBe(200);
    expect((await remove()).statusCode).toBe(200);
    expect((await undo()).statusCode).toBe(409);
    expect(scene().sceneMix).toBeUndefined();
  });

  it("requires matching campaign sources, denies extra private fields and accepts a guarded setup on scene creation", async () => {
    store.state.audioTracks.push({ ...original, id: "elsewhere", campaignId: "other" },
      { ...original, id: "builtin", url: tableSoundUrl("wind") });
    const layer = prepared[1]!;
    for (const invalid of [
      null, [...solo, ...solo], [{ ...layer, url: original.url }], [{ ...layer, name: "Do not publish" }],
      [{ ...layer, trackId: "elsewhere" }], [{ ...layer, trackId: "builtin" }], [{ ...layer, trackId: "missing" }],
      [{ ...layer, volume: 3 }], [{ ...layer, kind: "music" }], [{ kind: "music", sound: "fire", volume: .2 }],
    ]) {
      const result = await edit(invalid);
      expect(result.statusCode, result.body).toBe(400);
    }
    const asset = store.state.assets.find((row) => row.id === "cavern")!;
    asset.lifecycle = { status: "deleted" };
    expect((await edit(prepared)).statusCode).toBe(400);
    delete asset.lifecycle;
    const body = { name: "The hollow", sceneMix: prepared, expectedUpdatedAt: store.state.campaigns[0]!.updatedAt };
    const added = await send(campaign + "/scenes", body, partner);
    expect(added.statusCode, added.body).toBe(200);
    expect(added.json<Scene>().sceneMix).toEqual(prepared);
    expect(playing()).toHaveLength(0);
  });

  it("packages only required tracks and files with selected maps and remaps both on copy", async () => {
    expect((await edit(prepared)).statusCode).toBe(200);
    const world = createTimestamped("world", { campaignId, name: "The north", description: "Highlands" });
    store.state.worlds.push(world);
    scene().worldId = world.id;
    Object.assign(source(), { playing: true, startedAt: source().updatedAt });
    const archive = makeArchive(store.state, campaignId);
    const check = (candidate = archive) => validateCampaignArchiveShape(candidate, { maxAssetBytes: 10_000_000 });
    expect(check()).toMatchObject({ ok: true });
    for (const scope of ["world", "selected_collections"] as const) {
      const result = archiveForExportScope(archive, { scope, scopeId: world.id, collections: ["scenes"], version: "0.2.0", redaction: "portable" });
      if (!result.ok) throw new Error(result.error);
      const selected = result.archive;
      expect(selected.data.audioTracks).toMatchObject([{ id: source().id, playing: false }]);
      expect(selected.data.audioTracks[0]!.startedAt).toBeUndefined();
      expect(selected.data.assets.map((row) => row.id)).toContain("cavern");
      expect(check(selected)).toMatchObject({ ok: true });
      const copy = archiveWithRegeneratedIds(selected, { userId: gm, organizationId: "org_demo", independent: true });
      expect(check(copy)).toMatchObject({ ok: true });
      const track = copy.data.audioTracks[0]!;
      const asset = copy.data.assets.find((row) => row.name === "Cavern")!;
      expect(track.id).not.toBe(source().id);
      expect(track.url).toBe("/api/v1/assets/" + asset.id + "/blob");
      expect(copy.data.scenes[0]!.sceneMix).toEqual([...solo, { kind: "ambient", trackId: track.id, volume: .72 }]);
    }
    expect(archive.data.audioTracks[0]!.playing).toBe(true);
    const musicOnly = archiveForImportScope(structuredClone(archive), "selected_collections", ["audioTracks"]);
    expect(reviewSceneMixImport(store, gm, musicOnly)).toBeUndefined();
    musicOnly.data.audioTracks[0]!.kind = "sfx";
    expect(reviewSceneMixImport(store, gm, musicOnly)).toBe("invalid");
    const mapsOnly = archiveForImportScope(structuredClone(archive), "selected_collections", ["scenes"]);
    expect(reviewSceneMixImport(store, gm, mapsOnly)).toBeUndefined();
    expect(reviewSceneMixImport(store, player, mapsOnly)).toBe("forbidden");
    delete mapsOnly.data.scenes[0]!.sceneMix;
    expect(reviewSceneMixImport(store, player, mapsOnly)).toBe("forbidden");
    scene().sceneMix = undefined;
    mergeArchive(store.state, structuredClone(archive));
    expect(scene().sceneMix).toEqual(prepared);
    hidden((await get(map)).body);
    const track = archive.data.audioTracks[0]!;
    track.kind = "music";
    expect(check()).toMatchObject({ ok: false });
    track.kind = "ambient";
    track.url = "/api/v1/assets/missing/blob";
    expect(check()).toMatchObject({ ok: false });
    track.url = original.url;
    archive.data.scenes[0]!.sceneMix = [...solo, ...solo];
    expect(check()).toMatchObject({ ok: false });
  });
});
