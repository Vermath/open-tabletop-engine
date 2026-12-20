import { Socket } from "node:net";
import {
  createTimestamped, emptyState, makeArchive, seedState,
  type MapAsset, type Proposal, type SceneForegroundTile, type Token, type VisionSnapshot,
} from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { archiveForExportScope, archiveWithRegeneratedIds, mergeArchive } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { prepareSceneDuplication } from "./scene-duplication.js";
import { foregroundContains, resolveForeground, validForegroundCollection } from "./scene-foreground.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const other = "usr_other";
const path = "/api/v1/scenes/scn_vault_entry";
const campaignPath = "/api/v1/campaigns/camp_demo";
const roof: SceneForegroundTile = {
  id: "roof", kind: "roof", audience: "players", x: 450, y: 200, width: 280, height: 200,
  label: "The Gilded Lily", entryText: "You hear a clock ticking under the counter.",
};
const trigger: SceneForegroundTile = {
  ...roof, kind: "cue", id: "cellar", label: "The boards creak", entryText: "A floorboard gives way.",
};
const secret: SceneForegroundTile = {
  ...trigger, id: "ambush", audience: "gm", label: "Hidden encounter", entryText: "Call for initiative.",
};
const hero = "tok_valen";
const sentinel = "tok_cellar";
const headers = (id: string) => ({ "x-user-id": id, "idempotency-key": crypto.randomUUID() });
const moveIn = { x: 500, y: 300 };
const moveOut = { x: 250, y: 300 };

function fixture() {
  const state = seedState();
  state.users.push({ ...state.users.find((user) => user.id === player)!, id: other, email: "other@example.test" });
  state.members.push({ ...state.members.find((member) => member.userId === player)!, id: "mem_other", userId: other });
  state.organizationMembers.push({ ...state.organizationMembers.find((member) => member.userId === player)!, id: "orgmem_other", userId: other });
  const scene = state.scenes.find((item) => item.id === "scn_vault_entry")!;
  scene.fog = []; scene.lights = []; scene.walls = [];
  const token = state.tokens.find((item) => item.id === hero)!;
  Object.assign(token, moveOut);
  state.tokens.push(
    { ...token, id: sentinel, x: 600, y: 300, name: "Cellar sentinel", actorId: undefined, ownerUserIds: [], visionEnabled: false },
    { ...token, id: "tok_other", x: 200, y: 200, name: "Traveler", actorId: undefined, ownerUserIds: [other] },
  );
  return new MemoryStateStore(state);
}

async function harness(store = fixture()) {
  const app = await buildApp({ store, requestLogStream: { write() {} } });
  const scene = () => store.state.scenes.find((record) => record.id === "scn_vault_entry")!;
  const get = (url = path, userId = player) => app.inject({ method: "GET", url, headers: { "x-user-id": userId } });
  const vision = async (id = player) => {
    const result = await get(path + "/vision?includeTokens=true", id);
    expect(result.statusCode, result.body).toBe(200);
    return result.json<VisionSnapshot>();
  };
  const edit = (foregroundTile: unknown, id = gm, expectedUpdatedAt = scene().updatedAt) => app.inject({
    method: "PATCH", url: path, headers: headers(id), payload: { foregroundTile, expectedUpdatedAt },
  });
  const undo = (id = gm) => app.inject({ method: "POST", url: path + "/undo", headers: headers(id), payload: { expectedUpdatedAt: scene().updatedAt } });
  const move = async (point: typeof moveIn) => {
    const token = store.state.tokens.find((item) => item.id === hero)!;
    const response = await app.inject({
      method: "PATCH", url: "/api/v1/tokens/" + hero, headers: headers(player), payload: { ...point, expectedUpdatedAt: token.updatedAt },
    });
    expect(response.statusCode, response.body).toBe(200);
  };
  return { app, store, scene, get, edit, undo, move, vision };
}

describe("scene foreground", () => {
  it("guards a single-tile command, refuses invalid art and supports revisioned deletion and undo", async () => {
    const { app, store, scene, edit, undo } = await harness();
    try {
      const initial = scene().updatedAt;
      expect((await edit(roof, player)).statusCode).toBe(403);
      expect((await app.inject({ method: "PATCH", url: path, headers: { "x-user-id": gm }, payload: { foregroundTile: roof, expectedUpdatedAt: initial } })).statusCode).toBe(400);
      for (const invalid of [
        { ...roof, x: 1150 }, { ...roof, width: 0 }, { ...roof, entryText: "x".repeat(601) },
        { ...roof, kind: "image", imageAssetId: "missing" }, { ...trigger, entryText: undefined },
        { ...roof, audience: "public" }, { ...roof, tint: "url(bad)" }, { ...roof, raised: true },
      ]) expect((await edit(invalid)).statusCode).toBe(400);
      for (const invalid of [{ foregroundTile: roof, name: "No" }, { foregroundTiles: [roof] }]) {
        const response = await app.inject({ method: "PATCH", url: path, headers: headers(gm), payload: { ...invalid, expectedUpdatedAt: initial } });
        expect(response.statusCode).toBe(400);
      }
      expect(scene().updatedAt).toBe(initial);
      expect((await edit(roof)).json().foregroundTiles).toEqual([roof]);
      const shrink = await app.inject({ method: "PATCH", url: path, headers: headers(gm), payload: { width: 550, expectedUpdatedAt: scene().updatedAt } });
      expect(shrink.statusCode).toBe(400);
      for (const data of [{ foregroundTiles: [] }, { sceneEditHistory: [{ state: { foregroundTiles: [secret] } }] }]) {
        const proposal = createTimestamped("prop", {
          campaignId: scene().campaignId, createdByUserId: gm, createdByType: "user", title: "Edit scene",
          summary: "", status: "approved", approvedByUserId: gm, approvalRequired: true, diffJson: {},
          changesJson: [{ entity: "scene", action: "update", id: scene().id, data }],
        }) satisfies Proposal;
        store.state.proposals.push(proposal);
        const response = await app.inject({ method: "POST", url: "/api/v1/proposals/" + proposal.id + "/apply", headers: headers(gm), payload: { expectedUpdatedAt: proposal.updatedAt } });
        expect(response.statusCode).toBeGreaterThanOrEqual(400);
        expect(scene().foregroundTiles).toEqual([roof]);
      }
      expect((await edit({ ...roof, x: 5 }, gm, initial)).statusCode).toBe(409);
      expect((await edit({ ...roof, x: 5 })).json().foregroundTiles).toEqual([{ ...roof, x: 5 }]);
      expect((await edit({ remove: roof.id })).json().foregroundTiles).toEqual([]);
      expect((await undo()).json().foregroundTiles).toEqual([{ ...roof, x: 5 }]);
      expect((await undo()).json().foregroundTiles).toEqual([roof]);
      expect((await undo()).json().foregroundTiles).toBeUndefined();
      expect(store.state.auditLogs.filter((log) => log.action.startsWith("scene.foreground.")).map((log) => log.action))
        .toEqual(["scene.foreground.create", "scene.foreground.update", "scene.foreground.delete"]);
    } finally { await app.close(); }
  });

  it("scopes raised roofs, interior tokens and messages to the entering seat until it leaves, including repeated entry", async () => {
    const { app, get, edit, move, vision } = await harness();
    try {
      for (const tile of [roof, trigger, secret]) expect((await edit(tile)).statusCode).toBe(200);
      const outside = await get(campaignPath + "/snapshot");
      expect(outside.body).not.toContain(roof.label);
      expect(outside.body).not.toContain(trigger.id);
      expect(outside.body).not.toContain(secret.entryText);
      expect(outside.body).not.toContain(sentinel);
      expect((await get(path + "/vision/sample?x=625&y=325")).json().visible).toBe(false);
      for (let visit = 0; visit < 2; visit++) {
        await move(moveIn);
        const inside = await vision();
        expect(inside.foreground?.raisedTileIds).toEqual([roof.id]);
        expect(inside.foreground?.entries.map((entry) => entry.text)).toEqual([roof.entryText, trigger.entryText]);
        expect(inside.visibleTokens?.map(({ id }) => id)).toContain(sentinel);
        expect((await get(path + "/vision/sample?x=625&y=325")).json().visible).toBe(true);
        const otherSeat = await vision(other);
        expect(otherSeat.foreground).toBeUndefined();
        expect(otherSeat.visibleTokens?.map(({ id }) => id)).not.toContain(sentinel);
        expect(otherSeat.visibleTokens?.map(({ id }) => id)).not.toContain(hero);
        expect((await get(path + "/tokens", other)).body).not.toContain(sentinel);
        const preview = await get(path + "/player-preview?userId=" + player, gm);
        expect(preview.statusCode, preview.body).toBe(200);
        expect(preview.json().snapshot.vision.foreground).toEqual(inside.foreground);
        expect(preview.body).not.toContain(secret.id);
        expect(preview.body).not.toContain(secret.entryText);
        expect((await vision(gm)).foreground?.entries[0]).toMatchObject({ text: secret.entryText, label: expect.stringContaining("Valen Ash") });
        await move(moveOut);
        const left = await vision();
        expect(left.foreground).toBeUndefined();
        expect(left.visibleTokens?.map(({ id }) => id)).not.toContain(sentinel);
      }
      expect((await edit({ ...roof, lifted: true })).statusCode).toBe(200);
      expect((await vision(other)).visibleTokens?.map(({ id }) => id)).toContain(sentinel);
      expect((await vision(other)).foreground?.entries).toEqual([]);
    } finally { await app.close(); }
  });

  it("applies normal vision and fog after a roof lifts and does not use hidden or scenery tokens as visitors", async () => {
    const store = fixture();
    const scene = store.state.scenes[0]!;
    scene.foregroundTiles = [roof, trigger];
    scene.visibilityMode = "dynamic";
    const { app, vision, move } = await harness(store);
    try {
      await move(moveIn);
      const dark = await vision();
      expect(dark.foreground).toEqual({ raisedTileIds: [roof.id], entries: [] });
      expect(dark.visibleTokens?.map(({ id }) => id)).not.toContain(sentinel);
      const lit = await app.inject({ method: "PATCH", url: path, headers: headers(gm), payload: {
        expectedUpdatedAt: scene.updatedAt, lights: [{ id: "lamp", x: 575, y: 325, radius: 150, color: "#ffffcc" }],
      } });
      expect(lit.statusCode, lit.body).toBe(200);
      expect((await vision()).foreground?.entries).toHaveLength(2);
      const fog = await app.inject({ method: "POST", url: path + "/fog", headers: headers(gm), payload: {
        expectedUpdatedAt: scene.updatedAt, mode: "hide", x: 575, y: 325, radius: 150,
      } });
      expect(fog.statusCode, fog.body).toBe(200);
      expect((await vision()).foreground?.entries).toEqual([]);
      expect((await vision()).visibleTokens?.map(({ id }) => id)).not.toContain(sentinel);
      const token = store.state.tokens.find(({ id }) => id === hero)!;
      for (const nonVisitor of [{ ...token, hidden: true }, { ...token, layer: "map" }, { ...token, layer: "gm" }, { ...token, sceneId: "elsewhere" }] as Token[]) {
        const { view, covered } = resolveForeground(scene, [nonVisitor], false, () => true, () => true);
        expect(view).toEqual({ raisedTileIds: [], entries: [] });
        expect(covered).toEqual([roof]);
      }
    } finally { await app.close(); }
  });

  it("keeps GM-only areas out of realtime, mutation replay, delegated access and portable downloads", async () => {
    const store = fixture();
    store.state.scenes[0]!.permissions = { [player]: ["scene.update"] };
    const { app, get, edit, undo, scene } = await harness(store);
    await app.ready();
    const client = new Socket();
    const socket = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + player, wsUpgradeContext(client));
    const events: string[] = [];
    socket.on("message", (message: unknown) => events.push(String(message)));
    try {
      expect((await edit(secret)).statusCode).toBe(200);
      expect((await edit(roof)).statusCode).toBe(200);
      await expect.poll(() => events.filter((message) => JSON.parse(message).type === "scene.updated").length).toBe(2);
      expect(events.join("")).not.toContain(secret.id);
      expect(events.join("")).not.toContain(roof.entryText);
      expect((await edit(secret, player)).statusCode).toBe(403);
      expect((await undo(player)).statusCode).toBe(403);
      const ping = { method: "POST" as const, url: path + "/annotations", headers: headers(player), payload: { expectedUpdatedAt: scene().updatedAt, kind: "ping", points: [{ x: 40, y: 40 }] } };
      const first = await app.inject(ping);
      expect(first.statusCode, first.body).toBe(200);
      expect(first.json().foregroundTiles).toHaveLength(1);
      expect(first.body).not.toContain(secret.id);
      expect((await edit({ ...roof, audience: "gm" })).statusCode).toBe(200);
      const replay = await app.inject(ping);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json().foregroundTiles).toEqual([]);
      expect((await get()).body).not.toContain(secret.id);
      store.state.permissionGrants.push(createTimestamped("grant", {
        campaignId: scene().campaignId, subjectType: "user", subjectId: player, permissions: ["campaign.update", "scene.update", "actor.readPrivate"],
      }));
      for (const suffix of ["/export", "/export?scope=selected_collections&collections=scenes", "/export/stream"]) {
        const denied = await get(campaignPath + suffix);
        expect(denied.statusCode).toBe(403);
        expect(denied.body).not.toContain(secret.entryText);
      }
      expect((await get(path + "/vision?previewUserId=" + gm)).statusCode).toBe(403);
      expect((await get(path + "/player-preview?userId=" + other)).statusCode).toBe(403);
    } finally { socket.terminate(); client.destroy(); await app.close(); }
  });

  it("preserves image dependencies, authoring text and shape on archive round trips and scene copies", async () => {
    const { app, store, scene, get, edit, vision } = await harness();
    try {
      const upload = await app.inject({
        method: "POST", url: campaignPath + "/assets/upload",
        headers: { ...headers(gm), "x-asset-name": "lily-roof.png", "content-type": "image/png" },
        payload: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64"),
      });
      expect(upload.statusCode, upload.body).toBe(200);
      const asset = upload.json().asset as MapAsset;
      const image = { ...roof, kind: "image", shape: "ellipse", imageAssetId: asset.id, entryText: asset.id } satisfies SceneForegroundTile;
      expect((await edit({ ...image, audience: "gm" })).statusCode).toBe(200);
      expect((await get(campaignPath + "/snapshot")).body).not.toContain(asset.id);
      expect((await get("/api/v1/assets/" + asset.id + "/blob")).statusCode).toBe(404);
      expect((await edit(image)).statusCode).toBe(200);
      expect((await vision()).visibleForegroundAssets?.map(({ id }) => id)).toEqual([asset.id]);
      expect((await get(path + "/player-preview?userId=" + player, gm)).json().snapshot.assets.map((item: MapAsset) => item.id)).toContain(asset.id);
      const original = makeArchive(store.state, scene().campaignId);
      const scoped = archiveForExportScope(original, { scope: "selected_collections", collections: ["scenes"], version: "0.2.0", redaction: "portable" });
      if (!scoped.ok) throw new Error(scoped.error);
      const copy = archiveWithRegeneratedIds(scoped.archive, { userId: gm, organizationId: "org_demo" });
      const validate = () => validateCampaignArchiveShape(copy, { maxAssetBytes: 1_000_000 });
      expect(validate().ok).toBe(true);
      const restored = emptyState();
      mergeArchive(restored, copy);
      const changedImageId = restored.assets[0]!.id;
      expect(changedImageId).not.toBe(asset.id);
      expect(restored.scenes[0]!.foregroundTiles).toEqual([{ ...image, imageAssetId: changedImageId }]);
      const duplicated = prepareSceneDuplication(store.state, scene().campaignId, {
        operationId: "duplicate-roof", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt,
        sources: [{ sceneId: scene().id, expectedUpdatedAt: scene().updatedAt }],
      });
      expect(duplicated.scenes[0]?.foregroundTiles?.[0]).toEqual({ ...image, id: expect.not.stringMatching(/^roof$/) });
      expect(duplicated.plan.sharedReferences.some(({ id }) => id === asset.id)).toBe(true);
      copy.data.scenes[0]!.foregroundTiles![0]!.imageAssetId = "missing";
      expect(validate().ok).toBe(false);
      copy.data.scenes[0]!.foregroundTiles = [trigger, trigger];
      expect(validate().ok).toBe(false);
    } finally { await app.close(); }
  });

  it("uses the token centre, supports ellipses and bounds area count and geometry", () => {
    const tree: SceneForegroundTile = { ...roof, kind: "canopy", shape: "ellipse" };
    expect(foregroundContains(tree, { x: tree.x + 1, y: tree.y + 1 })).toBe(false);
    expect(foregroundContains(tree, { x: tree.x + tree.width / 2, y: tree.y })).toBe(true);
    expect(validForegroundCollection([tree], 600, 800)).toBe(false);
    expect(validForegroundCollection(Array.from({ length: 101 }, (_, i) => ({ ...tree, id: String(i) })), 1200, 800)).toBe(false);
    expect(validForegroundCollection([{ ...tree, y: Number.NaN }], 1200, 800)).toBe(false);
  });
});
