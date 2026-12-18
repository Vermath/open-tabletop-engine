import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedState, type CampaignArchive, type Scene } from "@open-tabletop/core";
import { campaignArchiveStreamContentType } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const gm = { "x-user-id": "usr_demo_gm" };
const player = { "x-user-id": "usr_demo_player" };
let sequence = 0;
function headers(user = gm) {
  return { ...user, "idempotency-key": `living-maps-${++sequence}` };
}
const webm = readFileSync(new URL("../../../tests/e2e/fixtures/river.webm", import.meta.url));
const mp4 = readFileSync(new URL("../../../tests/e2e/fixtures/river.mp4", import.meta.url));
const upload = "/api/v1/campaigns/camp_demo/assets/upload";
const river = { width: 256, height: 144, durationMs: 2000 };
const storm = { kind: "storm", intensity: 75 } as const;

describe("animated map backgrounds and weather", () => {
  it("applies revisioned weather changes, clears and undoes without exposing the edit history", async () => {
    const store = new MemoryStateStore(seedState());
    const scene = store.state.scenes[0]!;
    const url = `/api/v1/scenes/${scene.id}`;
    const app = await buildApp({ store });
    try {
      const revision = scene.updatedAt;
      const patch = (weather: unknown, expectedUpdatedAt = store.state.scenes[0]!.updatedAt, user = gm) =>
        app.inject({ method: "PATCH", url, headers: headers(user), payload: { weather, expectedUpdatedAt } });
      expect((await patch(storm, revision, player)).statusCode).toBe(403);
      for (const invalid of [{}, "rain", { ...storm, kind: "other" }, { ...storm, intensity: 0 }, { ...storm, intensity: 101 },
        { ...storm, intensity: 37.5 }, { ...storm, intensity: "50" }, { ...storm, label: "unavailable" }]) {
        expect((await patch(invalid)).statusCode, JSON.stringify(invalid)).toBe(400);
      }
      expect(scene.updatedAt).toBe(revision);
      expect((await patch(storm)).json().weather).toEqual(storm);
      expect((await patch(null, revision)).statusCode).toBe(409);
      const read = await app.inject({ method: "GET", url, headers: player });
      expect(read.json().weather).toEqual(storm);
      expect(read.json()).not.toHaveProperty("sceneEditHistory");
      const cleared = await patch(null);
      expect(cleared.statusCode, cleared.body).toBe(200);
      expect(cleared.json()).not.toHaveProperty("weather");
      const undone = await app.inject({ method: "POST", url: `${url}/undo`, headers: headers(), payload: { expectedUpdatedAt: store.state.scenes[0]!.updatedAt } });
      expect(undone.statusCode, undone.body).toBe(200);
      expect(undone.json().weather).toEqual(storm);
      for (const kind of ["rain", "snow", "mist", "embers"]) {
        expect((await patch({ kind, intensity: 1 })).json().weather).toEqual({ kind, intensity: 1 });
      }
    } finally { await app.close(); }
  }, 30_000);

  it("keeps video assets in prep until shared, validates uploads and reuses a scanned original", async () => {
    const store = new MemoryStateStore(seedState());
    const uploadDir = mkdtempSync(join(tmpdir(), "otte-map-motion-"));
    const app = await buildApp({ store, uploadDir, maxAssetBytes: 6000 });
    const scene = store.state.scenes[0]!;
    const campaign = store.state.campaigns[0]!;
    const send = (body: Buffer, type = "video/webm", url = upload, user = gm) => app.inject({
      method: "POST", url, headers: { ...headers(user), "content-type": type, "x-asset-name": "River crossing" }, payload: body,
    });
    try {
      expect((await send(webm, "video/webm", upload, player)).statusCode).toBe(403);
      expect((await send(Buffer.alloc(6001))).statusCode).toBe(413);
      expect((await send(mp4, "video/webm")).statusCode).toBe(400);
      expect((await send(webm, "video/mp4")).statusCode).toBe(400);
      expect((await send(Buffer.from("EICAR-STANDARD-ANTIVIRUS-TEST-FILE"))).statusCode).toBe(422);
      const external = await app.inject({ method: "POST", url: "/api/v1/campaigns/camp_demo/assets", headers: headers(), payload: {
        name: "External", url: "https://example.invalid/river.mp4", sizeBytes: 1, mimeType: "video/mp4" } });
      expect(external.statusCode).toBe(400);
      expect(store.state.assets).toHaveLength(0);
      const first = await send(webm, "video/webm; codecs=vp9");
      expect(first.statusCode, first.body).toBe(200);
      expect(first.json()).toMatchObject({ asset: { video: river, mimeType: "video/webm", security: { status: "clean" } }, renditionWarnings: [], deduplicated: false });
      const { asset } = first.json();
      const actor = store.state.actors[0]!;
      const token = store.state.tokens[0]!;
      for (const [method, url, expectedUpdatedAt] of [
        ["POST", `/api/v1/scenes/${scene.id}/tokens`, scene.updatedAt],
        ["PATCH", `/api/v1/tokens/${token.id}`, token.updatedAt],
        ["POST", "/api/v1/campaigns/camp_demo/actors", campaign.updatedAt],
        ["PATCH", `/api/v1/actors/${actor.id}`, actor.updatedAt],
      ] as const) {
        const rejected = await app.inject({ method, url, headers: headers(), payload: { imageAssetId: asset.id, expectedUpdatedAt } });
        expect(rejected.statusCode, rejected.body).toBe(400);
        expect(rejected.body).toContain("Choose an image");
      }
      const draft = await app.inject({ method: "POST", url: "/api/v1/campaigns/camp_demo/scenes", headers: headers(), payload: {
        name: "River", weather: storm, daylight: "day", backgroundAssetId: asset.id, expectedUpdatedAt: campaign.updatedAt,
      } });
      expect(draft.json()).toMatchObject({ active: false, weather: storm, daylight: "day", backgroundAssetId: asset.id });
      const blob = () => app.inject({ method: "GET", url: asset.url, headers: player });
      expect((await blob()).statusCode).toBe(404);
      const duplicate = await send(webm, "video/webm", `${upload}?sceneId=${scene.id}&setAsBackground=true&expectedSceneUpdatedAt=${encodeURIComponent(scene.updatedAt)}`);
      expect(duplicate.json()).toMatchObject({ asset: { id: asset.id }, scene: { backgroundAssetId: asset.id }, deduplicated: true });
      expect(store.state.assets).toHaveLength(1);
      const shared = await blob();
      expect(shared.headers["content-type"]).toContain("video/webm");
      expect(shared.rawPayload).toEqual(webm);
      const replacement = await send(mp4, "video/mp4");
      expect(replacement.json().asset.video).toEqual(river);
      const changed = await app.inject({ method: "PATCH", url: `/api/v1/scenes/${scene.id}`, headers: headers(), payload: {
        backgroundAssetId: replacement.json().asset.id, expectedUpdatedAt: store.state.scenes[0]!.updatedAt,
      } });
      expect(changed.statusCode, changed.body).toBe(200);
      expect((await blob()).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url: replacement.json().asset.url, headers: player })).rawPayload).toEqual(mp4);
    } finally { await app.close(); rmSync(uploadDir, { recursive: true, force: true }); }
  }, 30_000);

  it("round-trips the original and weather in both archive formats and checks the staged video in dry runs", async () => {
    const store = new MemoryStateStore(seedState());
    const uploadDir = mkdtempSync(join(tmpdir(), "otte-video-archive-"));
    const app = await buildApp({ store, uploadDir });
    try {
      const scene = store.state.scenes[0]!;
      const uploaded = await app.inject({ method: "POST", url: upload, headers: { ...headers(), "content-type": "video/mp4" }, payload: mp4 });
      expect(uploaded.statusCode).toBe(200);
      const patch = await app.inject({ method: "PATCH", url: `/api/v1/scenes/${scene.id}`, headers: headers(), payload: {
        backgroundAssetId: uploaded.json().asset.id, expectedUpdatedAt: store.state.scenes[0]!.updatedAt, weather: storm, daylight: "dusk",
      } });
      expect(patch.statusCode, patch.body).toBe(200);
      const exported = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/export", headers: gm });
      const archive: CampaignArchive = exported.json();
      expect(archive.data.assets[0]?.video).toEqual(river);
      const dryRun = (value: CampaignArchive) => app.inject({ method: "POST", url: "/api/v1/import/campaign", headers: headers(), payload: { archive: value, mode: "dry_run" } });
      const badWeather = structuredClone(archive);
      badWeather.data.scenes[0]!.weather!.intensity = 150;
      expect((await dryRun(badWeather)).statusCode).toBe(400);
      const badDaylight = structuredClone(archive);
      Object.assign(badDaylight.data.scenes[0]!, { daylight: "sunrise" });
      expect((await dryRun(badDaylight)).statusCode).toBe(400);
      const badArt = structuredClone(archive);
      badArt.data.actors[0]!.imageAssetId = uploaded.json().asset.id;
      expect((await dryRun(badArt)).statusCode).toBe(400);
      const badVideo = structuredClone(archive);
      badVideo.data.assets[0]!.video!.width = 258;
      const inspected = await dryRun(badVideo);
      expect(inspected.statusCode).toBe(400);
      expect(inspected.body).toContain("video");
      const streamed = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/export/stream", headers: gm });
      for (const response of [
        await app.inject({ method: "POST", url: "/api/v1/import/campaign", headers: headers(), payload: { archive, regenerateIds: true } }),
        await app.inject({ method: "POST", url: "/api/v1/import/campaign/stream?regenerateIds=true", headers: { ...headers(), "content-type": campaignArchiveStreamContentType }, payload: streamed.rawPayload }),
      ]) {
        expect(response.statusCode, response.body).toBe(200);
        const target = response.json().importedCampaignIds[0];
        const restored = store.state.scenes.find((candidate: Scene) => candidate.campaignId === target)!;
        expect(restored.weather).toEqual(storm);
        expect(restored.daylight).toBe("dusk");
        expect(restored.backgroundAssetId).not.toEqual(scene.backgroundAssetId);
        const asset = store.state.assets.find((candidate) => candidate.id === restored.backgroundAssetId)!;
        expect(asset.video).toEqual(river);
        expect(asset.url).toBe(`/api/v1/assets/${asset.id}/blob`);
        expect((await app.inject({ method: "GET", url: asset.url, headers: gm })).rawPayload).toEqual(mp4);
      }
    } finally { await app.close(); rmSync(uploadDir, { recursive: true, force: true }); }
  }, 45_000);
});
