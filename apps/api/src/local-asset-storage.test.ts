import {
  chmodSync,
  createReadStream,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import type { MapAsset } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalAssetStorage } from "./asset-storage.js";

// Keep actual writes, syncs, closes and renames. Observe the boundary at which
// the filesystem can report a delayed write failure.
const beforeSync = vi.hoisted(() =>
  vi.fn<(path: string, kind: "file" | "directory") => void>(),
);
const beforeOpen = vi.hoisted(() => vi.fn<(path: string) => void>());
vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  const open: typeof fs.open = async (path, flags, mode) => {
    beforeOpen(String(path));
    const file = await fs.open(path, flags, mode);
    const sync = file.sync.bind(file);
    file.sync = async () => {
      beforeSync(String(path), flags === "r" ? "directory" : "file");
      await sync();
    };
    return file;
  };
  return { ...fs, open };
});

describe("local asset durability", () => {
  const key = "legacy/maps/room.png";
  const asset: MapAsset = {
    id: "asset_room",
    campaignId: "camp_test",
    name: "Room",
    url: "",
    mimeType: "image/png",
    sizeBytes: 3,
    storage: { provider: "local", key },
    createdAt: "2026-07-11T00:00:00.000Z",
    updatedAt: "2026-07-11T00:00:00.000Z",
  };
  let root: string;
  let path: string;
  let storage: LocalAssetStorage;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "otte-asset-write-"));
    path = join(root, key);
    storage = new LocalAssetStorage(root);
    beforeSync.mockReset();
    beforeOpen.mockReset();
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const inputs = ["buffer", "stream"] as const;
  function replace(kind: (typeof inputs)[number]) {
    return kind === "buffer"
      ? storage.put(asset, Buffer.from("new"))
      : storage.putStream(asset, Readable.from(["n", Buffer.from("ew")]));
  }

  it("treats eviction at open as a missing original", async () => {
    await storage.put(asset, Buffer.from("old"));
    beforeOpen.mockImplementationOnce(() => rmSync(path));
    await expect(storage.readChunks!(asset)).resolves.toBeUndefined();
  });

  it("keeps a non-directory parent classified as missing", async () => {
    await storage.put(asset, Buffer.from("old"));
    const child = { ...asset, storage: { provider: "local" as const, key: key + "/missing.png" } };
    await expect(storage.read(child)).resolves.toBeUndefined();
    await expect(storage.readChunks!(child)).resolves.toBeUndefined();
  });

  it("propagates other errors opening the original", async () => {
    await storage.put(asset, Buffer.from("old"));
    const failure = Object.assign(new Error("cannot open asset"), { code: "EIO" });
    beforeOpen.mockImplementationOnce(() => { throw failure; });
    await expect(storage.readChunks!(asset)).rejects.toBe(failure);
  });

  it.each(inputs)("syncs a %s before replacement and persists the rename", async (kind) => {
    await storage.put(asset, Buffer.from("old"));
    beforeSync.mockClear();
    beforeSync.mockImplementation((target, type) => {
      if (type === "file") {
        expect(dirname(target)).toBe(dirname(path));
        expect(readFileSync(target, "utf8")).toBe("new");
        expect(readFileSync(path, "utf8")).toBe("old");
      } else {
        expect(target).toBe(dirname(path));
        expect(readFileSync(path, "utf8")).toBe("new");
      }
    });
    await expect(replace(kind)).resolves.toEqual(asset.storage);
    expect(beforeSync).toHaveBeenNthCalledWith(1, expect.any(String), "file");
    if (process.platform !== "win32") {
      expect(beforeSync).toHaveBeenNthCalledWith(2, dirname(path), "directory");
    }
    expect(readdirSync(dirname(path))).toEqual(["room.png"]);
    await expect(new LocalAssetStorage(root).read(asset)).resolves.toEqual(
      Buffer.from("new"),
    );
  });

  it.each([".", "../outside"])("never stages %s outside the asset root", async (invalid) => {
    const nested = new LocalAssetStorage(join(root, "uploads"));
    const target: MapAsset = {
      ...asset,
      storage: { provider: "local", key: invalid },
    };
    await expect(nested.put(target, Buffer.from("new"))).rejects.toThrow(
      "Invalid asset storage path",
    );
    await expect(nested.putStream(target, Readable.from(["new"]))).rejects.toThrow(
      "Invalid asset storage path",
    );
    expect(readdirSync(root)).toEqual([]);
    expect(beforeSync).not.toHaveBeenCalled();
  });

  it("cleans up a partial input and keeps the previous file", async () => {
    await storage.put(asset, Buffer.from("old"));
    async function* interrupted() {
      yield Buffer.from("partial");
      throw new Error("archive interrupted");
    }
    await expect(
      storage.putStream(asset, Readable.from(interrupted())),
    ).rejects.toThrow("archive interrupted");
    expect(readFileSync(path, "utf8")).toBe("old");
    expect(readdirSync(dirname(path))).toEqual(["room.png"]);
  });

  it("handles a source error while creating the destination directory", async () => {
    const missing = createReadStream(join(root, "missing"));
    await expect(storage.putStream(asset, missing)).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(readdirSync(dirname(path))).toEqual([]);
  });

  it.each(inputs)("preserves old bytes when a %s file sync fails with EINVAL", async (kind) => {
    await storage.put(asset, Buffer.from("old"));
    const failure = Object.assign(new Error("cannot sync file"), { code: "EINVAL" });
    beforeSync.mockImplementationOnce(() => {
      throw failure;
    });
    await expect(replace(kind)).rejects.toBe(failure);
    expect(readFileSync(path, "utf8")).toBe("old");
    expect(readdirSync(dirname(path))).toEqual(["room.png"]);
  });

  it.skipIf(process.platform === "win32")("syncs new directory entries and respects private owner modes", async () => {
    await storage.put(asset, Buffer.from("old"));
    expect(beforeSync).toHaveBeenCalledWith(root, "directory");
    expect(beforeSync).toHaveBeenCalledWith(join(root, "legacy"), "directory");
    expect(statSync(path).mode & 0o077).toBe(0);
    chmodSync(path, 0o200);
    await storage.putStream(asset, Readable.from(["new"]));
    expect(statSync(path).mode & 0o777).toBe(0o200);
  });

  it.skipIf(process.platform === "win32")("tolerates unsupported directory sync but reports real disk errors after rename", async () => {
    let code = "EINVAL";
    beforeSync.mockImplementation((_target, type) => {
      if (type === "directory") throw Object.assign(new Error("directory sync failed"), { code });
    });
    await expect(storage.put(asset, Buffer.from("old"))).resolves.toEqual(asset.storage);
    code = "EIO";
    await expect(storage.put(asset, Buffer.from("new"))).rejects.toMatchObject({ code });
    expect(readFileSync(path, "utf8")).toBe("new");
    expect(readdirSync(dirname(path))).toEqual(["room.png"]);
  });
});
