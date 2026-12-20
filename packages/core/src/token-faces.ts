import type { MapAsset, TokenFace } from "./types.js";

export const maxTokenFaces = 12;
export const maxTokenFaceLabel = 60;

/** A face is a persistent reference to managed image art. Expiring media can
 * disappear between a flip and its undo, or while restoring an archive. */
export function isTokenFaceAsset(asset: MapAsset, campaignId: string): boolean {
  return asset.campaignId === campaignId && Boolean(asset.storage?.key) && !asset.video &&
    /^image\/(?:png|jpeg|webp|gif|avif)$/i.test(asset.mimeType) && asset.sizeBytes > 0 &&
    (!asset.lifecycle || asset.lifecycle.status === "active") && !asset.lifecycle?.expiresAt &&
    !asset.lifecycle?.storageDeletedAt && (!asset.security || asset.security.status === "clean");
}

export function isTokenFaceList(value: unknown): value is TokenFace[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > maxTokenFaces) return false;
  const ids = new Set<string>();
  for (const face of value) {
    if (!face || typeof face !== "object" || Array.isArray(face) ||
        Object.keys(face).some((key) => key !== "imageAssetId" && key !== "label")) return false;
    const { imageAssetId, label } = face as TokenFace;
    if (typeof imageAssetId !== "string" || !imageAssetId || imageAssetId !== imageAssetId.trim() || ids.has(imageAssetId)) return false;
    if (typeof label !== "string" || !label || label.length > maxTokenFaceLabel || label !== label.trim() ||
        /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(label)) return false;
    ids.add(imageAssetId);
  }
  return true;
}
