import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isPointVisibleInSceneVision, makeArchive, movementRange, seedState,
  type SceneMemoryCommand, type SceneMemoryView, type TableRules, type VisionPoint, type VisionSnapshot,
} from "@open-tabletop/core";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { mergeArchive } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { FileStateStore, MemoryStateStore, type StateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player", scout = "usr_demo_scout";
const sceneId = "scn_vault_entry", hero = "tok_valen";
const map = "/api/v1/scenes/" + sceneId;
const campaign = "/api/v1/campaigns/camp_demo";
function fixture() {
  const state = seedState();
  state.users.push({ ...state.users.find((row) => row.id === player)!, id: scout, email: "scout@example.test" });
  state.members.push({ ...state.members.find((row) => row.userId === player)!, id: "mem_scout", userId: scout });
  state.organizationMembers.push({ ...state.organizationMembers.find((row) => row.userId === player)!, id: "orgmem_scout", userId: scout });
  Object.assign(state.scenes[0]!, { width: 800, height: 500, walls: [], fog: [], lights: [], visibilityMode: "fog" });
  const token = state.tokens[0]!;
  Object.assign(token, { x: 75, y: 75, visionRadius: 80 });
  state.tokens.push(
    { ...token, id: "scout", name: "Scout", actorId: undefined, ownerUserIds: [scout], x: 625, y: 325 },
    { ...token, id: "gatekeeper", name: "Gatekeeper", actorId: undefined, ownerUserIds: [], x: 110, visionEnabled: false },
  );
  return state;
}

let store: StateStore;
let app: Awaited<ReturnType<typeof buildApp>>;
const launch = async (state: StateStore, uploadDir?: string) => {
  store = state;
  app = await buildApp({ store, uploadDir, requestLogStream: { write() {} } });
  await app.ready();
};
const scene = () => store.state.scenes.find((row) => row.id === sceneId)!;
const piece = () => store.state.tokens.find((row) => row.id === hero)!;
const get = (url: string, userId = player) => app.inject({ url, headers: { "x-user-id": userId } });
const command = (method: "PATCH" | "POST", url: string, payload: object, userId = gm, key: string = crypto.randomUUID()) =>
  app.inject({ method, url, payload, headers: { "x-user-id": userId, "idempotency-key": key } });
const setting = (mapMemory: SceneMemoryCommand, userId = gm) =>
  command("PATCH", map, { expectedUpdatedAt: scene().updatedAt, mapMemory }, userId);
const change = async (mapMemory: SceneMemoryCommand) => {
  const response = await setting(mapMemory);
  expect(response.statusCode, response.body).toBe(200);
};
const movement = (x: number) => ({ expectedSceneUpdatedAt: scene().updatedAt,
  changes: [{ tokenId: hero, x, y: 75, expectedUpdatedAt: piece().updatedAt }] });
function planned(destination: VisionPoint = { x: 375, y: 125 }, via: VisionPoint[] = []) {
  const settings = { budget: 60, dash: false, via };
  const path = movementRange(scene(), piece(), settings).routeTo(destination)!;
  const last = path.points.at(-1)!;
  return {
    expectedSceneUpdatedAt: scene().updatedAt,
    changes: [{ tokenId: hero, x: last.x - piece().width / 2, y: last.y - piece().height / 2, expectedUpdatedAt: piece().updatedAt }],
    movementPlan: { ...settings, route: path.points, cost: path.cost },
  };
}
const move = async (x: number) => {
  const response = await command("POST", map + "/tokens/move", movement(x), player);
  expect(response.statusCode, response.body).toBe(200);
  expect(response.body).not.toMatch(/mapMemory|masks|sceneMemories/);
  return response.json().undo;
};
const view = async (userId = player) => {
  const response = await get(map + "/vision?includeTokens=true", userId);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<VisionSnapshot>();
};
function discovered(memory: SceneMemoryView | undefined, x: number, y = 100) {
  const mask = memory?.mask;
  if (!mask) return false;
  const index = Math.floor(x * mask.columns / scene().width) + Math.floor(y * mask.rows / scene().height) * mask.columns;
  return Boolean(Buffer.from(mask.cells, "base64")[index >> 3]! & (1 << (index & 7)));
}

describe("map discovery at the live table", () => {
  beforeEach(() => launch(new MemoryStateStore(fixture())));
  afterEach(async () => { await app.close(); });

  it("defaults off and requires a GM, a current revision and an idempotent standalone command", async () => {
    expect((await view()).fogActive).toBe(false);
    await move(125);
    expect(store.state.sceneMemories).toEqual([]);
    const payload = { expectedUpdatedAt: scene().updatedAt, mapMemory: { mode: "individual" } };
    expect((await setting({ mode: "party" }, player)).statusCode).toBe(403);
    expect((await setting({ reset: true })).statusCode).toBe(400);
    expect((await command("PATCH", map, { ...payload, name: "Other" })).statusCode).toBe(400);
    expect((await command("PATCH", map, { ...payload, mapMemory: { mode: "individual", masks: [] } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PATCH", url: map, payload, headers: { "x-user-id": gm } })).statusCode).toBe(400);
    const first = await command("PATCH", map, payload, gm, "enable-map-memory");
    expect(first.statusCode, first.body).toBe(200);
    const generation = store.state.sceneMemories[0]!.id;
    expect((await command("PATCH", map, payload)).statusCode).toBe(409);
    expect((await command("PATCH", map, payload, gm, "enable-map-memory")).headers["idempotency-replayed"]).toBe("true");
    expect(store.state.sceneMemories[0]!.id).toBe(generation);
    expect((await view()).mapMemory?.mask).toBeUndefined();
  });

  it("discovers only the two endpoints of a direct drag and keeps live tokens and actions gated by current vision", async () => {
    await change({ mode: "individual" });
    expect((await view()).visibleTokens?.some((token) => token.id === "gatekeeper")).toBe(true);
    const stale = movement(640);
    const undo = await move(325);
    expect((await command("POST", map + "/tokens/move", stale, player)).statusCode).toBe(409);
    const after = await view();
    expect(after).toMatchObject({ fogActive: true, strictVisibility: true, mapMemory: { mode: "individual" } });
    expect([100, 225, 350, 665].map((x) => discovered(after.mapMemory, x))).toEqual([true, false, true, false]);
    expect(isPointVisibleInSceneVision({ x: 100, y: 100 }, after)).toBe(false);
    expect(after.visibleTokens?.map((row) => row.id)).toEqual([hero]);
    const target = await command("POST", "/api/v1/tokens/gatekeeper/target", {
      targeted: true, expectedUpdatedAt: store.state.tokens.find((token) => token.id === "gatekeeper")!.updatedAt,
    }, player);
    expect(target.statusCode, target.body).toBe(404);
    expect((await view(scout)).mapMemory?.mask).toBeUndefined();
    expect((await view(gm)).mapMemory?.mask).toBeUndefined();
    expect((await get(map, player)).body).not.toContain(after.mapMemory!.mask!.cells);
    expect(JSON.stringify(store.state.auditLogs)).not.toContain(after.mapMemory!.mask!.cells);
    const before = structuredClone(store.state.sceneMemories);
    const preview = await get(map + "/player-preview?userId=" + player + "&projection=activation", gm);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json().snapshot.vision.mapMemory).toEqual(after.mapMemory);
    expect((await get(map + "/vision?previewUserId=" + player, scout)).statusCode).toBe(403);
    expect(store.state.sceneMemories).toEqual(before);
    expect((await command("POST", map + "/tokens/move", undo, player)).statusCode).toBe(200);
    expect(piece().x).toBe(75);
    expect(discovered((await view()).mapMemory, 350)).toBe(true);
    store.state.members.find((row) => row.userId === player)!.id = "mem_rejoined";
    expect((await view()).mapMemory?.mask).toBeUndefined();
  });

  it("records a player's checked steps without entering a pressure plate, starting audio or disclosing the private route", async () => {
    Object.assign(piece(), { x: 50, y: 100, visionRadius: 39 });
    scene().fog = [{ id: "trail", x: 225, y: 125, radius: 190, hidden: false, mode: "reveal" }];
    scene().soundZones = [{ sound: "cave", x: 225, y: 125, radius: 40, volume: 1, walls: "ignore" }];
    scene().foregroundTiles = [{ id: "plate", kind: "cue", x: 200, y: 100, width: 50, height: 50,
      label: "Plate", audience: "players", shape: "rectangle", entryText: "Hold still" }];
    await change({ mode: "individual" });
    const rules = campaign + "/table-rules";
    const act = async (action: object) => {
      const response = await command("POST", rules, {
        expectedUpdatedAt: store.state.tableRules[0]?.updatedAt ?? null, expectedUserId: gm, ...action,
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<TableRules>();
    };
    const created = await act({ action: "create", rule: {
      name: "Alarm", mode: "review", repeat: false, trigger: { kind: "area", sceneId, tileId: "plate" },
      effects: { sound: "bell", notice: "Pressure plate triggered" },
    } });
    const { id, preview } = created.rules[0]!;
    const armed = await act({ action: "arm", id, previewKey: preview.key });
    const request = planned();
    const walk = () => command("POST", map + "/tokens/move", request, player, "checked-memory-walk");
    const socket = new Socket();
    const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + player, wsUpgradeContext(socket));
    const events: string[] = [];
    ws.on("message", (message: unknown) => {
      const event = JSON.parse(String(message));
      if (event.type === "token.moved.batch" || event.type.startsWith("audio.")) events.push(String(message));
    });
    const result = await walk().then(async (response) => {
      expect(response.statusCode, response.body).toBe(200);
      await expect.poll(() => events.length).toBe(1);
      expect(JSON.parse(events[0]!).payload.tokens).toMatchObject([{ id: hero, x: 350, y: 100 }]);
      expect(events[0]).not.toMatch(/mapMemory|route|cave|Hold still|plate|movementPlan/);
      return response;
    }).finally(() => { ws.terminate(); socket.destroy(); });
    expect(result.statusCode, result.body).toBe(200);
    expect(result.body).not.toMatch(/route|mapMemory|sceneMemories|movementPlan|Hold still|cave/);
    const after = await view();
    expect([75, 125, 175, 225, 275, 325, 375].map((x) => discovered(after.mapMemory, x, 125))).toEqual(Array(7).fill(true));
    expect(after.foreground?.entries ?? []).toEqual([]);
    expect(after.mapAmbience).toBeUndefined();
    expect((await get(rules, gm)).json()).toEqual(armed);
    expect((await view(scout)).mapMemory?.mask).toBeUndefined();
    const recorded = structuredClone(store.state.sceneMemories);
    expect((await walk()).headers["idempotency-replayed"]).toBe("true");
    expect(store.state.sceneMemories).toEqual(recorded);
    await change({ reset: true });
    expect((await command("POST", map + "/tokens/move", result.json().undo, player)).statusCode).toBe(409);
    expect((await view()).mapMemory?.mask).toBeUndefined();
    const rejoined = store.state.members.find((seat) => seat.userId === player)!;
    rejoined.id = "new-membership";
    expect((await walk()).headers["idempotency-replayed"]).toBe("true");
    expect((await view()).mapMemory?.mask).toBeUndefined();
  });

  it("lets a moving lamp discover a turn without lighting a closed side door, darkness, covered ground or hidden fog", async () => {
    scene().visibilityMode = "dynamic";
    Object.assign(piece(), { x: 50, y: 100, visionRadius: 80, lamp: { lit: true, brightRadius: 51, dimRadius: 76,
      ownerControl: false, angle: 360, facing: 0, animation: "none", color: "#ffa95c" } });
    scene().walls = [{ id: "door", kind: "door", x1: 20, y1: 165, x2: 185, y2: 165,
      blocksMovement: true, blocksVision: true, open: false }];
    scene().lights = [{ id: "darkness", x: 275, y: 225, radius: 19, color: "#000000",
      intensity: 1, kind: "darkness", magical: true }];
    scene().fog = [{ id: "fog", x: 225, y: 75, radius: 16, hidden: false, mode: "hide" }];
    scene().foregroundTiles = [{ id: "hut", kind: "canopy", x: 245, y: 160, width: 40, height: 40,
      label: "Hut", audience: "players", shape: "rectangle" }];
    await change({ mode: "party" });
    const walk = await command("POST", map + "/tokens/move", planned({ x: 225, y: 325 }, [{ x: 225, y: 125 }]));
    expect(walk.statusCode, walk.body).toBe(200);
    const shared = await view(scout);
    expect(discovered(shared.mapMemory, 225, 125)).toBe(true);
    expect(discovered(shared.mapMemory, 225, 225)).toBe(true);
    expect(isPointVisibleInSceneVision({ x: 225, y: 125 }, shared)).toBe(false);
    expect(shared.visibleTokens?.map((row) => row.id)).toEqual(["scout"]);
    // Remove all occluders to inspect what actually entered the durable mask.
    scene().fog = []; scene().lights = []; scene().foregroundTiles = []; scene().walls = [];
    const memory = (await view()).mapMemory;
    for (const [x, y] of [[125, 183], [275, 225], [225, 75], [265, 180], [125, 225]] as const) {
      expect(discovered(memory, x, y), "hidden " + x + "," + y).toBe(false);
    }
  });

  it("ignores failed, tampered, occluded and unauthorized traversal", async () => {
    Object.assign(piece(), { x: 50, y: 100, visionRadius: 39 });
    await change({ mode: "individual" });
    const payload = planned();
    const rejected = async (body: object, userId = gm) => {
      const result = await command("POST", map + "/tokens/move", body, userId);
      expect(result.statusCode, result.body).toBeGreaterThanOrEqual(400);
      expect(store.state.sceneMemories[0]!.masks).toEqual([]);
      expect(piece().x).toBe(50);
    };
    await rejected(payload, player);
    await rejected(payload, scout);
    const forged = structuredClone(payload);
    forged.movementPlan.route[2]!.y = 444;
    await rejected(forged);
    scene().walls = [{ id: "closed", kind: "door", x1: 250, y1: 0, x2: 250, y2: 500,
      blocksVision: true, blocksMovement: true, open: false }];
    store.save(); store.flush?.();
    await rejected(payload);
    scene().walls = [];
    store.state.organizationMembers = store.state.organizationMembers.filter((seat) => seat.userId !== player);
    const result = await command("POST", map + "/tokens/move", planned());
    expect(result.statusCode, result.body).toBe(200);
    expect(store.state.sceneMemories[0]!.masks).toEqual([]);
  });

  it("shares just the party map and starts blank after any mode change, reset, resizing or undoing that resize", async () => {
    await change({ mode: "individual" });
    await move(225);
    await change({ mode: "party" });
    expect((await view()).mapMemory?.mask).toBeUndefined();
    const patch = await command("PATCH", "/api/v1/tokens/" + hero, { x: 425, y: 75, expectedUpdatedAt: piece().updatedAt }, player);
    expect(patch.statusCode, patch.body).toBe(200);
    const shared = await view(scout);
    expect([100, 250, 450].map((x) => discovered(shared.mapMemory, x))).toEqual([false, true, true]);
    expect(shared.visibleTokens?.map((row) => row.id)).toEqual(["scout"]);
    expect(shared.mapMemory).toEqual((await view()).mapMemory);
    expect(JSON.stringify(shared.mapMemory)).not.toContain(player);
    const display = await get(campaign + "/table-display", gm);
    expect(display.statusCode, display.body).toBe(200);
    expect(display.json().board.vision).toMatchObject({ strictVisibility: true, fogActive: true });
    expect(display.json().board.tokens).toEqual([]);
    expect(display.body).not.toContain("mapMemory");
    expect(display.body).not.toContain(shared.mapMemory!.mask!.cells);
    const reset = { mapMemory: { reset: true }, expectedUpdatedAt: scene().updatedAt };
    expect((await command("PATCH", map, reset, gm, "forget-the-map")).statusCode).toBe(200);
    expect((await view(scout)).mapMemory?.mask).toBeUndefined();
    await move(525);
    expect((await command("PATCH", map, reset, gm, "forget-the-map")).headers["idempotency-replayed"]).toBe("true");
    expect(discovered((await view(scout)).mapMemory, 550)).toBe(true);
    const resize = await command("PATCH", map, { width: 810, expectedUpdatedAt: scene().updatedAt });
    expect(resize.statusCode, resize.body).toBe(200);
    expect((await view()).mapMemory?.mask).toBeUndefined();
    await move(625);
    const undo = await command("POST", map + "/undo", { expectedUpdatedAt: scene().updatedAt });
    expect(undo.statusCode, undo.body).toBe(200);
    expect((await view()).mapMemory?.mask).toBeUndefined();
    await change({ mode: "off" });
    expect((await view()).fogActive).toBe(false);
    expect(store.state.sceneMemories).toEqual([]);
  });

  it("gates daylight by live seat sight, keeps previews read-only and retains just discovered terrain at night", async () => {
    scene().visibilityMode = "dynamic";
    piece().senses = [];
    await change({ mode: "individual" });
    const light = (daylight: unknown, expectedUpdatedAt = scene().updatedAt, user = gm) =>
      command("PATCH", map, { daylight, expectedUpdatedAt }, user);
    const guard = async (seat = player) => (await view(seat)).visibleTokens?.some(({ id }) => id === "gatekeeper");
    const revision = scene().updatedAt;
    expect(await guard()).toBe(false);
    expect((await light("day", revision, player)).statusCode).toBe(403);
    scene().permissions = { [player]: ["scene.read", "scene.update"] };
    expect((await light("day", revision, player)).statusCode).toBe(403);
    expect((await command("PATCH", map, { daylight: "day" })).statusCode).toBe(400);
    for (const invalid of [true, 1, "sun", ["day"], { radius: 30 }]) {
      expect((await light(invalid)).statusCode).toBe(400);
    }
    expect((await light("day", revision)).statusCode).toBe(200);
    expect((await light("night", revision)).statusCode).toBe(409);
    expect((await command("POST", map + "/undo", { expectedUpdatedAt: scene().updatedAt }, player)).statusCode).toBe(403);
    expect(await guard()).toBe(true);
    expect(await guard(scout)).toBe(false);
    const preview = await get(map + "/player-preview?userId=" + player + "&projection=activation", gm);
    expect(preview.json().snapshot.tokens).toContainEqual(expect.objectContaining({ id: "gatekeeper" }));
    expect((await view()).mapMemory?.mask).toBeUndefined();
    expect((await light("dusk")).statusCode).toBe(200);
    expect(await guard()).toBe(true);
    await move(125);
    expect((await light("night")).statusCode).toBe(200);
    expect(await guard()).toBe(false);
    expect(discovered((await view()).mapMemory, 135)).toBe(true);
    expect((await view(scout)).mapMemory?.mask).toBeUndefined();
    const undo = await command("POST", map + "/undo", { expectedUpdatedAt: scene().updatedAt });
    expect(undo.json().daylight).toBe("dusk");
    expect(await guard()).toBe(true);
    expect((await light(null)).json()).not.toHaveProperty("daylight");
    expect(await guard()).toBe(false);
    expect(scene().lights).toEqual([]);
  });

  it("respects typed darkvision, magical darkness and closed doors both with and without authored fog", async () => {
    scene().lights = [{ id: "night", x: 100, y: 100, kind: "darkness", radius: 70, color: "#101514" }];
    piece().senses = [{ type: "darkvision", range: 90 }];
    const initial = await view();
    expect(initial).toMatchObject({ fogActive: false, strictVisibility: true });
    expect(initial.polygons.some((polygon) => polygon.senseType === "darkvision")).toBe(true);
    expect(isPointVisibleInSceneVision({ x: 135, y: 100 }, initial)).toBe(true);
    scene().lights[0]!.magical = true;
    const magical = await view();
    expect(magical.visibleTokens?.find((row) => row.id === "gatekeeper")).toBeUndefined();
    expect(isPointVisibleInSceneVision({ x: 135, y: 100 }, magical)).toBe(false);
    scene().visibilityMode = "dynamic";
    scene().walls = [{ id: "door", x1: 390, y1: 0, x2: 390, y2: 500, blocksVision: true, kind: "door", open: false }];
    await change({ mode: "individual" });
    await move(325);
    const memory = (await view()).mapMemory;
    expect([100, 350, 415].map((x) => discovered(memory, x))).toEqual([false, true, false]);
    scene().fog = [{ id: "secret", x: 350, y: 100, radius: 20, mode: "hide", hidden: false }];
    expect(discovered((await view()).mapMemory, 350)).toBe(false);
    scene().fog = [];
    await move(525);
    scene().foregroundTiles = [{ id: "cover", kind: "canopy", x: 300, y: 50, width: 100, height: 100,
      audience: "players", label: "Roof", shape: "rectangle" }];
    expect(discovered((await view()).mapMemory, 350)).toBe(false);
  });

  it("omits personal memories from campaign exports, rejects injected records and clears old maps on restore", async () => {
    await change({ mode: "party" });
    await move(325);
    const archive = makeArchive(store.state, scene().campaignId);
    expect(archive.data.sceneMemories).toEqual([]);
    const valid = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 10_000_000 });
    expect(valid()).toMatchObject({ ok: true });
    archive.data.sceneMemories.push(store.state.sceneMemories[0]!);
    expect(valid()).toMatchObject({ ok: false, error: expect.stringMatching(/original table/) });
    archive.data.sceneMemories = [];
    mergeArchive(store.state, archive);
    expect((await view()).mapMemory).toMatchObject({ mode: "party" });
    expect((await view()).mapMemory?.mask).toBeUndefined();
  });
});

describe("host upgrades and restart", () => {
  it("resets discovery on map uploads, including switching back to cached art, but preserves it for identical art", async () => {
    const dir = mkdtempSync(join(tmpdir(), "otte-memory-upload-"));
    const upload = async (background: string) => {
      const payload = await sharp({ create: { width: 8, height: 5, channels: 3, background } }).png().toBuffer();
      const response = await app.inject({
        method: "POST", url: campaign + "/assets/upload?sceneId=" + sceneId +
          "&setAsBackground=true&expectedSceneUpdatedAt=" + encodeURIComponent(scene().updatedAt),
        headers: { "x-user-id": gm, "content-type": "image/png", "x-asset-name": "charted.png", "idempotency-key": crypto.randomUUID() },
        payload,
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json().deduplicated;
    };
    try {
      await launch(new MemoryStateStore(fixture()), dir);
      await change({ mode: "individual" });
      await move(325);
      const initial = (await view()).mapMemory;
      expect(initial?.mask).toBeDefined();
      expect(await upload("#ffffff")).toBe(false);
      const next = (await view()).mapMemory;
      expect(next?.mask).toBeUndefined();
      expect(next?.generation).not.toBe(initial?.generation);
      await move(525);
      const again = (await view()).mapMemory;
      expect(again?.mask).toBeDefined();
      expect(await upload("#ffffff")).toBe(true);
      expect((await view()).mapMemory?.mask).toEqual(again?.mask);
      expect(await upload("#000000")).toBe(false);
      expect((await view()).mapMemory?.mask).toBeUndefined();
      await move(325);
      expect((await view()).mapMemory?.mask).toBeDefined();
      expect(await upload("#ffffff")).toBe(true);
      expect((await view()).mapMemory?.mask).toBeUndefined();
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(["json", "sqlite"])("upgrades an existing %s store with no memory rows, then restores only the right seat", async (format) => {
    const dir = mkdtempSync(join(tmpdir(), "otte-exploration-"));
    const path = join(dir, "state." + format);
    const open = () => format === "json" ? new FileStateStore(path) : new SqliteStateStore(path, { seedDemo: false });
    const stop = async () => {
      await app.close();
      store.flush?.();
      if (store instanceof SqliteStateStore) store.close();
    };
    try {
      if (format === "json") {
        const { sceneMemories: _old, ...legacy } = fixture();
        writeFileSync(path, JSON.stringify(legacy));
      } else {
        const legacy = new SqliteStateStore(path, { seedDemo: false });
        legacy.replace(fixture(), { flush: true });
        legacy.close();
      }
      await launch(open());
      expect(store.state.sceneMemories).toEqual([]);
      expect((await view()).mapMemory).toBeUndefined();
      Object.assign(piece(), { x: 50, y: 100, visionRadius: 39 });
      await change({ mode: "individual" });
      const journey = await command("POST", map + "/tokens/move", planned());
      expect(journey.statusCode, journey.body).toBe(200);
      const remembered = (await view()).mapMemory;
      expect(remembered?.mask).toBeDefined();
      expect(discovered(remembered, 225, 125)).toBe(true);
      await stop();
      await launch(open());
      expect((await view()).mapMemory).toEqual(remembered);
      expect((await view(scout)).mapMemory?.mask).toBeUndefined();
      await change({ mode: "off" });
      await stop();
      await launch(open());
      expect((await view()).mapMemory).toBeUndefined();
    } finally {
      await stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
