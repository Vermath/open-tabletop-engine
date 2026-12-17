import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { AssetRenditionBuildResult, BuiltAssetRendition } from "./asset-renditions.js";

type Preview = Omit<BuiltAssetRendition, "body"> & { file: string };
type Index = Record<string, { image: AssetRenditionBuildResult["image"]; renditions: Preview[] }>;

/**
 * Only for bundled starter art, after scanning. Match the original by checksum so
 * replacing any art immediately falls back to the regular image pipeline.
 */
export async function starterRenditions(checksum: string, root = new URL("../demo-art/previews/", import.meta.url)): Promise<AssetRenditionBuildResult | undefined> {
  try {
    const index: Index = JSON.parse(await readFile(new URL("index.json", root), "utf8"));
    const entry = index[checksum];
    if (!entry?.image || !entry.renditions.length) return;
    const renditions = await Promise.all(entry.renditions.map(async ({ file, ...meta }) => {
      const body = await readFile(new URL(file, root));
      if (body.length !== meta.sizeBytes || "sha256:" + createHash("sha256").update(body).digest("hex") !== meta.checksum) {
        throw new Error("Bundled preview changed.");
      }
      return { ...meta, body };
    }));
    return { image: entry.image, renditions, warnings: [] };
  } catch {
    // Derivatives are optional for installations that package only the originals.
    return undefined;
  }
}
