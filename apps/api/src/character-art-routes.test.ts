import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTimestamped, type Actor, type MapAsset, type Token } from "@open-tabletop/core";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player";
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const finish of cleanup.splice(0)) await finish();
});

async function table() {
  const store = new MemoryStateStore();
  const uploadDir = await mkdtemp(join(tmpdir(), "character-art-"));
  const app = await buildApp({ store, uploadDir });
  cleanup.push(async () => { await app.close(); await rm(uploadDir, { recursive: true, force: true }); });
  const hero = () => store.state.actors.find((actor) => actor.id === "act_valen")!;
  const token = (id = "tok_valen") => store.state.tokens.find((row) => row.id === id)!;
  hero().ownerUserId = player;
  delete hero().imageAssetId;
  delete token().imageAssetId;
  let sent = 0;
  const call = (method: "POST" | "PUT" | "GET", url: string, userId: string, payload?: Buffer | object, type = "image/jpeg", key: string | null = `art-upload-${++sent}`) => app.inject({
    method, url: "/api/v1" + url, payload,
    headers: { "x-user-id": userId, ...(key ? { "idempotency-key": key } : {}), ...(Buffer.isBuffer(payload) ? { "content-type": type } : {}) },
  });
  const files = async () => (await readdir(uploadDir, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).length;
  return { store, hero, token, call, files };
}

/** A phone photo: larger than needed, lying on its side, and carrying metadata. */
const photo = () => sharp({ create: { width: 1600, height: 1200, channels: 3, background: "#7a3b1d" } })
  .withExif({ IFD0: { Make: "Phone" }, IFD3: { GPSLatitude: "51/1 30/1 0/1" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();

describe("character art", () => {
  it("lets a player give their character a picture that also reaches the token", async () => {
    const { store, hero, token, call } = await table();
    const response = await call("POST", "/actors/act_valen/art", player, await photo());
    expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
    const { asset, tokenCount, actor } = response.json<{ asset: MapAsset; tokenCount: number; actor: Actor }>();
    expect(tokenCount).toBe(1);
    expect(actor.imageAssetId).toBe(asset.id);
    expect(hero().imageAssetId).toBe(asset.id);
    expect(token().imageAssetId).toBe(asset.id);
    expect(asset).toMatchObject({ mimeType: "image/webp", image: { width: 768, height: 1024 }, folder: "tokens/characters" });
    const picture = await call("GET", asset.url.replace("/api/v1", ""), player);
    expect(picture.statusCode).toBe(200);
    expect((await sharp(picture.rawPayload).metadata()).exif).toBeUndefined();
    expect(store.state.auditLogs).toContainEqual(expect.objectContaining({ action: "actor.artChanged", targetId: "act_valen", actorUserId: player }));
  });

  it("changes a retried upload once", async () => {
    const { store, call } = await table();
    const body = await photo();
    const before = store.state.assets.length;
    const first = await call("POST", "/actors/act_valen/art", player, body, "image/jpeg", "same");
    const again = await call("POST", "/actors/act_valen/art", player, body, "image/jpeg", "same");
    expect(again.json()).toEqual(first.json());
    expect(store.state.assets).toHaveLength(before + 1);
    expect((await call("POST", "/actors/act_valen/art", player, body, "image/jpeg", null)).statusCode).toBe(400);
  });

  it("keeps a token's own picture, and swaps the ones that matched the character", async () => {
    const { store, hero, token, call } = await table();
    const twin: Token = { ...structuredClone(token()), id: "tok_disguise", imageAssetId: "asset_disguise" };
    store.state.tokens.push(twin);
    const first = (await call("POST", "/actors/act_valen/art", gm, await photo())).json<{ asset: MapAsset }>().asset;
    const second = (await call("POST", "/actors/act_valen/art", gm, await photo())).json<{ asset: MapAsset }>().asset;
    expect(second.id).not.toBe(first.id);
    expect(token().imageAssetId).toBe(second.id);
    expect(token("tok_disguise").imageAssetId).toBe("asset_disguise");
    expect((await call("PUT", "/actors/act_valen/art", player, { imageAssetId: null })).statusCode).toBe(200);
    expect(hero().imageAssetId).toBeUndefined();
    expect(token().imageAssetId).toBeUndefined();
    expect((await call("PUT", "/actors/act_valen/art", gm, { imageAssetId: first.id })).json()).toMatchObject({ tokenCount: 1 });
    expect(token().imageAssetId).toBe(first.id);
  });

  it("refuses other people's characters and pictures they cannot see", async () => {
    const { store, hero, call, files } = await table();
    const secret: MapAsset = createTimestamped("asset", { ...structuredClone(store.state.assets[0]!), id: "asset_secret", name: "Traitor", mimeType: "image/png" });
    store.state.assets.push(secret);
    expect((await call("PUT", "/actors/act_valen/art", player, { imageAssetId: "asset_secret" })).statusCode).toBe(400);
    expect((await call("PUT", "/actors/act_valen/art", player, {})).statusCode).toBe(400);
    hero().ownerUserId = gm;
    const before = await files();
    expect((await call("POST", "/actors/act_valen/art", player, await photo())).statusCode).toBe(403);
    expect((await call("PUT", "/actors/act_valen/art", player, { imageAssetId: null })).statusCode).toBe(403);
    expect(await files()).toBe(before);
  });

  it("says so when the file is not a picture", async () => {
    const { hero, call } = await table();
    const broken = Buffer.concat([(await photo()).subarray(0, 40), Buffer.alloc(200, 7)]);
    for (const [body, type] of [[broken, "image/jpeg"], [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/svg+xml"]] as const) {
      const response = await call("POST", "/actors/act_valen/art", player, body, type);
      expect(response.statusCode, response.body).toBeGreaterThanOrEqual(400);
      expect(response.statusCode).toBeLessThan(500);
    }
    expect(hero().imageAssetId).toBeUndefined();
  });

  it("shows the character's picture on a token placed later", async () => {
    const { store, hero, token, call } = await table();
    const { asset } = (await call("POST", "/actors/act_valen/art", player, await photo())).json<{ asset: MapAsset }>();
    const placed = await call("POST", `/scenes/${token().sceneId}/tokens`, gm, { actorId: hero().id, name: "Valen", x: 200, y: 200, expectedUpdatedAt: store.state.scenes.find((scene) => scene.id === token().sceneId)!.updatedAt });
    expect(placed.statusCode, placed.body).toBe(200);
    expect(placed.json()).toMatchObject({ imageAssetId: asset.id });
  });
});
