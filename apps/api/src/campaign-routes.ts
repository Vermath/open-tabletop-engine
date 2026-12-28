/** Campaign records, search, duplication and archives. */
import {
  appendSceneActivationHistory, type AuditLog, type Campaign, type CampaignArchive, type CampaignPresence, createEvent,
  createTimestamped, type EngineEvent, type JournalEntry, makeArchive, nowIso, type Scene, type MapAsset,
} from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID } from "@open-tabletop/system-sdk";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { CampaignCreateBody } from "./ai-threads.js";
import { flushStore, positiveInteger } from "./app-values.js";
import { ArchiveAssetRestoreError, type ArchiveAssetRestoreTransaction, restoreArchivedAssetFiles } from "./archive-asset-restore.js";
import {
  archiveForExportScope, archiveReferenceProtection, archiveWithRegeneratedIds, campaignArchiveCompatibilityNotes,
  CampaignArchiveExportSizeError, mergeArchive, normalizeCampaignArchiveExportOptions, rollbackCampaignArchiveImport,
  secureArchiveIdentityForImport, stateForArchiveMerge, withArchivedAssetFiles,
} from "./archive-operations.js";
import {
  assertCampaignArchiveStreamExportSize, CAMPAIGN_ARCHIVE_STREAM_CONTENT_TYPE, CampaignArchiveStreamError,
  createCampaignArchiveStream,
} from "./archive-stream.js";
import { archiveDestinationDigest } from "./archive-review.js";
import { checkAssetDestinations, readAssetFiles, reserveArchiveDestinations, reserveAssetResponse } from "./asset-reservations.js";
import { archiveActivationIssue, archiveCombatIssue } from "./archive-validation.js";
import { downloadDisposition } from "./asset-operations.js";
import type { AssetStorage } from "./asset-storage.js";
import {
  CampaignArchiveImportRecoveryError, previewCampaignArchiveImportRollback, publicCampaignArchiveImportOperation,
  rollbackCampaignArchiveImportOperation,
} from "./campaign-archive-import-recovery.js";
import { canCampaign } from "./campaign-record-access.js";
import {
  campaignDeletionAuditSummary, campaignLifecycleAuditSummary, campaignUpdateAuditSummary, preflightArchiveSystemDependencies,
  removeCampaignRecords, systemRequirementsForCampaign,
} from "./campaign-records.js";
import { campaignSearchResults, normalizeCampaignSearchTypes } from "./campaign-search.js";
import { buildCampaignSnapshot, characterOfferIsAuthorized } from "./campaign-snapshot.js";
import { broadcastCardDeckChanges } from "./card-deck-routes.js";
import { initialDeclarativeBinding } from "./declarative-system-host.js";
import { stageEmberVaultStarter } from "./demo-presentation.js";
import { migrateDnd5eSrdStoredArmorClassIntent } from "./dnd-armor-class-intent.js";
import { normalizedEncounterThreatSelections } from "./encounter-selections.js";
import {
  campaignPermissionTemplate, campaignPermissionTemplateGrants, campaignVisibility, organizationCampaigns,
} from "./organizations.js";
import type { PluginRuntimeRegistry } from "./plugin-runtime.js";
import { findRegisteredSystem } from "./registries.js";
import {
  campaignArchiveImportOperationUpdateAllowedForUser, currentUserId, organizationWorkspaceRecordForRequest,
  requireCampaignArchiveImportOperationUpdatePermission, requireCampaignPermission, requireCampaignPermissionForUser, requireUser,
} from "./request-access.js";
import {
  archiveImportAbortControllerSymbol, archiveImportAssetRestoreSymbol, archiveImportStateSnapshotSymbol,
  type EngineEventDispatchOptions,
} from "./request-durability.js";
import { type CampaignPatchBody, normalizeCampaignPatch } from "./request-patches.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, errorMessage, forbidden, notFound } from "./route-errors.js";
import { normalizeBoundedText, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { canExportLinkedSceneContent } from "./scene-payloads.js";
import type { TokenVisibilityCache } from "./scene-sight.js";
import { appendServerAuditLog } from "./server-audit.js";
import { boundCampaignSnapshotHistory } from "./snapshot-history.js";
import type { StateStore } from "./store.js";
import { hasSystemRuntimeCapability } from "./system-catalog.js";
import { type DurableMutationCoordinator, mutationAccessCheck, outsideWriter, runDurablePhase } from "./request-durability.js";
import { readWorkerExport, saveWorkerExport } from "./worker-export.js";
import { workerAuthorizationRequested } from "./worker-identity.js";
import { authorizePhasedWorkerDispatch } from "./worker-route-access.js";

export interface CampaignRouteDependencies {
  durableMutations: DurableMutationCoordinator;
  store: StateStore;
  assetStorage: AssetStorage;
  ingestVaultAsset: (target: StateStore, writer: Pick<AssetStorage, "put">, campaignId: string, sourceName: string, body: Buffer, kind: "demo" | "starter") => Promise<MapAsset>;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
  sendSceneRead: (reply: FastifyReply, userId: string, campaignId: string, read: (cache: TokenVisibilityCache) => object) => FastifyReply;
  pluginRegistry: PluginRuntimeRegistry;
  campaignPresence: (campaignId: string, viewerId: string) => CampaignPresence[];
  campaignArchiveStreamLimits: { maxMetadataBytes: number; maxAssetBytes: number; maxEmbeddedAssetBytes: number; maxAssetFiles: number };
}

export function registerCampaignRoutes(
  app: FastifyInstance,
  { store, durableMutations, assetStorage, ingestVaultAsset, broadcast, sendSceneRead, pluginRegistry, campaignPresence, campaignArchiveStreamLimits }: CampaignRouteDependencies,
): void {
  app.get("/api/v1/campaigns", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const workspace = organizationWorkspaceRecordForRequest(store, userId, request.headers);
    return organizationCampaigns(store, workspace.id, userId);
  });

  app.post<{ Body: CampaignCreateBody }>("/api/v1/campaigns", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Campaign creation requires an Idempotency-Key header");
    const workspace = organizationWorkspaceRecordForRequest(store, userId, request.headers);
    const body = request.body ?? {};
    const permissionTemplate = campaignPermissionTemplate(body.permissionTemplate ?? workspace.defaultPermissionTemplate);
    if (!permissionTemplate) return badRequest(reply, "Campaign permission template must be standard, player_authoring, ai_assisted, or assistant_ops");
    const campaign = createTimestamped("camp", { organizationId: workspace.id, ownerUserId: userId, name: body.name ?? "Untitled Campaign", description: body.description ?? "", defaultSystemId: normalizeNonEmptyString(body.defaultSystemId) ?? workspace.defaultSystemId, visibility: campaignVisibility(body.visibility, workspace.defaultCampaignVisibility) ?? workspace.defaultCampaignVisibility }) satisfies Campaign;
    const selectedSystem = findRegisteredSystem(store.state, campaign.defaultSystemId);
    if (!selectedSystem) return badRequest(reply, "Campaign defaultSystemId must reference an installed system");
    const systemBindings = initialDeclarativeBinding(store.state, selectedSystem.id, selectedSystem.version);
    if (systemBindings) Object.assign(campaign, { systemBindings });
    const member = createTimestamped("mem", { campaignId: campaign.id, userId, role: "owner" as const });
    const starterEvents: EngineEvent[] = [];
    if (body.starterAdventure === "ember-vault") {
      if (campaign.defaultSystemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Ember Vault requires the D&D 5.5e SRD rules system");
      // Request finalization rolls back staged files and domain records on failure or disconnect.
      const accessIsCurrent = mutationAccessCheck(request, store);
      const version = selectedSystem.version;
      const adventure = await outsideWriter(request, store, () =>
        stageEmberVaultStarter(assetStorage, campaign, userId, ingestVaultAsset, (transaction) => Reflect.set(request, archiveImportAssetRestoreSymbol, transaction)),
      { stageObjects: true });
      if (!accessIsCurrent()) return forbidden(reply, "Your workspace changed while preparing the adventure.");
      if (findRegisteredSystem(store.state, campaign.defaultSystemId)?.version !== version) {
        return reply.code(409).send({ error: "system_changed", message: "The rules system changed. Create the adventure again." });
      }
      adventure.publish(store);
      const { scene } = adventure;
      starterEvents.push(createEvent({ campaignId: campaign.id, type: "scene.created", targetId: scene.id, payload: scene }));
    } else if (body.starterContent === true) {
      const activatedAt = nowIso();
      const starterScene = createTimestamped("scn", { campaignId: campaign.id, name: "First Session", width: 1200, height: 800, gridType: "square" as const, gridSize: 50, active: true, sortOrder: 1, fog: [], fogHistory: [], walls: [], lights: [], annotations: [], metadata: {} }) satisfies Scene;
      appendSceneActivationHistory(starterScene, { activatedAt, activatedByUserId: userId, deactivatedSceneIds: [], source: "create" });
      const welcomeJournal = createTimestamped("jnl", { campaignId: campaign.id, title: "Running your first session", body: ["- Create characters from the party rail character creator.", "- Drop tokens on the board once the party is ready.", "- Plan an encounter from the Combat tab.", "- Award XP after the fight.", "- Generate a session recap from the Journal tab."].join("\n"), visibility: "public" as const, visibleToUserIds: [], visibleToActorIds: [], tags: ["welcome"], createdBy: userId, updatedBy: userId }) satisfies JournalEntry;
      const gmJournal = createTimestamped("jnl", { campaignId: campaign.id, title: "GM notes", body: "Keep session prep, secrets, and reminders here.", visibility: "gm_only" as const, visibleToUserIds: [], visibleToActorIds: [], tags: ["gm-notes"], createdBy: userId, updatedBy: userId }) satisfies JournalEntry;
      store.state.scenes.push(starterScene);
      store.state.journals.push(welcomeJournal, gmJournal);
      starterEvents.push(createEvent({ campaignId: campaign.id, type: "scene.created", targetId: starterScene.id, payload: starterScene }), createEvent({ campaignId: campaign.id, type: "journal.created", targetId: welcomeJournal.id, payload: welcomeJournal }), createEvent({ campaignId: campaign.id, type: "journal.created", targetId: gmJournal.id, payload: gmJournal }));
    }
    store.state.campaigns.push(campaign);
    store.state.members.push(member);
    store.state.permissionGrants.push(...campaignPermissionTemplateGrants(campaign.id, permissionTemplate.id));
    store.save();
    broadcast(createEvent({ campaignId: campaign.id, type: "campaign.member.joined", actorUserId: userId, targetId: campaign.id, payload: member }));
    for (const event of starterEvents) broadcast(event);
    return campaign;
  });

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    return campaign;
  });

  app.get<{ Params: { campaignId: string }; Querystring: { sceneId?: string; historyLimit?: string } }>("/api/v1/campaigns/:campaignId/snapshot", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    return sendSceneRead(reply, userId, campaign.id, (visibilityCache) => ({
      ...boundCampaignSnapshotHistory(buildCampaignSnapshot(store, userId, campaign, {
        sceneId: request.query.sceneId, assetStorage, pluginRegistry, visibilityCache,
      }), request.query.historyLimit),
      presences: campaignPresence(campaign.id, userId),
    }));
  });

  app.get<{ Params: { campaignId: string }; Querystring: { q?: string; types?: string; worldId?: string; limit?: string; offset?: string } }>("/api/v1/campaigns/:campaignId/search", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const query = request.query.q?.trim() ?? "";
    if (!query || query.length > 200) return badRequest(reply, "q must be 1-200 characters");
    const types = normalizeCampaignSearchTypes(request.query.types);
    if (!types.ok) return badRequest(reply, types.error);
    const worldId = request.query.worldId?.trim();
    if (worldId && (!canCampaign(store, userId, request.params.campaignId, "world.read") || !store.state.worlds.some((world) => world.id === worldId && world.campaignId === request.params.campaignId))) return notFound(reply, "World not found");
    const limit = request.query.limit === undefined ? 50 : positiveInteger(request.query.limit);
    if (!limit || limit > 100) return badRequest(reply, "limit must be an integer from 1 to 100");
    const offset = request.query.offset === undefined ? 0 : Number(request.query.offset);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10_000) return badRequest(reply, "offset must be an integer from 0 to 10000");
    return campaignSearchResults(store, userId, request.params.campaignId, query, types.value, worldId).slice(offset, offset + limit);
  });

  app.patch<{ Params: { campaignId: string }; Body: CampaignPatchBody }>("/api/v1/campaigns/:campaignId", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Campaign updates require an Idempotency-Key header");
    const revision = requireExpectedRevision(reply, { resourceType: "campaign", resourceId: campaign.id, currentUpdatedAt: campaign.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: campaign, label: "Campaign" });
    if (revision !== true) return revision;
    const normalized = normalizeCampaignPatch(store, request.body);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const userId = currentUserId(store, request.headers)!;
    const before = campaignUpdateAuditSummary(campaign);
    Object.assign(campaign, normalized.value, { updatedAt: nextRevisionTimestamp(campaign.updatedAt) });
    appendServerAuditLog(store, userId, { campaignId: campaign.id, action: "campaign.update", targetType: "campaign", targetId: campaign.id, before, after: campaignUpdateAuditSummary(campaign) });
    store.save();
    broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    return campaign;
  });

  app.post<{ Params: { campaignId: string }; Body: { name?: unknown; expectedUpdatedAt?: unknown } }>("/api/v1/campaigns/:campaignId/duplicate", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Campaign duplication requires an Idempotency-Key header");
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const source = store.state.campaigns.find((campaign) => campaign.id === request.params.campaignId);
    if (!source) return notFound(reply, "Campaign not found");
    const revision = requireExpectedRevision(reply, { resourceType: "campaign", resourceId: source.id, currentUpdatedAt: source.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: source, label: "Campaign" });
    if (revision !== true) return revision;
    const requestedName = request.body?.name === undefined ? undefined : normalizeBoundedText(request.body.name, 160);
    if (request.body?.name !== undefined && !requestedName) return badRequest(reply, "Campaign copy name must be 1-160 characters");
    const workspace = organizationWorkspaceRecordForRequest(store, userId, request.headers);
    const original = structuredClone(makeArchive(store.state, source.id));
    const accessIsCurrent = mutationAccessCheck(request, store);
    const sourceIds = new Set([source.id]);
    const snapshot = archiveDestinationDigest(store.state, original, sourceIds);
    const unchanged = () => accessIsCurrent() && canExportLinkedSceneContent(store, userId, original) &&
      snapshot === archiveDestinationDigest(store.state, original, sourceIds);
    let archive: CampaignArchive;
    try {
      if (!canExportLinkedSceneContent(store, userId, original)) return forbidden(reply, "Copying requires access to all included campaign records. Ask your GM to make the copy.");
      const activationIssue = archiveActivationIssue(original.data.scenes) ?? archiveCombatIssue(original.data.combats);
      if (activationIssue) return badRequest(reply, activationIssue);
      checkAssetDestinations(store, original.data.assets.map((asset) => asset.id));
      archive = await outsideWriter(request, store, () => readAssetFiles(store, original.data.assets.map((asset) => asset.id),
        () => withArchivedAssetFiles(original, assetStorage)));
      if (!unchanged()) return conflict(reply, "The source changed while copying files. Review the campaign again.");
    } catch (error) {
      if (error instanceof CampaignArchiveExportSizeError) return reply.code(413).send({ error: "campaign_archive_too_large", message: error.message });
      throw error;
    }
    archive.manifest.systemRequirements = systemRequirementsForCampaign(store, source.id);
    const authorizedSourceOffers = new Set(store.state.actors.filter((actor) => actor.campaignId === source.id && characterOfferIsAuthorized(store, actor)).map((actor) => actor.id));
    const regenerated = archiveWithRegeneratedIds(archive, { userId, organizationId: workspace.id, authorizedSourceOffers });
    const portable = secureArchiveIdentityForImport(store.state, regenerated, { userId, organizationId: workspace.id });
    const copiedCampaign = portable.data.campaigns[0];
    if (!copiedCampaign) return badRequest(reply, "Campaign archive did not contain a campaign record");
    copiedCampaign.name = requestedName ?? `${source.name} Copy`;
    portable.manifest.name = copiedCampaign.name;
    const references = archiveReferenceProtection(store.state, portable, { requireResolvedReferences: true, hasSystemRuntimeCapability, normalizedEncounterThreatSelections });
    if (!references.ok) return badRequest(reply, references.error);
    preflightArchiveSystemDependencies(store.state, portable);
    const abortController = new AbortController();
    Reflect.set(request, archiveImportAbortControllerSymbol, abortController);
    let assetRestore: ArchiveAssetRestoreTransaction;
    try {
      reserveArchiveDestinations(store, request, (portable.files ?? []).map((file) => file.assetId));
      assetRestore = await outsideWriter(request, store, () => restoreArchivedAssetFiles(assetStorage, portable, {
        signal: abortController.signal, onTransaction: (transaction) => Reflect.set(request, archiveImportAssetRestoreSymbol, transaction),
      }), { stageObjects: true });
      if (!unchanged()) return conflict(reply, "The source changed while copying files. Review the campaign again.");
      preflightArchiveSystemDependencies(store.state, portable);
    } catch (error) {
      if (error instanceof ArchiveAssetRestoreError) return badRequest(reply, `Campaign copy asset restore failed: ${errorMessage(error)}`);
      throw error;
    }
    Reflect.set(request, archiveImportAssetRestoreSymbol, assetRestore);
    // Build the duplicate off to the side; keep the current state object as the
    // compensation root instead of cloning the entire repository twice.
    const before = store.state;
    Reflect.set(request, archiveImportStateSnapshotSymbol, before);
    try {
      const nextState = stateForArchiveMerge(store.state, portable);
      const counts = mergeArchive(nextState, portable);
      migrateDnd5eSrdStoredArmorClassIntent(nextState, { initiatedByUserId: userId });
      nextState.auditLogs.push(createTimestamped("audit", { campaignId: copiedCampaign.id, actorUserId: userId, actorType: "user" as const, action: "campaign.duplicate", targetType: "campaign", targetId: copiedCampaign.id, after: { sourceCampaignId: source.id, assetFiles: assetRestore.restoredFiles, recordCount: Object.values(counts).reduce((total, count) => total + count, 0) } }) satisfies AuditLog);
      store.replace(nextState);
      // Idempotency onSend persists the state and replay record atomically.
      // The durable finalizer commits staged asset objects only after that save.
      return reply.code(201).send({ campaign: copiedCampaign, counts, assetFiles: assetRestore.restoredFiles });
    } catch (error) {
      return rollbackCampaignArchiveImport(store, before, assetRestore, error);
    }
  });

  app.post<{ Params: { campaignId: string }; Body: { reason?: string } }>("/api/v1/campaigns/:campaignId/archive", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const before = campaignLifecycleAuditSummary(campaign);
    campaign.archivedAt = nowIso();
    campaign.archivedByUserId = userId;
    campaign.updatedAt = campaign.archivedAt;
    appendServerAuditLog(store, userId, { campaignId: campaign.id, action: "campaign.archive", targetType: "campaign", targetId: campaign.id, before, after: { ...campaignLifecycleAuditSummary(campaign), reason: request.body?.reason?.trim().slice(0, 160) } });
    store.save();
    broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    return campaign;
  });

  app.post<{ Params: { campaignId: string }; Body: { reason?: string } }>("/api/v1/campaigns/:campaignId/restore", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const before = campaignLifecycleAuditSummary(campaign);
    campaign.archivedAt = undefined;
    campaign.archivedByUserId = undefined;
    campaign.restoredAt = nowIso();
    campaign.restoredByUserId = userId;
    campaign.updatedAt = campaign.restoredAt;
    appendServerAuditLog(store, userId, { campaignId: campaign.id, action: "campaign.restore", targetType: "campaign", targetId: campaign.id, before, after: { ...campaignLifecycleAuditSummary(campaign), reason: request.body?.reason?.trim().slice(0, 160) } });
    store.save();
    broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    return campaign;
  });

  const retiredFiles = new WeakMap<FastifyRequest, MapAsset[]>();
  const pendingDeletes = new Set<Promise<void>>();
  app.addHook("onClose", async () => { await Promise.all(pendingDeletes); });
  app.delete<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId", {
    onResponse: async (request, reply) => {
      const files = retiredFiles.get(request);
      if (reply.statusCode >= 400 || !files?.length) return;
      const task = (async () => {
        for (const asset of files) {
          if (asset.storage?.provider !== assetStorage.provider) continue;
          try { await assetStorage.delete(asset); }
          catch { app.log.warn({ assetId: asset.id }, "Unable to dispose of retired export or import recovery file"); }
        }
      })();
      pendingDeletes.add(task);
      void task.finally(() => pendingDeletes.delete(task));
    },
  }, async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.delete");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const index = store.state.campaigns.findIndex((item) => item.id === request.params.campaignId);
    if (index < 0) return notFound(reply, "Campaign not found");
    const deleted = store.state.campaigns[index]!;
    const auditSummary = campaignDeletionAuditSummary(store, deleted);
    retiredFiles.set(request, removeCampaignRecords(store, deleted.id));
    appendServerAuditLog(store, userId, { campaignId: deleted.id, action: "campaign.delete", targetType: "campaign", targetId: deleted.id, before: auditSummary, after: { deleted: true } });
    store.save();
    return deleted;
  });

  app.get<{ Params: { campaignId: string }; Querystring: { scope?: string; scopeId?: string; collections?: string; version?: string; redaction?: string; jobId?: string } }>("/api/v1/campaigns/:campaignId/export", async (request, reply) => {
    let delivery: { jobId: string; leaseRevision: number } | undefined;
    if (workerAuthorizationRequested(request.headers)) {
      const authorization = await authorizePhasedWorkerDispatch(store, durableMutations, request, reply, { method: "GET", path: request.url });
      if (!authorization.ok) return authorization.response;
      if (request.headers["x-otte-export-delivery"] === "artifact") {
        delivery = { jobId: authorization.execution.job.id, leaseRevision: authorization.execution.job.leaseRevision! };
      }
    } else {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
      if (allowed !== true) return allowed;
      if (request.query.jobId !== undefined) {
        if (typeof request.query.jobId !== "string" || Object.keys(request.query).length !== 1) return badRequest(reply, "Expected only an export job ID");
        const userId = currentUserId(store, request.headers)!;
        const saved = await readWorkerExport(store, assetStorage, request.query.jobId, request.params.campaignId, userId);
        if (!saved || currentUserId(store, request.headers) !== userId) return notFound(reply, "Export unavailable");
        const stillAllowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
        if (stillAllowed !== true) return stillAllowed;
        if (!canExportLinkedSceneContent(store, userId, saved)) return forbidden(reply, "Archive contains restricted campaign content");
        return reply.header("Cache-Control", "private, no-store").send(saved);
      }
    }
    const exportOptions = normalizeCampaignArchiveExportOptions(request.query);
    if (!exportOptions.ok) return badRequest(reply, exportOptions.error);
    const capture = () => {
      flushStore(store);
      const archive = makeArchive(store.state, request.params.campaignId);
      archive.manifest.systemRequirements = systemRequirementsForCampaign(store, request.params.campaignId);
      return archive;
    };
    let archive = delivery ? await durableMutations.runExclusive(capture, request) : capture();
    const scoped = archiveForExportScope(archive, exportOptions.value);
    if (!scoped.ok) return scoped.notFound ? notFound(reply, scoped.error) : badRequest(reply, scoped.error);
    archive = scoped.archive;
    archive.manifest.exportScope = exportOptions.value.scope;
    archive.manifest.exportScopeId = exportOptions.value.scopeId;
    archive.manifest.exportCollections = exportOptions.value.collections;
    archive.manifest.dependencyWarnings = scoped.dependencyWarnings;
    archive.manifest.redactionMode = exportOptions.value.redaction;
    archive.manifest.compatibilityNotes = campaignArchiveCompatibilityNotes(exportOptions.value);
    if (!workerAuthorizationRequested(request.headers) && !canExportLinkedSceneContent(store, currentUserId(store, request.headers)!, archive)) return forbidden(reply, "Archive contains restricted campaign content");
    try {
      const complete = await readAssetFiles(store, archive.data.assets.map((asset) => asset.id),
        () => withArchivedAssetFiles(archive, assetStorage));
      if (!delivery) return complete;
      const saved = await saveWorkerExport(store, assetStorage, delivery.jobId, delivery.leaseRevision, complete,
        (operation) => runDurablePhase(request, store, durableMutations, operation));
      return saved ?? forbidden(reply, "Export lease expired");
    } catch (error) {
      if (error instanceof CampaignArchiveExportSizeError) {
        return reply.code(413).send({ error: "campaign_archive_too_large", message: error.message });
      }
      throw error;
    }
  });

  app.get<{ Params: { campaignId: string }; Querystring: { scope?: string; scopeId?: string; collections?: string; version?: string; redaction?: string } }>("/api/v1/campaigns/:campaignId/export/stream", async (request, reply) => {
    if (workerAuthorizationRequested(request.headers)) {
      const authorization = await authorizePhasedWorkerDispatch(store, durableMutations, request, reply, { method: "GET", path: request.url });
      if (!authorization.ok) return authorization.response;
    } else {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
      if (allowed !== true) return allowed;
    }
    const exportOptions = normalizeCampaignArchiveExportOptions(request.query);
    if (!exportOptions.ok) return badRequest(reply, exportOptions.error);
    flushStore(store);
    let archive = makeArchive(store.state, request.params.campaignId);
    archive.manifest.systemRequirements = systemRequirementsForCampaign(store, request.params.campaignId);
    const scoped = archiveForExportScope(archive, exportOptions.value);
    if (!scoped.ok) return scoped.notFound ? notFound(reply, scoped.error) : badRequest(reply, scoped.error);
    archive = scoped.archive;
    archive.manifest.exportScope = exportOptions.value.scope;
    archive.manifest.exportScopeId = exportOptions.value.scopeId;
    archive.manifest.exportCollections = exportOptions.value.collections;
    archive.manifest.dependencyWarnings = scoped.dependencyWarnings;
    archive.manifest.redactionMode = exportOptions.value.redaction;
    archive.manifest.compatibilityNotes = campaignArchiveCompatibilityNotes(exportOptions.value);
    if (!workerAuthorizationRequested(request.headers) && !canExportLinkedSceneContent(store, currentUserId(store, request.headers)!, archive)) return forbidden(reply, "Archive contains restricted campaign content");
    try {
      assertCampaignArchiveStreamExportSize(archive, campaignArchiveStreamLimits);
    } catch (error) {
      if (error instanceof CampaignArchiveStreamError) {
        return reply.code(error.statusCode).send({ error: error.code, message: error.message });
      }
      throw error;
    }
    reserveAssetResponse(store, archive.data.assets.map((asset) => asset.id), reply);
    if (!assetStorage.stream) return reply.code(503).send({
      error: "campaign_archive_streaming_unavailable",
      message: "The configured asset provider does not support bounded campaign archive streaming",
    });
    const disposition = downloadDisposition(`${archive.manifest.name || request.params.campaignId}.ottx`);
    return reply
      .type(CAMPAIGN_ARCHIVE_STREAM_CONTENT_TYPE)
      .header("content-disposition", disposition)
      .header("cache-control", "private, no-store")
      .send(createCampaignArchiveStream(archive, assetStorage, campaignArchiveStreamLimits));
  });

  app.get<{ Params: { campaignId: string }; Querystring: { status?: string } }>("/api/v1/campaigns/:campaignId/archive-import-operations", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const status = request.query.status;
    if (status && status !== "applied" && status !== "partially_rolled_back" && status !== "rolled_back") return badRequest(reply, "Unsupported archive import operation status");
    return {
      items: store.state.campaignArchiveImportOperations
        .filter((operation) => operation.campaignIds.includes(request.params.campaignId) && campaignArchiveImportOperationUpdateAllowedForUser(store, request.headers, userId, operation.campaignIds) && (!status || operation.status === status))
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .slice(0, 100)
        .map(publicCampaignArchiveImportOperation),
    };
  });

  app.get<{ Params: { campaignId: string; operationId: string } }>("/api/v1/campaigns/:campaignId/archive-import-operations/:operationId/preview", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const operation = store.state.campaignArchiveImportOperations.find((candidate) => candidate.id === request.params.operationId && candidate.campaignIds.includes(request.params.campaignId));
    if (!operation) return notFound(reply, "Archive import operation not found");
    const operationAllowed = requireCampaignArchiveImportOperationUpdatePermission(store, reply, request.headers, userId, operation.campaignIds);
    if (operationAllowed !== true) return operationAllowed;
    return previewCampaignArchiveImportRollback(store.state, assetStorage, operation);
  });

  app.post<{ Params: { campaignId: string; operationId: string }; Body: { expectedUpdatedAt?: unknown; confirmOperationId?: unknown } }>("/api/v1/campaigns/:campaignId/archive-import-operations/:operationId/rollback", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Archive import rollback requires an Idempotency-Key header");
    if (request.body?.confirmOperationId !== request.params.operationId) return badRequest(reply, "Archive import rollback confirmation must match the operation id");
    const campaign = store.state.campaigns.find((candidate) => candidate.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const revision = requireExpectedRevision(reply, {
      resourceType: "campaign",
      resourceId: campaign.id,
      currentUpdatedAt: campaign.updatedAt,
      expectedUpdatedAt: request.body?.expectedUpdatedAt,
      current: campaign,
      label: "Campaign archive import rollback",
    });
    if (revision !== true) return revision;
    // A rollback restores every campaign the import touched, so the caller must be able to update all of them.
    const operation = store.state.campaignArchiveImportOperations.find((candidate) => candidate.id === request.params.operationId && candidate.campaignIds.includes(request.params.campaignId));
    const operationAllowed = operation ? requireCampaignArchiveImportOperationUpdatePermission(store, reply, request.headers, userId, operation.campaignIds) : true;
    if (operationAllowed !== true) return operationAllowed;
    try {
      const previousDecks = store.state.cardDecks;
      const result = await rollbackCampaignArchiveImportOperation({ store, assetStorage, operationId: request.params.operationId, campaignId: campaign.id, userId });
      broadcastCardDeckChanges(previousDecks, store.state.cardDecks, userId, broadcast);
      return result;
    } catch (error) {
      if (error instanceof CampaignArchiveImportRecoveryError) return reply.code(error.statusCode).send({ error: error.code });
      throw error;
    }
  });
}
