import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTimestamped, roomKeyPermissions, wallBlocksMovement, wallBlocksVision, type PermissionName, type Scene, type UniversalVttImportResult, type Wall } from "@open-tabletop/core";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
const directories: string[] = [];
const gmRoomKey = {
  introduction: "Seed Nightjar · The clock has stopped.",
  rooms: [
    { label: "01. False door", note: "The latch lowers a bridge.", x: 21.5, y: 30 },
    { label: "02. The oath", note: "Speak the password backwards.", x: 72, y: 60 },
  ],
};
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true });
});

async function fixture(store = new MemoryStateStore()) {
  const uploadDir = await mkdtemp(join(tmpdir(), "otte-uvtt-review-"));
  directories.push(uploadDir);
  const app = await buildApp({ store, uploadDir });
  apps.push(app);
  const image = await sharp({ create: { width: 100, height: 100, channels: 4, background: "#334455" } }).png().toBuffer();
  const campaign = store.state.campaigns.find((item) => item.id === "camp_demo")!;
  const payload = {
    name: "Imported vault", sourceFileName: "vault.dd2vtt", expectedCampaignUpdatedAt: campaign.updatedAt,
    document: JSON.stringify({ format: 0.3, resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 1, y: 1 }, pixels_per_grid: 100 }, image: image.toString("base64"), line_of_sight: [[{ x: 0, y: 0 }, { x: 1, y: 0 }]] })
  };
  return { app, uploadDir, store, payload, url: `/api/v1/campaigns/${campaign.id}/scenes/import-universal-vtt` };
}

describe("registered Universal VTT import", () => {
  it("closes and locks imported openings for both sight and travel, including legacy UVTT maps", async () => {
    const { app, store, payload, url } = await fixture();
    const document = JSON.stringify({ ...JSON.parse(payload.document),
      portals: [{ bounds: [{ x: 0.25, y: 0.5 }, { x: 0.75, y: 0.5 }], closed: false }]
    });
    const headers = { "x-user-id": "usr_demo_gm", "idempotency-key": "open-door-import" };
    const imported = await app.inject({ method: "POST", url, headers, payload: { ...payload, document } });
    expect(imported.statusCode, imported.body).toBe(201);
    const { scene } = imported.json<UniversalVttImportResult>();
    const live = store.state.scenes.find((row) => row.id === scene.id)!;
    const door = live.walls.find((wall) => wall.kind === "door")!;
    const blocked = (wall: Wall) => [wallBlocksMovement(wall), wallBlocksVision(wall)];
    const edit = async (key: string, patch: Partial<Wall>) => {
      const response = await app.inject({
        method: "PATCH", url: "/api/v1/scenes/" + scene.id + "/walls/" + door.id,
        headers: { ...headers, "idempotency-key": key },
        payload: { expectedUpdatedAt: live.updatedAt, ...patch }
      });
      expect(response.statusCode, response.body).toBe(200);
      return blocked(response.json<Scene>().walls.find((row) => row.id === door.id)!);
    };
    expect(blocked(door)).toEqual([false, false]);
    expect(await edit("close-imported-door", { open: false })).toEqual([true, true]);
    expect(await edit("reopen-imported-door", { open: true })).toEqual([false, false]);
    // Simulate a scene made before the import settings were persisted.
    live.metadata.universalVtt = { format: 0.3, sourceFileName: payload.sourceFileName };
    door.blocksVision = door.blocksMovement = false;
    expect(await edit("lock-legacy-door", { locked: true })).toEqual([true, true]);
    expect(door).toMatchObject({ open: false, locked: true });
    expect(await edit("open-legacy-door", { locked: false, open: true })).toEqual([false, false]);
    door.blocksVision = door.blocksMovement = false;
    expect(await edit("close-glass-door", { open: false, blocksVision: false })).toEqual([true, false]);
  });

  it("creates one private room key, binds reviewed pins to it, and keeps notes out of the public scene", async () => {
    const { app, store, payload, url } = await fixture();
    const gm = { "x-user-id": "usr_demo_gm" };
    const player = { "x-user-id": "usr_demo_player" };
    const request = { method: "POST" as const, url, headers: { ...gm, "idempotency-key": "with-key" }, payload: { ...payload, gmRoomKey } };
    const before = store.state.journals.length;
    const imported = await app.inject(request);
    expect(imported.statusCode, imported.body).toBe(201);
    const { scene } = imported.json<UniversalVttImportResult>();
    const journal = store.state.journals.find((entry) => entry.id === scene.mapPins?.[0]?.targetId)!;
    expect(journal).toMatchObject({ campaignId: "camp_demo", visibility: "gm_only", revision: 1, tags: ["room-key"], createdBy: "usr_demo_gm" });
    expect(journal.body).toContain(gmRoomKey.introduction);
    expect(scene.mapPins).toHaveLength(2);
    for (const [i, { label, note, x, y }] of gmRoomKey.rooms.entries()) {
      expect(scene.mapPins?.[i]).toMatchObject({ label, x, y, targetId: journal.id, targetType: "journal", audience: "gm" });
      expect(journal.body).toContain(note);
      expect(imported.body).not.toContain(note);
    }
    expect(imported.body).not.toContain("Nightjar");
    expect((await app.inject(request)).json()).toEqual(imported.json());
    expect(store.state.journals).toHaveLength(before + 1);
    const mismatched = await app.inject({ ...request, payload: { ...payload, gmRoomKey: { ...gmRoomKey, introduction: "Another place" } } });
    expect(mismatched.statusCode).toBe(409);
    expect(store.state.journals).toHaveLength(before + 1);
    const activate = await app.inject({ method: "PATCH", url: "/api/v1/scenes/" + scene.id, headers: { ...gm, "idempotency-key": "activate-rooms" },
      payload: { active: true, expectedUpdatedAt: scene.updatedAt } });
    expect(activate.statusCode).toBe(200);
    const snapshot = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/snapshot", headers: player });
    expect(snapshot.body).toContain(scene.id);
    for (const content of [journal.id, gmRoomKey.introduction, gmRoomKey.rooms[0]!.label, gmRoomKey.rooms[1]!.note]) {
      expect(snapshot.body).not.toContain(content);
    }
    const privateRead = await app.inject({ method: "GET", url: "/api/v1/journal/" + journal.id, headers: player });
    expect([403, 404]).toContain(privateRead.statusCode);
  });

  it("checks room-key permissions before creating an asset and again before replay", async () => {
    const { app, store, payload, url } = await fixture();
    const grants: PermissionName[] = ["scene.create"];
    const grant = createTimestamped("prm", { campaignId: "camp_demo", subjectId: "usr_demo_player", subjectType: "user" as const, permissions: grants });
    store.state.permissionGrants.push(grant);
    const request = { method: "POST" as const, url, headers: { "x-user-id": grant.subjectId, "idempotency-key": "key-permissions" }, payload: { ...payload, gmRoomKey } };
    const count = store.state.assets.length;
    expect((await app.inject(request)).statusCode).toBe(403);
    expect(store.state.assets).toHaveLength(count);
    grants.push(...roomKeyPermissions);
    const allowed = await app.inject(request);
    expect(allowed.statusCode, allowed.body).toBe(201);
    const current = store.state.permissionGrants.find((item) => item.id === grant.id)!;
    current.permissions = current.permissions.filter((permission) => permission !== "journal.readSecret");
    const rejected = await app.inject(request);
    expect(rejected.statusCode).toBe(403);
    expect(rejected.body).not.toContain(gmRoomKey.rooms[0]!.label);
  });

  it("rejects out-of-bounds keys and dense geometry before writing, while allowing omitted source layers", async () => {
    const { app, store, payload, url } = await fixture();
    const headers = { "x-user-id": "usr_demo_gm", "idempotency-key": "invalid-key" };
    const initial = [store.state.scenes.length, store.state.journals.length, store.state.assets.length];
    for (const rooms of [[], [{ ...gmRoomKey.rooms[0], x: 101 }], [{ ...gmRoomKey.rooms[0], label: "   " }]]) {
      const rejected = await app.inject({ method: "POST", url, headers, payload: { ...payload, gmRoomKey: { ...gmRoomKey, rooms } } });
      expect(rejected.statusCode, rejected.body).toBe(400);
    }
    const document = JSON.stringify({ ...JSON.parse(payload.document),
      line_of_sight: Array.from({ length: 513 }, (_, i) => [{ x: 0, y: i / 513 }, { x: 1, y: i / 513 }]),
    });
    const dense = await app.inject({ method: "POST", url, headers, payload: { ...payload, document } });
    expect(dense.statusCode).toBe(400);
    expect(dense.body).toContain("vision budget");
    expect([store.state.scenes.length, store.state.journals.length, store.state.assets.length]).toEqual(initial);
    const reduced = await app.inject({ method: "POST", url, headers, payload: { ...payload, document, options: { includeWalls: false } } });
    expect(reduced.statusCode, reduced.body).toBe(201);
    expect(reduced.json().scene.walls).toEqual([]);
  });

  it("persists the reviewed scene and image and replays an idempotent request", async () => {
    const { app, store, payload, url } = await fixture();
    const request = { method: "POST" as const, url, headers: { "x-user-id": "usr_demo_gm", "idempotency-key": "uvtt-import-review" }, payload };
    const response = await app.inject(request);
    expect(response.statusCode).toBe(201);
    const result = response.json();
    expect(result.scene).toMatchObject({ name: payload.name, active: false, width: 100, height: 100, walls: [expect.objectContaining({ kind: "wall" })] });
    expect(store.state.scenes.find((item) => item.id === result.scene.id)).toBeDefined();
    expect(store.state.assets.find((item) => item.id === result.asset.id)).toBeDefined();
    expect((await app.inject(request)).json()).toEqual(result);
    expect(store.state.scenes.filter((item) => item.id === result.scene.id)).toHaveLength(1);
  });

  it("requires scene.create permission before importing", async () => {
    const { app, store, payload, url } = await fixture();
    const before = { scenes: store.state.scenes.length, assets: store.state.assets.length };
    const response = await app.inject({ method: "POST", url, headers: { "x-user-id": "usr_demo_player", "idempotency-key": "uvtt-denied" }, payload });
    expect(response.statusCode).toBe(403);
    expect({ scenes: store.state.scenes.length, assets: store.state.assets.length }).toEqual(before);
  });

  it("keeps prepared scenes and images out of player reads until activation, including after an archive round trip", async () => {
    const { app, store, payload, url } = await fixture();
    const gm = { "x-user-id": "usr_demo_gm" };
    const player = { "x-user-id": "usr_demo_player" };
    const request = { method: "POST" as const, url, headers: { ...gm, "idempotency-key": "private-map" }, payload };
    const imported = await app.inject(request);
    expect(imported.statusCode, imported.body).toBe(201);
    const { scene, asset } = imported.json<UniversalVttImportResult>();
    const scenePath = "/api/v1/scenes/" + scene.id;
    const snapshot = async () => app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/snapshot", headers: player });
    const before = await snapshot();
    expect(before.statusCode).toBe(200);
    expect(before.body).not.toContain(scene.id);
    expect(before.body).not.toContain(asset.id);
    for (const path of [scenePath, asset.url]) {
      const denied = await app.inject({ method: "GET", url: path, headers: player });
      expect([403, 404]).toContain(denied.statusCode);
    }

    const archive = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/export", headers: gm });
    expect(archive.statusCode).toBe(200);
    const restore = await app.inject({
      method: "POST", url: "/api/v1/import/campaign", headers: { ...gm, "idempotency-key": "restore-map" },
      payload: { archive: archive.json(), regenerateIds: true },
    });
    expect(restore.statusCode, restore.body.slice(0, 300)).toBe(200);
    const copyId = restore.json().importedCampaignIds[0];
    const copy = store.state.scenes.find((candidate) => candidate.campaignId === copyId && candidate.name === scene.name)!;
    expect(copy).toMatchObject({ active: false, gridSize: scene.gridSize, visibilityMode: scene.visibilityMode, metadata: { universalVtt: { format: .3 } } });
    expect(copy.walls[0]).toMatchObject({ kind: "wall", x2: 100 });
    expect(copy.backgroundAssetId).not.toBe(asset.id);
    const copiedAsset = store.state.assets.find((candidate) => candidate.id === copy.backgroundAssetId)!;
    expect(copiedAsset).toMatchObject({ campaignId: copyId, checksum: asset.checksum });
    const roundTrip = await app.inject({ method: "GET", url: "/api/v1/assets/" + copiedAsset.id + "/blob", headers: gm });
    expect(roundTrip.rawPayload.toString("base64")).toBe(JSON.parse(payload.document).image);

    const activate = await app.inject({ method: "PATCH", url: scenePath, headers: { ...gm, "idempotency-key": "activate-map" },
      payload: { active: true, expectedUpdatedAt: scene.updatedAt } });
    expect(activate.statusCode, activate.body.slice(0, 300)).toBe(200);
    expect((await snapshot()).body).toContain(scene.id);
    expect((await app.inject({ method: "GET", url: asset.url, headers: player })).statusCode).toBe(200);
    const late = await app.inject(request);
    expect(late.statusCode).toBe(409);
    expect(late.json()).toMatchObject({ error: "import_already_applied" });
  });

  it("rolls back the image, renditions, scene and receipt after a durable save failure", async () => {
    class FailingMapStore extends MemoryStateStore {
      fail = true;
      override flush() {
        if (this.fail && this.state.auditLogs.some((entry) => entry.action === "scene.importUniversalVtt")) {
          this.fail = false;
          throw new Error("Simulated map storage failure");
        }
        super.flush();
      }
    }
    const { app, store, payload, url, uploadDir } = await fixture(new FailingMapStore());
    const before = structuredClone({ scenes: store.state.scenes, assets: store.state.assets });
    const beforeJournals = structuredClone(store.state.journals);
    const request = { method: "POST" as const, url, headers: { "x-user-id": "usr_demo_gm", "idempotency-key": "retry-map" }, payload: { ...payload, gmRoomKey } };
    expect((await app.inject(request)).statusCode).toBe(500);
    expect(store.state.journals).toEqual(beforeJournals);
    expect({ scenes: store.state.scenes, assets: store.state.assets }).toEqual(before);
    expect(store.state.auditLogs.some((entry) => entry.action === "scene.importUniversalVtt")).toBe(false);
    expect((await readdir(uploadDir, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile())).toEqual([]);
    expect((await app.inject(request)).statusCode).toBe(201);
    expect(store.state.scenes).toHaveLength(before.scenes.length + 1);
    expect(store.state.journals).toHaveLength(beforeJournals.length + 1);
  });

  it("registers a rotated and scaled image with matching geometry, layer choices and a durable receipt", async () => {
    const { app, store, payload, url } = await fixture();
    // The red quadrant starts on the upper left and must land on the upper right.
    const pixels = Buffer.alloc(160 * 80 * 3);
    for (let y = 0; y < 80; y++) for (let x = 0; x < 160; x++) pixels[(y * 160 + x) * 3 + (x < 80 && y < 40 ? 0 : 2)] = 255;
    const image = await sharp(pixels, { raw: { width: 160, height: 80, channels: 3 } }).png().toBuffer();
    const document = JSON.stringify({
      format: 0.2, resolution: { map_origin: { x: 1.25, y: 2.5 }, map_size: { x: 2, y: 1 }, pixels_per_grid: 80 },
      image: image.toString("base64"), line_of_sight: [[{ x: 1.25, y: 2.5 }, { x: 1.25, y: 3.5 }]],
      portals: [{ bounds: [{ x: 1.75, y: 3 }, { x: 2.25, y: 3 }], closed: false }],
      lights: [{ position: { x: 2.75, y: 3.25 }, range: 2, color: "80ff8800", shadows: false }],
    });
    const options = { rotation: 90, gridSize: 40, portals: "open_as_windows", visibilityMode: "fog", showGrid: false };
    const headers = { "x-user-id": "usr_demo_gm", "idempotency-key": "reviewed-map-import" };
    const request = { method: "POST" as const, url, headers, payload: { ...payload, document, options } };
    const imported = await app.inject(request);
    expect(imported.statusCode, imported.body).toBe(201);
    const result = imported.json();
    expect(result.scene).toMatchObject({
      width: 40, height: 80, gridSize: 40, gridOrigin: { x: 20, y: 30 }, visibilityMode: "fog", active: false,
      backgroundAssetId: result.asset.id, metadata: { gridOverlayVisible: false, universalVtt: { settings: options } },
      walls: [
        { x1: 40, y1: 0, x2: 0, y2: 0, kind: "wall" },
        { x1: 20, y1: 20, x2: 20, y2: 40, kind: "window", blocksVision: false, blocksMovement: true },
      ],
      lights: [{ x: 10, y: 60, radius: 80, color: "#ff880080", shadows: false }],
    });
    const blob = await app.inject({ method: "GET", url: result.asset.url, headers: { "x-user-id": "usr_demo_gm" } });
    expect(blob.statusCode).toBe(200);
    const rendered = await sharp(blob.rawPayload).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(rendered.info).toMatchObject({ width: 40, height: 80, channels: 3 });
    const sample = (x: number, y: number) => [...rendered.data.subarray((40 * y + x) * 3, (40 * y + x) * 3 + 3)];
    expect(sample(30, 20)).toEqual([255, 0, 0]);
    expect(sample(10, 20)).toEqual([0, 0, 255]);
    expect(sample(30, 60)).toEqual([0, 0, 255]);
    const audit = store.state.auditLogs.find((entry) => entry.action === "scene.importUniversalVtt");
    expect(audit?.after).toMatchObject({ wallCount: 2, lightCount: 1, settings: options });
    expect(JSON.stringify(audit)).not.toContain(image.toString("base64"));
    store.state.idempotencyRecords = [];
    store.save();
    store.flush();
    const replayed = await app.inject(request);
    expect(replayed.headers["idempotency-replayed"]).toBe("true");
    expect(replayed.json()).toEqual(result);
    expect((await app.inject({ ...request, payload: { ...request.payload, name: "Changed" } })).statusCode).toBe(409);
    expect(store.state.scenes.filter((item) => item.id === result.scene.id)).toHaveLength(1);
  });

  it("rejects invalid options and transformed images before creating records", async () => {
    const { app, store, payload, url } = await fixture();
    const before = structuredClone({ scenes: store.state.scenes, assets: store.state.assets });
    for (const options of [{ rotation: 45 }, { gridSize: 0 }, { gridSize: 2.5 }, { includeWalls: "false" }, { portals: "door" }, { map: "remote" }]) {
      const response = await app.inject({ method: "POST", url, headers: { "x-user-id": "usr_demo_gm", "idempotency-key": "invalid-uvtt-options" }, payload: { ...payload, options } });
      expect(response.statusCode, response.body).toBe(400);
    }
    const document = JSON.stringify({ ...JSON.parse(payload.document), resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 100, y: 100 }, pixels_per_grid: 1 } });
    const tooLarge = await app.inject({ method: "POST", url, headers: { "x-user-id": "usr_demo_gm", "idempotency-key": "invalid-uvtt-layout" }, payload: { ...payload, document, options: { gridSize: 100 } } });
    expect(tooLarge.statusCode).toBe(400);
    expect(tooLarge.json()).toMatchObject({ error: "invalid_universal_vtt", path: "options.gridSize" });
    expect({ scenes: store.state.scenes, assets: store.state.assets }).toEqual(before);
  });

  it("rejects a stale campaign revision without creating a scene or asset", async () => {
    const { app, store, payload, url } = await fixture();
    const before = { scenes: store.state.scenes.length, assets: store.state.assets.length };
    const response = await app.inject({ method: "POST", url, headers: { "x-user-id": "usr_demo_gm", "idempotency-key": "uvtt-stale" }, payload: { ...payload, expectedCampaignUpdatedAt: "2000-01-01T00:00:00.000Z" } });
    expect(response.statusCode).toBe(409);
    expect({ scenes: store.state.scenes.length, assets: store.state.assets.length }).toEqual(before);
  });
});
