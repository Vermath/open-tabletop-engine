import type { MapAsset } from "@open-tabletop/core";
import { FileText } from "lucide-react";
import { assetBlobUrl, assetThumbnailUrl } from "./api.js";

export function HandoutAssetGallery({ assets }: { assets: MapAsset[] }) {
  if (assets.length === 0) return null;
  return (
    <section className="handout-asset-gallery" aria-label="Linked handout media">
      {assets.map((asset) => asset.mimeType.startsWith("image/") ? (
        <figure key={asset.id}>
          <a href={assetBlobUrl(asset)} target="_blank" rel="noreferrer">
            <img src={assetThumbnailUrl(asset)} alt={asset.name} loading="lazy" />
          </a>
          <figcaption>{asset.name}</figcaption>
        </figure>
      ) : (
        <a className="handout-asset-link" key={asset.id} href={assetBlobUrl(asset)} target="_blank" rel="noreferrer"><FileText size={15} /> {asset.name}</a>
      ))}
    </section>
  );
}
