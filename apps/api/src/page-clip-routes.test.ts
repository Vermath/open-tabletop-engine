import { mkdtemp, readdir, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PageClipInput, PageClipResult } from "@open-tabletop/api-contracts";
import { createTimestamped } from "@open-tabletop/core";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const campaignId = "camp_demo";
const gm = "usr_demo_gm", player = "usr_demo_player";
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const finish of cleanup.splice(0)) await finish();
});

async function fixture(store = new MemoryStateStore()) {
  const uploadDir = await mkdtemp(join(tmpdir(), "page-clip-"));
  const app = await buildApp({ store, uploadDir });
  cleanup.push(async () => { await app.close(); await rm(uploadDir, { recursive: true, force: true }); });
  const png = await sharp({ create: { width: 160, height: 120, channels: 4, background: "#c1032d00" } }).png().toBuffer();
  const revision = () => store.state.campaigns.find((campaign) => campaign.id === campaignId)!.updatedAt;
  const page: PageClipInput = {
    destination: "handout", title: "At the harbor", caption: "Speak the watchword on arrival.",
    width: 160, height: 120, pngBase64: png.toString("base64"), expectedCampaignUpdatedAt: revision(),
  };
  const post = (payload: object, key: string | null = randomUUID(), userId = gm) => app.inject({
    method: "POST", url: "/api/v1/campaigns/" + campaignId + "/page-clips", payload,
    headers: { "x-user-id": userId, ...(key === null ? {} : { "idempotency-key": "clip-" + key }) }
  });
  const get = (url: string, userId: string) => app.inject({ method: "GET", url, headers: { "x-user-id": userId } });
  const files = async () => (await readdir(uploadDir, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  return { store, page, png, revision, post, get, files };
}

describe("page clip upload", () => {
  it("creates one GM-only handout, removes transparent data and keeps the image out of player snapshots", async () => {
    const { page, store, revision, post, get } = await fixture();
    const before = [store.state.assets.length, store.state.handouts.length] as const;
    const first = await post(page, "save-note");
    expect(first.statusCode, first.body.slice(0, 240)).toBe(201);
    const result = first.json<PageClipResult>();
    expect(result.destination).toBe("handout");
    if (result.destination !== "handout") throw new Error("Expected handout");
    const { handout, asset } = result;
    expect(result.campaignUpdatedAt).toEqual(revision());
    expect(result.campaignUpdatedAt).not.toEqual(page.expectedCampaignUpdatedAt);
    expect(handout).toMatchObject({
      title: page.title, body: "Speak the watchword on arrival.", visibility: "gm_only", assetIds: [asset.id], tags: ["clipping"],
      visibleToActorIds: [], visibleToUserIds: [], readByUserIds: [], createdBy: gm
    });
    expect(asset).toMatchObject({ name: "At the harbor.png", mimeType: "image/png", security: { status: "clean" }, image: { width: 160, height: 120 } });
    const image = await get(asset.url, gm);
    expect(image.statusCode).toBe(200);
    const pixels = await sharp(image.rawPayload).raw().toBuffer();
    expect(pixels.every((value) => value === 255)).toBe(true);
    expect((await get(asset.url, player)).statusCode).toBe(404);
    expect((await get("/api/v1/handouts/" + handout.id, player)).statusCode).toBe(404);
    const snapshot = await get("/api/v1/campaigns/camp_demo/snapshot", player);
    expect(snapshot.statusCode).toBe(200);
    for (const hidden of [asset.id, handout.id, page.title]) expect(snapshot.body).not.toContain(hidden);
    const audit = store.state.auditLogs.filter((entry) => entry.action === "pageClip.created");
    expect(audit).toMatchObject([{ targetId: handout.id, after: { width: 160, height: 120, assetId: asset.id } }]);
    expect(JSON.stringify(audit)).not.toContain("watchword");
    const replay = await post(page, "save-note");
    expect(replay.headers["idempotency-replayed"]).toBe("true");
    expect(replay.json()).toEqual(result);
    expect((await post({ ...page, title: "Elsewhere" }, "save-note")).statusCode).toBe(409);
    expect((await post(page)).json().code).toBe("stale_write");
    expect([store.state.assets.length, store.state.handouts.length]).toEqual(before.map((count) => count + 1));
  });

  it("saves an inactive gridless map without exposing another image's name or changing the live scene", async () => {
    const { store, page, post, revision } = await fixture();
    const active = store.state.scenes.find((scene) => scene.campaignId === campaignId && scene.active)?.id;
    const privateHandout = (await post(page)).json<PageClipResult>();
    const response = await post({
      destination: "scene", title: "Marked channel", width: page.width, height: page.height,
      pngBase64: page.pngBase64, expectedCampaignUpdatedAt: revision()
    });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(201);
    const result = response.json<PageClipResult>();
    expect(result).toMatchObject({
      destination: "scene", asset: { name: "Marked channel.png" }, scene: {
        active: false, backgroundAssetId: result.asset.id, gridType: "gridless", name: "Marked channel",
        width: 160, height: 120, metadata: { gridOverlayVisible: false }
      }
    });
    expect(result.asset.id).not.toBe(privateHandout.asset.id);
    expect(store.state.scenes.find((scene) => scene.campaignId === campaignId && scene.active)?.id).toBe(active);
  });

  it("creates a private calibrated map from exact square cells and refuses partial grids before writing", async () => {
    const { page, store, post, get, files } = await fixture();
    const input = {
      destination: "scene", title: "Pier at dusk", width: page.width, height: page.height, squareGridSize: 20,
      pngBase64: page.pngBase64, expectedCampaignUpdatedAt: page.expectedCampaignUpdatedAt
    };
    expect((await post(input, "denied", player)).statusCode).toBe(403);
    expect((await post({ ...page, squareGridSize: 20 })).statusCode).toBe(400);
    for (const squareGridSize of [0, 2.5, 16, 30, 50, 4097]) {
      expect((await post({ ...input, squareGridSize })).statusCode).toBe(400);
    }
    expect(await files()).toEqual([]);
    const first = await post(input, "photo");
    expect(first.statusCode, first.body.slice(0, 240)).toBe(201);
    const result = first.json<PageClipResult>();
    expect(result).toMatchObject({ destination: "scene", scene: {
      active: false, backgroundAssetId: result.asset.id, width: 160, height: 120, gridType: "square", gridSize: 20,
      metadata: { mapCalibrationComplete: true, gridOverlayVisible: false }
    } });
    expect((await get(result.asset.url, player)).statusCode).toBe(404);
    expect((await post(input, "photo")).json()).toEqual(result);
    expect((await post({ ...input, squareGridSize: 10 }, "photo")).statusCode).toBe(409);
    expect(store.state.scenes.filter((scene) => scene.backgroundAssetId === result.asset.id)).toHaveLength(1);
  });

  it("requires upload and destination grants and refuses malformed PNGs, raw source data or oversized clips before writing", async () => {
    const { store, page, png, post, files, revision } = await fixture();
    expect((await post(page, "denied", player)).statusCode).toBe(403);
    store.state.permissionGrants.push(createTimestamped("grant", {
      campaignId, subjectType: "user" as const, subjectId: player, permissions: ["scene.create" as const, "handout.create" as const],
    }));
    expect((await post(page, "private", player)).statusCode).toBe(403);
    expect((await post(page, null)).statusCode).toBe(400);
    const metadata = await sharp(png).withMetadata().png().toBuffer();
    const corrupt = Buffer.from(png);
    corrupt[corrupt.indexOf("IDAT") + 6] = 1;
    for (const extras of [
      { width: 159 }, { width: 4096, height: 4096 }, { sourceName: "original.pdf" }, { title: "Bad\nName" },
      { destination: "public" }, { visibility: "public" }, { pngBase64: "JVBERi0xLjcK" },
      { pngBase64: metadata.toString("base64") }, { pngBase64: corrupt.toString("base64") },
      { pngBase64: Buffer.concat([png, Buffer.from("trailing")]).toString("base64") },
    ]) {
      const result = await post({ ...page, ...extras });
      expect(result.statusCode, result.body.slice(0, 160)).toBe(400);
    }
    vi.stubEnv("OTTE_ASSET_QUOTA_BYTES", "1");
    expect((await post(page)).statusCode).toBe(413);
    expect(await files()).toEqual([]);
    expect(revision()).toBe(page.expectedCampaignUpdatedAt);
  });

  it("rolls back the image, renditions and handout on a failed durable write, leaving the same key retryable", async () => {
    class FailingStore extends MemoryStateStore {
      fail = true;
      override flush() {
        if (this.fail && this.state.auditLogs.some((row) => row.action === "pageClip.created")) {
          this.fail = false;
          throw new Error("Simulated store failure");
        }
        super.flush();
      }
    }
    const { store, post, page, files, revision } = await fixture(new FailingStore());
    const counts = [store.state.assets.length, store.state.handouts.length];
    expect((await post(page, "retry")).statusCode).toBe(500);
    expect([store.state.assets.length, store.state.handouts.length]).toEqual(counts);
    expect(revision()).toBe(page.expectedCampaignUpdatedAt);
    expect(await files()).toEqual([]);
    expect(store.state.auditLogs.some((row) => row.action === "pageClip.created")).toBe(false);
    expect((await post(page, "retry")).statusCode).toBe(201);
  });
});
