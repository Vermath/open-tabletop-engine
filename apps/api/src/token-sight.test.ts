import { makeArchive, seedState, type TokenVisionCone, type VisionSnapshot } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { mergeArchive } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", owner = "usr_demo_player";
const map = "/api/v1/scenes/scn_vault_entry";
const north: TokenVisionCone = { angle: 75, facing: 0 };
const east: TokenVisionCone = { angle: 75, facing: 90 };
const senses = [{ type: "darkvision", range: 180 }];
function fixture() {
  const state = seedState();
  Object.assign(state.scenes[0]!, { width: 800, height: 500, walls: [], fog: [], lights: [], visibilityMode: "dynamic", gridSize: 50 });
  const eye = state.tokens[0]!;
  Object.assign(eye, { x: 200, y: 200, width: 50, height: 50, rotation: 235, visionEnabled: true, visionRadius: 200 });
  const guard = { ...eye, actorId: undefined, visionEnabled: false, ownerUserIds: [] };
  state.tokens.push(
    { ...guard, id: "north", name: "North post", y: 100 },
    { ...guard, id: "east", name: "East post", x: 300 },
    { ...guard, id: "private", name: "Private post", hidden: true, x: 310 },
  );
  return state;
}

let app: Awaited<ReturnType<typeof buildApp>>;
let store: MemoryStateStore;
const scene = () => store.state.scenes[0]!;
const eye = () => store.state.tokens[0]!;
const headers = (userId = gm, key: string = crypto.randomUUID()) => ({ "x-user-id": userId, "idempotency-key": key });
const patch = (data: object, userId = gm, key?: string) => app.inject({
  method: "PATCH", url: "/api/v1/tokens/tok_valen", headers: headers(userId, key), payload: { expectedUpdatedAt: eye().updatedAt, ...data },
});
const get = (url: string, userId = owner) => app.inject({ url: map + url, headers: { "x-user-id": userId } });
const view = async () => {
  const response = await get("/vision?includeTokens=true");
  expect(response.statusCode, response.body).toBe(200);
  return response.json<VisionSnapshot>();
};
const ids = async () => (await view()).visibleTokens?.map((row) => row.id);

describe("directional token sight", () => {
  beforeEach(async () => {
    store = new MemoryStateStore(fixture());
    app = await buildApp({ store, requestLogStream: { write() {} } });
    await app.ready();
  });
  afterEach(async () => { await app.close(); });

  it("turns the seat and GM preview together, keeps lamp direction separate and restores the full circle", async () => {
    expect(await ids()).toEqual(["tok_valen"]);
    const response = await patch({ visionCone: north, senses });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({ visionCone: north, senses });
    expect(await ids()).toEqual(["tok_valen", "north"]);
    expect((await get("/vision/sample?x=225&y=125")).json()).toMatchObject({ visible: true });
    expect((await get("/vision/sample?x=325&y=225")).json()).toMatchObject({ visible: false });
    const preview = await get("/player-preview?userId=" + owner, gm);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json().snapshot.vision.polygons).toEqual((await view()).polygons);
    expect(preview.body).not.toContain("East post");
    expect(preview.body).not.toContain("Private post");
    const lamp = { lit: true, brightRadius: 45, dimRadius: 140, color: "#fabc68", ownerControl: true,
      angle: 60, facing: 260, animation: "flicker" };
    expect((await patch({ lamp })).statusCode).toBe(200);
    expect((await patch({ visionCone: east })).statusCode).toBe(200);
    expect(await ids()).toEqual(["tok_valen", "east"]);
    expect(eye()).toMatchObject({ rotation: 235, lamp, visionCone: east });
    expect((await patch({ visionCone: null })).statusCode).toBe(200);
    expect(eye().visionCone).toBeUndefined();
    expect(await ids()).toEqual(["tok_valen", "north", "east"]);
  });

  it("offers the door only when it can be reached and seen, respecting darkness and all-direction senses", async () => {
    scene().walls = [{ id: "oak", kind: "door", x1: 250, y1: 175, x2: 250, y2: 275, blocksMovement: true,
      blocksVision: true, playerAccess: "operate" }];
    expect((await patch({ visionCone: north, senses })).statusCode).toBe(200);
    expect((await view()).doorOffers).toBeUndefined();
    expect((await patch({ visionCone: east })).statusCode).toBe(200);
    expect((await view()).doorOffers).toHaveLength(1);
    expect(await ids()).toEqual(["tok_valen"]);
    scene().walls[0]!.open = true;
    expect(await ids()).toEqual(["tok_valen", "east"]);
    scene().lights = [{ id: "dark", kind: "darkness", magical: true, x: 225, y: 225, radius: 150, color: "#080808" }];
    expect(await ids()).toEqual(["tok_valen"]);
    expect((await view()).doorOffers).toBeUndefined();
    expect((await patch({ senses: [{ type: "truesight", range: 140 }] })).statusCode).toBe(200);
    expect(await ids()).toEqual(["tok_valen", "east"]);
    expect((await patch({ senses: [{ type: "blindsight", range: 140 }] })).statusCode).toBe(200);
    expect(await ids()).toEqual(["tok_valen", "north", "east"]);
    expect((await patch({ visionEnabled: false })).statusCode).toBe(200);
    expect(await ids()).toEqual(["tok_valen"]);
  });

  it("keeps field of view under token update permission, validates combined edits and checks revision and retry", async () => {
    const command = { visionCone: north, senses, expectedUpdatedAt: eye().updatedAt };
    expect((await patch(command, owner)).statusCode).toBe(403);
    expect((await patch({ ...command, x: 300 }, owner)).statusCode).toBe(403);
    for (const invalid of [{ ...north, angle: 14 }, { ...north, angle: 360 }, { ...north, facing: -0.5 },
      { ...north, facing: 360 }, { ...north, extra: 1 }, [], true, { angle: 90 }, "east"]) {
      expect((await patch({ visionCone: invalid, senses })).statusCode).toBe(400);
    }
    expect((await patch({ visionCone: north, senses: [...senses, ...senses] })).statusCode).toBe(400);
    expect(eye().senses).toBeUndefined();
    expect(eye().visionCone).toBeUndefined();
    expect((await patch(command, gm, "watch-north")).statusCode).toBe(200);
    expect((await patch({ visionCone: east })).statusCode).toBe(200);
    expect((await patch(command)).statusCode).toBe(409);
    expect((await patch(command, gm, "watch-north")).headers["idempotency-replayed"]).toBe("true");
    expect(eye().visionCone).toEqual(east);
  });

  it("validates newly placed eyes and round-trips their settings with the campaign", async () => {
    const create = (visionCone: TokenVisionCone | null) => app.inject({ method: "POST", url: map + "/tokens", headers: headers(),
      payload: { name: "Lookout", x: 400, y: 50, visionEnabled: true, visionCone, senses, expectedUpdatedAt: scene().updatedAt } });
    expect((await create({ ...east, angle: 240 })).statusCode).toBe(400);
    expect((await create(null)).statusCode).toBe(400);
    const made = await create(east);
    expect(made.statusCode, made.body).toBe(200);
    expect(made.json()).toMatchObject({ visionCone: east, senses });
    const archive = makeArchive(store.state, scene().campaignId);
    const check = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 10_000_000 });
    expect(check()).toMatchObject({ ok: true });
    store.state.tokens = [];
    mergeArchive(store.state, structuredClone(archive));
    expect(store.state.tokens.find((token) => token.id === made.json().id)).toMatchObject({ visionCone: east, senses });
    archive.data.tokens[0]!.visionCone = { ...east, angle: 181 };
    expect(check()).toMatchObject({ ok: false, error: expect.stringMatching(/vision cone/) });
  });
});
