import { Socket } from "node:net";
import {
  createTimestamped, emptyState, makeArchive, seedState,
  type Scene, type SceneLevelCommand, type Token, type VisionSnapshot,
} from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { archiveForExportScope, archiveWithRegeneratedIds, mergeArchive } from "./archive-operations.js";
import { CAMPAIGN_ARCHIVE_STREAM_CONTENT_TYPE } from "./archive-stream.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { prepareSceneDuplication } from "./scene-duplication.js";
import { planLanding } from "./scene-level-landing.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const other = "usr_demo_friend";
const path = "/api/v1/scenes/";
const campaign = "/api/v1/campaigns/camp_demo";
const linkId = "paired-stairs";
const hero = "tok_valen";
const companion = "tok_traveller";
const cellar = "scn_private_cellar";
const ground = "scn_vault_entry";
const privateArt = "asset_private_cellar";
const entry = { x: 50, y: 150, width: 150, height: 150, label: "Spiral stair" };
const exit = { x: 450, y: 250, width: 150, height: 150, label: "Back to the tower" };

function fixture() {
  const state = seedState();
  state.users.push({ ...state.users.find((user) => user.id === player)!, id: other, email: "companion@example.test" });
  state.members.push({ ...state.members.find((member) => member.userId === player)!, id: "mem_companion", userId: other });
  state.organizationMembers.push({ ...state.organizationMembers.find((member) => member.userId === player)!, id: "orgmem_companion", userId: other });
  const first = state.scenes[0]!;
  Object.assign(first, { width: 800, height: 600, walls: [], lights: [], fog: [], name: "Tower" });
  state.scenes.push({
    ...first, id: cellar, active: false, name: "Hidden cellar", backgroundAssetId: privateArt,
    walls: [{ id: "secret-wall", x1: 670, y1: 0, x2: 670, y2: 300, blocksMovement: true, blocksVision: true }],
    lights: [{ id: "secret-light", x: 500, y: 300, radius: 100, color: "#ffcc77" }],
  });
  state.assets.push(createTimestamped("ast", {
    id: privateArt, campaignId: first.campaignId, name: "Cellar engraving", url: "https://example.test/cellar.png", mimeType: "image/png", sizeBytes: 128,
  }));
  const token = state.tokens[0]!;
  Object.assign(token, { x: 100, y: 200 });
  state.tokens.push(
    { ...token, id: companion, x: 250, name: "Friend", actorId: undefined, ownerUserIds: [other] },
    { ...token, id: "tok_secret", x: 100, sceneId: cellar, actorId: undefined, name: "Cellar resident" },
    // An unvisited floor may contain an owned token left there during prep.
    { ...token, id: "tok_prepared", x: 200, sceneId: cellar, actorId: undefined, ownerUserIds: [player], name: "Prepared scout" },
  );
  return state;
}

let store: MemoryStateStore;
let app: Awaited<ReturnType<typeof buildApp>>;
const scene = (id = ground) => store.state.scenes.find((value) => value.id === id)!;
const token = (id = hero) => store.state.tokens.find((value) => value.id === id)!;
const get = (url: string, userId = player) => app.inject({ method: "GET", url, headers: { "x-user-id": userId } });
const snapshot = (id = player) => get(campaign + "/snapshot?sceneId=" + ground, id);
const post = (floor: string, body: SceneLevelCommand, userId = gm, key: string = crypto.randomUUID()) =>
  app.inject({ method: "POST", url: path + floor + "/levels", headers: { "x-user-id": userId, "idempotency-key": key }, payload: body });
const connect = (audience: "players" | "gm" = "players"): SceneLevelCommand => ({
  action: "connect", kind: "stairs", audience, linkId, entry, exit, destinationSceneId: cellar,
  expectedUpdatedAt: scene().updatedAt, expectedDestinationUpdatedAt: scene(cellar).updatedAt,
});
const remove = (): SceneLevelCommand => ({
  action: "remove", linkId, expectedUpdatedAt: scene().updatedAt, expectedDestinationUpdatedAt: scene(cellar).updatedAt,
});
const travel = (ids = [hero], floor = ground): SceneLevelCommand => ({
  action: "travel", linkId, expectedUpdatedAt: scene(floor).updatedAt, tokens: ids.map((id) => ({ id, expectedUpdatedAt: token(id).updatedAt })),
});
const party = (): SceneLevelCommand => ({
  action: "travel", linkId, activate: true, expectedUpdatedAt: scene().updatedAt, expectedDestinationUpdatedAt: scene(cellar).updatedAt,
  tokens: [hero, companion].map((id) => ({ id, expectedUpdatedAt: token(id).updatedAt })),
});
const undo = (): SceneLevelCommand => ({ action: "undo", expectedUpdatedAt: scene().updatedAt, transferId: scene().levels!.undo!.id });
const connectFloors = async (audience?: "players" | "gm") => {
  const response = await post(ground, connect(audience));
  expect(response.statusCode, response.body).toBe(200);
};

beforeEach(async () => {
  store = new MemoryStateStore(fixture());
  app = await buildApp({ store, requestLogStream: { write() {} } });
  await app.ready();
});
afterEach(async () => { await app.close(); });

describe("linked floors", () => {
  const importPath = "/api/v1/import/campaign";
  const importHeaders = (id = gm) => ({ "x-user-id": id, "idempotency-key": crypto.randomUUID() });
  const expectedRevision = () => store.state.campaigns[0]!.updatedAt;

  it.each(["json", "stream"])("rejects an older %s floor over a connected pair and allows an independent copy", async (format) => {
    const streamed = format === "stream";
    const { scenes, tokens } = store.state;
    Object.assign(scene(), { gridType: streamed ? "gridless" : "square", gridSize: 42.5, gridOrigin: { x: -4, y: 9 } });
    store.state.scenes = scenes.filter((row) => row.id !== cellar);
    store.state.tokens = tokens.filter((row) => row.sceneId !== cellar);
    const source = await get(campaign + "/export" + (streamed ? "/stream" : ""), gm);
    expect(source.statusCode).toBe(200);
    Object.assign(store.state, { scenes, tokens });
    await connectFloors();
    const saved = structuredClone(store.state.scenes);
    const restore = (options: Record<string, string>) => streamed
      ? app.inject({
        method: "POST", url: importPath + "/stream?" + new URLSearchParams(options), payload: source.rawPayload,
        headers: { ...importHeaders(), "content-type": CAMPAIGN_ARCHIVE_STREAM_CONTENT_TYPE },
      })
      : app.inject({
        method: "POST", url: importPath, headers: importHeaders(),
        payload: { archive: source.json(), ...options, regenerateIds: options.regenerateIds === "true" },
      });
    const revision = expectedRevision();
    const preview = await restore({ mode: "dry_run", reviewFor: "upsert" });
    const applied = await restore({ mode: "upsert", expectedUpdatedAt: revision });
    for (const response of [preview, applied]) {
      expect(response.statusCode, response.body.slice(0, 200)).toBe(400);
      expect(response.json().message).toContain("matching endpoints");
      expect(response.body).not.toContain(cellar);
    }
    expect(store.state.scenes).toEqual(saved);
    expect(expectedRevision()).toBe(revision);
    expect(store.state.campaignArchiveImportOperations).toHaveLength(0);
    const skip = await restore({ mode: "dry_run", reviewFor: "skip_conflicts" });
    expect(skip.statusCode, skip.body.slice(0, 200)).toBe(200);
    const copy = await restore({ mode: "reject_conflicts", regenerateIds: "true", copyName: "Old tower" });
    expect(copy.statusCode, copy.body.slice(0, 200)).toBe(200);
    const restored = store.state.scenes.find((row) => row.campaignId === copy.json().importedCampaignIds[0]);
    expect(restored).toMatchObject({ gridType: scene().gridType, gridSize: 42.5, gridOrigin: { x: -4, y: 9 } });
    expect(restored!.levels).toBeUndefined();
    expect(scene().levels!.links[0]!.destinationSceneId).toBe(cellar);
  });

  it("checks both ends after conflict filtering and enforces the passage editor's permissions", async () => {
    await connectFloors();
    const archive = structuredClone(makeArchive(store.state, scene().campaignId));
    const restore = (options: object, id = gm) => app.inject({
      method: "POST", url: importPath, headers: importHeaders(id), payload: { archive, ...options },
    });
    expect((await post(ground, remove())).statusCode).toBe(200);
    store.state.scenes = store.state.scenes.filter((row) => row.id !== cellar);
    store.state.tokens = store.state.tokens.filter((row) => row.sceneId !== cellar);
    for (const options of [{ mode: "dry_run", reviewFor: "skip_conflicts" }, { mode: "skip_conflicts", expectedUpdatedAt: expectedRevision() }]) {
      const response = await restore(options);
      expect(response.statusCode, response.body.slice(0, 200)).toBe(400);
      expect(response.json().message).toContain("matching endpoints");
    }
    store.state.permissionGrants.push(createTimestamped("grant", {
      campaignId: scene().campaignId, subjectType: "user", subjectId: player, permissions: ["campaign.update", "scene.update"],
    }));
    const denied = await restore({ mode: "upsert", expectedUpdatedAt: expectedRevision() }, player);
    expect(denied.statusCode, denied.body.slice(0, 200)).toBe(403);
    expect(denied.json().message).toContain("restore linked floors");
    expect(denied.body).not.toContain(cellar);
    expect(scene(cellar)).toBeUndefined();
    const accepted = await restore({ mode: "upsert", expectedUpdatedAt: expectedRevision() });
    expect(accepted.statusCode, accepted.body.slice(0, 200)).toBe(200);
    expect(scene(cellar).levels!.links[0]!.destinationSceneId).toBe(ground);
  });

  it("protects arrivals on retained floors during token-only restores", async () => {
    await connectFloors();
    const archive = structuredClone(makeArchive(store.state, scene().campaignId));
    expect((await post(ground, travel(), player)).statusCode).toBe(200);
    const response = await app.inject({
      method: "POST", url: importPath, headers: importHeaders(),
      payload: { archive, mode: "upsert", expectedUpdatedAt: expectedRevision(), scope: "selected_collections", collections: ["tokens"] },
    });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(400);
    expect(response.json().message).toContain("Each traveller");
    expect(token().sceneId).toBe(cellar);
    expect(scene(cellar).levels!.arrivals).toContain(hero);
  });

  it("keeps prior map IDs private before, during and after linking a location", async () => {
    scene(cellar).activationHistory = [];
    const activate = (id: string) => app.inject({
      method: "PATCH", url: path + id, headers: { "x-user-id": gm, "idempotency-key": crypto.randomUUID() },
      payload: { active: true, expectedUpdatedAt: scene(id).updatedAt },
    });
    expect((await activate(cellar)).statusCode).toBe(200);
    const socket = new Socket();
    const watcher = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + player, wsUpgradeContext(socket));
    const events: string[] = [];
    watcher.on("message", (message: unknown) => {
      const event = JSON.parse(String(message));
      if (event.type === "scene.activated" && event.targetId === ground) events.push(String(message));
    });
    try {
      expect((await activate(ground)).statusCode).toBe(200);
      await expect.poll(() => events.length).toBe(1);
      expect(events[0]).not.toContain(cellar);
      expect(events[0]).not.toContain("activationHistory");
    } finally {
      watcher.terminate();
      socket.destroy();
    }
    const check = async () => {
      const prep = (await get(path + ground, gm)).json<Scene>();
      expect(prep.activationHistory?.at(-1)).toMatchObject({ previousActiveSceneId: cellar, deactivatedSceneIds: [cellar] });
      for (const response of [await get(path + ground), await get(campaign + "/scenes"), await snapshot(),
        await get(path + ground + "/player-preview?userId=" + player, gm)]) {
        expect(response.statusCode, response.body.slice(0, 144)).toBe(200);
        expect(response.body).not.toContain("activationHistory");
        expect(response.body).not.toContain(cellar);
      }
    };
    await check();
    await connectFloors();
    await check();
    expect((await post(ground, remove())).statusCode).toBe(200);
    expect(scene().levels).toBeUndefined();
    await check();

    // Per-map editing rights do not grant the rest of the prep library.
    scene().permissions = { [other]: ["scene.read", "scene.update"] };
    const headers = { "x-user-id": other, "idempotency-key": crypto.randomUUID() };
    const payload = { name: "The parapet", expectedUpdatedAt: scene().updatedAt };
    for (const replay of [false, true]) {
      const response = await app.inject({ method: "PATCH", url: path + ground, headers, payload });
      expect(response.statusCode, response.body.slice(0, 144)).toBe(200);
      expect(response.headers["idempotency-replayed"] === "true").toBe(replay);
      expect(response.body).not.toContain("activationHistory");
      expect(response.body).not.toContain(cellar);
    }
  });

  it("checks both revisions and permissions for paired endpoints and rejects ordinary scene writes and orphaned links", async () => {
    const command = connect();
    expect((await post(ground, command, player)).statusCode).toBe(403);
    const missing = await app.inject({ method: "POST", url: path + ground + "/levels", headers: { "x-user-id": gm }, payload: command });
    expect(missing.statusCode).toBe(400);
    const empty = await app.inject({ method: "POST", url: path + ground + "/levels", headers: { "x-user-id": gm, "idempotency-key": crypto.randomUUID() } });
    expect(empty.statusCode).toBe(400);
    if (command.action !== "connect") throw new Error("Missing connect command");
    expect((await post(ground, { ...command, expectedDestinationUpdatedAt: "2000-01-01T00:00:00.000Z" })).statusCode).toBe(409);
    expect((await post(ground, { ...command, exit: { ...exit, width: 1_000 } })).statusCode).toBe(400);
    expect((await post(ground, { ...command, destinationSceneId: "unknown" })).statusCode).toBe(400);
    expect(scene().levels).toBeUndefined();
    await connectFloors("gm");
    expect(scene().levels?.links[0]).toMatchObject({ ...entry, destinationSceneId: cellar });
    expect(scene(cellar).levels?.links[0]).toMatchObject({ ...exit, destinationSceneId: ground });
    expect((await post(ground, command)).statusCode).toBe(409);
    expect((await post(ground, travel(), player)).statusCode).toBe(403);
    expect((await snapshot()).body).not.toContain(entry.label);
    for (const body of [{ levels: { links: [] } }, { width: 99 }]) {
      const response = await app.inject({ method: "PATCH", url: path + ground, headers: { "x-user-id": gm, "idempotency-key": crypto.randomUUID() },
        payload: { expectedUpdatedAt: scene().updatedAt, ...body } });
      expect(response.statusCode).toBe(400);
    }
    const deletion = await app.inject({ method: "DELETE", url: path + cellar + "?expectedUpdatedAt=" + encodeURIComponent(scene(cellar).updatedAt),
      headers: { "x-user-id": gm, "idempotency-key": crypto.randomUUID() } });
    expect(deletion.statusCode).toBe(409);
    expect((await post(ground, remove())).statusCode).toBe(200);
    expect(scene().levels).toBeUndefined();
    expect(scene(cellar).levels).toBeUndefined();
  });

  it("moves the same token on consent, splits simultaneous seats and never sends the destination to the waiting seat", async () => {
    await connectFloors();
    const pingKey = crypto.randomUUID();
    const pingAt = scene().updatedAt;
    const ping = (id: string, key: string = crypto.randomUUID()) => app.inject({ method: "POST", url: path + id + "/annotations",
      headers: { "x-user-id": player, "idempotency-key": key }, payload: { kind: "ping", points: [{ x: 80, y: 80 }], expectedUpdatedAt: pingAt } });
    const offFloorPing = await ping(cellar);
    expect(offFloorPing.statusCode, offFloorPing.body).toBe(404);
    const onFloorPing = await ping(ground, pingKey);
    expect(onFloorPing.statusCode, onFloorPing.body).toBe(200);
    const outside = await snapshot();
    for (const secret of [cellar, privateArt, "secret-wall", "secret-light", "tok_secret", "tok_prepared", exit.label]) expect(outside.body).not.toContain(secret);
    expect(outside.json().vision.levelOffers).toEqual([{ linkId, tokenId: hero, label: entry.label, kind: "stairs" }]);
    for (const suffix of ["", "/vision", "/tokens", "/vision/sample?x=10&y=10"]) {
      expect((await get(path + cellar + suffix)).statusCode).toBe(404);
    }
    expect((await get(path + cellar + "/player-preview?userId=" + player, gm)).statusCode).toBe(404);
    expect((await post(ground, travel([companion]), player)).statusCode).toBe(403);
    expect((await post(ground, travel([companion]), other)).statusCode).toBe(403);
    expect((await post(ground, party(), player)).statusCode).toBe(403);
    const key = crypto.randomUUID();
    const first = travel();
    const response = await post(ground, first, player, key);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual({ action: "travel", movedCount: 1 });
    const replay = await post(ground, first, player, key);
    expect(replay.headers["idempotency-replayed"]).toBe("true");
    expect(token()).toMatchObject({ sceneId: cellar, x: 500, y: 300, actorId: "act_valen" });
    expect((await post(ground, remove())).statusCode).toBe(409);
    const inside = (await snapshot()).json();
    expect(inside.selectedSceneId).toBe(cellar);
    expect(inside.scenes).toHaveLength(1);
    expect(inside.scenes[0]).toMatchObject({ id: cellar, occupiedLevel: true, walls: [{ id: "secret-wall" }], lights: [{ id: "secret-light" }] });
    expect(inside.scenes[0].levels).toBeUndefined();
    expect(inside.vision.levelOffers).toEqual([{ linkId, tokenId: hero, label: exit.label, kind: "stairs" }]);
    expect((await get(path + ground)).statusCode).toBe(404);
    const oldPing = await ping(ground, pingKey);
    expect(oldPing.statusCode, oldPing.body).toBe(404);
    expect(oldPing.headers["idempotency-replayed"]).toBeUndefined();
    const offFloorPatch = await app.inject({ method: "PATCH", url: "/api/v1/tokens/" + hero,
      headers: { "x-user-id": other, "idempotency-key": crypto.randomUUID() },
      payload: { x: 85, expectedUpdatedAt: "2025-01-01T00:00:00.000Z" } });
    expect(offFloorPatch.statusCode).toBe(404);
    expect(offFloorPatch.body).not.toContain(token().updatedAt);
    const waiting = await snapshot(other);
    for (const secret of [cellar, hero, privateArt, "secret-wall", "secret-light", "tok_secret", "tok_prepared", exit.label, linkId]) expect(waiting.body).not.toContain(secret);
    const preview = await get(path + cellar + "/player-preview?userId=" + player, gm);
    expect(preview.statusCode).toBe(200);
    expect(preview.json().snapshot.scenes[0].levels).toBeUndefined();
    expect((await post(cellar, travel([hero], cellar), player)).statusCode).toBe(200);
    expect(token()).toMatchObject({ sceneId: ground, x: 100, y: 200 });
    expect(store.state.tokens.filter((value) => value.actorId === token().actorId)).toHaveLength(1);
    expect((await get(path + cellar)).statusCode).toBe(404);
    expect(store.state.auditLogs.filter(({ action }) => action === "scene.levels.travel")).toHaveLength(2);
  });

  it("allows a traveller to knock from a separate floor and invalidates the request on return", async () => {
    const door = { id: "cellar-door", kind: "door" as const, x1: 550, x2: 550, y1: 275, y2: 375,
      blocksMovement: true, blocksVision: true, playerAccess: "ask" as const, open: false };
    scene(cellar).walls.push(door, { ...door, id: "prep-door", x1: 250, x2: 250, y1: 175, y2: 275 });
    await connectFloors();
    const act = (interaction: object, userId: string, key: string = crypto.randomUUID(), expectedUpdatedAt = scene(cellar).updatedAt) =>
      app.inject({ method: "PATCH", url: path + cellar + "/walls/" + door.id,
        headers: { "x-user-id": userId, "idempotency-key": key }, payload: { expectedUpdatedAt, interaction } });
    const ask = () => ({ action: "ask", tokenId: hero, expectedTokenUpdatedAt: token().updatedAt, open: true });
    const requests = async () => (await get(path + ground + "/vision", gm)).json<VisionSnapshot>().doorPrompts ?? [];
    expect((await act(ask(), player)).statusCode).toBe(404);
    expect((await post(ground, travel(), player)).statusCode).toBe(200);
    const offers = (await snapshot()).json().vision.doorOffers;
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ wallId: door.id, tokenId: hero, access: "ask" });
    const issued = ask(), oldRevision = scene(cellar).updatedAt, key = crypto.randomUUID();
    expect((await act(issued, player, key, oldRevision)).statusCode).toBe(200);
    const [request] = await requests();
    expect(request).toMatchObject({ sceneId: cellar, tokenName: token().name, wallId: door.id });
    const waiting = await snapshot(other);
    for (const hidden of [cellar, door.id, request!.id, hero]) expect(waiting.body).not.toContain(hidden);
    expect((await post(cellar, travel([hero], cellar), player)).statusCode).toBe(200);
    expect(await requests()).toHaveLength(0);
    const stale = await act(issued, player, key, oldRevision);
    expect(stale.statusCode).toBe(404);
    expect(stale.body).not.toContain(door.id);
    expect((await act({ action: "approve", requestId: request!.id }, gm)).statusCode).toBe(409);
    expect((await post(ground, travel(), player)).statusCode).toBe(200);
    expect((await act(ask(), player)).statusCode).toBe(200);
    const current = (await requests())[0]!;
    expect((await act({ action: "approve", requestId: current.id }, gm)).statusCode).toBe(200);
    expect(scene(cellar).walls.find(({ id }) => id === door.id)?.open).toBe(true);
  });

  it("retains separate private discoveries after leaving, restoring a link and revisiting its floor", async () => {
    token().lamp = { lit: true, ownerControl: true, brightRadius: 40, dimRadius: 70, color: "#a9ccee", facing: 270, angle: 45, animation: "none" };
    for (const floor of [ground, cellar]) {
      const result = await app.inject({ method: "PATCH", url: path + floor,
        headers: { "x-user-id": gm, "idempotency-key": crypto.randomUUID() },
        payload: { expectedUpdatedAt: scene(floor).updatedAt, mapMemory: { mode: "individual" } } });
      expect(result.statusCode, result.body).toBe(200);
    }
    await connectFloors();
    const cross = async (floor: string) => {
      const result = await post(floor, travel([hero], floor), player);
      expect(result.statusCode, result.body).toBe(200);
      return (await snapshot()).json().vision as VisionSnapshot;
    };
    const first = await cross(ground);
    expect(first.sceneId).toBe(cellar);
    expect(first.mapMemory?.mask).toBeDefined();
    expect(first.polygons.find((polygon) => polygon.lamp)?.lamp).toMatchObject({
      x: token().x + token().width / 2, y: token().y + token().height / 2,
    });
    expect((await snapshot(other)).body).not.toContain("#a9ccee");
    expect((await get(path + cellar + "/vision", other)).statusCode).toBe(404);
    const back = await cross(cellar);
    expect(back.polygons.find((polygon) => polygon.lamp)?.lamp).toMatchObject({
      x: token().x + token().width / 2, y: token().y + token().height / 2,
    });
    expect(back.mapMemory?.mask).toBeDefined();
    expect(back.mapMemory?.generation).not.toBe(first.mapMemory?.generation);
    expect((await post(ground, remove())).statusCode).toBe(200);
    expect((await get(path + cellar + "/vision", player)).statusCode).toBe(404);
    await connectFloors();
    const returned = await cross(ground);
    expect(returned.mapMemory?.mask).toEqual(first.mapMemory?.mask);
    expect((await snapshot(other)).json().vision.mapMemory.mask).toBeUndefined();
  });

  it("does not reveal or permit a crossing when a token is locked, hidden, in fog, in the dark or moved after selection", async () => {
    await connectFloors();
    const vision = async () => (await get(path + ground + "/vision")).json<VisionSnapshot>();
    const stale = travel();
    token().updatedAt = "2025-01-01T00:00:00.000Z";
    expect((await post(ground, stale, player)).statusCode).toBe(409);
    for (const property of ["locked", "hidden"] as const) {
      token()[property] = true;
      expect((await vision()).levelOffers).toBeUndefined();
      expect((await post(ground, travel(), player)).statusCode).toBe(403);
      token()[property] = false;
    }
    scene().visibilityMode = "dynamic";
    expect((await vision()).levelOffers).toBeUndefined();
    scene().lights = [{ id: "torch", x: 150, y: 225, radius: 175, color: "#f2e1bb" }];
    expect((await vision()).levelOffers).toHaveLength(1);
    scene().fog = [{ id: "mask", x: 125, y: 225, radius: 80, mode: "hide", hidden: false }];
    expect((await vision()).levelOffers).toBeUndefined();
    expect((await post(ground, travel(), player)).statusCode).toBe(403);
    expect(token().sceneId).toBe(ground);
  });

  it("moves a party and active table atomically, supports one guarded inverse, and retains live session and combat links", async () => {
    await connectFloors("gm");
    const cover = createTimestamped("cover", { sceneId: ground, sourceTokenId: hero, targetTokenId: companion, level: "half" as const, createdByUserId: gm });
    scene().coverOverrides = [cover];
    scene().annotations = [createTimestamped("ann", { sceneId: ground, kind: "template" as const, createdByUserId: gm,
      points: [{ x: 100, y: 200 }], affectedTokenIds: [hero, companion], color: "#f2d1ab" })];
    store.state.combats.push(createTimestamped("combat", {
      campaignId: scene().campaignId, active: true, round: 1, turnIndex: 0,
      combatants: [{ id: "a", tokenId: hero, name: "Hero", initiative: 11, defeated: false }],
    }));
    expect((await post(ground, party())).statusCode).toBe(409);
    store.state.combats[0]!.active = false;
    store.state.campaignSessions.push(createTimestamped("session", {
      campaignId: scene().campaignId, sceneIds: [ground], encounterIds: [], title: "Tower", status: "live" as const,
      agenda: "", notes: "", number: 1, createdBy: gm, updatedBy: gm,
    }));
    expect((await post(ground, party())).statusCode).toBe(409);
    store.state.campaignSessions[0]!.sceneIds.push(cellar);
    const duplicate = { ...token(), sceneId: cellar, id: "tok_duplicate", hidden: true };
    store.state.tokens.push(duplicate);
    expect((await post(ground, party())).statusCode).toBe(409);
    store.state.tokens.pop();
    const response = await post(ground, party());
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().movedCount).toBe(2);
    expect(scene(cellar).active).toBe(true);
    expect(scene().active).toBe(false);
    expect(scene().coverOverrides).toEqual([]);
    expect(scene().annotations[0]!.affectedTokenIds).toEqual([]);
    expect(scene().annotations[0]!.effectHint).toContain("0 affected tokens");
    expect((await snapshot()).body).not.toContain(cover.id);
    expect(token().sceneId).toBe(cellar);
    expect(token(companion).sceneId).toBe(cellar);
    expect([token().x, token().y]).not.toEqual([token(companion).x, token(companion).y]);
    const inverse = undo();
    expect((await post(cellar, inverse, player)).statusCode).toBe(403);
    const reversed = await post(cellar, inverse);
    expect(reversed.statusCode, reversed.body).toBe(200);
    expect(token()).toMatchObject({ sceneId: ground, x: 100, y: 200 });
    expect(token(companion)).toMatchObject({ sceneId: ground, x: 250, y: 200 });
    expect(scene().active).toBe(true);
    expect(scene().coverOverrides).toEqual([cover]);
    expect(scene().annotations[0]!.affectedTokenIds).toEqual([hero, companion]);
    expect(scene().annotations[0]!.effectHint).toContain("2 affected tokens");
    expect(scene().levels?.undo).toBeUndefined();
    expect((await post(ground, inverse)).statusCode).toBe(409);
    expect((await post(ground, party())).statusCode).toBe(200);
    token(companion).updatedAt = "2025-01-01T00:00:00.000Z";
    expect((await post(ground, undo())).statusCode).toBe(409);
    expect(token().sceneId).toBe(cellar);
    expect(store.state.auditLogs.filter(({ action }) => action === "scene.levels.undo")).toHaveLength(1);
  });

  it("sends a refresh signal across seats without the names, IDs, private map or token positions", async () => {
    const socketA = new Socket();
    const socketB = new Socket();
    const watcher = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + other, wsUpgradeContext(socketA));
    const events: string[] = [];
    watcher.on("message", (message: unknown) => events.push(String(message)));
    const visitor = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + player, wsUpgradeContext(socketB));
    try {
      await connectFloors();
      expect((await post(ground, travel(), player)).statusCode).toBe(200);
      visitor.send(JSON.stringify({ type: "presence.heartbeat", sceneId: cellar }));
      await expect.poll(() => events.filter((message) => JSON.parse(message).type === "scene.levels.changed").length).toBe(2);
      await expect.poll(() => events.some((message) => JSON.parse(message).type === "presence.updated")).toBe(true);
      for (const secret of [cellar, hero, linkId, entry.label, exit.label, privateArt]) expect(events.join("")).not.toContain(secret);
      expect((await get(campaign + "/presence", other)).body).not.toContain(cellar);
      expect((await get(campaign + "/presence", gm)).body).toContain(cellar);
      const after: string[] = [];
      visitor.on("message", (message: unknown) => after.push(String(message)));
      const conceal = await app.inject({ method: "PATCH", url: "/api/v1/tokens/" + hero,
        headers: { "x-user-id": gm, "idempotency-key": crypto.randomUUID() },
        payload: { x: 450, hidden: true, expectedUpdatedAt: token().updatedAt } });
      expect(conceal.statusCode, conceal.body).toBe(200);
      await expect.poll(() => after.some((message) => JSON.parse(message).type === "scene.levels.changed")).toBe(true);
      expect((await get(path + cellar)).statusCode).toBe(404);
      expect((await snapshot()).body).not.toContain(privateArt);
    } finally {
      watcher.terminate(); visitor.terminate(); socketA.destroy(); socketB.destroy();
    }
  });

  it("keeps initiative and session links scoped to each seat and revokes access after reassignment", async () => {
    await connectFloors();
    expect((await post(ground, travel(), player)).statusCode).toBe(200);
    store.state.campaignSessions.push(createTimestamped("session", {
      campaignId: scene().campaignId, sceneIds: [ground, cellar], encounterIds: [], title: "At the tower", status: "live" as const,
      agenda: "", notes: "", number: 2, createdBy: gm, updatedBy: gm,
    }));
    store.state.combats.push(createTimestamped("combat", {
      campaignId: scene().campaignId, active: true, round: 2, turnIndex: 0,
      combatants: [
        { id: "a", tokenId: hero, name: "Cellar explorer", initiative: 14, defeated: false },
        { id: "b", tokenId: companion, name: "Watch captain", initiative: 11, defeated: false },
      ],
    }));
    const waiting = await snapshot(other);
    expect(waiting.body).not.toContain("Cellar explorer");
    expect(waiting.body).not.toContain(hero);
    expect(waiting.body).not.toContain(cellar);
    expect(waiting.json().combats[0].turnPresentation).toEqual({ nextCombatantId: "b" });
    expect(waiting.json().campaignSessions[0].sceneIds).toEqual([ground]);
    const inside = (await snapshot()).json();
    expect(inside.combats[0].turnPresentation).toEqual({ currentCombatantId: "a" });
    expect(inside.campaignSessions[0].sceneIds).toEqual([cellar]);
    token().ownerUserIds = [other];
    token().actorId = undefined;
    expect((await get(path + cellar)).statusCode).toBe(404);
    expect((await get(path + cellar, other)).statusCode).toBe(200);
    store.state.members.find((member) => member.userId === other)!.role = "observer";
    expect((await get(path + cellar, other)).statusCode).toBe(404);
  });

  it("copies only complete pairs and round-trips a split party with new scene and token IDs and no live undo", async () => {
    await connectFloors();
    expect((await post(ground, travel(), player)).statusCode).toBe(200);
    const duplicate = (ids: string[]) => prepareSceneDuplication(store.state, scene().campaignId, {
      operationId: "copy-levels", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt,
      sources: ids.map((sceneId) => ({ sceneId, expectedUpdatedAt: scene(sceneId).updatedAt })),
    });
    expect(duplicate([ground]).scenes[0]?.levels).toBeUndefined();
    const [first, second] = duplicate([ground, cellar]).scenes;
    expect(first!.levels!.links[0]!.destinationSceneId).toBe(second!.id);
    expect(first!.levels!.links[0]!.id).toBe(second!.levels!.links[0]!.id);
    expect(second!.levels!.arrivals).toBeUndefined();
    const archive = makeArchive(store.state, scene().campaignId);
    expect(archive.data.scenes[0]!.levels!.undo).toBeUndefined();
    const scope = archiveForExportScope(archive, { scope: "selected_collections", collections: ["scenes"], version: "0.2.0", redaction: "portable" });
    if (!scope.ok) throw new Error(scope.error);
    const copy = archiveWithRegeneratedIds(scope.archive, { userId: gm, organizationId: "org_demo" });
    const valid = () => validateCampaignArchiveShape(copy, { maxAssetBytes: 1_000_000 });
    expect(valid().ok).toBe(true);
    const restored = emptyState();
    mergeArchive(restored, copy);
    const [bottom, top] = restored.scenes;
    expect(bottom!.levels!.links[0]).toMatchObject({ ...entry, destinationSceneId: top!.id });
    expect(top!.levels!.arrivals).toEqual([restored.tokens[0]!.id]);
    expect(restored.tokens[0]!.sceneId).toBe(top!.id);
    expect(restored.tokens[0]!.id).not.toBe(hero);
    copy.data.scenes[0]!.levels!.links[0]!.destinationSceneId = "unknown";
    expect(valid().ok).toBe(false);
  });

  it("requires room for the complete group, including hidden occupants and closed walls", () => {
    const destination: Scene = { ...scene(cellar), walls: [{ id: "door", x1: 475, y1: 220, x2: 475, y2: 340, blocksVision: true, kind: "door" }] };
    const area = { ...exit, width: 50, height: 50 };
    const travellers: Token[] = [token(), token(companion)];
    expect(planLanding(destination, area, [token()], [])).toBeUndefined();
    destination.walls[0]!.open = true;
    expect(planLanding(destination, area, travellers, [])).toBeUndefined();
    expect(planLanding(destination, area, [token()], [])).toHaveLength(1);
    const hidden = { ...token(companion), sceneId: cellar, hidden: true, x: area.x, y: area.y };
    expect(planLanding(destination, area, [token()], [hidden])).toBeUndefined();
  });
});
