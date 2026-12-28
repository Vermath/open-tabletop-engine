/** Campaign asset records, uploads and delivery. */
import type { ServerResponse } from "node:http";
import { Readable } from "node:stream";
import {
  createEvent, createTimestamped, type EngineEvent, isMapVideoMimeType, type MapAsset, nowIso, type Scene,
} from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { isPresentationImage } from "./ai-threads.js";
import { displayNameFromHeader, headerText, truthyQuery } from "./app-values.js";
import { checksumForBuffer } from "./archive-operations.js";
import {
  assetAuditSummary, assetQuotaExceeded, assetSecurityBlocked, assetStoredBytes, campaignAssetDeliveryInfo,
  campaignAssetStorageInfo, defaultAssetLifecycle, isAssetDeliverable, isValidAssetSignature, normalizeAssetLifecycleStatus,
  normalizeAssetSizeBytes, normalizeOptionalIsoDate, downloadDisposition, scanUploadedAsset, signedAssetCacheControl,
  signedAssetDelivery, sourceStorageForAsset,
} from "./asset-operations.js";
import { assetDeliveryAudit, createAssetReadAudit } from "./asset-read-audit.js";
import {
  assetRecordForRendition, assetUnavailable, canReadAssetRecord, draftAssetForReview, stageUploadedMapAsset, readableAssetIdsForUser,
  reusableUploadedAsset,
} from "./asset-records.js";
import { assetBeingRestored, checkAssetDestinations, reserveAssetResponse } from "./asset-reservations.js";
import { stageNewAssets } from "./asset-staging.js";
import type { AssetStorage } from "./asset-storage.js";
import { canAccessPreparedScenes } from "./campaign-record-access.js";
import type { CampaignWebhookTransport } from "./campaign-webhooks.js";
import { countBy } from "./collection-counts.js";
import { inspectMapVideo } from "./map-video.js";
import { proposalVisibleToUser } from "./proposal-changes.js";
import { RealtimeHub } from "./realtime.js";
import {
  currentUserId, headersWithRequestSessionToken, permissionsForUser, realtimeClientAuthorizationIsCurrent, requireCampaignPermission,
  requireCampaignPermissionForUser, requireTableDisplayAccess, requireUser, sessionFromRequest, userIdFromRequest,
} from "./request-access.js";
import { archiveImportAssetRestoreSymbol, type EngineEventDispatchOptions, mutationAccessCheck, outsideWriter } from "./request-durability.js";
import { normalizeAssetFolder, normalizeAssetMimeType, normalizeAssetTags } from "./request-patches.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, errorMessage, notFound, unauthorized } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import { assignSceneBackgroundAsset, withoutSceneEditHistory } from "./scene-payloads.js";
import { visibleTokensForUser } from "./scene-sight.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";
import { canDisplayAsset } from "./table-display-routes.js";

export interface AssetRouteDependencies {
  store: StateStore;
  assetStorage: AssetStorage;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
  maxAssetBytes: number;
  assetScannerTransport: CampaignWebhookTransport | undefined;
  assetReadAudit: ReturnType<typeof createAssetReadAudit>;
  hub: RealtimeHub;
  uploadDir: string;
}

type DeliveryOptions = { expiresInSeconds?: number; disposition?: "inline" | "attachment" };

function canSignAsset(store: StateStore, userId: string, asset: MapAsset,
  draft: ReturnType<typeof draftAssetForReview>, readableIds?: ReadonlySet<string>): boolean {
  return draft
    ? proposalVisibleToUser(store.state, userId, asset.campaignId, permissionsForUser(store, userId, asset.campaignId), draft.proposal)
    : canReadAssetRecord(store, userId, asset, readableIds);
}

// Wait for the complete original before sending headers. A late provider
// failure must still produce the same error as a buffered read. Reuse the
// provider's chunks instead of concatenating a second copy of the object.
async function originalDelivery(source: NodeJS.ReadableStream, response: ServerResponse) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  // The original read counted the actual object, even on disconnect. Drop
  // retained chunks immediately, then finish counting or propagate a failure.
  const disconnect = () => { chunks.length = 0; };
  if (!response.destroyed) response.once("close", disconnect);
  try {
    for await (const piece of source) {
      const chunk = Buffer.isBuffer(piece) ? piece : Buffer.from(piece);
      bytes += chunk.length;
      if (!response.destroyed && chunk.length) chunks.push(chunk);
    }
  } finally {
    response.off("close", disconnect);
  }
  // Release each chunk as the client consumes it, including a slow reader.
  chunks.reverse();
  const body = new Readable({
    read() { this.push(chunks.pop() ?? null); },
    destroy(error, done) {
      chunks.length = 0;
      done(error);
    },
  });
  return { body, bytes };
}

export function registerAssetRoutes(
  app: FastifyInstance,
  { store, assetStorage, broadcast, maxAssetBytes, assetScannerTransport, assetReadAudit, hub, uploadDir }: AssetRouteDependencies,
): void {
  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/assets", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "scene.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const readableAssetIds = readableAssetIdsForUser(store, userId, request.params.campaignId);
    return store.state.assets.filter((item) => item.campaignId === request.params.campaignId && readableAssetIds.has(item.id));
  });

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/assets/storage", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "scene.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    if (canAccessPreparedScenes(store, userId, request.params.campaignId)) return campaignAssetStorageInfo(store, request.params.campaignId, assetStorage);
    const readableAssetIds = readableAssetIdsForUser(store, userId, request.params.campaignId);
    const assets = store.state.assets.filter((asset) => asset.campaignId === request.params.campaignId && readableAssetIds.has(asset.id));
    return { campaignId: request.params.campaignId, assetCount: assets.length, activeAssetCount: assets.filter((asset) => asset.lifecycle?.status !== "deleted").length, usedBytes: assets.filter((asset) => asset.lifecycle?.status !== "deleted").reduce((total, asset) => total + assetStoredBytes(asset), 0), allBytes: assets.reduce((total, asset) => total + assetStoredBytes(asset), 0), lifecycleCounts: countBy(assets, (asset) => asset.lifecycle?.status ?? "active"), providerCounts: countBy(assets, (asset) => asset.storage?.provider ?? "external"), delivery: campaignAssetDeliveryInfo(assets, assetStorage), largestAssets: [] };
  });

  app.post<{ Params: { campaignId: string }; Body: Partial<MapAsset> }>("/api/v1/campaigns/:campaignId/assets", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "scene.create");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Asset creation requires an Idempotency-Key header");
    const userId = currentUserId(store, request.headers)!;
    const body = request.body ?? {};
    if (body.mimeType !== undefined && typeof body.mimeType !== "string") return badRequest(reply, "Asset mimeType must be a string");
    if (body.mimeType?.trim().toLowerCase().startsWith("video/")) return badRequest(reply, "Upload MP4 or WebM map bytes to the campaign asset library");
    const sizeBytes = normalizeAssetSizeBytes(body.sizeBytes);
    if (sizeBytes === undefined) return badRequest(reply, "Asset sizeBytes must be a non-negative finite number");
    const quotaExceeded = assetQuotaExceeded(store, request.params.campaignId, sizeBytes);
    if (quotaExceeded) return reply.code(413).send(quotaExceeded);
    const asset = createTimestamped("asset", { campaignId: request.params.campaignId, name: body.name ?? "Map Asset", url: body.url ?? "", mimeType: body.mimeType ?? "image/png", sizeBytes, checksum: body.checksum, folder: normalizeAssetFolder(body.folder), tags: normalizeAssetTags(body.tags), lifecycle: defaultAssetLifecycle() }) satisfies MapAsset;
    store.state.assets.push(asset);
    appendServerAuditLog(store, userId, { campaignId: asset.campaignId, action: "asset.create", targetType: "asset", targetId: asset.id, after: assetAuditSummary(asset) });
    store.save();
    broadcast(createEvent({ campaignId: asset.campaignId, type: "asset.created", actorUserId: userId, targetId: asset.id, payload: asset }));
    return asset;
  });

  app.post<{ Params: { campaignId: string }; Querystring: { sceneId?: string; setAsBackground?: string; expectedSceneUpdatedAt?: string }; Body: Buffer }>("/api/v1/campaigns/:campaignId/assets/upload", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "scene.create");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Asset upload requires an Idempotency-Key header");
    const userId = currentUserId(store, request.headers)!;
    const shouldSetBackground = request.query.sceneId && truthyQuery(request.query.setAsBackground);
    const findBackgroundScene = () => shouldSetBackground ? store.state.scenes.find((item) => item.id === request.query.sceneId && item.campaignId === request.params.campaignId) : undefined;
    let scene = findBackgroundScene();
    const checkBackgroundRevision = (target: Scene) => requireExpectedRevision(reply, { resourceType: "scene", resourceId: target.id, currentUpdatedAt: target.updatedAt, expectedUpdatedAt: request.query.expectedSceneUpdatedAt, current: withoutSceneEditHistory(target), label: "Scene" });
    if (shouldSetBackground) {
      const sceneUpdateAllowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "scene.update");
      if (sceneUpdateAllowed !== true) return sceneUpdateAllowed;
      if (!scene) return notFound(reply, "Scene not found");
      const revision = checkBackgroundRevision(scene);
      if (revision !== true) return revision;
    }
    const body = Buffer.isBuffer(request.body) ? request.body : Buffer.from([]);
    if (body.length === 0) return reply.code(400).send({ error: "empty_upload", message: "Asset upload body is empty" });
    if (body.length > maxAssetBytes) return reply.code(413).send({ error: "asset_too_large", message: `Asset exceeds ${maxAssetBytes} bytes` });
    const mimeType = normalizeAssetMimeType(request.headers["content-type"]);
    const sourceName = displayNameFromHeader(request.headers["x-asset-name"]) ?? "Uploaded Map";
    const folder = normalizeAssetFolder(headerText(request.headers["x-asset-folder"]));
    const tags = normalizeAssetTags(headerText(request.headers["x-asset-tags"]));
    const checksum = checksumForBuffer(body);
    // Reject uploads that cannot fit before any external scanner sees the bytes;
    // the full check below still counts renditions once they are built.
    const duplicateCandidate = reusableUploadedAsset(store, request.params.campaignId, checksum, body.length, mimeType);
    const quotaPrecheck = duplicateCandidate ? undefined : assetQuotaExceeded(store, request.params.campaignId, body.length);
    if (quotaPrecheck) return reply.code(413).send(quotaPrecheck);
    const accessIsCurrent = mutationAccessCheck(request, store);
    const { transaction, writer } = stageNewAssets(assetStorage);
    const { campaignId } = request.params;
    Reflect.set(request, archiveImportAssetRestoreSymbol, transaction);
    const { scan, video, staged } = await outsideWriter(request, store, async () => {
      const scan = await scanUploadedAsset(body, mimeType, sourceName, { externalTransport: assetScannerTransport });
      if (scan.blocked) return { scan };
      const video = isMapVideoMimeType(mimeType) ? await inspectMapVideo(body, mimeType) : undefined;
      if (isMapVideoMimeType(mimeType) && !video || shouldSetBackground && !video && !mimeType.startsWith("image/")) return { scan, video };
      const staged = duplicateCandidate ? undefined : await stageUploadedMapAsset(store, writer, {
        campaignId, body, mimeType, sourceName, checksum, folder, tags, security: scan.security, video,
      });
      return { scan, video, staged };
    }, { stageObjects: true });
    const findDuplicate = () => reusableUploadedAsset(store, campaignId, checksum, body.length, mimeType);
    // Another upload may have committed identical bytes during the scan.
    if (staged?.asset && findDuplicate()) await outsideWriter(request, store, () => transaction.rollback());
    if (!accessIsCurrent()) return reply.code(403).send({ error: "forbidden", message: "Your permissions changed during upload." });
    if (!store.state.campaigns.some((campaign) => campaign.id === campaignId && !campaign.archivedAt)) return conflict(reply, "This campaign is no longer writable.");
    if (scan.blocked) return assetSecurityBlocked(reply, scan);
    if (isMapVideoMimeType(mimeType) && !video) {
      return badRequest(reply, "Choose a complete MP4 or WebM map with one video track, up to 5 minutes and 4K resolution.");
    }
    if (shouldSetBackground) {
      if (!video && !mimeType.startsWith("image/")) return badRequest(reply, "Choose an image, MP4 or WebM map for the scene background");
      scene = findBackgroundScene();
      if (!scene) return notFound(reply, "Scene not found");
      const revision = checkBackgroundRevision(scene);
      if (revision !== true) return revision;
    }
    const duplicate = findDuplicate();
    if (duplicate) {
      // No staged files remain. Normal request rollback covers a background change.
      Reflect.deleteProperty(request, archiveImportAssetRestoreSymbol);
      let mapCalibrationReset = false;
      if (scene) {
        mapCalibrationReset = assignSceneBackgroundAsset(store, scene, duplicate.id);
        scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
      }
      appendServerAuditLog(store, userId, { campaignId: duplicate.campaignId, action: "asset.uploadDeduplicated", targetType: "asset", targetId: duplicate.id, after: { ...assetAuditSummary(duplicate), checksum, incomingName: sourceName, sceneId: scene?.id, setAsBackground: Boolean(scene), mapCalibrationReset } });
      store.save();
      if (scene) broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", targetId: scene.id, payload: scene }));
      return { asset: duplicate, scene, deduplicated: true as const, renditionWarnings: [] };
    }
    if (staged?.quotaExceeded) return reply.code(413).send(staged.quotaExceeded);
    if (!staged?.asset || !transaction.restoredFiles) return conflict(reply, "The matching asset changed during upload. Retry with the original file.");
    const { asset, renditionWarnings } = staged;
    const quota = assetQuotaExceeded(store, campaignId, assetStoredBytes(asset));
    if (quota) return reply.code(413).send(quota);
    store.state.assets.push(asset);

    const mapCalibrationReset = scene ? assignSceneBackgroundAsset(store, scene, asset.id) : false;
    if (scene) scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);

    appendServerAuditLog(store, userId, { campaignId: asset.campaignId, action: "asset.upload", targetType: "asset", targetId: asset.id, after: { ...assetAuditSummary(asset), sceneId: scene?.id, setAsBackground: Boolean(scene), mapCalibrationReset, renditionWarnings } });
    store.save();
    broadcast(createEvent({ campaignId: asset.campaignId, type: "asset.created", actorUserId: userId, targetId: asset.id, payload: asset }));
    if (scene) broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", targetId: scene.id, payload: scene }));
    return { asset, scene, deduplicated: false as const, renditionWarnings };
  });

  app.patch<{ Params: { assetId: string }; Body: { name?: string; folder?: string | null; tags?: string[] | string; expectedUpdatedAt?: string } }>("/api/v1/assets/:assetId", async (request, reply) => {
    const body = request.body ?? {};
    const asset = store.state.assets.find((item) => item.id === request.params.assetId);
    if (!asset) return notFound(reply, "Asset not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, asset.campaignId, "scene.update");
    if (allowed !== true) return allowed;
    checkAssetDestinations(store, [asset.id]);
    const before = assetAuditSummary(asset);
    if (typeof body.name === "string" && body.name.trim()) asset.name = body.name.trim().slice(0, 160);
    if (body.folder !== undefined) asset.folder = normalizeAssetFolder(body.folder);
    if (body.tags !== undefined) asset.tags = normalizeAssetTags(body.tags);
    asset.updatedAt = nextRevisionTimestamp(asset.updatedAt);
    appendServerAuditLog(store, userId, { campaignId: asset.campaignId, action: "asset.update", targetType: "asset", targetId: asset.id, before, after: assetAuditSummary(asset) });
    store.save();
    broadcast(createEvent({ campaignId: asset.campaignId, type: "asset.updated", actorUserId: userId, targetId: asset.id, payload: asset }));
    return asset;
  });

  app.post<{ Params: { assetId: string }; Body: DeliveryOptions }>("/api/v1/assets/:assetId/delivery-url", async (request, reply) => {
    const body = request.body ?? {};
    const saved = store.state.assets.find((item) => item.id === request.params.assetId);
    const draft = saved ? undefined : draftAssetForReview(store, request.params.assetId);
    const asset = saved ?? draft?.asset;
    if (!asset) return notFound(reply, "Asset not found");
    if (!isAssetDeliverable(asset)) return assetUnavailable(reply, asset);
    const allowed = requireCampaignPermission(store, reply, request.headers, asset.campaignId, "scene.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    if (!canSignAsset(store, userId, asset, draft)) return notFound(reply, "Asset not found");
    try {
      return signedAssetDelivery(asset, request.headers, body.expiresInSeconds, body.disposition);
    } catch (error) {
      store.state.auditLogs.push(assetDeliveryAudit(asset, { status: "signing_failed", accessMode: "signed", reason: errorMessage(error) }));
      store.save();
      return reply.code(500).send({ error: "asset_signing_unavailable", message: errorMessage(error) });
    }
  });

  app.post<{ Params: { campaignId: string }; Body: DeliveryOptions & { assetIds: string[] } }>("/api/v1/campaigns/:campaignId/assets/delivery-urls", async (request, reply) => {
    const { campaignId } = request.params;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, campaignId, "scene.read");
    if (allowed !== true) return allowed;
    const { assetIds, expiresInSeconds, disposition } = request.body;
    const requested = new Set(assetIds);
    // As with the single route, the first saved record takes precedence over
    // any draft. Never share the seat's visibility set across requests.
    const saved = new Map<string, MapAsset>();
    for (const asset of store.state.assets) {
      if (requested.has(asset.id) && !saved.has(asset.id)) saved.set(asset.id, asset);
      if (saved.size === requested.size) break;
    }
    const readableIds = readableAssetIdsForUser(store, userId, campaignId);
    const links: { assetId: string; url: string }[] = [];
    let failed = false;
    for (const assetId of requested) {
      const draft = saved.has(assetId) ? undefined : draftAssetForReview(store, assetId);
      const asset = saved.get(assetId) ?? draft?.asset;
      if (!asset || asset.campaignId !== campaignId || !isAssetDeliverable(asset)) continue;
      if (!canSignAsset(store, userId, asset, draft, readableIds)) continue;
      try {
        const { url } = signedAssetDelivery(asset, request.headers, expiresInSeconds, disposition);
        if (typeof url === "string") links.push({ assetId, url });
      } catch (error) {
        store.state.auditLogs.push(assetDeliveryAudit(asset, { status: "signing_failed", accessMode: "signed", reason: errorMessage(error) }));
        failed = true;
      }
    }
    if (failed) store.save();
    return { links };
  });

  app.patch<{ Params: { assetId: string }; Body: { status?: "active" | "archived" | "deleted"; expiresAt?: string | null; reason?: string; expectedUpdatedAt?: string } }>("/api/v1/assets/:assetId/lifecycle", async (request, reply) => {
    const body = request.body ?? {};
    const asset = store.state.assets.find((item) => item.id === request.params.assetId);
    if (!asset) return notFound(reply, "Asset not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, asset.campaignId, "scene.update");
    if (allowed !== true) return allowed;
    const status = normalizeAssetLifecycleStatus(body.status);
    if (!status) return badRequest(reply, "Asset lifecycle status must be active, archived, or deleted");
    const expiresAt = normalizeOptionalIsoDate(body.expiresAt);
    if (body.expiresAt !== undefined && body.expiresAt !== null && !expiresAt) return badRequest(reply, "expiresAt must be an ISO date");
    if ((status !== "active" || expiresAt) && store.state.tokenFaceSets.some((set) =>
      set.campaignId === asset.campaignId && set.faces.some((face) => face.imageAssetId === asset.id))) {
      return conflict(reply, "A token face uses this image. Remove it from the token before archiving, deleting or expiring it.");
    }
    checkAssetDestinations(store, [asset.id]);
    const before = assetAuditSummary(asset);
    asset.lifecycle = { status, expiresAt, updatedAt: nowIso(), updatedByUserId: userId, reason: body.reason?.trim().slice(0, 160) };
    asset.updatedAt = nextRevisionTimestamp(asset.updatedAt);
    appendServerAuditLog(store, userId, { campaignId: asset.campaignId, action: status === "deleted" ? "asset.delete" : "asset.lifecycle.update", targetType: "asset", targetId: asset.id, before, after: assetAuditSummary(asset) });
    store.save();
    broadcast(createEvent({ campaignId: asset.campaignId, type: status === "deleted" ? "asset.deleted" : "asset.updated", actorUserId: userId, targetId: asset.id, payload: asset }));
    return asset;
  });

  app.get<{ Params: { assetId: string }; Querystring: { userId?: string; sessionToken?: string; expiresAt?: string; signature?: string; presentationId?: string; tableDisplay?: string; disposition?: "inline" | "attachment"; variant?: "thumbnail" | "optimized" } }>("/api/v1/assets/:assetId/blob", async (request, reply) => {
    const tableDisplay = request.query.tableDisplay !== undefined;
    if (tableDisplay) {
      reply.header("cache-control", "private, no-store");
      if (request.query.tableDisplay !== "true" || Object.keys(request.query).length !== 1) {
        return badRequest(reply, "A table display uses only its authenticated display URL");
      }
    }
    const accessMode = request.query.signature ? "signed" : "session";
    // A draft's image has no record yet. Only the signed link its reviewer was given opens it.
    const asset = store.state.assets.find((item) => item.id === request.params.assetId)
      ?? (accessMode === "signed" ? draftAssetForReview(store, request.params.assetId)?.asset : undefined);
    if (!asset) return notFound(reply, "Asset not found");
    if (!isAssetDeliverable(asset)) {
      assetReadAudit.record(asset, { status: "unavailable", accessMode, reason: asset.lifecycle?.status === "deleted" ? "deleted" : "expired_or_deleted" });
      return assetUnavailable(reply, asset);
    }
    const signedAccess = isValidAssetSignature(asset.id, request.query.expiresAt, request.query.signature, request.query.disposition);
    if (!signedAccess) {
      if (!store.state.assets.includes(asset)) return notFound(reply, "Asset not found");
      const userId = userIdFromRequest(store, request.url, request.headers);
      if (!userId) {
        assetReadAudit.record(asset, { status: "denied", accessMode, reason: "missing_session" });
        return unauthorized(reply, "Missing asset session");
      }
      const allowed = tableDisplay
        ? requireTableDisplayAccess(store, reply, request.headers, userId, asset.campaignId)
        : requireCampaignPermissionForUser(store, reply, headersWithRequestSessionToken(request.url, request.headers), userId, asset.campaignId, "scene.read");
      if (allowed !== true) {
        assetReadAudit.record(asset, { status: "denied", accessMode, reason: "missing_permission_or_active_organization" });
        return allowed;
      }
      const presentationId = request.query.presentationId;
      const sessionId = presentationId ? sessionFromRequest(store, request.url, request.headers)?.id : undefined;
      const canView = tableDisplay ? canDisplayAsset(store, asset, visibleTokensForUser) : presentationId ? hub.clientsMatching({ campaignId: asset.campaignId, userId }).some((client) => {
        const grant = client.presentation;
        return grant?.id === presentationId && client.sessionId === sessionId && client.isOpen?.() && realtimeClientAuthorizationIsCurrent(store, client)
          && grant.expiresAt > Date.now() && grant.assetIds.has(asset.id) && isPresentationImage(asset)
          && store.state.members.some((member) => member.campaignId === asset.campaignId && member.userId === userId && member.role === "player")
          && store.state.handouts.some((item) => item.id === grant.handoutId && item.campaignId === asset.campaignId && item.assetIds.includes(asset.id));
      }) : canReadAssetRecord(store, userId, asset);
      if (!canView) {
        assetReadAudit.record(asset, { status: "denied", accessMode, reason: "asset_not_visible" });
        return notFound(reply, "Asset not found");
      }
    }
    if (assetBeingRestored(store, asset.id)) {
      return reply.header("Cache-Control", "no-store").header("Retry-After", "1").code(503).send({ error: "asset_restoring" });
    }
    const cacheControl = tableDisplay || request.query.presentationId ? "private, no-store" : signedAccess ? signedAssetCacheControl(request.query.expiresAt) : "private, max-age=60";
    const contentDisposition = request.query.disposition === "attachment" ? downloadDisposition(asset.name) : undefined;
    const requestedRendition = request.query.variant ? asset.renditions?.find((rendition) => rendition.kind === request.query.variant) : undefined;
    let deliveryAsset = requestedRendition ? assetRecordForRendition(asset, requestedRendition) : asset;
    if (request.query.variant && !requestedRendition) reply.header("x-otte-rendition-fallback", "original");
    if (!deliveryAsset.storage && requestedRendition) {
      deliveryAsset = asset;
      reply.header("x-otte-rendition-fallback", "original");
    }
    if (!deliveryAsset.storage) {
      assetReadAudit.record(asset, { status: "missing_bytes", accessMode: signedAccess ? "signed" : "session", reason: "asset_storage_reference_missing" });
      return notFound(reply, "Asset file not found");
    }
    reserveAssetResponse(store, [asset.id], reply);
    let deliveryStorage = sourceStorageForAsset(deliveryAsset, assetStorage, uploadDir);
    const stream = await deliveryStorage.stream?.(deliveryAsset);
    // Apply to originals, rendition fallbacks and previously stored assets.
    reply.header("x-content-type-options", "nosniff");
    reply.header("content-security-policy", "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'");
    if (contentDisposition) reply.header("content-disposition", contentDisposition);
    if (stream) {
      assetReadAudit.record(asset, { status: "served", accessMode: signedAccess ? "signed" : "session", bytes: deliveryAsset.sizeBytes, cacheControl, variant: requestedRendition?.kind });
      return reply.header("content-type", deliveryAsset.mimeType).header("cache-control", cacheControl).send(stream);
    }
    let body = await deliveryStorage.read(deliveryAsset);
    if (!body && requestedRendition && deliveryAsset !== asset && asset.storage) {
      deliveryAsset = asset;
      deliveryStorage = sourceStorageForAsset(asset, assetStorage, uploadDir);
      if (request.method === "HEAD" || !deliveryStorage.readChunks) {
        body = await deliveryStorage.read(asset);
      } else {
        const original = await deliveryStorage.readChunks(asset);
        if (original) {
          const result = await originalDelivery(original, reply.raw);
          assetReadAudit.record(asset, {
            status: "served", accessMode: signedAccess ? "signed" : "session", bytes: result.bytes, cacheControl, variant: requestedRendition.kind,
          });
          return reply.header("content-length", result.bytes).header("x-otte-rendition-fallback", "original")
            .header("content-type", asset.mimeType).header("cache-control", cacheControl).send(result.body);
        }
      }
      reply.header("x-otte-rendition-fallback", "original");
    }
    if (!body) {
      assetReadAudit.record(asset, { status: "missing_bytes", accessMode: signedAccess ? "signed" : "session", reason: "asset_file_not_found" });
      return notFound(reply, "Asset file not found");
    }
    assetReadAudit.record(asset, { status: "served", accessMode: signedAccess ? "signed" : "session", bytes: body.length, cacheControl, variant: requestedRendition?.kind });
    return reply.header("content-type", deliveryAsset.mimeType).header("cache-control", cacheControl).send(body);
  });
}
