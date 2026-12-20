import { Socket } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  createTimestamped, emptyState, makeArchive, seedState, type MapAsset, type Token,
} from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { archiveForExportScope, archiveReferenceProtection, archiveWithRegeneratedIds, archiveWithoutConflicts, mergeArchive } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { commitPreparedSceneDuplication, prepareSceneDuplication } from "./scene-duplication.js";
import { MemoryStateStore } from "./store.js";
import { SqliteStateStore } from "./sqlite-store.js";

const gm = "usr_demo_gm", player = "usr_demo_player", campaignId = "camp_demo", tokenId = "tok_valen";
const campaign = "/api/v1/campaigns/" + campaignId;
const scene = "/api/v1/scenes/scn_vault_entry";
const tokenPath = "/api/v1/tokens/" + tokenId;
const faces = [
  { imageAssetId: "asset_stone", label: "Dormant" },
  { imageAssetId: "asset_living", label: "Secret Sentinel" },
  { imageAssetId: "asset_ashes", label: "asset_living" },
];
const configure = { action: "set", faces, imageAssetId: "asset_stone" };

function fixture() {
  const state = seedState();
  Object.assign(state.scenes[0]!, { walls: [], lights: [], fog: [] });
  for (const id of ["asset_stone", "asset_living", "asset_ashes", "asset_other"]) {
    state.assets.push(createTimestamped("asset", {
      id, campaignId, name: id + ".png", sizeBytes: 40, mimeType: "image/png", url: "/api/v1/assets/" + id + "/blob",
      storage: { provider: "local" as const, key: campaignId + "/" + id + ".png" },
    }));
  }
  return state;
}

let store: MemoryStateStore;
let app: Awaited<ReturnType<typeof buildApp>>;
const piece = () => store.state.tokens.find((token) => token.id === tokenId)!;
const headers = (userId = gm, key: string = crypto.randomUUID()) => ({ "x-user-id": userId, "idempotency-key": key });
const get = (url: string, userId = player) => app.inject({ url, headers: { "x-user-id": userId } });
const patch = (faceChange: unknown, userId = gm, key?: string, expectedUpdatedAt = piece().updatedAt) => app.inject({
  method: "PATCH", url: tokenPath, headers: headers(userId, key), payload: { expectedUpdatedAt, faceChange },
});

describe("private token faces", () => {
  beforeEach(async () => {
    store = new MemoryStateStore(fixture());
    app = await buildApp({ store, requestLogStream: { write() {} } });
    await app.ready();
  });
  afterEach(async () => { await app.close(); });

  it("sends only the current image to an owner, including ordinary movement, public previews, display and realtime", async () => {
    const socket = new Socket();
    const connection = await app.injectWS("/api/v1/realtime?campaignId=" + campaignId + "&userId=" + player, wsUpgradeContext(socket));
    const events: string[] = [];
    connection.on("message", (message: unknown) => events.push(String(message)));
    try {
      const original = structuredClone(piece());
      const response = await patch(configure);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toEqual({ ...original, imageAssetId: "asset_stone", updatedAt: piece().updatedAt });
      const editor = await get(campaign + "/snapshot", gm);
      expect(editor.statusCode, editor.body).toBe(200);
      expect(editor.json().tokenFaceSets).toMatchObject([{ tokenId, faces }]);
      const moved = await app.inject({ method: "PATCH", url: tokenPath, headers: headers(player),
        payload: { x: original.x + 10, y: original.y, expectedUpdatedAt: piece().updatedAt } });
      for (const read of [moved, await get(campaign + "/snapshot"), await get(scene + "/tokens"),
        await get(scene + "/player-preview?userId=" + player, gm), await get(campaign + "/table-display", gm)]) {
        expect(read.statusCode, read.body).toBe(200);
        expect(read.body).not.toMatch(/Secret Sentinel|Dormant|asset_living|asset_ashes|tokenFaceSets/);
      }
      expect((await get("/api/v1/assets/asset_living/blob")).statusCode).toBe(404);
      expect((await patch({ action: "next" })).statusCode).toBe(200);
      expect(piece()).toMatchObject({ id: tokenId, actorId: original.actorId, x: original.x + 10, imageAssetId: "asset_living" });
      const view = await get(campaign + "/snapshot");
      expect(view.json().assets.map((asset: MapAsset) => asset.id)).toContain("asset_living");
      expect(view.body).not.toMatch(/Secret Sentinel|Dormant|asset_stone|asset_ashes/);
      await expect.poll(() => events.filter((row) => JSON.parse(row).type === "token.updated").length).toBe(2);
      expect(events.join("")).toContain('"refreshRequired":true');
      expect(events.join("")).not.toMatch(/Secret Sentinel|Dormant|asset_ashes|tokenFaceSets/);
      expect(JSON.stringify(store.state.auditLogs.filter((entry) => entry.action.startsWith("token.faces.")))).not.toContain("Secret Sentinel");
    } finally { connection.terminate(); socket.destroy(); }
  });

  it("chooses, wraps and rolls one face per key, enforcing stale protection even on a repeated face", async () => {
    expect((await patch(configure)).statusCode).toBe(200);
    expect((await patch({ action: "show", imageAssetId: "asset_other" })).statusCode).toBe(400);
    expect((await patch({ action: "show", imageAssetId: "asset_ashes" })).json().imageAssetId).toBe("asset_ashes");
    expect((await patch({ action: "next" })).json().imageAssetId).toBe("asset_stone");
    const started = piece().updatedAt;
    const rolled = await patch({ action: "roll" }, gm, "roll-once", started);
    expect(rolled.statusCode, rolled.body).toBe(200);
    expect(faces.map((face) => face.imageAssetId)).toContain(rolled.json().imageAssetId);
    expect(piece().updatedAt > started).toBe(true);
    const replay = await patch({ action: "roll" }, gm, "roll-once", started);
    expect(replay.headers["idempotency-replayed"]).toBe("true");
    expect(replay.json()).toEqual(rolled.json());
    expect((await patch(configure, gm, "stale-change", started)).statusCode).toBe(409);
    expect(store.state.auditLogs.filter((entry) => entry.action === "token.faces.roll")).toHaveLength(1);
    expect((await patch({ action: "set", faces: null })).json().imageAssetId).toBe(rolled.json().imageAssetId);
    expect((await patch({ action: "next" })).statusCode).toBe(400);
    expect(store.state.tokenFaceSets).toEqual([]);
    expect((await patch({ action: "set", faces: null, imageAssetId: null })).json().imageAssetId).toBeUndefined();
  });

  it("rejects delegated updates and exports, malformed or mixed actions, duplicate, foreign and unavailable art", async () => {
    const revision = piece().updatedAt;
    const request = { method: "PATCH" as const, url: tokenPath, payload: { expectedUpdatedAt: revision, faceChange: configure } };
    expect((await app.inject({ ...request, headers: { "x-user-id": gm } })).statusCode).toBe(400);
    expect((await app.inject({ ...request, headers: headers(), payload: { ...request.payload, x: 20 } })).statusCode).toBe(400);
    for (const invalid of [[], [faces[0]], [faces[0], faces[0]], [...faces, { imageAssetId: "unknown", label: "?" }],
      [faces[0], { ...faces[1], label: "  " }], [faces[0], { ...faces[1], label: "x".repeat(61) }]]) {
      expect((await patch({ ...configure, faces: invalid })).statusCode).toBe(400);
    }
    const original = store.state.assets.find((asset) => asset.id === "asset_living")!;
    for (const invalid of [{ campaignId: "other" }, { storage: undefined }, { mimeType: "video/mp4" },
      { lifecycle: { status: "archived" as const } }, { lifecycle: { status: "active" as const, expiresAt: "2099-01-01T00:00:00Z" } }]) {
      store.state.assets = store.state.assets.map((asset) => asset.id === original.id ? { ...original, ...invalid } : asset);
      expect((await patch(configure)).statusCode).toBe(400);
    }
    store.state.assets = store.state.assets.map((asset) => asset.id === original.id ? original : asset);
    expect(piece().updatedAt).toBe(revision);
    expect(store.state.tokenFaceSets).toEqual([]);
    expect((await patch(configure)).statusCode).toBe(200);
    store.state.permissionGrants.push(createTimestamped("grant", {
      campaignId, subjectType: "user", subjectId: player,
      permissions: ["campaign.update", "scene.update", "token.update", "token.reveal", "actor.readPrivate"],
    }));
    expect((await patch({ action: "roll" }, player)).statusCode).toBe(403);
    expect((await get(campaign + "/snapshot")).body).not.toMatch(/Secret Sentinel|tokenFaceSets/);
    const exported = await get(campaign + "/export?scope=selected_collections&collections=tokens");
    expect(exported.statusCode, exported.body).toBe(403);
    expect(exported.body).not.toContain("Secret Sentinel");
    const restore = await app.inject({ method: "POST", url: "/api/v1/import/campaign", headers: headers(player),
      payload: { archive: makeArchive(store.state, campaignId), mode: "dry_run" } });
    expect(restore.statusCode, restore.body).toBe(403);
    expect(restore.body).not.toContain("Secret Sentinel");
    const retire = await app.inject({ method: "PATCH", url: "/api/v1/assets/" + original.id + "/lifecycle",
      headers: headers(), payload: { status: "archived", expectedUpdatedAt: original.updatedAt } });
    expect(retire.statusCode, retire.body).toBe(409);
  });

  it("attaches a private list on clipboard creation, removes it with the token and restores on undo", async () => {
    const copy = { name: piece().name, id: "tok_copy", tokenFaces: faces, imageAssetId: "asset_living" };
    const create = async () => {
      const result = await app.inject({ method: "POST", url: scene + "/tokens", headers: headers(),
        payload: { ...copy, expectedUpdatedAt: store.state.scenes[0]!.updatedAt } });
      expect(result.statusCode, result.body).toBe(200);
      expect(result.body).not.toContain("Secret Sentinel");
      expect(store.state.tokenFaceSets).toMatchObject([{ tokenId: copy.id, faces }]);
      return result.json<Token>();
    };
    const token = await create();
    const removed = await app.inject({ method: "DELETE", url: "/api/v1/tokens/" + token.id + "?expectedUpdatedAt=" + token.updatedAt, headers: headers() });
    expect(removed.statusCode, removed.body).toBe(200);
    expect(store.state.tokenFaceSets).toEqual([]);
    await create();
  });

  it("closes selected token archives over every face, preserves private labels, guards restores and copies scenes", async () => {
    expect((await patch(configure)).statusCode).toBe(200);
    const scoped = archiveForExportScope(makeArchive(store.state, campaignId), { scope: "selected_collections", collections: ["tokens"], version: "0.2.0", redaction: "portable" });
    if (!scoped.ok) throw new Error(scoped.error);
    expect(archiveWithoutConflicts(scoped.archive, [{ collection: "tokens", id: tokenId }]).data.tokenFaceSets).toEqual([]);
    const copy = archiveWithRegeneratedIds(scoped.archive, { userId: gm, organizationId: "org_demo" });
    expect(validateCampaignArchiveShape(copy, { maxAssetBytes: 1_000_000 })).toMatchObject({ ok: true });
    const check = () => archiveReferenceProtection(emptyState(), copy, {
      requireResolvedReferences: true, hasSystemRuntimeCapability: () => false,
      normalizedEncounterThreatSelections: () => ({ ok: true, value: [] }),
    });
    expect(check()).toMatchObject({ ok: true });
    const restored = emptyState();
    mergeArchive(restored, copy);
    const set = restored.tokenFaceSets[0]!;
    expect(set.tokenId).not.toBe(tokenId);
    expect(restored.tokens.find((token) => token.id === set.tokenId)?.imageAssetId).toBe(set.faces[0]!.imageAssetId);
    expect(set.faces.map((face) => face.label)).toEqual(faces.map((face) => face.label));
    expect(set.faces.every((face) => restored.assets.some((asset) => asset.id === face.imageAssetId))).toBe(true);
    copy.data.assets = copy.data.assets.filter((asset) => asset.id !== set.faces[1]!.imageAssetId);
    expect(check()).toMatchObject({ ok: false });
    const prepared = prepareSceneDuplication(store.state, campaignId, {
      operationId: "duplicate-faces", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt,
      sources: [{ sceneId: piece().sceneId, expectedUpdatedAt: store.state.scenes[0]!.updatedAt }],
    });
    const result = commitPreparedSceneDuplication(store, prepared, gm);
    expect(JSON.stringify(result)).not.toContain("Secret Sentinel");
    const copiedId = result.plan.copies.find((row) => row.sourceId === tokenId)!.targetId;
    expect(store.state.tokenFaceSets.find((set) => set.tokenId === copiedId)?.faces).toEqual(faces);
    expect((await patch({ action: "set", faces: null })).statusCode).toBe(200);
    expect(store.state.tokenFaceSets).toMatchObject([{ tokenId: copiedId, faces }]);
  });

  it("retains faces across SQLite restarts", async () => {
    expect((await patch(configure)).statusCode).toBe(200);
    const directory = mkdtempSync(join(tmpdir(), "otte-token-faces-"));
    try {
      const file = join(directory, "state.sqlite");
      const first = new SqliteStateStore(file, { seedDemo: false });
      try { first.replace(store.state); } finally { first.close(); }
      const next = new SqliteStateStore(file, { seedDemo: false });
      try { expect(next.state.tokenFaceSets).toEqual(store.state.tokenFaceSets); } finally { next.close(); }
    } finally { rmSync(directory, { force: true, recursive: true }); }
  });
});
