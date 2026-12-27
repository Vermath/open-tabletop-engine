import type { MapAsset, Proposal } from "@open-tabletop/core";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { apiPost, assetBlobUrl, baseUrl } from "./api.js";
import type { ListeningPreferences } from "./audio-cues.js";
import { t } from "./i18n.js";

export type PreviewPlayback = Pick<ListeningPreferences, "files" | "muted" | "masterVolume">;

/** Private previews never start playback on the shared table. */
export function ProposalAssetPreview(props: { asset: MapAsset; deferSound?: boolean; playback?: PreviewPlayback; onDuration?(seconds: number): void; caption?: string }) {
  const { asset, playback } = props;
  const notice = asset.mimeType !== "audio/wav" ? undefined
    : !playback?.files ? t("Enable audio files to listen on this device.")
    : playback.muted || !playback.masterVolume ? t("Audio muted on this device") : undefined;
  // Unmount the entire preview on revocation, including in-flight delivery requests.
  return <figure className="proposal-asset-preview">
    {notice ? <small role="status">{notice}</small>
      : <AssetMedia key={asset.id} asset={asset} deferSound={props.deferSound} volume={playback?.masterVolume ?? 0} onDuration={props.onDuration} />}
    <figcaption>{props.caption ?? asset.name}</figcaption>
  </figure>;
}

function AssetMedia(props: { asset: MapAsset; deferSound?: boolean; volume: number; onDuration?(seconds: number): void }) {
  const [deliveryUrl, setDeliveryUrl] = useState<string | undefined>(() => (props.asset.url.startsWith("/api/v1/assets/") ? undefined : assetBlobUrl(props.asset)));
  const [previewFailed, setPreviewFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const isSound = props.asset.mimeType === "audio/wav";
  // Opening Results can show a campaign's entire history. Do not fetch a WAV for every row.
  const deferSound = isSound && props.deferSound && refresh === 0;
  const player = useRef<HTMLAudioElement>(null);
  useLayoutEffect(() => {
    const audio = player.current;
    return () => audio?.pause();
  }, [deliveryUrl]);
  useLayoutEffect(() => {
    if (player.current) player.current.volume = props.volume;
  }, [deliveryUrl, props.volume]);

  useEffect(() => {
    if (deferSound) {
      setDeliveryUrl(undefined);
      setPreviewFailed(false);
      return;
    }
    let cancelled = false;
    let objectUrl: string | undefined;
    const controller = new AbortController();
    setPreviewFailed(false);
    if (!props.asset.url.startsWith("/api/v1/assets/")) {
      setDeliveryUrl(assetBlobUrl(props.asset));
      return () => {
        cancelled = true;
      };
    }
    setDeliveryUrl(undefined);
    apiPost<{ url: string; expiresAt: string }>(`/api/v1/assets/${props.asset.id}/delivery-url`, { expiresInSeconds: 300, disposition: "inline" }, { signal: controller.signal })
      .then(async (delivery) => {
        if (cancelled) return;
        if (!isSound) return setDeliveryUrl(delivery.url);
        // The host streams originals. A short-lived local copy supports scrubbing even
        // after the signed URL expires, without requesting the sound again.
        // A proxy can sign a URL with its private API hostname. Keep the public
        // table origin and mount, copying only the two signed query values.
        const params = new URL(delivery.url, location.origin).searchParams;
        const signature = params.get("signature");
        const expiresAt = params.get("expiresAt");
        if (!signature || !expiresAt) throw new Error("Missing preview signature");
        const path = `/api/v1/assets/${encodeURIComponent(props.asset.id)}/blob`;
        const url = `${baseUrl.replace(/\/+$/, "")}${path}?${new URLSearchParams({ expiresAt, signature })}`;
        const response = await fetch(url, { signal: controller.signal, credentials: "omit", redirect: "error" });
        if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "audio/wav") throw new Error("Preview unavailable");
        const blob = await response.blob();
        if (blob.size !== props.asset.sizeBytes) throw new Error("Audio preview size mismatch");
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setDeliveryUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewFailed(true);
          setDeliveryUrl(undefined);
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [props.asset.id, props.asset.url, props.asset.sizeBytes, refresh, isSound, deferSound]);

  const onError = () => { setPreviewFailed(true); setDeliveryUrl(undefined); };
  if (deliveryUrl && isSound) return (
    <audio ref={player} controls preload="metadata" aria-label={t("Preview {0}", props.asset.name)} src={deliveryUrl}
      onLoadedMetadata={({ currentTarget }) => {
        const seconds = Math.round(currentTarget.duration * 10) / 10;
        if (Number.isFinite(seconds) && seconds > 0) props.onDuration?.(seconds);
      }}
      onVolumeChange={({ currentTarget }) => {
        // WebKit can report the device's rounded value and emit another event on every assignment.
        if (currentTarget.volume - props.volume > 0.0001) currentTarget.volume = props.volume;
      }} onError={onError} />
  );
  if (deliveryUrl) return <img src={deliveryUrl} alt={`${props.asset.name} generated asset preview`} onError={onError} />;
  if (isSound && (deferSound || previewFailed)) return (
    <button type="button" className="ghost-button small" onClick={() => setRefresh((current) => current + 1)}>
      {previewFailed ? t("Reload audio preview") : t("Load audio preview")}
    </button>
  );
  return <div className="proposal-asset-preview-placeholder">{previewFailed ? t("Preview unavailable") : t("Preparing preview")}</div>;
}

export function proposalAssetPreview(change: Proposal["changesJson"][number]): MapAsset | undefined {
  if (change.entity !== "asset" || change.action !== "create") return undefined;
  const data = change.data;
  if (
    typeof data.id !== "string" ||
    typeof data.campaignId !== "string" ||
    typeof data.name !== "string" ||
    typeof data.url !== "string" ||
    typeof data.mimeType !== "string" ||
    typeof data.sizeBytes !== "number" ||
    (data.mimeType === "audio/wav"
      ? !/^[\w.-]+$/.test(data.id) || data.sizeBytes < 44 || data.sizeBytes > 8 * 1024 * 1024 || data.url !== `/api/v1/assets/${data.id}/blob`
      : !isGeneratedAssetPreviewMime(data.mimeType))
  ) {
    return undefined;
  }
  return data as unknown as MapAsset;
}

export function proposalAssetPreviews(proposal: Proposal): MapAsset[] {
  const unavailable = proposal.status === "rejected" || proposal.status === "reverted";
  return proposal.changesJson.map(proposalAssetPreview).filter((asset): asset is MapAsset =>
    Boolean(asset) && !(unavailable && asset?.mimeType === "audio/wav")
  );
}

function isGeneratedAssetPreviewMime(mimeType: string): boolean {
  return mimeType === "image/png" || mimeType === "image/jpeg" || mimeType === "image/webp";
}
