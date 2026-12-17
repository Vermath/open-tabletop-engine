import { isMapVideoMetadata, isMapVideoMimeType, mapVideoLimits, type AssetVideoMetadata, type MapAsset } from "@open-tabletop/core";

export const mapAccept = "image/png,image/jpeg,image/webp,image/gif,image/svg+xml,video/webm,video/mp4,.webm,.mp4";

/** Some file pickers leave the MIME field blank. The server still inspects the container. */
export function assetFileType(file: Pick<File, "type" | "name" | "size">): string {
  let type = file.type?.split(";")[0]?.trim().toLowerCase() || "application/octet-stream";
  if (type === "application/octet-stream") {
    if (/\.webm$/i.test(file.name)) type = "video/webm";
    if (/\.mp4$/i.test(file.name)) type = "video/mp4";
  }
  if (type.startsWith("video/")) {
    if (!isMapVideoMimeType(type)) throw new Error("Choose a WebM or MP4 map.");
    if (!file.size || file.size > mapVideoLimits.bytes) throw new Error("Choose a non-empty video up to 25 MiB.");
  }
  return type;
}

export function isTableDisplayVideo(asset: MapAsset): boolean {
  return asset.url === `/api/v1/assets/${asset.id}/blob?tableDisplay=true`;
}

export function isVideoMap(asset: MapAsset | undefined): asset is MapAsset & { video: AssetVideoMetadata } {
  return !!asset && isMapVideoMimeType(asset.mimeType) && isMapVideoMetadata(asset.video)
    && asset.lifecycle?.status !== "deleted" && asset.sizeBytes > 0 && asset.sizeBytes <= mapVideoLimits.bytes
    && (asset.url === `/api/v1/assets/${asset.id}/blob` || isTableDisplayVideo(asset) || asset.url.startsWith("blob:"));
}

export function isMapBackground(asset: MapAsset): boolean {
  return (asset.mimeType.startsWith("image/") && asset.lifecycle?.status !== "deleted") || isVideoMap(asset);
}

/** Blank Canvas keeps local files in memory and has no server inspecting their dimensions. */
export function readLocalMapVideo(objectURL: string): Promise<AssetVideoMetadata> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const finish = () => {
      const metadata = { width: video.videoWidth, height: video.videoHeight, durationMs: Math.round(video.duration * 1000) };
      window.clearTimeout(timeout);
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute("src");
      video.load();
      if (isMapVideoMetadata(metadata)) resolve(metadata);
      else reject(new Error("Choose a playable MP4 or WebM up to 5 minutes and 4K resolution."));
    };
    const timeout = window.setTimeout(finish, 10_000);
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = finish;
    video.onerror = finish;
    video.src = objectURL;
  });
}
