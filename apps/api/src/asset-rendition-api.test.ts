import { get } from "node:http";
import { Readable } from "node:stream";
import type { AssetStorageRef, MapAsset } from "@open-tabletop/core";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { buildApp } from "./fixtures/legacy-build-app.js";
import type { AssetStorage } from "./asset-storage.js";
import { MemoryStateStore } from "./store.js";
import { hashStableJson } from "./stable-json.js";

class MemoryAssetStorage implements AssetStorage {
  readonly provider = "local" as const;
  readonly bodies = new Map<string, Buffer>();
  putCalls = 0;

  async put(asset: MapAsset, body: Buffer): Promise<AssetStorageRef> {
    this.putCalls += 1;
    const key = `${asset.campaignId}/${asset.id}`;
    this.bodies.set(key, Buffer.from(body));
    return { provider: "local", key };
  }

  async read(asset: MapAsset): Promise<Buffer | undefined> {
    const body = asset.storage ? this.bodies.get(asset.storage.key) : undefined;
    return body ? Buffer.from(body) : undefined;
  }

  async delete(asset: MapAsset): Promise<boolean> {
    return asset.storage ? this.bodies.delete(asset.storage.key) : false;
  }
}

const headers = { "x-user-id": "usr_demo_gm", "content-type": "image/png", "x-asset-name": "Large Map.png" };

describe("asset thumbnail, compression, and deduplication API", () => {
  // Sharp rendition work contends for CPU during the full-suite shared-process run.
  it("persists bounded renditions, serves them permission-safely, and reuses exact uploads", async () => {
    const source = await sharp({
      create: { width: 2_200, height: 1_320, channels: 4, background: { r: 90, g: 40, b: 10, alpha: 1 } }
    }).png({ compressionLevel: 0 }).toBuffer();
    const storage = new MemoryAssetStorage();
    const store = new MemoryStateStore();
    const app = await buildApp({ store, assetStorage: storage });
    try {
      const uploaded = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/assets/upload",
        headers: { ...headers, "idempotency-key": "asset-rendition-upload-original" },
        payload: source
      });
      expect(uploaded.statusCode).toBe(200);
      expect(uploaded.json()).toMatchObject({
        deduplicated: false,
        renditionWarnings: [],
        asset: {
          image: { width: 2_200, height: 1_320 },
          renditions: [
            { kind: "thumbnail", mimeType: "image/webp", width: 320, height: 192 },
            { kind: "optimized", mimeType: "image/webp", width: 2_048, height: 1_229 }
          ]
        }
      });
      const asset = store.state.assets.find((candidate) => candidate.id === uploaded.json().asset.id)!;
      expect(storage.putCalls).toBe(3);

      const thumbnail = await app.inject({
        method: "GET",
        url: `/api/v1/assets/${asset.id}/blob?variant=thumbnail`,
        headers: { "x-user-id": "usr_demo_gm" }
      });
      expect(thumbnail.statusCode).toBe(200);
      expect(thumbnail.headers["content-type"]).toContain("image/webp");
      expect(await sharp(thumbnail.rawPayload).metadata()).toMatchObject({ width: 320, height: 192 });

      const second = await app.inject({
        method: "POST",
        url: `/api/v1/campaigns/camp_demo/assets/upload?sceneId=scn_vault_entry&setAsBackground=true&expectedSceneUpdatedAt=${encodeURIComponent(store.state.scenes.find((scene) => scene.id === "scn_vault_entry")!.updatedAt)}`,
        headers: { ...headers, "idempotency-key": "asset-rendition-upload-deduplicated" },
        payload: source
      });
      expect(second.statusCode).toBe(200);
      expect(second.json()).toMatchObject({ deduplicated: true, asset: { id: asset.id }, scene: { backgroundAssetId: asset.id } });
      expect(storage.putCalls).toBe(3);
      expect(store.state.assets.filter((candidate) => candidate.checksum === asset.checksum)).toHaveLength(1);
      expect(store.state.auditLogs.map((log) => log.action)).toContain("asset.uploadDeduplicated");

      const storageInfo = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/assets/storage", headers: { "x-user-id": "usr_demo_gm" } });
      expect(storageInfo.statusCode).toBe(200);
      const expectedStoredBytes = asset.sizeBytes + asset.renditions!.reduce((total, rendition) => total + rendition.sizeBytes, 0);
      expect(storageInfo.json()).toMatchObject({ usedBytes: expectedStoredBytes, allBytes: expectedStoredBytes });
    } finally {
      await app.close();
    }
  }, 60_000);

  it("replays identical uploads before and after a host upgrade and rejects changed bytes", async () => {
    const storage = new MemoryAssetStorage();
    const store = new MemoryStateStore();
    const app = await buildApp({ store, assetStorage: storage });
    const key = "asset-retry";
    const upload = (payload: Buffer) => app.inject({
      method: "POST", url: "/api/v1/campaigns/camp_demo/assets/upload",
      headers: { ...headers, "idempotency-key": key }, payload,
    });
    const source = await sharp({ create: { width: 32, height: 40, channels: 3, background: "#234" } }).png().toBuffer();
    try {
      const first = await upload(source);
      expect(first.statusCode).toBe(200);
      const record = () => store.state.idempotencyRecords.find((item) => item.key === key)!;
      expect(record().requestHash).toMatch(/^bytes:sha256:/);
      const originalWrites = storage.putCalls;
      for (const legacy of [false, true]) {
        if (legacy) record().requestHash = hashStableJson(source);
        expect((await upload(source)).json()).toEqual(first.json());
        expect((await upload(source.subarray(1))).statusCode).toBe(409);
        expect(storage.putCalls).toBe(originalWrites);
      }
    } finally {
      await app.close();
    }
  });

  it.each(["retry", "stream", "head", "buffer", "selective", "fragmented", "missing", "startup error", "read error", "late error"])("keeps both rendition attempts and original delivery semantics for %s", async (scenario) => {
    const calls: string[] = [];
    const content = Buffer.from("original body");
    const thumbnail = Buffer.from("thumbnail body");
    class InstrumentedStorage extends MemoryAssetStorage {
      readonly readChunks = ["buffer", "selective"].includes(scenario) ? undefined : this.stream;
      async stream(asset: MapAsset) {
        const key = asset.storage!.key;
        calls.push(`stream ${key}`);
        if (key === "tiny" || scenario === "buffer" || scenario === "missing") return undefined;
        if (scenario === "startup error") throw new Error("Original could not be opened");
        if (scenario === "selective") throw new Error("Streaming unsupported for originals");
        if (scenario === "fragmented") return Readable.from([...content].map(byte => Buffer.from([byte])));
        if (scenario === "read error") return new Readable({ read() { this.destroy(new Error("Original could not be read")); } });
        if (scenario === "late error") return Readable.from((async function* () {
          yield content.subarray(0, 5);
          throw new Error("Original failed after the first chunk");
        })());
        return Readable.from([content.subarray(0, 5), content.subarray(5)]);
      }
      override async read(asset: MapAsset) {
        const key = asset.storage!.key;
        calls.push(`read ${key}`);
        return key === "full" ? content : scenario === "retry" ? thumbnail : undefined;
      }
    }
    const store = new MemoryStateStore();
    const asset: MapAsset = {
      id: "asset_fallback", campaignId: "camp_demo", name: "map.png", mimeType: "image/png", sizeBytes: 1,
      url: "/api/v1/assets/asset_fallback/blob", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      storage: { provider: "local", key: "full" },
      renditions: [{ kind: "thumbnail", mimeType: "image/webp", storage: { provider: "local", key: "tiny" },
        sizeBytes: thumbnail.length, width: 20, height: 20, checksum: "sha256:thumbnail", createdAt: new Date().toISOString() }],
    };
    store.state.assets.push(asset);
    const app = await buildApp({ store, assetStorage: new InstrumentedStorage() });
    try {
      const response = await app.inject({
        method: scenario === "head" ? "HEAD" : "GET", url: `${asset.url}?variant=thumbnail&disposition=attachment`, headers: { "x-user-id": "usr_demo_gm" },
      });
      expect(calls).toEqual(["stream tiny", "read tiny",
        ...(["retry", "head", "buffer", "selective"].includes(scenario) ? [] : ["stream full"]),
        ...(["buffer", "selective", "head"].includes(scenario) ? ["read full"] : [])]);
      if (scenario.endsWith("error")) {
        expect(response.statusCode).toBe(500);
        expect(response.headers["cache-control"]).toBeUndefined();
        expect(response.headers["x-otte-rendition-fallback"]).toBeUndefined();
      } else if (scenario === "missing") {
        expect(response.statusCode).toBe(404);
        expect(response.headers["x-otte-rendition-fallback"]).toBe("original");
      } else {
        expect(response.statusCode).toBe(200);
        if (scenario === "head") expect(response.rawPayload).toHaveLength(0);
        else expect(response.rawPayload).toEqual(scenario === "retry" ? thumbnail : content);
        expect(Number(response.headers["content-length"])).toBe(scenario === "retry" ? thumbnail.length : content.length);
        expect(response.headers["x-otte-rendition-fallback"]).toBe(scenario === "retry" ? undefined : "original");
        expect(response.headers["content-type"]).toBe(scenario === "retry" ? "image/webp" : "image/png");
        expect(response.headers["content-disposition"]).toBe('attachment; filename="map.png"');
      }
    } finally {
      await app.close();
    }
    const audit = store.state.auditLogs.filter((entry) => entry.targetId === asset.id && entry.action === "asset.delivery");
    expect(audit).toHaveLength(scenario.endsWith("error") ? 0 : 1);
    if (scenario === "missing") {
      expect(audit[0]?.after).toMatchObject({ status: "missing_bytes", reason: "asset_file_not_found" });
    } else if (!scenario.endsWith("error")) {
      expect(audit[0]?.after).toMatchObject({ status: "served", bytes: scenario === "retry" ? thumbnail.length : content.length,
        variant: "thumbnail", accessMode: "session", cacheControl: "private, max-age=60" });
    }
  });

  it.each(["opening", "reading", "read fails"])("keeps the original byte audit and closes the source on disconnect (%s)", async (stage) => {
    const length = 1024 * 1024;
    let opened!: () => void, allow!: () => void;
    const opening = new Promise<void>(resolve => { opened = resolve; });
    const proceed = new Promise<void>(resolve => { allow = resolve; });
    let reading!: () => void;
    const started = new Promise<void>(resolve => { reading = resolve; });
    const source = new Readable({ read() { reading(); } });
    const closed = new Promise<void>(resolve => source.once("close", resolve));
    class SlowOriginal extends MemoryAssetStorage {
      async readChunks(asset: MapAsset) {
        if (asset.storage!.key !== "full") return;
        opened();
        await proceed;
        source.push(Buffer.alloc(1024));
        return source;
      }
    }
    const store = new MemoryStateStore();
    const now = new Date().toISOString();
    const url = "/api/v1/assets/asset_disconnect/blob";
    store.state.assets.push({
      id: "asset_disconnect", campaignId: "camp_demo", name: "map.png", mimeType: "image/png", sizeBytes: 1,
      url, createdAt: now, updatedAt: now, storage: { provider: "local", key: "full" },
      renditions: [{ kind: "thumbnail", mimeType: "image/webp", storage: { provider: "local", key: "tiny" },
        sizeBytes: 5, width: 20, height: 20, checksum: "sha256:thumbnail", createdAt: now }],
    });
    const app = await buildApp({ store, assetStorage: new SlowOriginal(), requestLogStream: { write() {} } });
    let lost!: () => void;
    const disconnected = new Promise<void>(resolve => { lost = resolve; });
    app.addHook("onRequest", async (_request, reply) => { reply.raw.once("close", lost); });
    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    const client = get(address + url + "?variant=thumbnail", { headers: { "x-user-id": "usr_demo_gm" } });
    client.on("error", () => {});
    try {
      await opening;
      if (stage !== "opening") {
        allow();
        await started;
      }
      client.destroy();
      await disconnected;
      allow();
      await started;
      if (stage === "read fails") source.destroy(new Error("Read failed after disconnect"));
      else {
        source.push(Buffer.alloc(length - 1024));
        source.push(null);
      }
      await closed;
    } finally {
      client.destroy();
      allow();
      source.destroy();
      await app.close();
    }
    const audit = store.state.auditLogs.filter(row => row.action === "asset.delivery");
    if (stage === "read fails") expect(audit).toHaveLength(0);
    else {
      expect(audit).toHaveLength(1);
      expect(audit[0]?.after).toMatchObject({ status: "served", bytes: length, variant: "thumbnail", accessMode: "session" });
    }
  });

  it("falls back to the authoritative original when a rebuildable rendition is missing", async () => {
    const source = await sharp({ create: { width: 640, height: 360, channels: 3, background: "#224466" } }).png().toBuffer();
    const storage = new MemoryAssetStorage();
    const store = new MemoryStateStore();
    const app = await buildApp({ store, assetStorage: storage });
    try {
      const uploaded = await app.inject({
        method: "POST",
        url: "/api/v1/campaigns/camp_demo/assets/upload",
        headers: { ...headers, "idempotency-key": "asset-rendition-upload-fallback" },
        payload: source
      });
      const asset = store.state.assets.find((candidate) => candidate.id === uploaded.json().asset.id)!;
      const thumbnail = asset.renditions!.find((rendition) => rendition.kind === "thumbnail")!;
      storage.bodies.delete(thumbnail.storage.key);

      const response = await app.inject({
        method: "GET",
        url: `/api/v1/assets/${asset.id}/blob?variant=thumbnail`,
        headers: { "x-user-id": "usr_demo_gm" }
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers["x-otte-rendition-fallback"]).toBe("original");
      expect(response.headers["content-type"]).toContain("image/png");
      expect(response.rawPayload).toEqual(source);
    } finally {
      await app.close();
    }
  });
});

it("offers international names on both asset and streamed campaign downloads", async () => {
  const store = new MemoryStateStore();
  const storage = new class extends MemoryAssetStorage {
    async stream(asset: MapAsset) {
      const body = await this.read(asset);
      return body ? Readable.from([body]) : undefined;
    }
  }();
  const app = await buildApp({ store, assetStorage: storage });
  try {
    const uploaded = await app.inject({
      method: "POST", url: "/api/v1/campaigns/camp_demo/assets/upload",
      headers: { ...headers, "idempotency-key": "download-map-name" },
      payload: await sharp({ create: { width: 20, height: 20, channels: 3, background: "red" } }).png().toBuffer(),
    });
    expect(uploaded.statusCode).toBe(200);
    const asset = store.state.assets.find((row) => row.id === uploaded.json().asset.id)!;
    asset.name = "Curse’s Dawn 🎲 (1).png";
    const campaign = store.state.campaigns.find((row) => row.id === "camp_demo")!;
    campaign.name = "Проклятие";
    const cases = [
      [`/api/v1/assets/${asset.id}/blob?disposition=attachment`, asset.name],
      ["/api/v1/campaigns/camp_demo/export/stream", campaign.name + ".ottx"],
    ] as const;
    for (const [url, name] of cases) {
      const response = await app.inject({ method: "GET", url, headers: { "x-user-id": "usr_demo_gm" } });
      expect(response.statusCode).toBe(200);
      const header = String(response.headers["content-disposition"]);
      expect(header).toMatch(/^attachment; filename="[ -~]+"; filename\*=UTF-8''[!-~]+$/);
      expect(decodeURIComponent(header.split("UTF-8''")[1]!)).toBe(name);
    }
  } finally { await app.close(); }
});

it("reports a missing stream capability before sending archive headers", async () => {
  const app = await buildApp({ store: new MemoryStateStore(), assetStorage: new MemoryAssetStorage() });
  try {
    const reply = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/export/stream", headers: { "x-user-id": "usr_demo_gm" } });
    expect(reply.statusCode).toBe(503);
    expect(reply.json().error).toBe("campaign_archive_streaming_unavailable");
    expect(reply.headers["content-disposition"]).toBeUndefined();
  } finally { await app.close(); }
});
