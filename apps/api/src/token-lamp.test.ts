import {
  isPointVisibleInSceneVision, makeArchive, MAX_SCENE_LIGHTS, seedState, type TokenLamp, type VisionSnapshot,
} from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { mergeArchive } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", owner = "usr_demo_player", guest = "usr_scout";
const map = "/api/v1/scenes/scn_vault_entry", campaign = "/api/v1/campaigns/camp_demo";
const lamp: TokenLamp = {
  lit: true, brightRadius: 70, dimRadius: 150, color: "#ffa95c", ownerControl: true,
  angle: 60, facing: 90, animation: "flicker",
};
const fixture = () => {
  const state = seedState();
  state.users.push({ ...state.users.find((row) => row.id === owner)!, id: guest, email: "guest@example.test" });
  state.members.push({ ...state.members.find((row) => row.userId === owner)!, id: "mem_scout", userId: guest });
  state.organizationMembers.push({ ...state.organizationMembers.find((row) => row.userId === owner)!, id: "org_scout", userId: guest });
  Object.assign(state.scenes[0]!, { width: 800, height: 500, walls: [], fog: [], lights: [], visibilityMode: "dynamic" });
  const hero = state.tokens[0]!;
  Object.assign(hero, { x: 125, y: 175, width: 50, height: 50, visionRadius: 280 });
  state.tokens.push(
    { ...hero, id: "tok_guest", x: 315, name: "Scout", actorId: undefined, ownerUserIds: [guest] },
    { ...hero, id: "tok_guard", x: 235, name: "In the beam", actorId: undefined, ownerUserIds: [], visionEnabled: false },
    { ...hero, id: "tok_shade", y: 295, name: "Off the beam", actorId: undefined, ownerUserIds: [], visionEnabled: false },
  );
  hero.lamp = { ...lamp };
  return state;
};

let app: Awaited<ReturnType<typeof buildApp>>;
let store: MemoryStateStore;
const scene = () => store.state.scenes[0]!;
const hero = () => store.state.tokens[0]!;
const headers = (userId = gm, key: string = crypto.randomUUID()) => ({ "x-user-id": userId, "idempotency-key": key });
const patch = (data: object, userId = gm, key?: string) => app.inject({
  method: "PATCH", url: "/api/v1/tokens/tok_valen", headers: headers(userId, key), payload: { expectedUpdatedAt: hero().updatedAt, ...data },
});
const get = (url: string, userId = owner) => app.inject({ url, headers: { "x-user-id": userId } });
const view = async (userId = owner) => {
  const response = await get(map + "/vision?includeTokens=true", userId);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<VisionSnapshot>();
};
const carried = (sight: VisionSnapshot) => sight.polygons.filter((row) => row.lamp);
const tokenIds = (sight: VisionSnapshot) => sight.visibleTokens?.map((row) => row.id);

describe("a carried lamp at a shared table", () => {
  beforeEach(async () => {
    store = new MemoryStateStore(fixture());
    app = await buildApp({ store, requestLogStream: { write() {} } });
    await app.ready();
  });
  afterEach(async () => { await app.close(); });

  it("illuminates another seat's existing sight, updates the preview, and turns without moving the miniature", async () => {
    const scout = await view(guest);
    expect(tokenIds(scout)).toEqual(["tok_valen", "tok_guest", "tok_guard"]);
    expect(carried(scout)).toHaveLength(2);
    expect(JSON.stringify(carried(scout))).not.toContain("tok_valen");
    expect(carried(scout)[0]?.lamp).toEqual({ x: 150, y: 200, animation: "flicker" });
    const sample = await get(map + "/vision/sample?x=260&y=200", guest);
    expect(sample.statusCode, sample.body).toBe(200);
    expect(sample.json()).toMatchObject({ visible: true, illuminatedBy: [{ source: "light", sourceId: "carried-1" }] });
    const preview = await get(map + "/player-preview?userId=" + guest + "&projection=activation", gm);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(carried(preview.json().snapshot.vision)).toEqual(carried(scout));
    const display = await get(campaign + "/table-display", gm);
    expect(display.statusCode, display.body).toBe(200);
    expect(display.body).not.toContain(lamp.color);
    expect(display.body).not.toContain("tok_valen");
    const oldRotation = hero().rotation;
    const response = await patch({ lampControl: { facing: 180 } }, owner);
    expect(response.statusCode, response.body).toBe(200);
    expect(hero().rotation).toBe(oldRotation);
    expect(tokenIds(await view())).toEqual(["tok_valen", "tok_shade"]);
    expect(tokenIds(await view(guest))).toEqual(["tok_valen", "tok_guest", "tok_shade"]);
    expect((await patch({ lampControl: { lit: false } }, owner)).statusCode).toBe(200);
    expect(tokenIds(await view(guest))).toEqual(["tok_guest"]);
    expect(carried(await view())).toEqual([]);
  });

  it("conceals a source behind a closed door, roof or fog and ignores lights on hidden pieces and GM layers", async () => {
    scene().walls = [{ id: "door", kind: "door", x1: 220, y1: 0, x2: 220, y2: 500, blocksMovement: true, blocksVision: true }];
    const concealed = async () => {
      const scout = await view(guest);
      expect(carried(scout)).toHaveLength(0);
      expect(JSON.stringify(scout)).not.toContain("tok_valen");
      expect(JSON.stringify(scout)).not.toContain(lamp.color);
      expect(tokenIds(scout)).toEqual(["tok_guest"]);
    };
    await concealed();
    expect(carried(await view())).toHaveLength(2);
    expect(tokenIds(await view())).toEqual(["tok_valen"]);
    scene().walls[0]!.open = true;
    expect(tokenIds(await view(guest))).toContain("tok_guard");
    scene().fog = [{ id: "hide", hidden: false, mode: "hide", x: 150, y: 200, radius: 25 }];
    await concealed();
    scene().fog = [];
    scene().foregroundTiles = [
      { id: "cue", x: 300, y: 175, width: 70, height: 55, kind: "cue", label: "Alert", entryText: "The brass dial turns.", audience: "players" },
      { id: "roof", x: 110, y: 170, width: 80, height: 70, kind: "roof", label: "Boathouse", audience: "players" },
    ];
    hero().lamp!.dimRadius = 230;
    await concealed();
    expect((await view(guest)).foreground?.entries ?? []).toEqual([]);
    expect(carried(await view())).toHaveLength(2);
    scene().foregroundTiles = [];
    hero().hidden = true;
    await concealed();
    expect(carried(await view(gm))).toHaveLength(0);
    hero().hidden = false;
    hero().layer = "gm";
    await concealed();
    hero().layer = "player";
    store.state.tokens[1]!.visionEnabled = false;
    await concealed();
  });

  it("obeys magical darkness, normal sight distance and remembered ground when a lit carrier moves", async () => {
    scene().lights = [{ id: "magic", x: 260, y: 200, radius: 32, color: "#181820", kind: "darkness", magical: true }];
    hero().senses = [{ type: "darkvision", range: 115 }];
    expect(tokenIds(await view())).not.toContain("tok_guard");
    hero().senses = [{ type: "truesight", range: 115 }];
    expect(tokenIds(await view())).toContain("tok_guard");
    hero().senses = [];
    scene().lights = [];
    hero().visionRadius = 100;
    expect(tokenIds(await view())).not.toContain("tok_guard");
    hero().visionRadius = 280;
    const setting = await app.inject({ method: "PATCH", url: map, headers: headers(),
      payload: { expectedUpdatedAt: scene().updatedAt, mapMemory: { mode: "individual" } } });
    expect(setting.statusCode, setting.body).toBe(200);
    const move = await app.inject({ method: "POST", url: map + "/tokens/move", headers: headers(owner),
      payload: { expectedSceneUpdatedAt: scene().updatedAt, changes: [{ tokenId: hero().id, x: 425, y: 175, expectedUpdatedAt: hero().updatedAt }] } });
    expect(move.statusCode, move.body).toBe(200);
    const after = await view();
    expect(carried(after)[0]?.lamp).toMatchObject({ x: 450, y: 200 });
    expect(isPointVisibleInSceneVision({ x: 260, y: 200 }, { ...after, visibilityMode: scene().visibilityMode })).toBe(false);
    expect(tokenIds(after)).not.toContain("tok_guard");
    const mask = after.mapMemory!.mask!;
    const discovered = (x: number, y: number) => {
      const cell = Math.floor(y * mask.rows / 500) * mask.columns + Math.floor(x * mask.columns / 800);
      return Boolean(Buffer.from(mask.cells, "base64")[cell >> 3]! & (1 << (cell & 7)));
    };
    expect([discovered(260, 200), discovered(150, 320), discovered(560, 200)]).toEqual([true, false, true]);
    const undo = await app.inject({ method: "POST", url: map + "/tokens/move", headers: headers(owner), payload: move.json().undo });
    expect(undo.statusCode, undo.body).toBe(200);
    expect(carried(await view())[0]?.lamp).toMatchObject({ x: 150, y: 200 });
  });

  it("guards a delegated switch against stale commands, mixed writes, locks, revoked control and replay", async () => {
    expect((await patch({ lamp }, owner)).statusCode).toBe(403);
    expect((await patch({ lampControl: { lit: false } }, guest)).statusCode).toBe(403);
    expect((await patch({ lampControl: { dimRadius: 900 } }, owner)).statusCode).toBe(400);
    expect((await patch({ lampControl: { lit: false }, x: 300 }, owner)).statusCode).toBe(400);
    expect((await patch({ lampControl: { facing: -90 } }, owner)).statusCode).toBe(400);
    expect((await patch({ lampControl: {} }, owner)).statusCode).toBe(400);
    expect((await patch({ lamp: { ...lamp, shadows: false } })).statusCode).toBe(400);
    expect(hero().lamp).toEqual(lamp);
    expect(hero().x).toBe(125);
    const command = { lampControl: { lit: false }, expectedUpdatedAt: hero().updatedAt };
    const noKey = await app.inject({ method: "PATCH", url: "/api/v1/tokens/tok_valen", payload: command, headers: { "x-user-id": owner } });
    expect(noKey.statusCode).toBe(400);
    expect((await patch(command, owner, "dim-the-light")).statusCode).toBe(200);
    expect((await patch(command, owner)).statusCode).toBe(409);
    expect((await patch(command, owner, "dim-the-light")).headers["idempotency-replayed"]).toBe("true");
    expect(store.state.auditLogs.filter((row) => row.action === "token.lamp")).toHaveLength(1);
    expect((await patch({ locked: true })).statusCode).toBe(200);
    expect((await patch(command, owner, "dim-the-light")).statusCode).toBe(403);
    expect((await patch({ lampControl: { lit: true } }, owner)).statusCode).toBe(403);
    expect((await patch({ locked: false })).statusCode).toBe(200);
    expect((await patch({ lamp: { ...lamp, ownerControl: false } })).statusCode).toBe(200);
    expect((await patch({ lampControl: { lit: false } }, owner)).statusCode).toBe(403);
    expect((await patch({ lamp: null })).statusCode).toBe(200);
    expect(hero().lamp).toBeUndefined();
    expect((await patch({ lampControl: { lit: true } }, owner)).statusCode).toBe(403);
  });

  it("validates initial equipment, preserves it in archives and checks the light cap even without token sight", async () => {
    const create = (light: object) => app.inject({ method: "POST", url: map + "/tokens", headers: headers(),
      payload: { name: "Iron wisp", x: 400, y: 50, lamp: light, visionEnabled: false, expectedUpdatedAt: scene().updatedAt } });
    expect((await create({ ...lamp, color: "invalid" })).statusCode).toBe(400);
    const made = await create(lamp);
    expect(made.statusCode, made.body).toBe(200);
    expect(made.json().lamp).toEqual(lamp);
    const archive = makeArchive(store.state, scene().campaignId);
    const check = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 10_000_000 });
    expect(check()).toMatchObject({ ok: true });
    mergeArchive(store.state, structuredClone(archive));
    expect(hero().lamp).toEqual(lamp);
    archive.data.tokens[0]!.lamp = { ...lamp, dimRadius: -1 };
    expect(check()).toMatchObject({ ok: false, error: expect.stringMatching(/carried light/) });
    scene().lights = Array.from({ length: MAX_SCENE_LIGHTS - 2 }, (_, i) => ({ id: "lit" + i, x: 100, y: 100, radius: 5, color: "#ffffff" }));
    const over = await create(lamp);
    expect(over.statusCode, over.body).toBe(422);
    expect(over.json().code ?? over.json().error).toBe("scene_vision_budget_exceeded");
  });
});
