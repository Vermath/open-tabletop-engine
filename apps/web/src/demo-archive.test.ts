import { describe, expect, it, vi } from "vitest";
import { createBlankCanvasDemoAsset, createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { demoArchive, demoArchiveFile } from "./demo-archive.js";

describe("portable demo copies", () => {
  it("includes the scene and owned bytes, leaves the tab intact and excludes the session and chat", async () => {
    const source = createBlankCanvasDemoSnapshot();
    const bytes = Uint8Array.from({ length: 63421 }, (_, index) => index % 241);
    const url = URL.createObjectURL(new Blob([bytes], { type: "image/webp" }));
    try {
      const added = createBlankCanvasDemoAsset({ id: "art_1", name: "Map", mimeType: "image/webp", sizeBytes: bytes.byteLength, url });
      source.assets.push(added);
      source.scenes[0]!.backgroundAssetId = added.id;
      source.campaigns[0]!.name = "Rook & Bell";
      source.session!.user.displayName = "Do not copy this profile";
      source.chat.push({ body: "A private message" } as typeof source.chat[number]);
      const old = structuredClone(source);
      const { file, name } = await demoArchiveFile(source, new Set([url]), new AbortController().signal);
      expect(name).toBe("Rook-Bell.ottx.json");
      const text = await file.text();
      expect(text).not.toMatch(/blob:|A private message|Do not copy this profile|demo@example/);
      const { files, data, manifest } = JSON.parse(text);
      expect(manifest).toMatchObject({ name: "Rook & Bell", assetFileCount: 1, exportScope: "campaign", redactionMode: "portable" });
      expect(data).toMatchObject({ users: [], sessions: [], organizations: [], members: [], chat: [], rolls: [] });
      expect(data.scenes[0].backgroundAssetId).toBe(files[0].assetId);
      expect(data.assets[0].url).toBe("/api/v1/assets/art_1/blob");
      expect(files[0].checksum).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(data.assets[0].checksum).toBe(files[0].checksum);
      expect(Buffer.from(files[0].data, "base64").equals(bytes)).toBe(true);
      expect(source).toEqual(old);
    } finally { URL.revokeObjectURL(url); }
  });

  it("rejects unknown sources, revoked files, wrong sessions and cancellation without a network request", async () => {
    const request = vi.spyOn(globalThis, "fetch");
    try {
      const source = createBlankCanvasDemoSnapshot();
      const art = createBlankCanvasDemoAsset({ id: "art_1", name: "Map", mimeType: "image/png", sizeBytes: 1, url: "https://other.example.test/art" });
      source.assets.push(art);
      await expect(demoArchive(source, new Set([art.url]))).rejects.toThrow("Only bundled art");
      art.url = "blob:unowned";
      await expect(demoArchive(source, new Set())).rejects.toThrow("Only bundled art");
      const task = new AbortController();
      task.abort();
      await expect(demoArchive(source, new Set([art.url]), task.signal)).rejects.toMatchObject({ name: "AbortError" });
      art.sizeBytes = 49 * 1024 * 1024;
      await expect(demoArchive(source, new Set([art.url]))).rejects.toThrow("48 MB");
      delete source.session;
      await expect(demoArchive(source, new Set())).rejects.toThrow("local demo");
      expect(request).not.toHaveBeenCalled();
    } finally { request.mockRestore(); }
  });
});
