import type { AudioTrack, MapAsset } from "@open-tabletop/core";

/** Both entry points use the saved campaign asset, never a preview URL. */
export function isLibrarySound(asset: MapAsset) {
  return asset.mimeType.startsWith("audio/") && asset.url === `/api/v1/assets/${asset.id}/blob`
    && (!asset.lifecycle || asset.lifecycle.status === "active")
    && (!asset.lifecycle?.expiresAt || Date.parse(asset.lifecycle.expiresAt) > Date.now());
}

export function libraryTrack(asset: MapAsset, fallback: AudioTrack["kind"]) {
  const kind = asset.tags?.includes("sfx") ? "sfx" : asset.tags?.includes("ambient") ? "ambient" : fallback;
  return { name: asset.name.slice(0, 120), url: asset.url, kind, loop: kind !== "sfx" };
}
