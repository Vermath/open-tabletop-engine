import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { createTimestamped, makeArchive, seedState } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { restoreArchivedAssetFiles } from "./archive-asset-restore.js";
import { scanUploadedAssetBuiltIn } from "./asset-operations.js";
import { LocalAssetStorage } from "./asset-storage.js";
import { passiveSvgReader } from "./asset-svg.js";

const wrap = (content: string) => `<svg xmlns="http://www.w3.org/2000/svg">${content}</svg>`;
const scan = (xml: string) => scanUploadedAssetBuiltIn(Buffer.from(xml), "image/svg+xml", "map.svg");

describe("static SVG policy", () => {
  it("accepts passive art with local paint servers and multibyte text split across chunks", () => {
    const xml = '<?xml version="1.0" encoding="UTF-8"?>' + wrap(
      '<defs><linearGradient id="lava"><stop offset="0" stop-color="red"/></linearGradient></defs>' +
      '<rect width="10" height="10" fill="url(#lava)"/><text>雪 🎲 &amp; Fire</text>',
    );
    expect(scan(xml).blocked).toBe(false);
    const reader = passiveSvgReader();
    for (const byte of Buffer.from(xml)) reader.write(Buffer.of(byte));
    reader.finish();
  });

  it.each([
    wrap("<animate/>"), wrap("<foreignObject/>"), wrap("<unknown/>"), wrap('<use href="https://example.invalid/icon"/>'),
    wrap('<rect style="fill: url(https://example.invalid/paint)"/>'),
    wrap("<g></svg>"), "<!DOCTYPE svg>" + wrap(""), "<?xml-stylesheet?>" + wrap(""),
    '<svg xmlns="urn:unexpected"/>', wrap("") + wrap(""),
  ])("rejects active, external and malformed content", (xml) => {
    expect(scan(xml)).toMatchObject({ blocked: true, findings: expect.arrayContaining([expect.objectContaining({ code: "active_svg_content" })]) });
  });

  it("rechecks imported files before contacting storage, including dry runs", async () => {
    const archive = makeArchive(seedState(), "camp_demo");
    const body = Buffer.from(wrap("<foreignObject/>"));
    const checksum = "sha256:" + createHash("sha256").update(body).digest("hex");
    const metadata = { name: "map.svg", mimeType: "image/svg+xml", checksum, sizeBytes: body.length };
    const asset = createTimestamped("asset", { ...metadata, campaignId: "camp_demo", url: "" });
    archive.data.assets.push(asset);
    archive.files = [{ ...metadata, assetId: asset.id, encoding: "base64", data: body.toString("base64") }];
    const storage = new LocalAssetStorage(tmpdir());
    const put = vi.spyOn(storage, "put");
    for (const dryRun of [true, false]) await expect(restoreArchivedAssetFiles(storage, archive, { dryRun })).rejects.toThrow(/SVG content/);
    expect(put).not.toHaveBeenCalled();
  });
});
