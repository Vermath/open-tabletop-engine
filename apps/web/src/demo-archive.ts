import { emptyState, makeArchive, type CampaignArchive, type CampaignArchiveFile, type MapAsset } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";
import { blankCanvasDemoCampaignId, blankCanvasDemoUserId } from "./blank-canvas-demo.js";
import { createVaultDemoSnapshot } from "./ember-vault-demo.js";

// Align with the standard JSON importer's embedded file limit. Include the
// encoded payload in the final size check, including map notes and drawings.
const assetLimit = 48 * 1024 * 1024;
const fileLimit = 64 * 1024 * 1024;

function base64(bytes: Uint8Array): string {
  // Except for the final block, each block contains whole groups of 3 bytes.
  const blockSize = 3 * 8192;
  let encoded = "";
  for (let index = 0; index < bytes.length; index += blockSize) {
    encoded += btoa(String.fromCharCode(...bytes.subarray(index, index + blockSize)));
  }
  return encoded;
}

async function readArtwork(asset: MapAsset, remaining: number, signal?: AbortSignal): Promise<CampaignArchiveFile> {
  if (asset.sizeBytes > remaining) throw new Error("Maps and artwork exceed the 48 MB campaign file limit.");
  if (!globalThis.crypto?.subtle) throw new Error("Use HTTPS or localhost to save artwork with checksums.");
  const response = await fetch(asset.url, { signal, credentials: "omit", redirect: "error" });
  if (!response.ok) throw new Error("Could not read “" + asset.name + "”. Check that the artwork is still available.");
  const body = await response.arrayBuffer();
  if (!body.byteLength || body.byteLength > remaining) throw new Error("Artwork is empty or exceeds the remaining file limit.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
  const checksum = "sha256:" + Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  return { assetId: asset.id, name: asset.name, mimeType: asset.mimeType, sizeBytes: body.byteLength, checksum,
    encoding: "base64", data: base64(new Uint8Array(body)) };
}

/** Export the committed tabletop only. Never serialize the session, preferences,
 * network addresses, chat or unverified local roll history into an import. */
export async function demoArchive(snapshot: Snapshot, ownedBlobs: ReadonlySet<string>, signal?: AbortSignal): Promise<CampaignArchive> {
  const campaign = snapshot.campaigns.find(row => row.id === blankCanvasDemoCampaignId);
  if (!campaign || snapshot.session?.user.id !== blankCanvasDemoUserId) throw new Error("Open a local demo before saving a copy.");
  const { organizationId: _organization, ...table } = campaign;
  const state = {
    ...emptyState(), campaigns: [{ ...table, visibility: "private" as const }],
    scenes: snapshot.scenes, tokens: snapshot.tokens, actors: snapshot.actors, items: snapshot.items,
    assets: snapshot.assets, journals: snapshot.journals, encounters: snapshot.encounters, combats: snapshot.combats,
  };
  const archive = makeArchive(state, campaign.id);
  const files: CampaignArchiveFile[] = [];
  const art = new Map(createVaultDemoSnapshot().assets.map(asset => [asset.id, asset.url]));
  let remaining = assetLimit;
  for (const asset of archive.data.assets) {
    signal?.throwIfAborted();
    const local = asset.url.startsWith("blob:") && ownedBlobs.has(asset.url);
    if (!local && art.get(asset.id) !== asset.url) throw new Error("Only bundled art and files added in this tab can be included.");
    const file = await readArtwork(asset, remaining, signal);
    remaining -= file.sizeBytes;
    files.push(file);
    asset.sizeBytes = file.sizeBytes;
    asset.checksum = file.checksum;
    asset.url = "/api/v1/assets/" + asset.id + "/blob";
  }
  archive.manifest = { ...archive.manifest, assetFileCount: files.length, exportScope: "campaign", redactionMode: "portable" };
  archive.files = files;
  return archive;
}

export async function demoArchiveFile(snapshot: Snapshot, blobs: ReadonlySet<string>, signal: AbortSignal) {
  const archive = await demoArchive(snapshot, blobs, signal);
  const name = archive.manifest.name.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^[.-]+|[.-]+$/g, "").slice(0, 80) || "Tabletop";
  const file = new Blob([JSON.stringify(archive)], { type: "application/json" });
  if (file.size > fileLimit) throw new Error("The campaign exceeds the 64 MB JSON import limit. Use smaller artwork.");
  return { file, name: name + ".ottx.json" };
}
