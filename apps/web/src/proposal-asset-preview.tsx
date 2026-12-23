import type { MapAsset, Proposal } from "@open-tabletop/core";
import { useEffect, useState } from "react";
import { apiPost, assetBlobUrl } from "./api.js";
import { t } from "./i18n.js";

/** Shows generated art before anyone applies it. */
export function ProposalAssetPreview(props: { asset: MapAsset }) {
  const [deliveryUrl, setDeliveryUrl] = useState<string | undefined>(() => (props.asset.url.startsWith("/api/v1/assets/") ? undefined : assetBlobUrl(props.asset)));
  const [previewFailed, setPreviewFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setPreviewFailed(false);
    if (!props.asset.url.startsWith("/api/v1/assets/")) {
      setDeliveryUrl(assetBlobUrl(props.asset));
      return () => {
        cancelled = true;
      };
    }
    setDeliveryUrl(undefined);
    apiPost<{ url: string; expiresAt: string }>(`/api/v1/assets/${props.asset.id}/delivery-url`, { expiresInSeconds: 300, disposition: "inline" })
      .then((delivery) => {
        if (!cancelled) setDeliveryUrl(delivery.url);
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewFailed(true);
          setDeliveryUrl(undefined);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [props.asset.id, props.asset.url]);

  return (
    <figure className="proposal-asset-preview">
      {deliveryUrl ? (
        <img
          src={deliveryUrl}
          alt={`${props.asset.name} generated asset preview`}
          onError={() => {
            setPreviewFailed(true);
            setDeliveryUrl(undefined);
          }}
        />
      ) : (
        <div className="proposal-asset-preview-placeholder">{previewFailed ? t("Preview unavailable") : t("Preparing preview")}</div>
      )}
      <figcaption>{props.asset.name}</figcaption>
    </figure>
  );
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
    !isGeneratedAssetPreviewMime(data.mimeType)
  ) {
    return undefined;
  }
  return data as unknown as MapAsset;
}

export function proposalAssetPreviews(proposal: Proposal): MapAsset[] {
  return proposal.changesJson.map(proposalAssetPreview).filter((asset): asset is MapAsset => Boolean(asset));
}

function isGeneratedAssetPreviewMime(mimeType: string): boolean {
  return mimeType === "image/png" || mimeType === "image/jpeg" || mimeType === "image/webp";
}
