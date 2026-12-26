import type { AiToolContext } from "@open-tabletop/ai-core";
import {
  type Actor, type AssetSecurityScan, createTimestamped, isMapVideoMetadata, isMapVideoMimeType, type MapAsset, nowIso,
  type Proposal, type ProposalChange, type Scene, type Token,
} from "@open-tabletop/core";
import type { FastifyReply } from "fastify";
import { AsyncLocalStorage } from "node:async_hooks";
import { decodePathPart } from "./app-values.js";
import { assetQuotaExceeded, defaultAssetLifecycle, deleteStoredAssetObjects, isAssetDeliverable } from "./asset-operations.js";
import {
  type AssetRenditionBuildResult, type AssetRenditionBuildWarning, buildAssetImageRenditions, type BuiltAssetRendition,
} from "./asset-renditions.js";
import { assetStorageKey, type AssetStorage } from "./asset-storage.js";
import { canAccessPreparedScenes, canCampaign, canReadHandout, readableScenesForUser } from "./campaign-record-access.js";
import { normalizeAssetFolder, normalizeAssetTags } from "./request-patches.js";
import { errorMessage } from "./route-errors.js";
import { isRecord, stringFromRecord } from "./route-input.js";
import { type TokenVisibilityCache, visibleTokensForUser } from "./scene-sight.js";
import type { StateStore } from "./store.js";
import { campaignActorsById } from "./system-actor-access.js";

interface AiGeneratedAssetLeaseEntry {
  asset: MapAsset;
  discard: () => Promise<void>;
  adopted: boolean;
}

export interface AiGeneratedAssetLease {
  entries: AiGeneratedAssetLeaseEntry[];
}

export const aiGeneratedAssetLeaseScope = new AsyncLocalStorage<AiGeneratedAssetLease>();

export function imageAssetForCampaign(context: AiToolContext, assetId: string): MapAsset | undefined {
  return context.state.assets.find((asset) => asset.id === assetId && asset.campaignId === context.campaignId && asset.mimeType.startsWith("image/") && asset.lifecycle?.status !== "deleted");
}

export function inferredSourceAssetKind(asset: MapAsset, scene?: Scene): "map" | "token" {
  if (scene?.backgroundAssetId === asset.id) return "map";
  const folder = normalizeAssetFolder(asset.folder)?.toLowerCase() ?? "";
  const tags = (asset.tags ?? []).map((tag) => tag.toLowerCase());
  const name = asset.name.toLowerCase();
  if (folder.startsWith("maps") || folder.includes("/maps") || tags.some((tag) => tag === "map" || tag === "battlemap" || tag === "background") || /\b(map|battlemap|background|scene)\b/i.test(name)) return "map";
  return "token";
}

export function registerAiGeneratedAssetForRollback(asset: MapAsset, discard: () => Promise<void>): void {
  aiGeneratedAssetLeaseScope.getStore()?.entries.push({ asset, discard, adopted: false });
}

export function adoptAiGeneratedAssets(changes: ProposalChange[]): void {
  const lease = aiGeneratedAssetLeaseScope.getStore();
  if (!lease) return;
  const adoptedAssetIds = new Set(
    changes
      .filter((change) => change.entity === "asset" && change.action === "create" && isRecord(change.data) && typeof change.data.id === "string")
      .map((change) => (change.data as Record<string, unknown>).id as string),
  );
  for (const entry of lease.entries) {
    if (adoptedAssetIds.has(entry.asset.id)) entry.adopted = true;
  }
}

export async function rollbackUnadoptedAiGeneratedAssets(lease: AiGeneratedAssetLease): Promise<boolean> {
  let cleanupFailed = false;
  for (const entry of [...lease.entries].reverse()) {
    if (entry.adopted) continue;
    try {
      await entry.discard();
    } catch {
      cleanupFailed = true;
    }
  }
  return !cleanupFailed;
}

export function readableAssetIdsForUser(store: StateStore, userId: string, campaignId: string, visibilityCache?: TokenVisibilityCache): Set<string> {
  if (canAccessPreparedScenes(store, userId, campaignId)) {
    return new Set(store.state.assets.filter((asset) => asset.campaignId === campaignId).map((asset) => asset.id));
  }

  const scenes = readableScenesForUser(store, userId, campaignId);
  const sceneIds = new Set(scenes.map((scene) => scene.id));
  const ids = new Set<string>();
  for (const scene of scenes) {
    if (scene.backgroundAssetId) ids.add(scene.backgroundAssetId);
    for (const tile of scene.foregroundTiles ?? []) {
      if (tile.audience === "players" && tile.kind === "image" && tile.imageAssetId) ids.add(tile.imageAssetId);
    }
  }
  const visibleTokens = visibleTokensForUser(store, userId, campaignId, { sceneIds }, visibilityCache);
  const actorIds = new Set<string>();
  for (const token of visibleTokens) if (token.actorId) actorIds.add(token.actorId);
  const actors = campaignActorsById(store.state.actors, campaignId, actorIds);
  for (const token of visibleTokens) {
    if (token.imageAssetId) ids.add(token.imageAssetId);
    const actor = token.actorId ? actors.get(token.actorId) : undefined;
    if (actor?.imageAssetId) ids.add(actor.imageAssetId);
  }
  for (const actor of store.state.actors) {
    if (actor.campaignId === campaignId && actor.ownerUserId === userId && actor.imageAssetId) ids.add(actor.imageAssetId);
  }
  for (const handout of store.state.handouts) {
    if (handout.campaignId !== campaignId) continue;
    if (!canReadHandout(store, userId, handout)) continue;
    for (const assetId of handout.assetIds) ids.add(assetId);
  }
  // Players only receive active soundboard tracks. Grant the same bounded
  // visibility to the managed asset behind each active track so the client can
  // mint a short-lived delivery URL without exposing stopped prep audio.
  for (const track of store.state.audioTracks) {
    if (track.campaignId !== campaignId || !track.playing) continue;
    const assetId = managedAudioAssetId(track.url);
    if (assetId && store.state.assets.some((asset) => asset.id === assetId && asset.campaignId === campaignId)) {
      ids.add(assetId);
    }
  }
  return ids;
}

function managedAudioAssetId(url: string): string | undefined {
  const match = /^\/api\/v1\/assets\/([^/?#]+)\/blob(?:[?#].*)?$/.exec(url);
  return match?.[1] ? decodePathPart(match[1]) : undefined;
}

export function validTokenArt(store: StateStore, userId: string, campaignId: string, imageAssetId?: string): boolean {
  if (imageAssetId === undefined) return true;
  const asset = store.state.assets.find((item) => item.campaignId === campaignId && item.id === imageAssetId);
  return Boolean(asset && !asset.video && asset.mimeType.startsWith("image/") && isAssetDeliverable(asset) &&
    !asset.lifecycle?.storageDeletedAt && canReadAssetRecord(store, userId, asset));
}

export function canReadAssetRecord(store: StateStore, userId: string, asset: MapAsset, readableIds?: ReadonlySet<string>): boolean {
  if (!canCampaign(store, userId, asset.campaignId, "scene.read")) return false;
  return (readableIds ?? readableAssetIdsForUser(store, userId, asset.campaignId)).has(asset.id);
}

export async function persistUploadedMapAsset(store: StateStore, storage: Pick<AssetStorage, "put">, input: {
  campaignId: string;
  body: Buffer;
  mimeType: string;
  sourceName: string;
  checksum: string;
  folder?: string;
  tags: string[];
  security?: AssetSecurityScan;
  video?: MapAsset["video"];
  prepared?: AssetRenditionBuildResult;
}) {
  const { campaignId, body, mimeType, sourceName, checksum, folder, tags, security, video } = input;
  const renditionBuild = video ? { image: undefined, renditions: [], warnings: [] } : input.prepared ?? await buildAssetImageRenditions({ mimeType, name: sourceName }, body);
  const plannedRenditionBytes = renditionBuild.renditions.reduce((total, rendition) => total + rendition.sizeBytes, 0);
  const quotaExceeded = assetQuotaExceeded(store, campaignId, body.length + plannedRenditionBytes);
  if (quotaExceeded) return { quotaExceeded };
  const asset: MapAsset = createTimestamped("asset", { campaignId, name: sourceName, url: "", mimeType, sizeBytes: body.length, checksum, folder, tags, lifecycle: defaultAssetLifecycle(), security, image: renditionBuild.image, ...(video ? { video } : {}) });
  asset.storage = await storage.put(asset, body);
  const storedRenditions = await storeAssetRenditions(storage, asset, renditionBuild.renditions);
  if (storedRenditions.renditions.length > 0) asset.renditions = storedRenditions.renditions;
  asset.url = `/api/v1/assets/${asset.id}/blob`;
  store.state.assets.push(asset);
  return { asset, renditionWarnings: [...renditionBuild.warnings, ...storedRenditions.warnings] };
}

export function reusableUploadedAsset(store: StateStore, campaignId: string, checksum: string, sizeBytes: number, mimeType: string): MapAsset | undefined {
  return store.state.assets.find((asset) => asset.campaignId === campaignId && asset.checksum === checksum && asset.sizeBytes === sizeBytes && asset.mimeType === mimeType && (!isMapVideoMimeType(mimeType) || isMapVideoMetadata(asset.video)) && asset.lifecycle?.status !== "archived" && asset.lifecycle?.status !== "deleted" && asset.security?.status === "clean" && Boolean(asset.storage) && isAssetDeliverable(asset));
}

async function storeAssetRenditions(storage: Pick<AssetStorage, "put">, asset: MapAsset, renditions: BuiltAssetRendition[]): Promise<{ renditions: NonNullable<MapAsset["renditions"]>; warnings: AssetRenditionBuildWarning[] }> {
  const stored: NonNullable<MapAsset["renditions"]> = [];
  const warnings: AssetRenditionBuildWarning[] = [];
  for (const rendition of renditions) {
    const storageAsset = assetRecordForRendition(asset, rendition);
    try {
      const storageRef = await storage.put(storageAsset, rendition.body);
      stored.push({ kind: rendition.kind, mimeType: rendition.mimeType, sizeBytes: rendition.sizeBytes, checksum: rendition.checksum, width: rendition.width, height: rendition.height, storage: storageRef, createdAt: nowIso() });
    } catch {
      warnings.push({ code: "rendition_failed", message: `${rendition.kind} storage failed. The authoritative original remains available.` });
    }
  }
  return { renditions: stored, warnings };
}

export function assetRecordForRendition(asset: MapAsset, rendition: Pick<BuiltAssetRendition, "kind" | "mimeType" | "sizeBytes" | "checksum" | "width" | "height"> & { storage?: MapAsset["storage"] }): MapAsset {
  return { ...asset, id: `${asset.id}_${rendition.kind}`, name: `${asset.name} (${rendition.kind})`, url: "", mimeType: rendition.mimeType, sizeBytes: rendition.sizeBytes, checksum: rendition.checksum, storage: rendition.storage, image: { width: rendition.width, height: rendition.height }, renditions: undefined };
}

export function normalizeGeneratedAssetName(value: unknown, kind: "map" | "token"): string {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 120) : kind === "map" ? "AI Generated Map" : "AI Generated Token";
}

export function gridlessMapGenerationPrompt(prompt: string): string {
  return [prompt.trim(), "", "Render this as a clean gridless virtual tabletop background.", "Do not include square grids, hex grids, coordinates, labels, tokens, miniatures, UI chrome, or measurement markings; the VTT will overlay its own grid and tokens."].join("\n");
}

export function tokenArtReuseKeyForRequest(request: Record<string, unknown>, token: Token | undefined, actor: Actor | undefined): string | undefined {
  const explicit = normalizeTokenArtReuseKey(stringFromRecord(request, "reuseKey"));
  if (explicit) return explicit;
  if (actor?.type === "monster") return normalizeTokenArtReuseKey(actor.name.replace(/\s+\d+$/, ""));
  if (token?.disposition === "hostile") return normalizeTokenArtReuseKey(token.name.replace(/\s+\d+$/, ""));
  return actor ? normalizeTokenArtReuseKey(actor.id) : undefined;
}

export function normalizeTokenArtReuseKey(value: string | undefined): string | undefined {
  const normalized = value
    ?.trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 34);
  return normalized || undefined;
}

export function reusableTokenArtAsset(context: AiToolContext, reuseKey: string): MapAsset | undefined {
  const tag = `reuse:${reuseKey}`;
  return context.state.assets
    .filter((asset) => asset.campaignId === context.campaignId)
    .filter((asset) => asset.mimeType.startsWith("image/"))
    .filter((asset) => asset.lifecycle?.status !== "deleted")
    .filter((asset) => asset.tags?.includes(tag))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.createdAt.localeCompare(left.createdAt))[0];
}

export function tokenArtAssetTags(actor: Actor | undefined, token: Token | undefined, reuseKey: string | undefined): string[] {
  const tags = ["ai", "generated", "token", actor && actorIsAdversary(actor, token) ? "adversary" : "character"];
  if (reuseKey) tags.push(`reuse:${reuseKey}`);
  return normalizeAssetTags(tags);
}

export function rosterActorArtPrompt(actor: Actor, adversary: boolean): string {
  return [`${actor.name}, ${adversary ? "adversary creature" : actor.type || "tabletop character"} token portrait.`, "Create a centered virtual tabletop token/portrait asset with a clean silhouette, no text, no UI, and no background grid."].join("\n");
}

export function actorIsAdversary(actor: Actor, token: Token | undefined): boolean {
  const type = actor.type.toLowerCase();
  if (type === "monster" || type === "adversary" || type === "enemy") return true;
  const role = stringFromRecord(actor.data, "role")?.toLowerCase() ?? stringFromRecord(actor.data, "category")?.toLowerCase();
  return role === "adversary" || role === "enemy" || role === "monster" || token?.disposition === "hostile";
}

export async function cleanupRejectedProposalAssets(store: StateStore, activeStorage: AssetStorage, uploadDir: string, proposals: Proposal[], actorUserId: string, reason: string): Promise<{ assetCount: number; deleted: number; missingMarked: number; skipped: number; failed: number; changed: boolean; results: Array<Record<string, unknown>> }> {
  const results: Array<Record<string, unknown>> = [];
  const seenAssetIds = new Set<string>();
  let assetCount = 0;
  let deleted = 0;
  let missingMarked = 0;
  let skipped = 0;
  let failed = 0;
  let changed = false;

  for (const proposal of proposals) {
    for (const asset of proposalCreatedAssets(proposal)) {
      if (seenAssetIds.has(asset.id)) continue;
      seenAssetIds.add(asset.id);
      assetCount++;
      const base = { proposalId: proposal.id, assetId: asset.id, name: asset.name, sizeBytes: asset.sizeBytes };
      if (!asset.storage) {
        skipped++;
        results.push({ ...base, status: "skipped", reason: "no_storage_ref" });
        continue;
      }
      if (asset.lifecycle?.storageDeletedAt) {
        skipped++;
        results.push({ ...base, status: "skipped", reason: "storage_already_deleted" });
        continue;
      }
      try {
        const objectDeleted = await deleteStoredAssetObjects(asset, activeStorage, uploadDir);
        markRejectedProposalAssetDeleted(asset, reason, actorUserId);
        changed = true;
        if (objectDeleted) {
          deleted++;
          results.push({ ...base, status: "deleted", reason: "rejected_proposal" });
        } else {
          missingMarked++;
          results.push({ ...base, status: "missing_marked", reason: "rejected_proposal" });
        }
      } catch (error) {
        failed++;
        results.push({ ...base, status: "failed", reason: errorMessage(error) });
      }
    }
  }

  if (changed) store.save();
  return { assetCount, deleted, missingMarked, skipped, failed, changed, results };
}

function proposalCreatedAssets(proposal: Proposal): MapAsset[] {
  if (proposal.status !== "rejected") return [];
  return proposal.changesJson
    .filter((change) => change.entity === "asset" && change.action === "create")
    .map((change) => mapAssetFromRecord(change.data))
    .filter((asset): asset is MapAsset => Boolean(asset));
}

function markRejectedProposalAssetDeleted(asset: MapAsset, reason: string, actorUserId: string): void {
  const updatedAt = nowIso();
  asset.lifecycle = { ...asset.lifecycle, status: "deleted", updatedAt, updatedByUserId: actorUserId, reason, storageDeletedAt: updatedAt, cleanupReason: "rejected_proposal" };
  asset.updatedAt = updatedAt;
}

export function pendingProposalAssetForDelivery(store: StateStore, assetId: string, excludedProposalId?: string): MapAsset | undefined {
  for (const proposal of store.state.proposals) {
    if (proposal.id === excludedProposalId) continue;
    if (proposal.status !== "pending" && proposal.status !== "approved") continue;
    for (const change of proposal.changesJson) {
      if (change.entity !== "asset" || change.action !== "create") continue;
      if (mapAssetIdFromRecord(change.data) !== assetId) continue;
      const asset = mapAssetFromRecord(change.data);
      return asset ? pendingProposalAssetDeliveryRecord(asset) : undefined;
    }
  }
  return undefined;
}

/**
 * The image inside a draft that waits for review, so the reviewer can see what they are approving.
 * A draft's own claims about where a file lives are not trusted: only the place this asset's id and campaign lead to counts.
 */
export function draftImageForReview(store: StateStore, assetId: string): { asset: MapAsset; proposal: Proposal } | undefined {
  for (const proposal of store.state.proposals) {
    if (proposal.status !== "pending" && proposal.status !== "approved") continue;
    const change = proposal.changesJson.find((item) => item.entity === "asset" && item.action === "create" && mapAssetIdFromRecord(item.data) === assetId);
    const asset = change && mapAssetFromRecord(change.data);
    if (!asset) continue;
    const key = assetStorageKey(asset);
    const ownFile = asset.storage?.key === key || asset.storage?.key.endsWith(`/${key}`);
    return asset.campaignId === proposal.campaignId && ownFile && /^image\/(png|jpeg|webp)$/.test(asset.mimeType) ? { asset, proposal } : undefined;
  }
  return undefined;
}

function pendingProposalAssetDeliveryRecord(asset: MapAsset): MapAsset {
  return { ...asset, storage: undefined };
}

function mapAssetIdFromRecord(value: Record<string, unknown>): string | undefined {
  return typeof value.id === "string" && value.id.trim() ? value.id : undefined;
}

function mapAssetFromRecord(value: Record<string, unknown>): MapAsset | undefined {
  if (typeof value.id !== "string" || typeof value.campaignId !== "string" || typeof value.name !== "string" || typeof value.url !== "string" || typeof value.mimeType !== "string" || typeof value.sizeBytes !== "number" || typeof value.createdAt !== "string" || typeof value.updatedAt !== "string") {
    return undefined;
  }
  return value as unknown as MapAsset;
}

export function assetUnavailable(reply: FastifyReply, asset: MapAsset): FastifyReply {
  const deleted = asset.lifecycle?.status === "deleted";
  return reply.code(410).send({ error: deleted ? "asset_deleted" : "asset_expired", message: deleted ? "Asset has been deleted" : "Asset has expired" });
}
