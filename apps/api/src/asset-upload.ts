import { randomUUID } from "node:crypto";
import { createTimestamped, nowIso, UNIVERSAL_VTT_LIMITS, type EngineState, type MapAsset } from "@open-tabletop/core";
import type { FastifyRequest } from "fastify";
import type { CampaignRouteDependencies, CurrentUserId } from "./campaign-route-types.js";
import type { ArchiveAssetRestoreTransaction } from "./archive-asset-restore.js";
import sharp from "sharp";
import { checksumForBuffer } from "./archive-operations.js";
import { assetQuotaExceeded, defaultAssetLifecycle, isAssetDeliverable, scanUploadedAsset } from "./asset-operations.js";
import { buildAssetImageRenditions, type AssetRenditionBuildWarning } from "./asset-renditions.js";
import { stageNewAssets } from "./asset-staging.js";
import { mutationAccessCheck, outsideWriter } from "./request-durability.js";
import type { AssetStorage } from "./asset-storage.js";
import type { CampaignWebhookTransport } from "./campaign-webhooks.js";
import type { StateStore } from "./store.js";

export class AssetUploadError extends Error {
  constructor(readonly statusCode: number, readonly payload: { error: string; message: string; [key: string]: unknown }) {
    super(payload.message);
  }
}

export interface ImageImportDependencies extends CampaignRouteDependencies {
  assetStorage: AssetStorage;
  maxAssetBytes: number;
  scannerTransport?: CampaignWebhookTransport;
  currentUserId: CurrentUserId;
  attachAssetTransaction(request: FastifyRequest, transaction: ArchiveAssetRestoreTransaction, snapshot: EngineState): void;
}

/** Track every new object before writing it. The durable response finalizer
 * owns commit and restores the original campaign if persistence fails. */
export function beginImageImport(dependencies: ImageImportDependencies, request: FastifyRequest) {
  const { store, assetStorage } = dependencies;
  const accessIsCurrent = mutationAccessCheck(request, store);
  const { attempted, track, transaction } = stageNewAssets(assetStorage);
  let before: EngineState | undefined;
  return {
    upload: {
      store, storage: assetStorage, maxAssetBytes: dependencies.maxAssetBytes, scannerTransport: dependencies.scannerTransport,
      beforeObjectWrite: track,
    },
    async stage<T>(campaignId: string, work: () => Promise<T>) {
      const revision = store.state.campaigns.find((row) => row.id === campaignId)?.updatedAt;
      const result = await outsideWriter(request, store, work, { stageObjects: true });
      const current = store.state.campaigns.find((row) => row.id === campaignId);
      if (!accessIsCurrent()) throw new AssetUploadError(403, { error: "forbidden", message: "Your permissions changed during import." });
      if (!current || current.archivedAt || current.updatedAt !== revision) {
        throw new AssetUploadError(409, { error: "stale_write", message: "The campaign changed during import. Review your changes and try again." });
      }
      if (attempted.length) {
        const quota = assetQuotaExceeded(store, campaignId, attempted.reduce((bytes, asset) => bytes + asset.sizeBytes, 0));
        if (quota) throw new AssetUploadError(413, quota);
      }
      // This is the first state the rollback may restore. An earlier snapshot
      // would erase unrelated requests that committed during image processing.
      before = store.state;
      dependencies.attachAssetTransaction(request, transaction, before);
      return { before, result };
    },
    async rollback() {
      if (before) {
        store.state = before;
        await transaction.rollback();
      } else if (attempted.length) await outsideWriter(request, store, () => transaction.rollback());
    },
  };
}

/** Uses the normal upload security, decoding, deduplication, and quota services. */
export async function prepareUploadedAsset(input: {
  store: StateStore;
  storage: AssetStorage;
  maxAssetBytes: number;
  scannerTransport?: CampaignWebhookTransport;
  campaignId: string;
  name: string;
  mimeType: string;
  body: Buffer;
  requiredImageDimensions: { width: number; height: number };
  transform?: { rotation: 0 | 90 | 180 | 270 };
  pageClip?: boolean;
  /** Independent visibility requires a fresh asset even for identical bytes. */
  independent?: boolean;
  /** Other assets staged by this same transaction, before store.replace. */
  reservedBytes?: number;
  beforeObjectWrite(asset: MapAsset): void;
}): Promise<{ asset: MapAsset; deduplicated: boolean; duplicateRevision?: string; renditionWarnings: AssetRenditionBuildWarning[] }> {
  const { store, storage, campaignId, name, mimeType } = input;
  const { width, height } = input.requiredImageDimensions;
  async function inspect(body: Buffer) {
    if (!body.length) throw new AssetUploadError(400, { error: "empty_upload", message: "Asset upload body is empty" });
    if (body.length > input.maxAssetBytes) throw new AssetUploadError(413, { error: "asset_too_large", message: `Map exceeds ${input.maxAssetBytes} bytes. Reduce the map scale before retrying.` });
    const checksum = checksumForBuffer(body);
    // A clipping has its own audience and name. Never borrow an older file's
    // metadata, even when its pixels happen to match an already shared image.
    const duplicate = input.pageClip || input.independent ? undefined : store.state.assets.find((asset) => asset.campaignId === campaignId && asset.checksum === checksum &&
      asset.sizeBytes === body.length && asset.mimeType === mimeType && asset.lifecycle?.status !== "archived" &&
      asset.lifecycle?.status !== "deleted" && asset.security?.status === "clean" && Boolean(asset.storage) &&
      isAssetDeliverable(asset) && asset.image?.width === width && asset.image.height === height);
    // Reject uploads that cannot fit before any external scanner sees the bytes.
    const quotaPrecheck = duplicate ? undefined : assetQuotaExceeded(store, campaignId, (input.reservedBytes ?? 0) + body.length);
    if (quotaPrecheck) throw new AssetUploadError(413, quotaPrecheck);
    const scan = await scanUploadedAsset(body, mimeType, name, { externalTransport: input.scannerTransport });
    if (scan.blocked) throw new AssetUploadError(422, { error: "asset_security_blocked", message: "Asset upload failed security scan", scanner: scan.scanner, findings: scan.findings });
    return { checksum, duplicate, scan };
  }
  let body = input.body;
  if (input.transform || input.pageClip) {
    // Scan the source before decoding and the final bytes before storage.
    await inspect(body);
    try {
      const image = sharp(body, { failOn: "warning", limitInputPixels: UNIVERSAL_VTT_LIMITS.imagePixels, animated: false });
      if (input.pageClip) {
        // Flatten hidden alpha channels and strip metadata before publishing.
        body = await image.flatten({ background: "white" }).png().toBuffer();
      } else if (input.transform) {
        image.autoOrient().rotate(input.transform.rotation).resize(width, height, { fit: "fill" });
        body = await (mimeType === "image/png" ? image.png() : image.webp({ lossless: true })).toBuffer();
      }
    } catch {
      if (input.pageClip) throw new AssetUploadError(400, { error: "invalid_clipping", message: "Cannot decode the clipping. Rebuild the preview and try again." });
      throw new AssetUploadError(400, { error: "invalid_universal_vtt_image", message: "Cannot rotate or resize the embedded image. Check its format and dimensions." });
    }
  }
  const { checksum, duplicate, scan } = await inspect(body);
  if (duplicate) {
    const revision = duplicate.updatedAt;
    const original = await storage.read(duplicate);
    if (original?.equals(body)) return { asset: duplicate, deduplicated: true, duplicateRevision: revision, renditionWarnings: [] };
  }
  const built = await buildAssetImageRenditions({ mimeType, name }, body);
  if (!built.image || !built.renditions.length || built.image.animated || built.image.width !== input.requiredImageDimensions.width || built.image.height !== input.requiredImageDimensions.height) {
    throw new AssetUploadError(400, { error: "invalid_universal_vtt_image", message: "Embedded map image must decode successfully and match the imported scene dimensions." });
  }
  const quota = assetQuotaExceeded(store, campaignId, (input.reservedBytes ?? 0) + body.length + built.renditions.reduce((total, rendition) => total + rendition.sizeBytes, 0));
  if (quota) throw new AssetUploadError(413, quota);
  const asset: MapAsset = { ...createTimestamped("asset", { campaignId, name, url: "", mimeType, sizeBytes: body.length, checksum, tags: [], lifecycle: defaultAssetLifecycle(), security: scan.security, image: built.image }), id: `asset_${randomUUID()}` };
  const renditions = built.renditions.map((rendition) => ({ rendition, asset: { ...asset, id: `${asset.id}_${rendition.kind}`, name: `${asset.name} (${rendition.kind})`, mimeType: rendition.mimeType, sizeBytes: rendition.sizeBytes, checksum: rendition.checksum, image: { width: rendition.width, height: rendition.height } } satisfies MapAsset }));
  // Check every destination before the first write. Reused IDs or orphaned
  // provider objects must never be overwritten by a new map import.
  for (const target of [asset, ...renditions.map((entry) => entry.asset)]) {
    if (store.state.assets.some((existing) => existing.id === target.id) || await storage.read(target) !== undefined) {
      throw new AssetUploadError(409, { error: "asset_destination_collision", message: "A generated map asset destination already exists. Retry the import." });
    }
  }
  input.beforeObjectWrite(asset);
  asset.storage = await storage.put(asset, body);
  asset.renditions = [];
  for (const entry of renditions) {
    input.beforeObjectWrite(entry.asset);
    entry.asset.storage = await storage.put(entry.asset, entry.rendition.body);
    asset.renditions.push({ kind: entry.rendition.kind, mimeType: entry.rendition.mimeType, sizeBytes: entry.rendition.sizeBytes, checksum: entry.rendition.checksum, width: entry.rendition.width, height: entry.rendition.height, storage: entry.asset.storage, createdAt: nowIso() });
  }
  asset.url = `/api/v1/assets/${asset.id}/blob`;
  return { asset, deduplicated: false, renditionWarnings: built.warnings };
}
