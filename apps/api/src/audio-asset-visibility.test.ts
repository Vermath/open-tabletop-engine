import type { AudioTrack, MapAsset } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { assetStorageKey } from "./asset-storage.js";
import { MemoryStateStore } from "./store.js";

async function loginHeaders(app: FastifyInstance, email: string): Promise<{ authorization: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { email },
  });
  expect(response.statusCode).toBe(200);
  return { authorization: `Bearer ${(response.json() as { token: string }).token}` };
}

describe("uploaded soundboard asset visibility", () => {
  it("lets players mint delivery URLs only while the linked audio track is playing", async () => {
    const store = new MemoryStateStore();
    const timestamp = "2026-07-18T12:00:00.000Z";
    const asset: MapAsset = {
      id: "asset_soundboard_visibility",
      campaignId: "camp_demo",
      name: "Relay ambience.wav",
      url: "/api/v1/assets/asset_soundboard_visibility/blob",
      mimeType: "audio/wav",
      sizeBytes: 24,
      checksum: "sha256:soundboard-visibility",
      folder: "audio",
      tags: ["audio", "ambient"],
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    store.state.assets.push(asset);
    const app = await buildApp({ store });

    try {
      const gmHeaders = await loginHeaders(app, "gm@example.test");
      const playerHeaders = await loginHeaders(app, "player@example.test");
      const deliveryPath = `/api/v1/assets/${asset.id}/delivery-url`;
      async function links() {
        const result = await app.inject({
          method: "POST", url: "/api/v1/campaigns/camp_demo/assets/delivery-urls", headers: playerHeaders,
          payload: { assetIds: [asset.id, "missing", asset.id] },
        });
        expect(result.statusCode).toBe(200);
        return result.json().links;
      }

      const hiddenBeforePlayback = await app.inject({
        method: "POST",
        url: deliveryPath,
        headers: playerHeaders,
        payload: { expiresInSeconds: 300, disposition: "inline" },
      });
      expect(hiddenBeforePlayback.statusCode).toBe(404);
      expect(await links()).toEqual([]);

      const created = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/audio",
        headers: { ...gmHeaders, "idempotency-key": "soundboard-visibility-create" },
        payload: { name: "Relay ambience", url: asset.url, kind: "ambient", loop: true },
      });
      expect(created.statusCode).toBe(200);
      const track = created.json() as AudioTrack;
      const started = await app.inject({
        method: "PATCH",
        url: `/api/v1/audio/${track.id}`,
        headers: { ...gmHeaders, "idempotency-key": "soundboard-visibility-start" },
        payload: { playing: true, expectedUpdatedAt: track.updatedAt },
      });
      expect(started.statusCode).toBe(200);
      const playingTrack = started.json() as AudioTrack;

      const playerTracks = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_demo/audio",
        headers: playerHeaders,
      });
      expect(playerTracks.statusCode).toBe(200);
      expect(playerTracks.json()).toEqual([
        expect.objectContaining({ id: track.id, url: asset.url, playing: true }),
      ]);

      const visibleDuringPlayback = await app.inject({
        method: "POST",
        url: deliveryPath,
        headers: playerHeaders,
        payload: { expiresInSeconds: 300, disposition: "inline" },
      });
      expect(visibleDuringPlayback.statusCode).toBe(200);
      expect(await links()).toEqual([{ assetId: asset.id, url: expect.stringContaining(`/${asset.id}/blob?`) }]);
      expect(visibleDuringPlayback.json()).toEqual(expect.objectContaining({
        assetId: asset.id,
        url: expect.stringContaining(`/api/v1/assets/${asset.id}/blob?`),
      }));

      const stopped = await app.inject({
        method: "PATCH",
        url: `/api/v1/audio/${track.id}`,
        headers: { ...gmHeaders, "idempotency-key": "soundboard-visibility-stop" },
        payload: { playing: false, expectedUpdatedAt: playingTrack.updatedAt },
      });
      expect(stopped.statusCode).toBe(200);

      const playerTracksAfterStop = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_demo/audio",
        headers: playerHeaders,
      });
      expect(playerTracksAfterStop.statusCode).toBe(200);
      expect(playerTracksAfterStop.json()).toEqual([]);

      const hiddenAfterPlayback = await app.inject({
        method: "POST",
        url: deliveryPath,
        headers: playerHeaders,
        payload: { expiresInSeconds: 300, disposition: "inline" },
      });
      expect(hiddenAfterPlayback.statusCode).toBe(404);
      expect(await links()).toEqual([]);
    } finally {
      await app.close();
    }
  });
});

describe("campaign media delivery", () => {
  const url = "/api/v1/campaigns/camp_demo/assets/delivery-urls";
  const timestamp = "2026-01-01T00:00:00.000Z";
  function image(id: string): MapAsset {
    return { id, campaignId: "camp_demo", name: "map", mimeType: "image/png", sizeBytes: 100,
      url: `/api/v1/assets/${id}/blob`, createdAt: timestamp, updatedAt: timestamp };
  }

  it("signs the same unique links as the single route for each seat, including proposal review", async () => {
    const store = new MemoryStateStore();
    const draft = image("asset_draft");
    draft.storage = { provider: "local", key: assetStorageKey(draft) };
    store.state.proposals.push({
      id: "prop_image", campaignId: "camp_demo", createdByType: "ai", status: "pending", title: "Draft", summary: "Image",
      changesJson: [{ entity: "asset", action: "create", data: { ...draft } }], diffJson: {}, approvalRequired: true,
      createdAt: timestamp, updatedAt: timestamp,
    });
    store.state.assets.push(
      image("prep"), image("shared"), { ...image("other"), campaignId: "other_campaign" },
      { ...image("deleted"), lifecycle: { status: "deleted" } },
      { ...image("expired"), lifecycle: { status: "active", expiresAt: timestamp } },
    );
    store.state.handouts.push({
      id: "shared_handout", campaignId: "camp_demo", title: "Shared", body: "image", visibility: "public",
      assetIds: ["shared", "expired", "deleted"], createdAt: timestamp, updatedAt: timestamp,
    });
    const app = await buildApp({ store });
    try {
      const gm = await loginHeaders(app, "gm@example.test");
      const player = await loginHeaders(app, "player@example.test");
      const assetIds = ["prep", "shared", "missing", "other", "shared", "expired", "deleted", draft.id];
      const options = { expiresInSeconds: 60, disposition: "attachment" };
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now());
      for (const headers of [gm, player]) {
        const individual = [];
        for (const assetId of new Set(assetIds)) {
          const response = await app.inject({ method: "POST", url: `/api/v1/assets/${assetId}/delivery-url`, headers, payload: options });
          if (response.statusCode === 200) individual.push({ assetId, url: response.json().url });
        }
        expect(individual.map(({ assetId }) => assetId)).toEqual(headers === gm ? ["prep", "shared", draft.id] : ["shared"]);
        const result = await app.inject({ method: "POST", url, headers, payload: { assetIds, ...options } });
        expect(result.statusCode).toBe(200);
        expect(result.json()).toEqual({ links: individual });
      }
      store.state.campaigns.find((campaign) => campaign.id === "camp_demo")!.archivedAt = timestamp;
      const result = await app.inject({ method: "POST", url, headers: player, payload: { assetIds } });
      expect(result.statusCode).toBe(200);
      expect(result.json().links.map((link: { assetId: string }) => link.assetId)).toEqual(["shared"]);
    } finally {
      vi.useRealTimers();
      await app.close();
    }
  });

  it("advertises the link limit with signed delivery and enforces it at the route boundary", async () => {
    const app = await buildApp({ store: new MemoryStateStore() });
    try {
      const headers = await loginHeaders(app, "gm@example.test");
      const snapshot = async () => (await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/snapshot", headers })).json().bundled;
      vi.stubEnv("OTTE_ASSET_CDN_BASE_URL", "");
      vi.stubEnv("OTTE_PUBLIC_URL", "");
      const session = await snapshot();
      expect(session.mediaDelivery).toBe("session");
      expect(session.assetStorage).not.toHaveProperty("mediaDeliveryBatchSize");
      vi.stubEnv("OTTE_PUBLIC_URL", "https://table.example.test");
      const signed = await snapshot();
      expect(Object.keys(signed).sort()).toEqual(Object.keys(session).sort());
      expect(signed).not.toHaveProperty("mediaDeliveryBatchSize");
      expect(signed).toMatchObject({ mediaDelivery: "signed", assetStorage: { mediaDeliveryBatchSize: 64 } });
      const limit = Array.from({ length: signed.assetStorage.mediaDeliveryBatchSize }, (_, i) => `id_${i}`);
      expect((await app.inject({ method: "POST", url, headers, payload: { assetIds: limit } })).statusCode).toBe(200);
      for (const assetIds of [[], [""], [...limit, "one-too-many"]]) {
        expect((await app.inject({ method: "POST", url, headers, payload: { assetIds } })).statusCode).toBe(400);
      }
    } finally {
      vi.unstubAllEnvs();
      await app.close();
    }
  });
});
