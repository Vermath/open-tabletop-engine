/** Plugin review, installation and registry sync. */
import { createTimestamped } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import {
  ensurePluginReview, normalizePluginReviewNotes, normalizePluginReviewStatus, pluginReviewKey, publicPluginCatalogInfo,
  publicPluginReviewInfo, updatePluginReview,
} from "./plugin-catalog.js";
import { adminPluginOperations, adminPluginReviewSnapshot, syncPluginRegistriesForRequest } from "./plugin-operations.js";
import { PluginPackageError, type PluginRuntimeRegistry } from "./plugin-runtime.js";
import {
  assertPluginRegistryRevision, assertPluginReviewRevision, pluginInstallAuditSummary, pluginRegistryRevision,
  withPluginRegistryMutationLock,
} from "./plugin-system-operator.js";
import { currentUserId, requireCampaignPermission, requireServerAdmin } from "./request-access.js";
import { DurableMutationCoordinator, runPhasedPluginRegistryMutation } from "./request-durability.js";
import { badRequest, forbidden, notFound } from "./route-errors.js";
import { opaqueHeaderText, optionalJsonObjectBody } from "./route-input.js";
import { appendServerAuditLog, type ServerAuditLogInput } from "./server-audit.js";
import type { StateStore } from "./store.js";

export interface AdminPluginRouteDependencies {
  store: StateStore;
  pluginRegistry: PluginRuntimeRegistry;
  appendReadAudit: (actorUserId: string, input: ServerAuditLogInput) => void;
  durableMutations: DurableMutationCoordinator;
}

export function registerAdminPluginRoutes(
  app: FastifyInstance,
  { store, pluginRegistry, appendReadAudit, durableMutations }: AdminPluginRouteDependencies,
): void {
  app.get("/api/v1/admin/plugins/reviews", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const reviewSnapshot = adminPluginReviewSnapshot(store, pluginRegistry);
    appendReadAudit(adminUserId, { action: "admin.pluginReviews.list", targetType: "plugin_review", after: { policy: reviewSnapshot.policy.mode, count: reviewSnapshot.plugins.length, totals: reviewSnapshot.totals } });
    return reviewSnapshot;
  });

  app.get("/api/v1/admin/plugins/operations", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const operations = adminPluginOperations(store, pluginRegistry);
    appendReadAudit(adminUserId, { action: "admin.pluginOperations.inspect", targetType: "plugin_operations", after: { totals: operations.totals, policy: operations.policy, actionRequired: operations.actionRequired, actionReasons: operations.actionReasons } });
    return operations;
  });

  app.post<{ Body: { registryUrl?: string; expectedRegistryRevision?: string } }>("/api/v1/admin/plugins/registry/sync", async (request, reply) => {
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Plugin registry synchronization requires an Idempotency-Key header");
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "Plugin registry sync body must be a JSON object");
    if (body.registryUrl !== undefined && typeof body.registryUrl !== "string") return badRequest(reply, "registryUrl must be a string");
    return withPluginRegistryMutationLock(pluginRegistry, async () => {
      const prepared = await runPhasedPluginRegistryMutation(request, store, durableMutations, () => {
        const adminUserId = requireServerAdmin(store, reply, request.headers);
        if (typeof adminUserId !== "string") return { response: adminUserId } as const;
        return {
          adminUserId,
          previousRegistryRevision: assertPluginRegistryRevision(pluginRegistry.listPackages(), body.expectedRegistryRevision),
        };
      });
      if ("response" in prepared) return prepared.response;
      const sync = await syncPluginRegistriesForRequest(pluginRegistry, body.registryUrl as string | undefined, reply);
      if (!sync) return sync;
      if ("statusCode" in sync) return sync;
      return runPhasedPluginRegistryMutation(request, store, durableMutations, () => {
        const registryRevision = pluginRegistryRevision(pluginRegistry.listPackages());
        appendServerAuditLog(store, prepared.adminUserId, { action: "admin.pluginRegistry.sync", targetType: "plugin_registry", before: { registryRevision: prepared.previousRegistryRevision }, after: { registryRevision, registries: sync.registries.map((registry) => ({ registryUrl: registry.registryUrl, imported: registry.imported.map((plugin) => `${plugin.id}@${plugin.version}`), errors: registry.errors })) } });
        return { ...sync, previousRegistryRevision: prepared.previousRegistryRevision, registryRevision };
      });
    });
  });

  app.patch<{ Params: { reviewKey: string }; Body: { status?: string; notes?: string; expectedUpdatedAt?: string } }>("/api/v1/admin/plugins/reviews/:reviewKey", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Plugin review changes require an Idempotency-Key header");
    const plugin = pluginRegistry.listPackages().find((item) => pluginReviewKey(item) === request.params.reviewKey);
    if (!plugin) return notFound(reply, "Plugin review target not found");
    const status = normalizePluginReviewStatus(request.body?.status);
    if (!status) return badRequest(reply, "Plugin review status must be pending, approved, or rejected");
    const notes = normalizePluginReviewNotes(request.body?.notes);
    if (notes === false) return badRequest(reply, "Plugin review notes must be 500 characters or less");
    const review = ensurePluginReview(store, plugin);
    assertPluginReviewRevision(review, request.body?.expectedUpdatedAt);
    const before = publicPluginReviewInfo(plugin, review);
    updatePluginReview(review, status, notes, adminUserId);
    const after = publicPluginReviewInfo(plugin, review);
    appendServerAuditLog(store, adminUserId, { action: "admin.pluginReview.update", targetType: "plugin_review", targetId: review.reviewKey, before, after });
    store.save();
    return after;
  });

  app.post<{ Body: { campaignId?: string; packagePath?: string } }>("/api/v1/plugins/install", async (request, reply) => {
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "Plugin install body must be a JSON object");
    if (body.campaignId !== undefined && typeof body.campaignId !== "string") return badRequest(reply, "campaignId must be a string");
    if (body.packagePath !== undefined && typeof body.packagePath !== "string") return badRequest(reply, "packagePath must be a string");
    const requestedCampaignId = body.campaignId as string | undefined;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Plugin package registration requires an Idempotency-Key header");
    if (!body.packagePath) return badRequest(reply, "Plugin packagePath is required");
    return withPluginRegistryMutationLock(pluginRegistry, async () => {
      const outcome = await runPhasedPluginRegistryMutation(request, store, durableMutations, () => {
        const campaignId = requestedCampaignId ?? store.state.members.find((member) => member.userId === currentUserId(store, request.headers))?.campaignId;
        if (!campaignId) return { response: forbidden(reply, "Plugin installation requires a campaign context") } as const;
        const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "plugin.install");
        if (allowed !== true) return { response: allowed } as const;
        const adminUserId = requireServerAdmin(store, reply, request.headers);
        if (typeof adminUserId !== "string") return { response: adminUserId } as const;
        try {
          const plugin = pluginRegistry.registerPackage(body.packagePath as string);
          store.state.auditLogs.push(createTimestamped("audit", { campaignId, actorUserId: adminUserId, actorType: "user" as const, action: "plugin.packageRegister", targetType: "plugin_package", targetId: plugin.id, after: pluginInstallAuditSummary(plugin) }));
          return { result: publicPluginCatalogInfo(plugin) } as const;
        } catch (error) {
          if (error instanceof PluginPackageError) return { response: badRequest(reply, error.loadErrors.join("; ")) } as const;
          throw error;
        }
      });
      return "response" in outcome ? outcome.response : outcome.result;
    });
  });

  app.post<{ Body: { campaignId?: string; registryUrl?: string; expectedRegistryRevision?: string } }>("/api/v1/plugins/registry/sync", async (request, reply) => {
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "Plugin registry sync body must be a JSON object");
    if (body.campaignId !== undefined && typeof body.campaignId !== "string") return badRequest(reply, "campaignId must be a string");
    if (body.registryUrl !== undefined && typeof body.registryUrl !== "string") return badRequest(reply, "registryUrl must be a string");
    const requestedCampaignId = body.campaignId as string | undefined;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Plugin registry synchronization requires an Idempotency-Key header");
    return withPluginRegistryMutationLock(pluginRegistry, async () => {
      const prepared = await runPhasedPluginRegistryMutation(request, store, durableMutations, () => {
        const campaignId = requestedCampaignId ?? store.state.members.find((member) => member.userId === currentUserId(store, request.headers))?.campaignId;
        if (!campaignId) return { response: forbidden(reply, "Plugin registry sync requires a campaign context") } as const;
        const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "plugin.install");
        if (allowed !== true) return { response: allowed } as const;
        const adminUserId = requireServerAdmin(store, reply, request.headers);
        if (typeof adminUserId !== "string") return { response: adminUserId } as const;
        return {
          campaignId,
          adminUserId,
          previousRegistryRevision: assertPluginRegistryRevision(pluginRegistry.listPackages(), body.expectedRegistryRevision),
        };
      });
      if ("response" in prepared) return prepared.response;
      const sync = await syncPluginRegistriesForRequest(pluginRegistry, body.registryUrl as string | undefined, reply);
      if (!sync) return sync;
      if ("statusCode" in sync) return sync;
      return runPhasedPluginRegistryMutation(request, store, durableMutations, () => {
        const registryRevision = pluginRegistryRevision(pluginRegistry.listPackages());
        store.state.auditLogs.push(createTimestamped("audit", { campaignId: prepared.campaignId, actorUserId: prepared.adminUserId, actorType: "user" as const, action: "plugin.registrySync", targetType: "plugin", before: { registryRevision: prepared.previousRegistryRevision }, after: { registryRevision, registries: sync.registries.map((registry) => ({ registryUrl: registry.registryUrl, imported: registry.imported.map((plugin) => `${plugin.id}@${plugin.version}`), errors: registry.errors })) } }));
        return { ...sync, previousRegistryRevision: prepared.previousRegistryRevision, registryRevision };
      });
    });
  });
}
