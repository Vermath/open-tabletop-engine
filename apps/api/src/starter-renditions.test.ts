import { createHash } from "node:crypto";
import { readFile, readdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { it, expect } from "vitest";
import { starterRenditions } from "./starter-renditions.js";

it("ships matching, bounded WebP renditions for every original in the starter adventure", async () => {
  const art = new URL("../demo-art/", import.meta.url);
  const files = (await readdir(art)).filter(file => file.endsWith(".webp"));
  expect(files.length).toBeGreaterThan(0);
  for (const name of files) {
    const original = await readFile(new URL(name, art));
    const checksum = "sha256:" + createHash("sha256").update(original).digest("hex");
    const { width, height } = await sharp(original).metadata();
    const result = await starterRenditions(checksum);
    expect(result?.image, name).toEqual({ width, height });
    expect(result?.renditions.map(r => r.kind)).toEqual(name === "ember-vault.webp" ? ["thumbnail", "optimized"] : ["thumbnail"]);
    for (const r of result!.renditions) {
      expect(await sharp(r.body).metadata()).toMatchObject({ width: r.width, height: r.height, format: "webp" });
      expect(Math.max(r.width, r.height)).toBeLessThanOrEqual(r.kind === "thumbnail" ? 320 : 2048);
    }
  }
});

it("uses ordinary image processing when art changes or a cached file is damaged", async () => {
  const root = await mkdtemp(join(tmpdir(), "otte-preview-"));
  const url = pathToFileURL(root + "/");
  try {
    expect(await starterRenditions("missing", url)).toBeUndefined();
    await writeFile(join(root, "index.json"), JSON.stringify({
      known: { image: { width: 1, height: 1 }, renditions: [{ file: "damaged.webp", checksum: "sha256:wrong", sizeBytes: 3 }] }
    }));
    await writeFile(join(root, "damaged.webp"), "bad");
    expect(await starterRenditions("changed", url)).toBeUndefined();
    expect(await starterRenditions("known", url)).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
