import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeArchive, seedState, type FogPreset, type Scene } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const campaign = "/api/v1/campaigns/camp_demo";
const presets = campaign + "/fog-presets";
const destination = "/api/v1/scenes/scn_vault_entry";
const headers = (userId = gm, key: string = randomUUID()) => ({ "x-user-id": userId, "idempotency-key": key });
const original = { id: "fog_previous", x: 55, y: 75, radius: 15, hidden: false };
const sourceId = "scn_reusable_fog";
const oldRevision = "2025-01-01T11:00:00.000Z";

function fixture() {
  const state = seedState();
  const target = state.scenes.find(({ id }) => id === "scn_vault_entry")!;
  Object.assign(target, { width: 800, height: 500, fog: [original], fogHistory: [] });
  const source: Scene = {
    ...structuredClone(target), id: sourceId, name: "Vault draft", active: false, updatedAt: oldRevision,
    fog: [
      { ...original, id: "fog_discarded", hidden: true },
      { id: "fog_gallery", x: 520, y: 240, radius: 0, mode: "reveal", shape: "polygon", hidden: false,
        points: [{ x: 250, y: 200 }, { x: 740, y: 100 }, { x: 570, y: 420 }] },
      { id: "fog_box", x: 500, y: 230, radius: 40, mode: "hide", shape: "circle", hidden: false },
    ]
  };
  state.scenes.push(source);
  return { state, target, source };
}

it("retains independently named copies after deleting their source, restart, application and undo", async () => {
  const directory = mkdtempSync(join(tmpdir(), "otte-fog-"));
  const open = () => new SqliteStateStore(join(directory, "fog.sqlite"), { seedDemo: false });
  const { state, target, source } = fixture();
  let store = open();
  store.replace(state, { flush: true });
  const launch = () => buildApp({ store, requestLogStream: { write() {} } });
  let app = await launch();

  async function restart() {
    await app.close();
    store.close();
    store = open();
    app = await launch();
  }
  async function save(scene: Scene, name: string) {
    const response = await app.inject({ method: "POST", url: presets, headers: headers(),
      payload: { name, sceneId: scene.id, expectedSceneUpdatedAt: scene.updatedAt } });
    expect(response.statusCode, response.body).toBe(200);
    return response.json<FogPreset>();
  }
  try {
    const first = await save(target, "Survey");
    const second = await save(source, "Behind the throne");
    const regions = source.fog.slice(1).map(({ id: _id, ...region }) => region);
    expect(second.regions).toEqual(regions);
    const deleted = await app.inject({ method: "DELETE", url: "/api/v1/scenes/" + sourceId +
      "?expectedUpdatedAt=" + encodeURIComponent(source.updatedAt), headers: headers() });
    expect(deleted.statusCode, deleted.body).toBe(200);

    await restart();
    const list = (await app.inject({ url: presets, headers: headers() })).json<FogPreset[]>();
    expect(list.find((p) => p.id === first.id)).toEqual(first);
    const copy = list.find((p) => p.id === second.id)!;
    expect(copy).toMatchObject({ name: second.name, regions });
    expect(copy.sourceSceneId).toBeUndefined();
    expect(copy.updatedAt > second.updatedAt).toBe(true);
    expect(makeArchive(store.state, "camp_demo").data.fogPresets).toContainEqual(copy);
    expect((await app.inject({ url: presets, headers: headers(player) })).statusCode).toBe(403);
    const snapshot = await app.inject({ url: campaign + "/snapshot", headers: headers(player) });
    expect(snapshot.statusCode).toBe(200);
    expect(snapshot.json().fogPresets).toEqual([]);
    expect(snapshot.body).not.toContain(second.name);

    const apply = (preset: FogPreset, userId = gm, key: string = randomUUID()) => app.inject({
      method: "POST", url: destination + "/fog/apply-preset", headers: headers(userId, key),
      payload: { expectedUpdatedAt: target.updatedAt, presetId: preset.id, expectedPresetUpdatedAt: preset.updatedAt, mode: "replace" }
    });
    expect((await apply(copy, player)).statusCode).toBe(403);
    const stale = await apply(second);
    expect(stale.statusCode, stale.body).toBe(409);
    expect(stale.json()).toMatchObject({ resourceType: "fog_preset", code: "stale_write" });
    const key = randomUUID();
    const response = await apply(copy, gm, key);
    expect(response.statusCode, response.body).toBe(200);
    const applied = response.json<Scene>();
    expect(applied.fog.map(({ id: _id, ...region }) => region)).toEqual(regions);
    expect(applied.fog.every(({ id }) => id.startsWith("fog_") && !source.fog.some((old) => old.id === id))).toBe(true);
    expect(applied.fogHistory?.map((entry) => entry.action)).toEqual(["delete", "create", "create"]);

    await restart();
    expect((await apply(copy, gm, key)).headers["idempotency-replayed"]).toBe("true");
    expect(store.state.scenes.find((scene) => scene.id === target.id)?.fog).toEqual(applied.fog);
    const member = store.state.members.find((row) => row.userId === player)!;
    member.role = "assistant_gm";
    const undo = (userId: string) => app.inject({ method: "POST", url: destination + "/undo", headers: headers(userId),
      payload: { expectedUpdatedAt: applied.updatedAt } });
    expect((await undo(player)).statusCode).toBe(403);
    expect((await app.inject({ method: "PATCH", url: destination, headers: headers(player),
      payload: { expectedUpdatedAt: applied.updatedAt, fog: [] } })).statusCode).toBe(403);
    const restored = await undo(gm);
    expect(restored.statusCode, restored.body).toBe(200);
    expect(restored.json().fog).toEqual([original]);
    expect((await app.inject({ method: "DELETE", url: presets + "/" + copy.id +
      "?expectedUpdatedAt=" + encodeURIComponent(copy.updatedAt), headers: headers() })).statusCode).toBe(200);
    await restart();
    expect(store.state.fogPresets).toEqual([first]);
    expect(store.state.scenes.find((scene) => scene.id === target.id)?.fog).toEqual([original]);
  } finally {
    await app.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("broadcasts only a private refresh and rejects clipping before changing any part of a map", async () => {
  const { state, source, target } = fixture();
  target.width = 650;
  const store = new MemoryStateStore(state);
  const app = await buildApp({ store, requestLogStream: { write() {} } });
  await app.ready();
  const watch = async (userId: string) => {
    const socket = new Socket();
    const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + userId, wsUpgradeContext(socket));
    const events: string[] = [];
    ws.on("message", (raw: unknown) => {
      if (JSON.parse(String(raw)).type === "fogPresets.updated") events.push(String(raw));
    });
    return { events, close() { ws.terminate(); socket.destroy(); } };
  };
  const gmTab = await watch(gm);
  const playerTab = await watch(player);
  try {
    const before = structuredClone(target);
    const name = "Ambush on the landing";
    const response = await app.inject({ method: "POST", url: presets, headers: headers(),
      payload: { name, sceneId: source.id, expectedSceneUpdatedAt: source.updatedAt } });
    expect(response.statusCode, response.body).toBe(200);
    const preset = response.json<FogPreset>();
    for (const mode of ["replace", "append"]) {
      const result = await app.inject({ method: "POST", url: destination + "/fog/apply-preset", headers: headers(),
        payload: { expectedUpdatedAt: target.updatedAt, presetId: preset.id, mode } });
      expect(result.statusCode, result.body).toBe(400);
      expect(result.body).toContain("do not fit");
      expect(store.state.scenes.find(({ id }) => id === target.id)).toEqual(before);
    }
    const deleted = await app.inject({ method: "DELETE", url: presets + "/" + preset.id +
      "?expectedUpdatedAt=" + encodeURIComponent(preset.updatedAt), headers: headers() });
    expect(deleted.statusCode, deleted.body).toBe(200);
    await expect.poll(() => gmTab.events.length).toBe(2);
    expect(playerTab.events).toEqual([]);
    for (const event of gmTab.events) {
      expect(JSON.parse(event).payload).toEqual({ refreshRequired: true });
      expect(event).not.toContain(name);
      expect(event).not.toContain(preset.id);
    }
  } finally {
    gmTab.close();
    playerTab.close();
    await app.close();
  }
});
