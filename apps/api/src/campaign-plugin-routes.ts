import { createTimestamped, type CampaignPluginCommand, type PermissionGrant, type PermissionName } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { CampaignRouteDependencies, RequireUser } from "./campaign-route-types.js";
import { campaignPluginReview, changeCampaignPlugin, currentRecoveries, prunePluginRecoveries } from "./campaign-plugin-lifecycle.js";
import {
  findPluginGrant, pluginCan, pluginVersionFromGrant, pluginCampaignInfo, pluginCoreCompatibilityBlock, pluginInstallMetadata,
  pluginReviewInstallBlock, pluginTrustErrorMessage, publicPluginCatalogInfo, reviewedPluginPermissions,
} from "./plugin-catalog.js";
import { pluginPackageIdentityChecksum, type LoadedPlugin, type PluginRuntimeRegistry } from "./plugin-runtime.js";
import {
  deletePluginStorageEntry, normalizePluginStorageKey, normalizePluginStorageValue, pluginStorageEntries,
  pluginStorageValueSize, publicPluginStorageEntry, upsertPluginStorageEntry,
} from "./plugin-storage.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord, opaqueHeaderText, optionalJsonObjectBody } from "./route-input.js";

export function registerCampaignPluginRoutes(app: FastifyInstance, dependencies: CampaignRouteDependencies & {
  pluginRegistry: PluginRuntimeRegistry;
  requireUser: RequireUser;
}) {
  const { store, pluginRegistry, requireCampaignPermission, requireUser, broadcast } = dependencies;

  app.get("/api/v1/plugins", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    return pluginRegistry.list().map(publicPluginCatalogInfo);
  });

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/plugins", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    return pluginRegistry.list().map((plugin) => pluginCampaignInfo(store, pluginRegistry, request.params.campaignId, plugin));
  });

  app.post<{ Params: { campaignId: string; pluginId: string }; Body: { permissions?: PermissionName[]; version?: string; expectedUpdatedAt: string } }>("/api/v1/campaigns/:campaignId/plugins/:pluginId/install", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "plugin.install");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "Plugin install body must be a JSON object");
    if (body.version !== undefined && typeof body.version !== "string") return badRequest(reply, "Plugin version must be a string");
    if (body.permissions !== undefined && (!Array.isArray(body.permissions) || !body.permissions.every((permission) => typeof permission === "string"))) {
      return badRequest(reply, "Plugin permissions must be an array of strings");
    }
    const plugin = pluginRegistry.find(request.params.pluginId, body.version as string | undefined);
    if (!plugin) return notFound(reply, "Plugin not found");
    if (!plugin.trust.installable) return forbidden(reply, pluginTrustErrorMessage(plugin));
    const reviewBlock = pluginReviewInstallBlock(store, plugin);
    if (reviewBlock) {
      store.save();
      return forbidden(reply, reviewBlock);
    }
    const compatibilityBlock = pluginCoreCompatibilityBlock(plugin);
    if (compatibilityBlock) return forbidden(reply, compatibilityBlock);
    const permissions = reviewedPluginPermissions(plugin, body.permissions as PermissionName[] | undefined);
    if (!permissions) return badRequest(reply, "Plugin grant permissions must be a subset of the plugin manifest permissions");
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const revision = requireExpectedRevision(reply, { resourceType: "campaign", resourceId: campaign.id, currentUpdatedAt: campaign.updatedAt, expectedUpdatedAt: body.expectedUpdatedAt, current: campaign, label: "Campaign" });
    if (revision !== true) return revision;
    if (currentRecoveries(store, campaign).some((row) => row.pluginId === plugin.id)) {
      return conflict(reply, "Restore or discard this plugin’s saved installation in Manage installations before installing a fresh copy.");
    }
    prunePluginRecoveries(store, campaign);
    const existing = findPluginGrant(store, request.params.campaignId, plugin.id);
    const grant: PermissionGrant = existing ?? createTimestamped("grant", { subjectType: "plugin" as const, subjectId: plugin.id, campaignId: request.params.campaignId, permissions });
    grant.permissions = permissions;
    grant.metadata = pluginInstallMetadata(plugin);
    grant.updatedAt = nextRevisionTimestamp(grant.updatedAt);
    if (!existing) store.state.permissionGrants.push(grant);
    campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
    store.state.auditLogs.push(createTimestamped("audit", { campaignId: request.params.campaignId, actorUserId: userId, actorType: "user" as const, action: "plugin.install", targetType: "plugin", targetId: plugin.id, after: { requestedPermissions: plugin.permissions, grantedPermissions: grant.permissions, missingPermissions: plugin.permissions.filter((permission) => !grant.permissions.includes(permission)), packageId: plugin.source.packageId, sandbox: plugin.source.sandbox, version: plugin.version, checksum: pluginPackageIdentityChecksum(plugin), manifestChecksum: plugin.source.manifestChecksum, runtimeChecksum: plugin.source.checksum, trust: plugin.trust } }));
    store.save();
    return { plugin: pluginCampaignInfo(store, pluginRegistry, request.params.campaignId, plugin), grant, permissionReview: { requestedPermissions: plugin.permissions, grantedPermissions: grant.permissions, missingPermissions: plugin.permissions.filter((permission) => !grant.permissions.includes(permission)) } };
  });

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/plugins/manage", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "plugin.install");
    if (allowed !== true) return allowed;
    const campaign = store.state.campaigns.find((row) => row.id === campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    return campaignPluginReview(store, pluginRegistry, campaign, userId);
  });

  app.post<{ Params: { campaignId: string; pluginId: string }; Body: CampaignPluginCommand }>("/api/v1/campaigns/:campaignId/plugins/:pluginId/manage", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId, pluginId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "plugin.install");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const campaign = store.state.campaigns.find((row) => row.id === campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Plugin changes require an Idempotency-Key header.");
    const body = request.body;
    if (!isRecord(body) || body.confirmPluginId !== pluginId || !pluginId || pluginId.length > 256) {
      return badRequest(reply, "Explicitly confirm the selected plugin.");
    }
    if (body.expectedUserId !== userId) return forbidden(reply, "Reopen the installation review for this account.");
    if (typeof body.expectedUpdatedAt !== "string" || !Number.isFinite(Date.parse(body.expectedUpdatedAt)) ||
      typeof body.expectedRevision !== "string" || !/^[a-f0-9]{64}$/.test(body.expectedRevision)) {
      return badRequest(reply, "Supply the reviewed campaign and installation revisions.");
    }
    const valid = body.action === "uninstall" ? typeof body.keepRecovery === "boolean"
      : (body.action === "restore" || body.action === "discard") && typeof body.recoveryId === "string" &&
        body.recoveryId.length > 0 && body.recoveryId.length <= 256;
    if (!valid || Object.keys(body).length !== 6) return badRequest(reply, "Choose one supported installation action.");
    const result = changeCampaignPlugin(store, pluginRegistry, campaign, pluginId, userId, body, broadcast);
    if ("error" in result) return result.status === 403 ? forbidden(reply, result.error) : conflict(reply, result.error);
    return result.receipt;
  });

  function requirePluginStorageAccess(reply: FastifyReply, headers: FastifyRequest["headers"], campaignId: string, pluginId: string): { ok: true; userId: string; plugin: LoadedPlugin } | { ok: false; reply: FastifyReply } {
    const allowed = requireCampaignPermission(store, reply, headers, campaignId, "plugin.configure");
    if (allowed !== true) return { ok: false, reply: allowed };
    const userId = requireUser(store, reply, headers);
    if (typeof userId !== "string") return { ok: false, reply: userId };
    const pluginGrant = findPluginGrant(store, campaignId, pluginId);
    const plugin = pluginRegistry.find(pluginId, pluginVersionFromGrant(pluginGrant));
    if (!plugin) return { ok: false, reply: notFound(reply, "Plugin not found") };
    if (!pluginGrant) return { ok: false, reply: forbidden(reply, "Plugin is not installed in this campaign") };
    if (!pluginCan(store, campaignId, plugin.id, "plugin.configure")) return { ok: false, reply: forbidden(reply, `Plugin ${plugin.id} lacks plugin.configure in this campaign`) };
    return { ok: true, userId, plugin };
  }

  app.get<{ Params: { campaignId: string; pluginId: string } }>("/api/v1/campaigns/:campaignId/plugins/:pluginId/storage", async (request, reply) => {
    const access = requirePluginStorageAccess(reply, request.headers, request.params.campaignId, request.params.pluginId);
    if (!access.ok) return access.reply;
    return pluginStorageEntries(store, request.params.campaignId, access.plugin.id).map(publicPluginStorageEntry);
  });

  app.get<{ Params: { campaignId: string; pluginId: string; key: string } }>("/api/v1/campaigns/:campaignId/plugins/:pluginId/storage/:key", async (request, reply) => {
    const access = requirePluginStorageAccess(reply, request.headers, request.params.campaignId, request.params.pluginId);
    if (!access.ok) return access.reply;
    const key = normalizePluginStorageKey(request.params.key);
    if (!key) return badRequest(reply, "Plugin storage key must be 1-80 characters of letters, numbers, dot, underscore, colon, or dash");
    const entry = pluginStorageEntries(store, request.params.campaignId, access.plugin.id).find((item) => item.key === key);
    return entry ? publicPluginStorageEntry(entry) : notFound(reply, "Plugin storage entry not found");
  });

  app.put<{ Params: { campaignId: string; pluginId: string; key: string }; Body: { value?: unknown; expectedUpdatedAt?: string; expectedCampaignUpdatedAt?: string } }>("/api/v1/campaigns/:campaignId/plugins/:pluginId/storage/:key", async (request, reply) => {
    const access = requirePluginStorageAccess(reply, request.headers, request.params.campaignId, request.params.pluginId);
    if (!access.ok) return access.reply;
    const key = normalizePluginStorageKey(request.params.key);
    if (!key) return badRequest(reply, "Plugin storage key must be 1-80 characters of letters, numbers, dot, underscore, colon, or dash");
    if (!isRecord(request.body)) return badRequest(reply, "Plugin storage body must be a JSON object");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Plugin storage changes require an Idempotency-Key header");
    const value = normalizePluginStorageValue(request.body.value);
    if (!value.ok) return badRequest(reply, value.error);
    const existing = pluginStorageEntries(store, request.params.campaignId, access.plugin.id).find((item) => item.key === key);
    const campaign = store.state.campaigns.find((candidate) => candidate.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const revision = requireExpectedRevision(reply, existing ? { resourceType: "plugin_storage", resourceId: existing.id, currentUpdatedAt: existing.updatedAt, expectedUpdatedAt: request.body.expectedUpdatedAt, current: publicPluginStorageEntry(existing), label: "Plugin storage entry" } : { resourceType: "campaign", resourceId: campaign.id, currentUpdatedAt: campaign.updatedAt, expectedUpdatedAt: request.body.expectedCampaignUpdatedAt, current: campaign, label: "Campaign" });
    if (revision !== true) return revision;
    const entry = upsertPluginStorageEntry(store, request.params.campaignId, access.plugin.id, key, value.value, "user", access.userId);
    if (!existing) campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
    store.state.auditLogs.push(createTimestamped("audit", { campaignId: request.params.campaignId, actorUserId: access.userId, actorType: "user" as const, action: "plugin.storageSet", targetType: "pluginStorage", targetId: entry.id, after: { pluginId: access.plugin.id, key, size: pluginStorageValueSize(entry.value) } }));
    store.save();
    return publicPluginStorageEntry(entry);
  });

  app.delete<{ Params: { campaignId: string; pluginId: string; key: string }; Querystring: { expectedUpdatedAt?: string } }>("/api/v1/campaigns/:campaignId/plugins/:pluginId/storage/:key", async (request, reply) => {
    const access = requirePluginStorageAccess(reply, request.headers, request.params.campaignId, request.params.pluginId);
    if (!access.ok) return access.reply;
    const key = normalizePluginStorageKey(request.params.key);
    if (!key) return badRequest(reply, "Plugin storage key must be 1-80 characters of letters, numbers, dot, underscore, colon, or dash");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Plugin storage deletion requires an Idempotency-Key header");
    const existing = pluginStorageEntries(store, request.params.campaignId, access.plugin.id).find((item) => item.key === key);
    if (existing) {
      const revision = requireExpectedRevision(reply, { resourceType: "plugin_storage", resourceId: existing.id, currentUpdatedAt: existing.updatedAt, expectedUpdatedAt: request.query.expectedUpdatedAt, current: publicPluginStorageEntry(existing), label: "Plugin storage entry" });
      if (revision !== true) return revision;
    }
    const deleted = deletePluginStorageEntry(store, request.params.campaignId, access.plugin.id, key);
    store.state.auditLogs.push(createTimestamped("audit", { campaignId: request.params.campaignId, actorUserId: access.userId, actorType: "user" as const, action: "plugin.storageDelete", targetType: "pluginStorage", targetId: deleted?.id, after: { pluginId: access.plugin.id, key, deleted: Boolean(deleted) } }));
    store.save();
    return { deleted: Boolean(deleted), key };
  });
}
