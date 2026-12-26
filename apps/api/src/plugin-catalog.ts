import { createHash } from "node:crypto";
import { createTimestamped, nowIso, type PermissionGrant, type PermissionName, type PluginReview, type PluginReviewStatus } from "@open-tabletop/core";
import { pluginCoreCompatibility } from "@open-tabletop/plugin-sdk";
import { pluginPackageIdentityChecksum, type LoadedPlugin, type PluginRuntimeRegistry } from "./plugin-runtime.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

export const CORE_COMPATIBILITY_VERSION = "0.3.0";
type PluginReviewPolicyMode = "allow_unreviewed" | "require_approved";

export interface AdminPluginReviewInfo {
  review: PluginReview;
  plugin: { id: string; name: string; version: string; permissions: PermissionName[]; chatCommands?: LoadedPlugin["chatCommands"] };
  source: LoadedPlugin["source"];
  distribution: LoadedPlugin["distribution"];
  trust: LoadedPlugin["trust"];
  installable: boolean;
  installBlock?: string;
}

type PublicPluginReview = Omit<PluginReview, "registryUrl" | "packageUrl" | "notes" | "reviewedByUserId">;

interface MarketplacePluginReviewInfo {
  review: PublicPluginReview;
  installable: boolean;
  installBlock?: string;
}

interface PublicPluginCatalogInfo {
  id: string;
  name: string;
  version: string;
  compatibleCore: string;
  package?: Pick<NonNullable<LoadedPlugin["package"]>, "publisher" | "license">;
  runtime?: LoadedPlugin["runtime"];
  permissions: PermissionName[];
  ui?: LoadedPlugin["ui"];
  chatCommands?: LoadedPlugin["chatCommands"];
  eventSubscriptions?: LoadedPlugin["eventSubscriptions"];
  source: { type: LoadedPlugin["source"]["type"]; packageId: string; manifestChecksum: string; sandbox: LoadedPlugin["source"]["sandbox"]; checksum?: string; packageChecksum?: string; syncedAt?: string };
  distribution: LoadedPlugin["distribution"];
  permissionReview: LoadedPlugin["permissionReview"];
  trust: { status: LoadedPlugin["trust"]["status"]; policy: LoadedPlugin["trust"]["policy"]; required: boolean; installable: boolean; errors: string[]; signature?: Omit<NonNullable<LoadedPlugin["trust"]["signature"]>, "signaturePath"> };
}

interface CampaignPluginCatalogInfo extends Omit<PublicPluginCatalogInfo, "compatibleCore"> {
  installed: boolean;
  grantedPermissions: PermissionName[];
  missingPermissions: PermissionName[];
  installedVersion?: string;
  updateAvailable: boolean;
  rollbackVersions: string[];
  marketplaceReview: MarketplacePluginReviewInfo;
  compatibleCore: { range: string; coreVersion: string; satisfied: boolean };
  compatibilityBlock?: string;
  versionCompatibility: Array<{ version: string; compatibleCore: { range: string; coreVersion: string; satisfied: boolean }; compatibilityBlock?: string; permissions: PermissionName[]; permissionReview: PublicPluginCatalogInfo["permissionReview"]; trust: PublicPluginCatalogInfo["trust"]; source: PublicPluginCatalogInfo["source"]; marketplaceReview: { installable: boolean; status: PluginReviewStatus; installBlock?: string } }>;
  audit: { installCount: number; lastInstallAt?: string; versions: string[] };
}

export function findPluginGrant(store: StateStore, campaignId: string, pluginId: string): PermissionGrant | undefined {
  return store.state.permissionGrants.find((grant) => grant.subjectType === "plugin" && grant.subjectId === pluginId && grant.campaignId === campaignId && (!grant.expiresAt || Date.parse(grant.expiresAt) > Date.now()));
}

export function pluginCan(store: StateStore, campaignId: string, pluginId: string, permission: PermissionName): boolean {
  return findPluginGrant(store, campaignId, pluginId)?.permissions.includes(permission) ?? false;
}

export function pluginCoreCompatibilityInfo(plugin: LoadedPlugin): { range: string; coreVersion: string; satisfied: boolean } {
  return { range: plugin.compatibleCore, coreVersion: CORE_COMPATIBILITY_VERSION, satisfied: pluginCoreRangeSatisfied(plugin.compatibleCore) };
}

export function pluginCoreCompatibilityBlock(plugin: LoadedPlugin): string | undefined {
  const compatibleCore = pluginCoreCompatibilityInfo(plugin);
  return compatibleCore.satisfied ? undefined : `Plugin requires core ${compatibleCore.range}; server core is ${compatibleCore.coreVersion}`;
}

export function pluginCoreRangeSatisfied(range: string): boolean {
  return pluginCoreCompatibility(range, CORE_COMPATIBILITY_VERSION).satisfied;
}

export function publicPluginReviewInfo(plugin: LoadedPlugin, review: PluginReview): AdminPluginReviewInfo {
  const installBlock = pluginReviewInstallBlockForReview(plugin, review);
  return { review: { ...review }, plugin: { id: plugin.id, name: plugin.name, version: plugin.version, permissions: [...plugin.permissions], chatCommands: plugin.chatCommands }, source: { ...plugin.source }, distribution: { availableVersions: [...plugin.distribution.availableVersions], latestVersion: plugin.distribution.latestVersion }, trust: { ...plugin.trust, errors: [...plugin.trust.errors], signature: plugin.trust.signature ? { ...plugin.trust.signature } : undefined }, installable: !installBlock, ...(installBlock ? { installBlock } : {}) };
}

export function publicPluginCatalogInfo(plugin: LoadedPlugin): PublicPluginCatalogInfo {
  return {
    id: plugin.id,
    name: plugin.name,
    version: plugin.version,
    compatibleCore: plugin.compatibleCore,
    ...(plugin.package ? { package: { publisher: plugin.package.publisher, license: plugin.package.license } } : {}),
    ...(plugin.runtime ? { runtime: { apiVersion: plugin.runtime.apiVersion, sandbox: plugin.runtime.sandbox } } : {}),
    permissions: [...plugin.permissions],
    ...(plugin.ui ? { ui: { panels: plugin.ui.panels?.map((panel) => ({ ...panel })) } } : {}),
    ...(plugin.chatCommands ? { chatCommands: plugin.chatCommands.map((command) => ({ ...command })) } : {}),
    ...(plugin.eventSubscriptions ? { eventSubscriptions: plugin.eventSubscriptions.map((subscription) => ({ ...subscription })) } : {}),
    source: { type: plugin.source.type, packageId: plugin.source.packageId, manifestChecksum: plugin.source.manifestChecksum, sandbox: plugin.source.sandbox, checksum: plugin.source.checksum, packageChecksum: plugin.source.packageChecksum, syncedAt: plugin.source.syncedAt },
    distribution: { availableVersions: [...plugin.distribution.availableVersions], latestVersion: plugin.distribution.latestVersion },
    permissionReview: { requestedPermissions: [...plugin.permissionReview.requestedPermissions], grantRequired: plugin.permissionReview.grantRequired },
    trust: publicPluginTrustInfo(plugin),
  };
}

function publicPluginTrustInfo(plugin: LoadedPlugin): PublicPluginCatalogInfo["trust"] {
  return { status: plugin.trust.status, policy: plugin.trust.policy, required: plugin.trust.required, installable: plugin.trust.installable, errors: [...plugin.trust.errors], ...(plugin.trust.signature ? { signature: { keyId: plugin.trust.signature.keyId, algorithm: plugin.trust.signature.algorithm, verified: plugin.trust.signature.verified } } : {}) };
}

function marketplacePluginReviewInfo(plugin: LoadedPlugin, review: PluginReview): MarketplacePluginReviewInfo {
  const installBlock = pluginReviewInstallBlockForReview(plugin, review);
  return { review: { id: review.id, reviewKey: review.reviewKey, pluginId: review.pluginId, packageId: review.packageId, version: review.version, checksum: review.checksum, sourceType: review.sourceType, status: review.status, reviewedAt: review.reviewedAt, createdAt: review.createdAt, updatedAt: review.updatedAt }, installable: !installBlock, ...(installBlock ? { installBlock } : {}) };
}

export function ensurePluginReview(store: StateStore, plugin: LoadedPlugin): PluginReview {
  const reviewKey = pluginReviewKey(plugin);
  const existing = store.state.pluginReviews.find((review) => review.reviewKey === reviewKey);
  if (existing) return syncPluginReviewMetadata(existing, plugin);
  const review = createPluginReview(plugin, reviewKey);
  store.state.pluginReviews.push(review);
  return review;
}

export function pluginReviewForDisplay(store: StateStore, plugin: LoadedPlugin): PluginReview {
  const reviewKey = pluginReviewKey(plugin);
  const existing = store.state.pluginReviews.find((review) => review.reviewKey === reviewKey);
  return existing ? syncPluginReviewMetadata({ ...existing }, plugin) : createPluginReview(plugin, reviewKey);
}

function syncPluginReviewMetadata(review: PluginReview, plugin: LoadedPlugin): PluginReview {
  review.pluginId = plugin.id;
  review.packageId = plugin.source.packageId;
  review.version = plugin.version;
  review.checksum = pluginReviewChecksum(plugin);
  review.sourceType = plugin.source.type;
  review.registryUrl = plugin.source.registryUrl;
  review.packageUrl = plugin.source.packageUrl;
  return review;
}

function createPluginReview(plugin: LoadedPlugin, reviewKey: string): PluginReview {
  return createTimestamped("plugrev", { reviewKey, pluginId: plugin.id, packageId: plugin.source.packageId, version: plugin.version, checksum: pluginReviewChecksum(plugin), sourceType: plugin.source.type, registryUrl: plugin.source.registryUrl, packageUrl: plugin.source.packageUrl, status: "pending" as const }) satisfies PluginReview;
}

export function updatePluginReview(review: PluginReview, status: PluginReviewStatus, notes: string | undefined, adminUserId: string): void {
  review.status = status;
  review.notes = notes;
  if (status === "pending") {
    review.reviewedAt = undefined;
    review.reviewedByUserId = undefined;
  } else {
    review.reviewedAt = nowIso();
    review.reviewedByUserId = adminUserId;
  }
  review.updatedAt = nowIso();
}

export function pluginReviewInstallBlock(store: StateStore, plugin: LoadedPlugin): string | undefined {
  return pluginReviewInstallBlockForReview(plugin, ensurePluginReview(store, plugin));
}

export function pluginReviewInstallBlockForReview(plugin: LoadedPlugin, review: PluginReview): string | undefined {
  if (review.status === "rejected") {
    return `Plugin ${plugin.id}@${plugin.version} was rejected by marketplace review`;
  }
  if (pluginRequiresReviewApproval(plugin) && review.status !== "approved") {
    return `Plugin ${plugin.id}@${plugin.version} requires marketplace approval before install or execution; current review status is ${review.status}`;
  }
  return undefined;
}

function pluginRequiresReviewApproval(plugin: LoadedPlugin): boolean {
  return pluginReviewPolicyMode() === "require_approved" || (process.env.NODE_ENV === "production" && plugin.source.type === "registry");
}

export function pluginReviewKey(plugin: LoadedPlugin): string {
  return createHash("sha256")
    .update([plugin.id, plugin.version, plugin.source.packageId, pluginReviewChecksum(plugin)].join("\n"))
    .digest("hex");
}

function pluginReviewChecksum(plugin: LoadedPlugin): string {
  return pluginPackageIdentityChecksum(plugin);
}

export function pluginReviewPolicyMode(): PluginReviewPolicyMode {
  return process.env.NODE_ENV === "production" || process.env.OTTE_PLUGIN_REVIEW_POLICY === "require_approved" ? "require_approved" : "allow_unreviewed";
}

export function normalizePluginReviewStatus(value: unknown): PluginReviewStatus | undefined {
  return value === "pending" || value === "approved" || value === "rejected" ? value : undefined;
}

export function normalizePluginReviewNotes(value: unknown): string | undefined | false {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return false;
  const notes = value.trim();
  if (notes.length > 500) return false;
  return notes || undefined;
}

function pluginCampaignAuditSummary(store: StateStore, campaignId: string, pluginId: string): { installCount: number; lastInstallAt?: string; versions: string[] } {
  const installLogs = store.state.auditLogs.filter((log) => log.campaignId === campaignId && log.action === "plugin.install" && log.targetType === "plugin" && log.targetId === pluginId).sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const versions = [...new Set(installLogs.map((log) => (isRecord(log.after) && typeof log.after.version === "string" ? log.after.version : undefined)).filter((version): version is string => Boolean(version)))];
  return { installCount: installLogs.length, lastInstallAt: installLogs[0]?.createdAt, versions };
}

export function pluginCampaignInfo(store: StateStore, pluginRegistry: PluginRuntimeRegistry, campaignId: string, plugin: LoadedPlugin): CampaignPluginCatalogInfo {
  const grant = findPluginGrant(store, campaignId, plugin.id);
  const installedVersion = pluginVersionFromGrant(grant);
  const installedPlugin = installedVersion ? pluginRegistry.find(plugin.id, installedVersion) : undefined;
  const displayPlugin = installedPlugin ?? plugin;
  const latestVersion = plugin.distribution.latestVersion;
  const availableVersions = plugin.distribution.availableVersions;
  const versionCompatibility = availableVersions.flatMap((version) => {
    const versionPlugin = pluginRegistry.find(plugin.id, version);
    if (!versionPlugin) return [];
    const compatibilityBlock = pluginCoreCompatibilityBlock(versionPlugin);
    const publicVersion = publicPluginCatalogInfo(versionPlugin);
    const versionReview = marketplacePluginReviewInfo(versionPlugin, pluginReviewForDisplay(store, versionPlugin));
    return [{ version, compatibleCore: pluginCoreCompatibilityInfo(versionPlugin), permissions: [...versionPlugin.permissions], permissionReview: publicVersion.permissionReview, trust: publicVersion.trust, source: publicVersion.source, marketplaceReview: { installable: versionReview.installable, status: versionReview.review.status, ...(versionReview.installBlock ? { installBlock: versionReview.installBlock } : {}) }, ...(compatibilityBlock ? { compatibilityBlock } : {}) }];
  });
  return { ...publicPluginCatalogInfo(displayPlugin), distribution: { availableVersions: [...plugin.distribution.availableVersions], latestVersion: plugin.distribution.latestVersion }, installed: Boolean(grant), grantedPermissions: grant?.permissions ?? [], missingPermissions: displayPlugin.permissions.filter((permission) => !grant?.permissions.includes(permission)), installedVersion, updateAvailable: Boolean(grant && installedVersion && installedVersion !== latestVersion), rollbackVersions: grant ? availableVersions.filter((version) => version !== installedVersion) : [], marketplaceReview: marketplacePluginReviewInfo(displayPlugin, pluginReviewForDisplay(store, displayPlugin)), compatibleCore: pluginCoreCompatibilityInfo(displayPlugin), ...(pluginCoreCompatibilityBlock(displayPlugin) ? { compatibilityBlock: pluginCoreCompatibilityBlock(displayPlugin) } : {}), versionCompatibility, audit: pluginCampaignAuditSummary(store, campaignId, plugin.id) };
}

export function reviewedPluginPermissions(plugin: LoadedPlugin, requestedPermissions?: PermissionName[]): PermissionName[] | undefined {
  if (!requestedPermissions) return [...plugin.permissions];
  const uniquePermissions = [...new Set(requestedPermissions)];
  if (uniquePermissions.some((permission) => !(plugin.permissions as readonly PermissionName[]).includes(permission))) return undefined;
  return uniquePermissions;
}

export function pluginInstallMetadata(plugin: LoadedPlugin): Record<string, unknown> {
  return { packageId: plugin.source.packageId, version: plugin.version, checksum: pluginPackageIdentityChecksum(plugin), manifestChecksum: plugin.source.manifestChecksum, runtimeChecksum: plugin.source.checksum, trust: publicPluginTrustInfo(plugin), installedAt: nowIso() };
}

export function pluginVersionFromGrant(grant: PermissionGrant | undefined): string | undefined {
  const metadata = grant?.metadata;
  if (!isRecord(metadata)) return undefined;
  return typeof metadata.version === "string" ? metadata.version : undefined;
}

export function pluginGrantIdentityBlock(grant: PermissionGrant | undefined, plugin: LoadedPlugin): string | undefined {
  if (!grant) return undefined;
  const metadata = grant.metadata;
  const installedPackageId = isRecord(metadata) && typeof metadata.packageId === "string" ? metadata.packageId : undefined;
  const installedVersion = isRecord(metadata) && typeof metadata.version === "string" ? metadata.version : undefined;
  const installedChecksum = isRecord(metadata) && typeof metadata.checksum === "string" ? metadata.checksum : undefined;
  if (installedPackageId === plugin.source.packageId && installedVersion === plugin.version && installedChecksum !== undefined && installedChecksum === pluginPackageIdentityChecksum(plugin)) {
    return undefined;
  }
  return `Installed plugin ${plugin.id} package identity no longer matches the reviewed grant; reinstall the intended package before execution`;
}

export function pluginTrustErrorMessage(plugin: LoadedPlugin): string {
  const reason = plugin.trust.errors.length ? plugin.trust.errors.join("; ") : `Plugin trust status is ${plugin.trust.status}`;
  return `Plugin ${plugin.id} is not installable under the current trust policy: ${reason}`;
}
