import { Socket } from "node:net";
import { makeArchive, seedState, type Scene, type VisionSnapshot, type Wall } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { mergeArchive } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", seat = "usr_demo_player";
const map = "/api/v1/scenes/scn_vault_entry", campaign = "/api/v1/campaigns/camp_demo";
const secret: Wall = {
  id: "smuggler-trapdoor", kind: "door", x1: 250, y1: 175, x2: 250, y2: 275,
  blocksMovement: true, blocksVision: true, open: false, locked: true, concealed: true, playerAccess: "operate",
};
const span: Wall = { id: "stone", kind: "wall", x1: 250, y1: 0, x2: 250, y2: 500, blocksVision: true, blocksMovement: true };
const path = "/walls/" + secret.id;
const { id: _id, ...placement } = secret;
function fixture() {
  const state = seedState();
  Object.assign(state.scenes[0]!, {
    width: 800, height: 500, walls: [
      { ...span, y2: 175 }, { ...secret }, { ...span, id: "ledge", y2: 275, y1: 500 },
    ],
    fog: [], lights: [], visibilityMode: "dynamic", gridSize: 50,
  });
  const token = state.tokens[0]!;
  Object.assign(token, { x: 200, y: 200, width: 50, height: 50, visionRadius: 320, visionEnabled: true,
    senses: [{ type: "darkvision", range: 320 }] });
  state.tokens.push({ ...token, id: "tok_sentry", name: "Watchman", ownerUserIds: [], actorId: undefined, x: 300, visionEnabled: false });
  return state;
}

let app: Awaited<ReturnType<typeof buildApp>>;
let store: MemoryStateStore;
const scene = () => store.state.scenes[0]!;
const door = () => scene().walls[1]!;
const hero = () => store.state.tokens[0]!;
const headers = (userId = gm, key: string = crypto.randomUUID()) => ({ "x-user-id": userId, "idempotency-key": key });
const edit = (endpoint: string, body: object, userId = gm, method: "PATCH" | "POST" = "PATCH", key?: string) =>
  app.inject({ method, url: map + endpoint, headers: headers(userId, key), payload: { expectedUpdatedAt: scene().updatedAt, ...body } });
const use = () => ({ interaction: { action: "use", tokenId: hero().id, expectedTokenUpdatedAt: hero().updatedAt, open: true } });
const get = (url: string, userId = seat) => app.inject({ url, headers: { "x-user-id": userId } });
const vision = async () => (await get(map + "/vision?includeTokens=true")).json<VisionSnapshot>();
function privateFields(wire: string) {
  for (const clue of [secret.id, '"concealed"', '"playerAccess"', '"doorOffers"', '"sceneEditHistory"']) {
    expect(wire).not.toContain(clue);
  }
}
function sameWall(view: Scene, id: string) {
  expect(view.walls).toEqual([{ ...span, id }]);
}

describe("secret passages", () => {
  beforeEach(async () => {
    store = new MemoryStateStore(fixture());
    app = await buildApp({ store, requestLogStream: { write() {} } });
    await app.ready();
  });
  afterEach(async () => { await app.close(); });

  it("presents a single solid wall across player reads, GM seat previews, table display and point diagnostics", async () => {
    const gmResponse = await get(map, gm);
    expect(gmResponse.statusCode, gmResponse.body).toBe(200);
    const gmView = gmResponse.json<Scene>();
    expect(gmView.walls[1]).toMatchObject(secret);
    const playerView = await get(map);
    const id = playerView.json<Scene>().walls[0]!.id;
    const list = await get(campaign + "/scenes");
    const snapshot = await get(campaign + "/snapshot");
    const preview = await get(map + "/player-preview?userId=" + seat, gm);
    const prepared = await get(map + "/player-preview?userId=" + seat + "&projection=activation", gm);
    const display = await get(campaign + "/table-display", gm);
    const sample = await get(map + "/vision/sample?x=325&y=225");
    for (const response of [playerView, list, snapshot, preview, prepared, display, sample]) {
      expect(response.statusCode, response.body.slice(0, 180)).toBe(200);
      privateFields(response.body);
    }
    for (const scene of [playerView.json(), list.json()[0], snapshot.json().scenes[0],
      preview.json().snapshot.scenes[0], prepared.json().snapshot.scenes[0], display.json().board.scene]) sameWall(scene, id);
    expect(sample.json()).toMatchObject({ visible: false, blockedBy: [{ wallId: id, kind: "wall" }] });
    const view = await vision();
    expect(view.doorOffers).toBeUndefined();
    expect(view.visibleTokens?.map(({ id }) => id)).toEqual(["tok_valen"]);
    expect(preview.json().snapshot.vision.polygons).toEqual(view.polygons);
    // The ray tessellation must not encode the hidden endpoints either.
    scene().walls = [span];
    expect((await vision()).polygons).toEqual(view.polygons);
    expect(gmView.walls).toHaveLength(3);
  });

  it("protects setup, operation, bulk replacement and undo from callers with only delegated scene editing", async () => {
    scene().permissions = { [seat]: ["scene.update", "scene.read"] };
    const alias = (await get(map)).json<Scene>().walls[0]!.id;
    for (const target of [path, "/walls/" + alias]) {
      expect((await edit(target, use(), seat)).statusCode).toBe(404);
      expect((await edit(target, { open: true }, seat)).statusCode).toBe(404);
      const remove = await app.inject({ method: "DELETE", url: map + target + "?expectedUpdatedAt=" + encodeURIComponent(scene().updatedAt),
        headers: headers(seat) });
      expect(remove.statusCode).toBe(404);
    }
    expect((await edit(path, { concealed: false }, seat)).statusCode).toBe(403);
    expect((await edit("/walls", placement, seat, "POST")).statusCode).toBe(403);
    expect((await edit("", { walls: [span] }, seat)).statusCode).toBe(403);
    expect((await edit("", { walls: [secret] }, seat)).statusCode).toBe(403);
    const diagnostics = await get(map + "/rendering/diagnostics");
    privateFields(diagnostics.body);
    expect(diagnostics.json().counts.wallCount).toBe(1);
    expect((await edit(path, { concealed: false })).statusCode).toBe(200);
    expect((await edit("/undo", {}, seat, "POST")).statusCode).toBe(403);
    expect((await edit("/undo", {}, gm, "POST")).statusCode).toBe(200);
    expect(door()).toMatchObject(secret);
    privateFields((await get(map)).body);
  });

  it("keeps opening separate from discovery, preserves the lock and masks old receipts after re-concealment", async () => {
    const stale = scene().updatedAt;
    expect((await edit(path, { concealed: false })).statusCode).toBe(200);
    expect((await edit(path, { expectedUpdatedAt: stale, concealed: true })).statusCode).toBe(409);
    expect(door()).toMatchObject({ open: false, locked: true, playerAccess: "operate" });
    expect((await vision()).doorOffers?.[0]).toMatchObject({ wallId: secret.id, locked: true });
    expect((await edit(path, use(), seat)).statusCode).toBe(409);
    expect((await edit(path, { locked: false })).statusCode).toBe(200);
    const command = { ...use(), expectedUpdatedAt: scene().updatedAt };
    const opened = await edit(path, command, seat, "PATCH", "discover-replay");
    expect(opened.statusCode, opened.body).toBe(200);
    expect(opened.json().walls[1]).toMatchObject({ kind: "door", open: true, id: secret.id });
    expect((await vision()).visibleTokens?.map(({ id }) => id)).toContain("tok_sentry");
    expect((await edit(path, { concealed: true })).statusCode).toBe(200);
    expect(door()).toMatchObject({ concealed: true, open: false, locked: false });
    const replayed = await edit(path, command, seat, "PATCH", "discover-replay");
    expect(replayed.headers["idempotency-replayed"]).toBe("true");
    privateFields(replayed.body);
    expect(replayed.json().walls).toEqual((await get(map)).json().walls);
    expect((await vision()).visibleTokens?.map(({ id }) => id)).not.toContain("tok_sentry");
    expect((await vision()).doorOffers).toBeUndefined();
  });

  it("never broadcasts the door identity before the GM explicitly reveals it", async () => {
    const socket = new Socket();
    const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + seat, wsUpgradeContext(socket));
    const events: string[] = [];
    ws.on("message", (message: unknown) => {
      if (JSON.parse(String(message)).type === "scene.updated") events.push(String(message));
    });
    try {
      expect((await edit(path, { playerAccess: "ask" })).statusCode).toBe(200);
      await expect.poll(() => events.length).toBe(1);
      privateFields(events[0]!);
      expect(JSON.parse(events[0]!).payload.walls).toEqual((await get(map)).json().walls);
      expect((await edit(path, { concealed: false })).statusCode).toBe(200);
      await expect.poll(() => events.length).toBe(2);
      expect(JSON.parse(events[1]!).payload.walls[1]).toMatchObject({ id: secret.id, kind: "door" });
      expect(events[1]).not.toContain("playerAccess");
      expect((await edit(path, { interaction: { ...use().interaction, action: "ask" } }, seat)).statusCode).toBe(200);
      expect(store.state.doorRequests).toHaveLength(1);
      expect((await edit(path, { concealed: true })).statusCode).toBe(200);
      expect(store.state.doorRequests).toHaveLength(0);
      expect((await vision()).doorOffers).toBeUndefined();
    } finally { ws.terminate(); socket.destroy(); }
  });

  it("requires closed, solid passages everywhere and validates history before restoring an archive", async () => {
    for (const invalid of [{ open: true }, { blocksMovement: false }, { blocksVision: false },
      { blocksVisionFrom: "left" }, { concealed: "yes" }]) {
      expect((await edit(path, invalid)).statusCode).toBe(400);
      expect((await edit("", { walls: [{ ...secret, ...invalid }] })).statusCode).toBe(400);
    }
    expect((await edit("/walls", { ...placement, kind: "window" }, gm, "POST")).statusCode).toBe(400);
    expect((await edit("/walls", { kind: "door", x1: 20, x2: 20, y1: 40, y2: 100, concealed: true }, gm, "POST")).statusCode).toBe(200);
    expect(scene().walls.at(-1)).toMatchObject({ kind: "door", concealed: true, open: false, blocksMovement: true, blocksVision: true });
    expect((await edit(path, { kind: "wall" })).statusCode).toBe(200);
    expect(door().concealed).toBeUndefined();
    expect((await edit("/undo", {}, gm, "POST")).statusCode).toBe(200);
    const history = structuredClone(scene().sceneEditHistory);
    const archive = makeArchive(store.state, scene().campaignId);
    expect(archive.data.scenes[0]!.sceneEditHistory).toBeUndefined();
    const check = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 10_000_000 });
    expect(check()).toMatchObject({ ok: true });
    mergeArchive(store.state, structuredClone(archive));
    expect(door()).toMatchObject(secret);
    privateFields((await get(map)).body);
    const archived = archive.data.scenes[0]!;
    archived.walls[1]!.blocksMovement = false;
    expect(check()).toMatchObject({ ok: false });
    archived.walls[1]!.blocksMovement = true;
    // Normal exports drop history. Imported archives can still include it.
    archived.sceneEditHistory = history;
    expect(check()).toMatchObject({ ok: true });
    archived.sceneEditHistory![0]!.state.walls[1]!.open = true;
    expect(check()).toMatchObject({ ok: false });
  });
});
