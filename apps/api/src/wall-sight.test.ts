import { makeArchive, seedState, type VisionSnapshot, type Wall } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { mergeArchive } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", west = "usr_demo_player", east = "usr_scout";
const map = "/api/v1/scenes/scn_vault_entry";
const screen: Wall = { id: "screen", kind: "wall", x1: 400, x2: 400, y1: 20, y2: 480,
  blocksVision: true, blocksVisionFrom: "left", blocksMovement: true };
function fixture() {
  const state = seedState();
  state.users.push({ ...state.users.find((row) => row.id === west)!, id: east, email: "east@example.test" });
  state.members.push({ ...state.members.find((row) => row.userId === west)!, id: "mem_east", userId: east });
  state.organizationMembers.push({ ...state.organizationMembers.find((row) => row.userId === west)!, id: "org_east", userId: east });
  Object.assign(state.scenes[0]!, { width: 800, height: 500, walls: [], fog: [], lights: [], visibilityMode: "dynamic", gridSize: 50 });
  const token = state.tokens[0]!;
  Object.assign(token, { x: 275, y: 225, width: 50, height: 50, visionRadius: 300, visionEnabled: true, senses: [{ type: "darkvision", range: 300 }] });
  state.tokens.push({ ...token, id: "tok_scout", name: "Eastern scout", actorId: undefined, ownerUserIds: [east], x: 475 });
  return state;
}

let app: Awaited<ReturnType<typeof buildApp>>;
let store: MemoryStateStore;
const scene = () => store.state.scenes[0]!;
const wall = () => scene().walls[0]!;
const headers = (userId = gm, key: string = crypto.randomUUID()) => ({ "x-user-id": userId, "idempotency-key": key });
const edit = (path: string, patch: object, userId = gm, method: "PATCH" | "POST" = "PATCH", key?: string) =>
  app.inject({ method, url: map + path, headers: headers(userId, key), payload: { expectedUpdatedAt: scene().updatedAt, ...patch } });
const get = (path: string, userId: string) => app.inject({ url: map + path, headers: { "x-user-id": userId } });
const view = async (userId: string) => {
  const response = await get("/vision?includeTokens=true", userId);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<VisionSnapshot>();
};
const visible = async (userId: string) => (await view(userId)).visibleTokens?.map((token) => token.id);

describe("one-way wall edits", () => {
  beforeEach(async () => {
    store = new MemoryStateStore(fixture());
    app = await buildApp({ store, requestLogStream: { write() {} } });
    await app.ready();
  });
  afterEach(async () => { await app.close(); });

  it("uses each seat's side on live, preview and sample endpoints, flips and undoes through normal scene edits", async () => {
    const { id: _serverAssigned, ...placement } = screen;
    const create = await edit("/walls", placement, gm, "POST");
    expect(create.statusCode, create.body).toBe(200);
    expect(wall()).toMatchObject({ blocksVisionFrom: "left", blocksMovement: true });
    expect(await visible(west)).toEqual(["tok_valen", "tok_scout"]);
    expect(await visible(east)).toEqual(["tok_scout"]);
    const sample = await get("/vision/sample?x=300&y=250", east);
    expect(sample.json()).toMatchObject({ visible: false, blockedBy: [{ source: "token", wallId: wall().id }] });
    const preview = await get("/player-preview?userId=" + east, gm);
    expect(preview.json().snapshot.vision.polygons).toEqual((await view(east)).polygons);
    expect(preview.json().snapshot.tokens.map((row: { id: string }) => row.id)).toEqual(["tok_scout"]);
    const path = "/walls/" + wall().id;
    const command = { expectedUpdatedAt: scene().updatedAt, blocksVisionFrom: "right" };
    expect((await edit(path, command, west)).statusCode).toBe(403);
    const turned = await edit(path, command, gm, "PATCH", "flip-balcony");
    expect(turned.statusCode, turned.body).toBe(200);
    expect((await edit(path, command)).statusCode).toBe(409);
    expect((await edit(path, command, gm, "PATCH", "flip-balcony")).headers["idempotency-replayed"]).toBe("true");
    expect(await visible(west)).toEqual(["tok_valen"]);
    expect(await visible(east)).toEqual(["tok_valen", "tok_scout"]);
    expect((await edit("/undo", {}, gm, "POST")).statusCode).toBe(200);
    expect(wall()).toMatchObject({ blocksVisionFrom: "left", blocksMovement: true });
    expect(await visible(east)).toEqual(["tok_scout"]);
    expect((await edit(path, { blocksVisionFrom: "both", blocksMovement: false })).statusCode).toBe(200);
    expect(await visible(west)).toEqual(["tok_valen"]);
    expect(await visible(east)).toEqual(["tok_scout"]);
    expect(wall().blocksMovement).toBe(false);
  });

  it("applies the same directional rule to sight-only screens between an owned token and a door handle", async () => {
    scene().visibilityMode = "fog";
    const curtain = { ...screen, x1: 315, x2: 315, blocksMovement: false, kind: "terrain" as const };
    const door: Wall = { ...screen, id: "door", x1: 335, x2: 335, kind: "door", playerAccess: "operate", blocksVisionFrom: undefined };
    expect((await edit("", { walls: [curtain, door] })).statusCode).toBe(200);
    expect((await view(west)).doorOffers?.[0]?.wallId).toBe("door");
    expect((await edit("/walls/screen", { blocksVisionFrom: "right" })).statusCode).toBe(200);
    expect((await view(west)).doorOffers).toBeUndefined();
    expect((await edit("/walls/screen", { blocksVisionFrom: "left", blocksMovement: true })).statusCode).toBe(200);
    expect((await view(west)).doorOffers).toBeUndefined();
    expect((await edit("/walls/screen", { blocksVision: false })).statusCode).toBe(200);
    expect(wall().blocksVisionFrom).toBeUndefined();
    expect((await view(west)).doorOffers).toBeUndefined();
  });

  it("keeps directional shadows consistent in sample diagnostics and skips sources that bypass walls", async () => {
    scene().walls = [{ ...screen }];
    scene().lights = [
      { id: "passes", x: 480, y: 250, radius: 280, color: "#ffffff", shadows: false },
      { id: "stops", x: 485, y: 250, radius: 280, color: "#ffffff" },
    ];
    store.state.tokens.push({ ...store.state.tokens[1]!, id: "secret", hidden: true });
    const sample = await get("/vision/sample?x=300&y=250", east);
    expect(sample.json().blockedBy.map((item: { sourceId: string }) => item.sourceId)).toEqual(["tok_scout", "stops"]);
    expect(sample.body).not.toContain("secret");
  });

  it("validates single edits, bulk replacements, new scenes and imported history without weakening old opaque barriers", async () => {
    const createMap = (record: object) => app.inject({ url: "/api/v1/campaigns/camp_demo/scenes", method: "POST",
      headers: headers(), payload: { name: "Balcony", walls: [record], expectedUpdatedAt: store.state.campaigns[0]!.updatedAt } });
    const bad = { ...screen, blocksVisionFrom: "north" };
    expect((await createMap(bad)).statusCode).toBe(400);
    for (const invalid of [bad, { ...screen, blocksVision: false }, { ...screen, y2: 20.1 }, { ...screen, blocksVisionFrom: null }]) {
      expect((await edit("", { walls: [invalid] })).statusCode).toBe(400);
      const { id: _serverAssigned, ...placement } = invalid;
      expect((await edit("/walls", placement, gm, "POST")).statusCode).toBe(400);
    }
    expect(scene().walls).toHaveLength(0);
    expect((await edit("", { walls: [screen] })).statusCode).toBe(200);
    expect((await edit("/walls/screen", { blocksVisionFrom: "top" })).statusCode).toBe(400);
    expect((await edit("/walls/screen", { y1: 479.8 })).statusCode).toBe(400);
    const archive = makeArchive(store.state, scene().campaignId);
    const check = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 10_000_000 });
    expect(check()).toMatchObject({ ok: true });
    scene().walls = [];
    mergeArchive(store.state, structuredClone(archive));
    expect(wall()).toEqual(screen);
    archive.data.scenes.find((item) => item.id === scene().id)!.walls[0]!.blocksVisionFrom = "north" as never;
    expect(check()).toMatchObject({ ok: false, error: expect.stringMatching(/sight direction/) });
  });
});
