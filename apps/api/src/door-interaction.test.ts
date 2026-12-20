import { Socket } from "node:net";
import { makeArchive, seedState, type DoorInteraction, type VisionSnapshot, type Wall } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { mergeArchive } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { doorHandle } from "./door-offers.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", owner = "usr_demo_player", guest = "usr_scout";
const map = "/api/v1/scenes/scn_vault_entry", campaign = "/api/v1/campaigns/camp_demo";
const oak: Wall = { id: "oak", kind: "door", x1: 250, y1: 175, x2: 250, y2: 275,
  blocksMovement: true, blocksVision: true, open: false };
function fixture() {
  const state = seedState();
  state.users.push({ ...state.users.find((row) => row.id === owner)!, id: guest, email: "guest@example.test" });
  state.members.push({ ...state.members.find((row) => row.userId === owner)!, id: "mem_scout", userId: guest });
  state.organizationMembers.push({ ...state.organizationMembers.find((row) => row.userId === owner)!, id: "org_scout", userId: guest });
  Object.assign(state.scenes[0]!, { width: 800, height: 500, walls: [{ ...oak }], fog: [], lights: [], visibilityMode: "fog", gridSize: 50 });
  const token = state.tokens[0]!;
  Object.assign(token, { x: 200, y: 200, width: 50, height: 50, visionRadius: 320, visionEnabled: true });
  state.tokens.push({ ...token, id: "tok_scout", name: "Scout", ownerUserIds: [guest], actorId: undefined, x: 500 });
  return state;
}

let app: Awaited<ReturnType<typeof buildApp>>;
let store: MemoryStateStore;
const scene = () => store.state.scenes[0]!;
const hero = () => store.state.tokens[0]!;
const wall = () => scene().walls[0]!;
const headers = (userId: string, key: string = crypto.randomUUID()) => ({ "x-user-id": userId, "idempotency-key": key });
const patch = (data: object, userId = gm, key?: string) => app.inject({
  url: map + "/walls/oak", method: "PATCH", headers: headers(userId, key), payload: { expectedUpdatedAt: scene().updatedAt, ...data },
});
const use = (action: "use" | "ask" = "use"): DoorInteraction => ({
  action, tokenId: hero().id, expectedTokenUpdatedAt: hero().updatedAt, open: !wall().open,
});
const act = (interaction: DoorInteraction, userId = owner, key?: string) => patch({ interaction }, userId, key);
const get = (url: string, userId = owner) => app.inject({ url, headers: { "x-user-id": userId } });
const vision = async (userId = owner) => {
  const response = await get(map + "/vision?includeTokens=true", userId);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<VisionSnapshot>();
};
const first = async () => (await vision()).doorOffers?.[0];
const prompt = async () => (await vision(gm)).doorPrompts?.[0];

describe("nearby door and window interactions", () => {
  beforeEach(async () => {
    store = new MemoryStateStore(fixture());
    app = await buildApp({ store, requestLogStream: { write() {} } });
    await app.ready();
  });
  afterEach(async () => { await app.close(); });

  it("keeps legacy doors GM-only, scopes capabilities to the right seat and records ordinary wall history", async () => {
    expect(await first()).toBeUndefined();
    expect((await act(use())).statusCode).toBe(409);
    expect((await patch({ open: true }, owner)).statusCode).toBe(403);
    expect((await patch({ playerAccess: "operate" }, owner)).statusCode).toBe(403);
    expect((await patch({ playerAccess: "any" })).statusCode).toBe(400);
    expect((await patch({ playerAccess: "operate" })).statusCode).toBe(200);
    expect(await first()).toMatchObject({ access: "operate", tokenId: hero().id, kind: "door", open: false, x: 250, y: 225 });
    expect((await vision(guest)).doorOffers).toBeUndefined();
    expect((await vision(gm)).doorOffers).toBeUndefined();
    expect((await get(map, guest)).body).not.toContain("playerAccess");
    expect((await get(map, gm)).json().walls[0]).toHaveProperty("playerAccess", "operate");
    expect((await act(use(), guest)).statusCode).toBe(409);
    expect((await act(use("ask"))).statusCode).toBe(409);
    expect((await patch({ interaction: use(), locked: false }, owner)).statusCode).toBe(400);
    expect((await patch({ interaction: { ...use(), unlock: true } }, owner)).statusCode).toBe(400);
    const ready = use();
    const previous = scene().updatedAt;
    const opened = await act(ready);
    expect(opened.statusCode, opened.body).toBe(200);
    expect(opened.json().walls[0]).toMatchObject({ kind: "door", open: true });
    expect(opened.body).not.toContain("playerAccess");
    expect(opened.body).not.toContain("editHistory");
    expect((await patch({ interaction: ready, expectedUpdatedAt: previous }, owner)).statusCode).toBe(409);
    expect((await act(ready)).statusCode).toBe(409);
    const undo = await app.inject({ url: map + "/undo", method: "POST", headers: headers(gm),
      payload: { expectedUpdatedAt: scene().updatedAt } });
    expect(undo.statusCode, undo.body).toBe(200);
    expect(wall()).toMatchObject({ open: false, playerAccess: "operate" });
  });

  it("requires a clear reach from the acting piece even through transparent, fogged or unlit space", async () => {
    wall().playerAccess = "operate";
    const denied = async () => {
      expect(await first()).toBeUndefined();
      expect((await act(use())).statusCode).toBe(409);
      expect(wall().open).toBe(false);
    };
    hero().locked = true;
    await denied();
    hero().locked = false;
    hero().hidden = true;
    await denied();
    hero().hidden = false;
    hero().x = 174;
    await denied();
    hero().x = 175;
    expect(doorHandle(scene(), hero(), wall())).toEqual({ x: 250, y: 225 });
    scene().walls.push({ ...oak, x1: 230, x2: 230, kind: "window", id: "glass", blocksVision: false });
    await denied();
    scene().walls[1]!.open = true;
    expect(await first()).toBeDefined();
    scene().fog = [{ id: "fog", mode: "hide", hidden: false, x: 237, y: 225, radius: 3 }];
    await denied();
    scene().fog = [];
    scene().foregroundTiles = [{ id: "eave", x: 231, y: 190, width: 45, height: 80,
      audience: "players", kind: "roof", label: "Stable" }];
    await denied();
    scene().foregroundTiles = [];
    scene().visibilityMode = "dynamic";
    await denied();
    hero().lamp = { lit: true, brightRadius: 60, dimRadius: 100, angle: 360, facing: 0,
      ownerControl: true, animation: "none", color: "#ffaa66" };
    expect(await first()).toBeDefined();
    hero().visionEnabled = false;
    store.state.tokens.push({ ...hero(), id: "tok_ally", x: 60, visionEnabled: true });
    await denied();
    hero().visionEnabled = true;
    const before = use();
    hero().updatedAt = "2026-07-18T01:00:00.000Z";
    expect((await act(before)).statusCode).toBe(409);
    expect((await act(use())).statusCode).toBe(200);
  });

  it("keeps the queue private, supports withdrawal and decline, and requires explicit GM unlocking", async () => {
    Object.assign(wall(), { playerAccess: "operate", locked: true });
    expect(await first()).toMatchObject({ locked: true });
    expect((await act(use())).statusCode).toBe(409);
    wall().playerAccess = "ask";
    expect((await act(use())).statusCode).toBe(409);
    const updatedAt = scene().updatedAt;
    const ask = use("ask");
    expect((await act(ask, owner, "ask-again")).statusCode).toBe(200);
    expect((await act(ask, owner, "ask-again")).headers["idempotency-replayed"]).toBe("true");
    expect(store.state.doorRequests).toHaveLength(1);
    expect((await act(ask)).statusCode).toBe(409);
    const request = (await prompt())!;
    expect(request).toMatchObject({ sceneId: scene().id, tokenName: hero().name, locked: true, open: true });
    expect((await first())?.request).toMatchObject({ id: request.id, declined: false });
    expect((await vision()).doorPrompts).toBeUndefined();
    expect((await get(map + "/vision", guest)).body).not.toContain(request.id);
    expect((await get(campaign + "/table-display", gm)).body).not.toContain(request.id);
    expect((await get(map, gm)).body).not.toContain(request.id);
    expect((await get(map + "/player-preview?userId=" + guest + "&projection=activation", gm)).body).not.toContain(request.id);
    expect((await get(map + "/player-preview?userId=" + owner, gm)).json().snapshot.vision).not.toHaveProperty("doorOffers");
    expect((await get(map + "/vision?previewUserId=" + owner, gm)).json()).not.toHaveProperty("doorOffers");
    expect((await act({ action: "approve", requestId: request.id, unlock: true })).statusCode).toBe(403);
    expect((await act({ action: "withdraw", requestId: request.id }, guest)).statusCode).toBe(409);
    expect((await act({ action: "withdraw", requestId: request.id })).statusCode).toBe(200);
    expect(await prompt()).toBeUndefined();
    expect((await act(ask)).statusCode).toBe(200);
    const next = (await prompt())!.id;
    expect((await act({ action: "decline", requestId: next }, gm)).statusCode).toBe(200);
    expect(await prompt()).toBeUndefined();
    expect((await first())?.request).toMatchObject({ id: next, declined: true });
    expect((await act(ask)).statusCode).toBe(200);
    expect(scene().updatedAt).toBe(updatedAt);
    const approve = { action: "approve", requestId: (await prompt())!.id } as const;
    expect((await act(approve, gm)).statusCode).toBe(409);
    expect(wall().locked).toBe(true);
    expect((await act({ ...approve, unlock: true }, gm)).statusCode).toBe(200);
    expect(wall()).toMatchObject({ open: true, locked: false });
    expect(store.state.doorRequests).toEqual([]);
  });

  it("rechecks expiry, membership, token and visibility before GM approval without mutating previews", async () => {
    wall().playerAccess = "ask";
    const ask = async () => {
      expect((await act(use("ask"))).statusCode).toBe(200);
      return { action: "approve", requestId: (await prompt())!.id } as const;
    };
    const first = await ask();
    store.state.doorRequests[0]!.expiresAt = "2020-01-01T00:00:00.000Z";
    expect(await prompt()).toBeUndefined();
    expect((await act(first, gm)).statusCode).toBe(409);
    expect(store.state.doorRequests).toHaveLength(1);
    const second = await ask();
    hero().updatedAt = "2026-07-17T00:00:00.000Z";
    expect(await prompt()).toBeUndefined();
    expect((await act(second, gm)).statusCode).toBe(409);
    const third = await ask();
    store.state.members.find((member) => member.userId === owner)!.id = "mem_new";
    expect((await act(third, gm)).statusCode).toBe(409);
    const last = await ask();
    const before = structuredClone(store.state.doorRequests);
    await get(map + "/player-preview?userId=" + owner + "&projection=activation", gm);
    expect(store.state.doorRequests).toEqual(before);
    scene().fog = [{ id: "cover", x: 225, y: 225, hidden: false, mode: "hide", radius: 100 }];
    expect((await act(last, gm)).statusCode).toBe(409);
    expect(wall().open).toBe(false);
  });

  it("operates windows while keeping the opening clear and never permits locking one", async () => {
    Object.assign(wall(), { playerAccess: "operate", kind: "window", blocksVision: false });
    expect((await patch({ locked: true })).statusCode).toBe(400);
    expect(await first()).toMatchObject({ kind: "window" });
    expect((await act(use())).statusCode).toBe(200);
    store.state.tokens.at(-1)!.x = 240;
    expect((await act(use())).statusCode).toBe(409);
    expect(wall().open).toBe(true);
    store.state.tokens.at(-1)!.x = 250;
    expect((await act(use())).statusCode).toBe(200);
    expect(wall()).toMatchObject({ open: false, blocksMovement: true, blocksVision: false });
    expect((await patch({ kind: "wall" })).statusCode).toBe(200);
    expect(wall().playerAccess).toBeUndefined();
    expect((await patch({ playerAccess: "operate" })).statusCode).toBe(400);
  });

  it("signals queue changes to reviewers without exposing the request to other seats", async () => {
    wall().playerAccess = "ask";
    const connect = async (userId: string) => {
      const socket = new Socket();
      const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + userId, wsUpgradeContext(socket));
      const events: string[] = [];
      ws.on("message", (message: unknown) => {
        if (JSON.parse(String(message)).type === "scene.doors.changed") events.push(String(message));
      });
      return { close() { ws.terminate(); socket.destroy(); }, events };
    };
    const observer = await connect(guest);
    const editor = await connect(gm);
    const visitor = await connect(owner);
    try {
      expect((await act(use("ask"))).statusCode).toBe(200);
      const requestId = (await prompt())!.id;
      expect((await act({ action: "decline", requestId }, gm)).statusCode).toBe(200);
      await expect.poll(() => editor.events.length).toBe(2);
      await expect.poll(() => visitor.events.length).toBe(2);
      expect(observer.events).toEqual([]);
      for (const wire of [...visitor.events, ...editor.events]) {
        expect(JSON.parse(wire).payload).toEqual({ refreshRequired: true });
        for (const secret of [requestId, scene().id, wall().id, owner, hero().name, hero().id]) expect(wire).not.toContain(secret);
      }
    } finally { visitor.close(); editor.close(); observer.close(); }
  });

  it("does not let a delegated editor grant, erase or undo GM settings or approve after workspace access is removed", async () => {
    scene().permissions = { [guest]: ["scene.read", "scene.update"] };
    expect((await patch({ playerAccess: "operate" }, guest)).statusCode).toBe(403);
    expect((await patch({ playerAccess: "ask" })).statusCode).toBe(200);
    const write = (walls: Wall[]) => app.inject({ url: map, method: "PATCH", headers: headers(guest),
      payload: { walls, expectedUpdatedAt: scene().updatedAt } });
    expect((await write([{ ...oak }])).statusCode).toBe(403);
    expect((await write([{ ...oak, playerAccess: "operate" }])).statusCode).toBe(403);
    expect((await app.inject({ url: map + "/undo", method: "POST", headers: headers(guest),
      payload: { expectedUpdatedAt: scene().updatedAt } })).statusCode).toBe(403);
    expect((await act(use("ask"))).statusCode).toBe(200);
    const approve = { action: "approve", requestId: (await prompt())!.id } as const;
    expect((await act(approve, guest)).statusCode).toBe(403);
    store.state.organizationMembers = store.state.organizationMembers.filter((row) => row.userId !== owner);
    expect((await act(approve, gm)).statusCode).toBe(409);
    expect(wall().open).toBe(false);
  });

  it("copies authored permissions in archives and never restores private queue records", async () => {
    wall().playerAccess = "ask";
    expect((await act(use("ask"))).statusCode).toBe(200);
    const request = structuredClone(store.state.doorRequests[0]!);
    const archive = makeArchive(store.state, scene().campaignId);
    const check = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 10_000_000 });
    expect(check()).toMatchObject({ ok: true });
    expect(archive.data.doorRequests).toHaveLength(0);
    expect(JSON.stringify(archive)).not.toContain(request.id);
    mergeArchive(store.state, structuredClone(archive));
    expect(wall().playerAccess).toBe("ask");
    expect(store.state.doorRequests).toHaveLength(0);
    archive.data.doorRequests.push(request);
    expect(check()).toMatchObject({ ok: false });
    archive.data.doorRequests = [];
    archive.data.scenes[0]!.walls[0]!.kind = "wall";
    expect(check()).toMatchObject({ ok: false });
  });
});
