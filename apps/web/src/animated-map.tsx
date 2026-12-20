import { isMapVideoMetadata, type MapAsset } from "@open-tabletop/core";
import { Clapperboard } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiMapVideoBlob, assetThumbnailUrl } from "./api.js";
import { isTableDisplayVideo, isVideoMap } from "./map-media.js";

/** Tabs and the asset library never fetch dozens of video tracks just to render thumbnails. */
export function MapThumbnail({ asset, lazy }: { asset: MapAsset; lazy?: boolean }) {
  return isVideoMap(asset)
    ? <Clapperboard size={18} aria-label="Video map" />
    : <img src={assetThumbnailUrl(asset)} loading={lazy ? "lazy" : undefined} alt="" />;
}

export function AnimatedMap({ asset, paused, preview = false }: { asset: MapAsset; paused: boolean; preview?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const localURL = asset.url.startsWith("blob:") ? asset.url : undefined;
  const available = isVideoMap(asset);
  const tableDisplay = isTableDisplayVideo(asset);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !available) return;
    let objectURL: string | undefined;
    const controller = new AbortController();
    const fail = () => { if (!controller.signal.aborted) setError(true); };
    const loaded = () => {
      const durationMs = Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : asset.video?.durationMs;
      if (!isMapVideoMetadata({ width: video.videoWidth, height: video.videoHeight, durationMs })) {
        video.pause();
        fail();
      } else setReady(true);
    };
    video.muted = true;
    video.addEventListener("loadeddata", loaded);
    video.addEventListener("error", fail);
    if (localURL) video.src = localURL;
    else void apiMapVideoBlob(asset.id, controller.signal, tableDisplay).then((blob) => {
      if (controller.signal.aborted) return;
      objectURL = URL.createObjectURL(blob);
      video.src = objectURL;
    }).catch(fail);
    return () => {
      controller.abort();
      video.removeEventListener("loadeddata", loaded);
      video.removeEventListener("error", fail);
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [asset.id, asset.video?.durationMs, available, localURL, tableDisplay]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !ready || error) return;
    if (paused) { video.pause(); return; }
    let active = true;
    function resume() {
      if (!active || !video) return;
      void video.play().catch((reason: unknown) => {
        if (!active || !(reason instanceof Error) || reason.name === "AbortError") return;
        // Low-power browsers may require a local gesture. Keep the still visible until then.
        if (reason.name === "NotAllowedError") {
          document.addEventListener("pointerdown", resume, { once: true });
          document.addEventListener("keydown", resume, { once: true });
        } else setError(true);
      });
    }
    resume();
    return () => {
      active = false;
      video.pause();
      document.removeEventListener("pointerdown", resume);
      document.removeEventListener("keydown", resume);
    };
  }, [ready, paused, error]);

  const failed = !available || error;
  return <>
    <video ref={videoRef} className={preview ? "scene-map-preparation-preview" : "scene-map scene-map-video"}
      muted playsInline loop preload="auto" disablePictureInPicture disableRemotePlayback
      hidden={failed} tabIndex={-1} aria-hidden={!preview} aria-label={preview ? `Still frame of ${asset.name}` : undefined}
      data-map-motion={paused ? "paused" : "playing"} />
    {failed && <span role="status" className={preview ? undefined : "map-video-error"}>Map video unavailable. Check the file or try a browser with a compatible codec.</span>}
  </>;
}
