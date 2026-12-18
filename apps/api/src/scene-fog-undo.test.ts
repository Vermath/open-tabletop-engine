import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeArchive, seedState, type FogRegion } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { changedFogHash } from "./scene-fog-undo.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore, type StateStore } from "./store.js";

const map = "/api/v1/scenes/scn_vault_entry";
const gm = "usr_demo_gm";
const player = "usr_demo_player";
const circle: FogRegion = { id: "open", x: 400, y: 300, radius: 160, hidden: false };
const hide = { shape: "brush", mode: "hide", brushRadius: 30, points: [{ x: 350, y: 300 }, { x: 450, y: 300 }] };
const light = { x: 400, y: 300, radius: 80, color: "#ffeebb" };
const launch = (store: StateStore) => buildApp({ store, requestLogStream: { write() {} } });

function initial() {
  const state = seedState();
  Object.assign(state.scenes[0]!, { lights: [], fog: [], walls: [], visibilityMode: "fog" });
  return state;
}

function actions(app: Awaited<ReturnType<typeof buildApp>>, store: StateStore) {
  const scene = () => store.state.scenes[0]!;
  const write = async (path: string, payload: Record<string, unknown> = {}, status = 200, userId = gm) => {
    const result = await app.inject({
      url: map + path, method: path ? "POST" : "PATCH",
      headers: { "x-user-id": userId, "idempotency-key": randomUUID() },
      payload: { expectedUpdatedAt: scene().updatedAt, ...payload }
    });
    expect(result.statusCode, result.body).toBe(status);
    return result;
  };
  const visible = async () => {
    const result = await app.inject({ url: map + "/vision/sample?x=400&y=300", headers: { "x-user-id": player } });
    expect(result.statusCode, result.body).toBe(200);
    return result.json<{ visible: boolean }>().visible;
  };
  return { scene, write, visible };
}

it("keeps the player's room concealed through a restart and light undo until a separate fog undo", async () => {
  const directory = mkdtempSync(join(tmpdir(), "otte-fog-history-"));
  const open = () => new SqliteStateStore(join(directory, "scene.sqlite"), { seedDemo: false });
  let store = open();
  store.replace(initial(), { flush: true });
  let app = await launch(store);
  try {
    const first = actions(app, store);
    await first.write("/lights", light);
    expect(await first.visible()).toBe(true);
    await first.write("/fog", hide);
    const painted = structuredClone(first.scene().fog);
    expect(await first.visible()).toBe(false);
    await app.close();
    store.close();
    store = open();
    app = await launch(store);
    const { scene, write, visible } = actions(app, store);
    await write("/undo");
    expect(scene().lights).toEqual([]);
    expect(scene().fog).toEqual(painted);
    expect(await visible()).toBe(false);
    await write("/fog/undo");
    expect(scene().fog).toEqual([]);
    expect(await visible()).toBe(true);
  } finally {
    await app.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("scene edit and fog histories", () => {
  let store: MemoryStateStore;
  let app: Awaited<ReturnType<typeof buildApp>>;
  beforeEach(async () => {
    store = new MemoryStateStore(initial());
    app = await launch(store);
  });
  afterEach(async () => { await app.close(); });

  it("does not resurrect a stroke that was undone after saving a light", async () => {
    const { scene, write, visible } = actions(app, store);
    await write("/fog", hide);
    await write("/lights", light);
    await write("/fog/undo");
    await write("/undo");
    expect(scene().fog).toEqual([]);
    expect(await visible()).toBe(true);
  });

  it("allows an assistant to undo a light but reserves an actual fog replacement for the GM", async () => {
    const { scene, write } = actions(app, store);
    store.state.members.find((member) => member.userId === player)!.role = "assistant_gm";
    await write("/lights", light);
    await write("/fog", hide);
    const secret = structuredClone(scene().fog);
    await write("/undo", {}, 200, player);
    expect(scene().lights).toEqual([]);
    expect(scene().fog).toEqual(secret);
    await write("", { fog: [] });
    await write("/undo", {}, 403, player);
    expect(scene().fog).toEqual([]);
    await write("/undo");
    expect(scene().fog).toEqual(secret);
  });

  it.each(["append", "replace"])("guards preset %s until later strokes have been undone", async (mode) => {
    const { scene, write, visible } = actions(app, store);
    const preset = { id: "gallery", name: "Gallery", campaignId: scene().campaignId, metadata: {},
      createdAt: scene().createdAt, updatedAt: scene().updatedAt, regions: [circle] };
    store.state.fogPresets.push(preset);
    const previous = [{ ...circle, id: "old", x: 100, y: 100 }];
    scene().fog = structuredClone(previous);
    await write("/fog/apply-preset", { presetId: preset.id, expectedPresetUpdatedAt: preset.updatedAt, mode });
    expect(await visible()).toBe(true);
    await write("/fog", hide);
    const before = structuredClone(scene());
    expect((await write("/undo", {}, 409)).body).toContain("Undo fog");
    expect(scene()).toEqual(before);
    expect(await visible()).toBe(false);
    await write("/fog/undo");
    await write("/undo");
    expect(scene().fog).toEqual(previous);
  });

  it("distinguishes a real replacement from a save of equivalent regions, including on old saves", async () => {
    const { scene, write } = actions(app, store);
    await write("", { fog: [circle] });
    const replacement = scene().sceneEditHistory!.at(-1)!;
    expect(replacement.fogAfterHash).toMatch(/^[a-f0-9]{64}$/);
    const same = { ...circle, id: "copy", mode: "reveal", shape: "circle" };
    await write("", { name: "Renamed", fog: [same] });
    expect(scene().sceneEditHistory!.at(-1)!.fogAfterHash).toBeUndefined();
    await write("/fog", hide);
    const fog = structuredClone(scene().fog);
    await write("/undo");
    expect(scene().fog).toEqual(fog);
    expect((await write("/undo", {}, 409)).body).toContain("Undo fog");
    // Legacy snapshots have the previous layout but no proof of the applied layout.
    delete scene().sceneEditHistory!.at(-1)!.fogAfterHash;
    await write("/undo");
    expect(scene().fog).toEqual(fog);
  });

  it("keeps a newer stroke inside the board when undoing a resize", async () => {
    const { scene, write } = actions(app, store);
    const previous = scene().width;
    await write("", { width: previous + 500 });
    await write("/fog", { x: previous + 200, y: 100, radius: 50, mode: "hide" });
    expect((await write("/undo", {}, 409)).body).toContain("Undo fog");
    expect(scene().width).toBe(previous + 500);
    await write("/fog/undo");
    await write("/undo");
    expect(scene().width).toBe(previous);
  });

  it("omits undo records from normal archives and validates optional hashes in retained history", async () => {
    const { scene, write } = actions(app, store);
    await write("", { fog: [circle] });
    const archive = makeArchive(store.state, scene().campaignId);
    const record = archive.data.scenes[0]!;
    const check = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 10_000_000 });
    expect(record.sceneEditHistory).toBeUndefined();
    record.sceneEditHistory = structuredClone(scene().sceneEditHistory);
    expect(check()).toMatchObject({ ok: true });
    record.sceneEditHistory![0]!.fogAfterHash = "broken";
    expect(check()).toMatchObject({ ok: false, error: expect.stringContaining("fogAfterHash") });
  });
});

it("compares polygon vertices and visibility independently of object order, defaults and IDs", () => {
  const polygon: FogRegion = { ...circle, id: "box", shape: "polygon", points: [{ x: 1, y: 1 }, { x: 1, y: 3 }, { x: 3, y: 1 }] };
  const changed = (patch: Partial<FogRegion>) => changedFogHash([polygon, circle], [
    { ...circle, shape: "circle", mode: "reveal" }, { ...polygon, id: "replacement", ...patch }
  ]);
  expect(changed({ radius: 0 })).toBeUndefined();
  expect(changed({ mode: "hide" })).toBeTruthy();
  expect(changed({ hidden: true })).toBeTruthy();
  expect(changed({ points: polygon.points!.map((point) => ({ ...point, y: point.y + 1 })) })).toBeTruthy();
});
