import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTimestamped, seedState, type Token } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player", campaignId = "camp_demo";
const url = "/api/v1/tokens/tok_valen";
const imageAssetId = "asset_portrait", actorId = "act_valen";
function fixture() {
  const state = seedState();
  state.assets.push(createTimestamped("asset", {
    id: imageAssetId, campaignId, name: "Portrait", sizeBytes: 40, mimeType: "image/png",
    url: "/api/v1/assets/" + imageAssetId + "/blob", storage: { provider: "local" as const, key: "portrait.png" },
  }));
  Object.assign(state.tokens[0]!, { imageAssetId, ownerUserIds: [] });
  return state;
}

let store: MemoryStateStore;
let app: Awaited<ReturnType<typeof buildApp>>;
const token = () => store.state.tokens.find(piece => piece.id === "tok_valen")!;
const headers = (userId = gm, key: string = crypto.randomUUID()) => ({ "x-user-id": userId, "idempotency-key": "token-" + key });
const patch = (data: object, userId = gm, key?: string, expectedUpdatedAt = token().updatedAt) => app.inject({
  method: "PATCH", url, headers: headers(userId, key), payload: { expectedUpdatedAt, ...data },
});

beforeEach(async () => {
  store = new MemoryStateStore(fixture());
  app = await buildApp({ store, requestLogStream: { write() {} } });
  await app.ready();
});
afterEach(async () => { await app.close(); });

describe("token note limits", () => {
  it("rejects oversized edits without truncating a prior note or applying other fields", async () => {
    const saved = await patch({ notes: "  Follow the lantern 龍  " });
    expect(saved.json().notes).toBe("Follow the lantern 龍");
    const before = structuredClone(token());
    for (const notes of ["a".repeat(2001), "雪".repeat(1999) + "🔑"]) {
      const result = await patch({ notes, actorId: null, name: "Must not change" });
      expect(result.statusCode).toBe(400);
      expect(result.json()).toMatchObject({ error: "invalid_request", message: expect.stringMatching(/notes.*2000/) });
      expect(token()).toEqual(before);
    }
    const atLimit = "雪".repeat(1998) + "🔑";
    expect((await patch({ notes: " \n" + atLimit + "\t " })).json().notes).toBe(atLimit);
    expect((await patch({ notes: "   " })).json().notes).toBe("");
  });

  it("applies the same rule to creation and preserves the scene revision on rejection", async () => {
    const scene = store.state.scenes[0]!;
    const expectedUpdatedAt = scene.updatedAt;
    const count = store.state.tokens.length;
    const create = (notes: string) => app.inject({
      method: "POST", url: "/api/v1/scenes/" + scene.id + "/tokens", headers: headers(), payload: { notes, expectedUpdatedAt },
    });
    const rejected = await create("🔑".repeat(1001));
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json().error).toBe("invalid_request");
    expect(store.state.tokens).toHaveLength(count);
    expect(store.state.scenes[0]!.updatedAt).toBe(expectedUpdatedAt);
    const notes = "🔑".repeat(1000);
    const accepted = await create(" " + notes + " ");
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(accepted.json().notes).toBe(notes);
  });
});

describe("token links", () => {
  it("keeps omitted fields, removes each link independently and advances same-clock revisions", async () => {
    const original = token().updatedAt;
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(original));
    try {
      const unlink = await patch({ actorId: null }, gm, "detach");
      expect(unlink.statusCode, unlink.body).toBe(200);
      expect(unlink.json()).not.toHaveProperty("actorId");
      expect(token()).not.toHaveProperty("actorId");
      expect(token().imageAssetId).toBe(imageAssetId);
      expect(Date.parse(token().updatedAt)).toBe(Date.parse(original) + 1);
      expect((await patch({ imageAssetId: null }, gm, "stale", original)).statusCode).toBe(409);

      const reattach = await patch({ actorId });
      expect(reattach.json()).toMatchObject({ actorId, imageAssetId });
      expect(Date.parse(token().updatedAt)).toBe(Date.parse(original) + 2);
      const replay = await patch({ actorId: null }, gm, "detach", original);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json()).toEqual(unlink.json());
      expect(token().actorId).toBe(actorId);

      const clear = await patch({ imageAssetId: null });
      expect(clear.json()).not.toHaveProperty("imageAssetId");
      expect(token()).not.toHaveProperty("imageAssetId");
      expect(token().actorId).toBe(actorId);
      expect((await patch({ imageAssetId })).json()).toMatchObject({ actorId, imageAssetId });
      expect(store.state.actors.some(actor => actor.id === actorId)).toBe(true);
      expect(store.state.assets.some(asset => asset.id === imageAssetId)).toBe(true);
    } finally { clock.mockRestore(); }
  });

  it("requires an editor and a revision, including links mixed with a move", async () => {
    const original = structuredClone(token());
    for (const data of [{ actorId: null }, { imageAssetId: null }, { x: 360, actorId: null }]) {
      expect((await patch(data, player)).statusCode).toBe(403);
    }
    const missing = await app.inject({ method: "PATCH", url, headers: headers(), payload: { actorId: null } });
    expect(missing.statusCode).toBe(400);
    expect(token()).toEqual(original);
    expect((await patch({ actorId: null })).statusCode).toBe(200);
    // The player's only source of sight was the now-detached actor.
    expect((await patch({ x: 360 }, player)).statusCode).toBe(404);
    expect((await patch({ actorId, ownerUserIds: [player] })).statusCode).toBe(200);
    expect((await patch({ actorId: null })).json().ownerUserIds).toEqual([player]);
    expect((await patch({ x: 360 }, player)).statusCode).toBe(200);
  });

  it("rejects invalid and cross-campaign links before making any other change", async () => {
    store.state.actors.push({ ...store.state.actors[0]!, id: "foreign", campaignId: "other" });
    store.state.assets.push({ ...store.state.assets.at(-1)!, id: "foreign", campaignId: "other" });
    const original = structuredClone(token());
    for (const invalid of ["missing", "foreign", "", false]) {
      for (const data of [{ actorId: invalid, imageAssetId: null }, { imageAssetId: invalid, actorId: null }]) {
        const denied = await patch(data);
        expect(denied.statusCode, denied.body).toBe(400);
        expect(token()).toEqual(original);
      }
    }
  });

  it("rechecks scene access on replay and conflict while retaining GM edits to hidden tokens", async () => {
    store.state.permissionGrants.push(createTimestamped("grant", {
      campaignId, subjectType: "user" as const, subjectId: player, permissions: ["token.update" as const],
    }));
    const revision = token().updatedAt;
    expect((await patch({ imageAssetId: null }, player, "editor", revision)).statusCode).toBe(200);
    expect((await patch({ hidden: true })).statusCode).toBe(200);
    // Token editing grants hidden-token access, but not access to an inactive GM map.
    store.state.scenes.find(scene => scene.id === token().sceneId)!.active = false;
    for (const key of ["editor", "stale"]) {
      const result = await patch({ imageAssetId: null }, player, key, revision);
      expect(result.statusCode, result.body).toBe(404);
      expect(result.body).not.toContain(token().name);
    }
    expect((await patch({ actorId: null })).statusCode).toBe(200);
  });

  it("persists both removals as absent keys across a SQLite restart", async () => {
    const response = await patch({ actorId: null, imageAssetId: null });
    expect(response.statusCode, response.body).toBe(200);
    const assertCleared = (row: Token) => {
      expect(row).not.toHaveProperty("imageAssetId");
      expect(row).not.toHaveProperty("actorId");
      expect(row.updatedAt).toBe(token().updatedAt);
    };
    assertCleared(response.json<Token>());
    const directory = mkdtempSync(join(tmpdir(), "otte-token-links-"));
    try {
      const file = join(directory, "state.sqlite");
      const first = new SqliteStateStore(file, { seedDemo: false });
      try { first.replace(store.state); } finally { first.close(); }
      const next = new SqliteStateStore(file, { seedDemo: false });
      try { assertCleared(next.state.tokens.find(piece => piece.id === token().id)!); } finally { next.close(); }
    } finally { rmSync(directory, { force: true, recursive: true }); }
  });
});
