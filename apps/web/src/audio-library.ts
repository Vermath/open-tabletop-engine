import type { AudioTrack, MapAsset } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";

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

/** A create receipt can't start playback or undo a later edit or deletion.
 * Only a bundled track list shares the snapshot's server timestamp. */
export function mergeTrackReceipt(current: Snapshot, track: AudioTrack): Snapshot {
  if (track.playing || current.audioTracks.some(row => row.id === track.id)) return current;
  if (current.audioTracksAsOf && Date.parse(current.audioTracksAsOf) > Date.parse(track.createdAt)) return current;
  return { ...current, audioTracks: [...current.audioTracks, track] };
}
