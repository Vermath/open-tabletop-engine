// Rebuild the checked-in previews only when the bundled artwork or image policy changes.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { buildAssetImageRenditions } from "../src/asset-renditions.ts";

const art = new URL("../demo-art/", import.meta.url);
const previews = new URL("previews/", art);
const index = {};
await mkdir(previews, { recursive: true });

for (const name of (await readdir(art)).filter(file => file.endsWith(".webp")).sort()) {
  const original = await readFile(new URL(name, art));
  const result = await buildAssetImageRenditions({ mimeType: "image/webp", name }, original);
  if (!result.image || result.warnings.length || !result.renditions.length) throw new Error("Failed to prepare " + name);
  const renditions = [];
  for (const { body, ...metadata } of result.renditions) {
    const file = name.replace(".webp", "-" + metadata.kind + ".webp");
    await writeFile(new URL(file, previews), body);
    renditions.push({ file, ...metadata });
  }
  const checksum = "sha256:" + createHash("sha256").update(original).digest("hex");
  index[checksum] = { image: result.image, renditions };
}
await writeFile(new URL("index.json", previews), JSON.stringify(index, null, 2) + "\n");
