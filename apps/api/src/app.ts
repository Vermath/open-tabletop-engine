import { MissingDiceBindingError } from "@open-tabletop/dice-engine";
import { sessionForUser } from "./session-privacy.js";
import { combatActionPayloadForUser } from "./combat-action-projection.js";
import { registerActorProgressionRoutes } from "./actor-progression-routes.js";
import { registerSpellPreparationRoutes } from "./spell-preparation-routes.js";
import { registerControlledCreatureRoutes } from "./controlled-creature-routes.js";
import { registerCharacterReviewRoutes } from "./character-review-routes.js";
import { registerBoardArtRoutes } from "./board-art-routes.js";
import { registerActorCompendiumRoutes } from "./actor-compendium-routes.js";
import { registerActorConditionRoutes } from "./actor-condition-routes.js";
import { registerDndHomebrewRoutes } from "./dnd-homebrew-routes.js";
import { registerRulebookRoutes } from "./rulebook-routes.js";
import { createBookReader } from "./book-reader.js";
import { registerBookReadingRoutes } from "./book-reading-routes.js";
import { createBeyondCopier } from "./beyond-copies.js";
import { registerBeyondRoutes, registerBeyondUploadPreparation } from "./beyond-routes.js";
import { registerCompendiumRoutes, registerCustomContentRoutes } from "./compendium-routes.js";
import { campaignActorOwnerUserId } from "./system-actor-access.js";
import { registerSystemRoutes, registerSystemInstallRoutes } from "./system-routes.js";
import { registerCharacterPlanRoutes } from "./character-plan-routes.js";
import { registerCharacterRoutes, registerCharacterImportRoutes } from "./character-routes.js";
import { registerCharacterManagementRoutes } from "./character-management-routes.js";
import { registerDetectionRoutes } from "./detection-routes.js";
import { registerStrikeDefenseRoutes } from "./strike-defense-routes.js";
import { registerPartyRestRoutes } from "./party-rest-routes.js";
import { systemSheetForStore, systemQuickRollsForStore } from "./actor-runtime.js";
import { configuredBrowserOrigins, requestBrowserOrigins } from "./request-origin.js";
import { registerAdminAuthRoutes } from "./admin-auth-routes.js";
import { cloneCompendiumProvenance, isDndCustomContentItem, dndCustomContentPayload } from "./campaign-compendium.js";
import { registerDndInventoryRoutes } from "./dnd-inventory-routes.js";
import { registerEncounterRewardRoutes } from "./encounter-reward-routes.js";
import { registerDndLootRoutes } from "./dnd-loot-routes.js";
import { registerEncounterRoutes } from "./encounter-routes.js";
import { normalizedEncounterThreatSelections } from "./encounter-selections.js";
import { validateEncounterStaging } from "./encounter-staging.js";
import { UnsupportedSystemCapabilityError, hasSystemRuntimeCapability } from "./system-catalog.js";
import { registerAdminAuditRoutes } from "./admin-audit-routes.js";
import { registerAdminSystemRoutes } from "./admin-system-routes.js";
import { envText } from "./runtime-settings.js";
import { createStorageBackupScheduler } from "./storage-backup-scheduler.js";
import { registerAdminStorageRoutes } from "./admin-storage-routes.js";
import type { AdminRouteDependencies } from "./admin-route-types.js";
import { type WorkerJobExecution, appendWorkerAuditLog, authorizeWorkerDispatchRoute, authorizePhasedWorkerDispatch } from "./worker-route-access.js";
import { registerAdminJobRoutes } from "./admin-job-routes.js";
import { registerDiceRoutes, registerDiceMacroRoutes } from "./dice-routes.js";
import { registerRollableTableRoutes } from "./rollable-table-routes.js";
import { registerChatRoutes } from "./chat-routes.js";
import { registerJournalRoutes } from "./journal-routes.js";
import { registerHandoutRoutes } from "./handout-routes.js";
import {
  actorItems, canCampaign, canReadSceneRecord, readableScenesForUser, campaignIdForScene, canReadActorPrivateData,
  actorPayloadForUser, canReadHandout, canReadJournalEntry, canReadChatMessage,
} from "./campaign-record-access.js";
import { registerAudioRoutes } from "./audio-routes.js";
import { registerCampaignWorldRoutes } from "./campaign-world-routes.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { cloneRecord, hashStableJson } from "./stable-json.js";
import { badRequest, unauthorized, forbidden, notFound, conflict, errorMessage } from "./route-errors.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { type ServerAuditLogInput, appendServerAuditLog } from "./server-audit.js";
import { registerDiceFairnessRoutes } from "./dice-fairness-routes.js";
import { maintenanceSchedule } from "./maintenance-schedule.js";
import { registerPushNotificationRoutes } from "./push-notification-routes.js";
import { createPushNotifier } from "./push-notifier.js";
import type { PushTransport } from "./web-push.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { registerCompendiumPlacementRoutes } from "./compendium-placement-routes.js";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import { type AiBoardCaptureResult, type AiProvider } from "@open-tabletop/ai-core";
import { apiVersion, apiVersionHeader, openApiSpec, type PresentContentRequest } from "@open-tabletop/api-contracts";
import { stopLocalCodexAppServers } from "@open-tabletop/codex-app-server-provider";
import {
  createEvent, createId, createTimestamped, nowIso, proposalHistoryEntry, type Actor, type AiThread, type AuditLog,
  type CampaignPresence, type ChatMessage, type EncounterMonsterPlacementBatchInput, type EncounterMonsterPlacementBatchResult,
  type EncounterMonsterPlacementResult, type EngineEvent, type EngineState, type Proposal, type ProposalChange,
  type RealtimePresenceEnvelope, type Scene, type Token, type TokenLayer,
} from "@open-tabletop/core";
import { WEB_API_COMPATIBILITY_VERSION } from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, dnd5eSrdEncounterThreat, dnd5eSrdMonsterActorData } from "@open-tabletop/system-sdk";
import { dnd5eCustomMonsterActorData } from "@open-tabletop/system-sdk";
import type {
  CampaignWebhookDelivery, CampaignWebhookEnvelopeV1, CampaignWebhookEventType, CampaignWebhookSubscription,
} from "@open-tabletop/core";
import Fastify,{ type FastifyInstance,type FastifyReply,type FastifyRequest } from "fastify";
import { createAssetStorage, type AssetStorage } from "./asset-storage.js";
import { runtimeApiBuildFingerprint } from "./build-fingerprint.js";
import { mapVideoLimits } from "@open-tabletop/core";
import { starterRenditions } from "./starter-renditions.js";
import {
  ArchiveAssetRestoreError, restoreArchivedAssetFiles, restoreStagedArchivedAssetFiles, type ArchiveAssetRestoreTransaction,
} from "./archive-asset-restore.js";
import { registerDndMonsterVariantRoutes } from "./dnd-monster-variant-routes.js";
import type { CampaignArchiveReviewOptions } from "@open-tabletop/api-contracts";
import { checkArchiveReview } from "./archive-review.js";
import {
  campaignArchiveAssetMaxFiles, campaignArchiveEmbeddedAssetMaxBytes, campaignArchiveImportMaxBytes, validateCampaignArchiveShape,
} from "./archive-validation.js";
import {
  CAMPAIGN_ARCHIVE_STREAM_CONTENT_TYPE, ParsedCampaignArchiveStream, isParsedCampaignArchiveStream, parseCampaignArchiveStream,
} from "./archive-stream.js";
import { extractPdfTextPages, type PdfTextExtractor } from "./pdf-content-import.js";
import {
  loadPluginRegistry, pluginPackageIdentityChecksum, type LoadedPlugin, type PluginChatCommandResult,
  type PluginCommandTokenContext, type PluginRuntimeRegistry,
} from "./plugin-runtime.js";
import { findRegisteredSystem } from "./registries.js";
import { DeclarativeArchiveDependencyError } from "./declarative-system-archive.js";
import { DeclarativeRuntimeError } from "./declarative-system-runtime.js";
import { DeclarativeSystemStateError } from "./declarative-system-state.js";
import { advanceImportedDeclarativeBindingRevisions } from "./declarative-system-host.js";
import { PRESENTATION_TTL_MS, type RealtimePresentation } from "@open-tabletop/core";
import { RealtimeHub, type RealtimeClient } from "./realtime.js";
import { TableCalls } from "./table-calls.js";
import { tableCallConfig } from "./table-call-config.js";
import { deliverMoment, freezeMoment, type ShowMoment } from "./map-moments.js";
import { receiveTableSignal } from "./table-signals.js";
import { createRequestLoggerOptions, type RequestLogStream } from "./request-logging.js";
import { FileStateStore, MemoryStateStore, claimFreshDemoState, createStoreDisposer, demoSeedEnabled, type StateStore } from "./store.js";
import { seedDemoPresentation } from "./demo-presentation.js";
import { stageNewAssets } from "./asset-staging.js";
import { linkEncounterToLiveSession, resolveSingleLiveCampaignSession } from "./encounter-session-link.js";
import { authenticateWorkerPrincipal, workerAuthorizationRequested, workerIdentityRuntimePosture } from "./worker-identity.js";
import { registerAdminIdentityRoutes } from "./admin-identity-routes.js";
import { registerAdminRetentionRoutes } from "./admin-retention-routes.js";
import { registerAdminAssetRoutes } from "./admin-asset-routes.js";
import { registerScimRoutes } from "./scim-routes.js";
import { PluginOperatorMutationError } from "./plugin-system-operator.js";
import { installationAiPolicy } from "./ai-safety.js";
import { migrateDnd5eSrdStoredArmorClassIntent } from "./dnd-armor-class-intent.js";
import { campaignWebhookEnvelope, createCampaignWebhookTransport, type CampaignWebhookTransport } from "./campaign-webhooks.js";
import { registerCalculationOverrideRoutes } from "./calculation-override-routes.js";
import { createAssetCleanupScheduler, scanUploadedAsset } from "./asset-operations.js";
import { createAssetReadAudit } from "./asset-read-audit.js";
import {
  archiveForImportScope, archiveImportDependencyWarnings, archiveReferenceProtection, archiveWithRegeneratedIds,
  archiveWithoutConflicts, campaignIdsForArchiveConflicts, checksumForBuffer, countArchiveRecords, existingArchiveCampaignIds,
  findArchiveConflicts, isArchiveImportMode, isArchiveImportScope, isSupportedArchiveVersion, mergeArchive,
  normalizeArchiveForImport, normalizeArchiveImportCollections, rollbackCampaignArchiveImport, secureArchiveIdentityForImport,
  stateForArchiveMerge,
} from "./archive-operations.js";
import {
  createCampaignArchiveImportOperation, deleteCampaignArchiveImportInverseObjects, prepareCampaignArchiveImportAssetSteps,
  publicCampaignArchiveImportOperation, withCampaignArchiveImportRecoveryCleanup,
} from "./campaign-archive-import-recovery.js";
import { boundCampaignSnapshotHistory } from "./snapshot-history.js";
import { registerPlayerPreviewRoutes } from "./player-preview-routes.js";
import { registerTableDisplayRoutes } from "./table-display-routes.js";
import { registerCallEmbedRoutes } from "./call-embed.js";
import { registerOpenApiRuntimeValidation } from "./openapi-runtime-validation.js";
import { registerSceneDelegationRoutes } from "./scene-delegation-routes.js";
import { exceedsSceneVisionBudget, SceneVisionBudgetError } from "./scene-vision-budget.js";
import { registerUniversalVttImportRoute } from "./universal-vtt-import.js";
import { registerPageClipRoutes } from "./page-clip-routes.js";
import { registerCharacterArtRoutes } from "./character-art-routes.js";
import { registerLibraryCopyRoutes } from "./library-copy-routes.js";
import type { ImageImportDependencies } from "./asset-upload.js";
import { registerAreaSpellRoutes } from "./area-spell-routes.js";
import { registerCombatZoneRoutes } from "./combat-zone-routes.js";
import { registerOpportunityAttackRoutes } from "./opportunity-attack-routes.js";
import type { RulesTokenVisibility } from "./rules-review-seat.js";
import { registerPartyRollRoutes } from "./party-roll-routes.js";
import {
  findPluginGrant, pluginCan, pluginCoreCompatibilityBlock, pluginGrantIdentityBlock, pluginReviewInstallBlock,
  pluginTrustErrorMessage, pluginVersionFromGrant,
} from "./plugin-catalog.js";
import { pluginStorageProposalChanges, pluginStorageSnapshot } from "./plugin-storage.js";
import { registerCampaignPluginRoutes } from "./campaign-plugin-routes.js";
import { installationIsCurrent, installationRevision, pluginEventRecipients, pluginProposalStamp } from "./plugin-installation-guards.js";
import { registerTableRulesRoutes } from "./table-rules-routes.js";
import { registerTableToolsRoutes } from "./table-tools-routes.js";
import type { DeckFaceCache } from "./card-deck.js";
import { broadcastCardDeckChanges, registerCardDeckRoutes } from "./card-deck-routes.js";
import { registerCampaignSessionRoutes } from "./campaign-session-routes.js";
import { registerCampaignWebhookRoutes } from "./campaign-webhook-routes.js";
import {
  CAMPAIGN_WEBHOOK_QUEUE_MAX_PENDING_DELIVERIES, CAMPAIGN_WEBHOOK_SUBSCRIPTION_LIMIT_PER_CAMPAIGN, createCampaignWebhookDelivery,
  pruneCampaignWebhookLedgers,
} from "./campaign-webhook-ledger.js";
import { cookieSessionMutationOrigin, sessionCredentialFromRequest, urlSessionTokenDiagnostic } from "./session-transport-auth.js";
import { BoundedPasswordVerifier, LoginAttemptThrottle } from "./auth-security.js";
import { OperationsObservability, operationsMetricsEnabled } from "./operations-observability.js";
import { memoryForScene } from "./scene-memory.js";
import { withoutDoorActions } from "./door-offers.js";
import { canRestoreTokenFaces } from "./token-faces.js";
import { mapPinAccessMayChange } from "./scene-map-pins.js";
import { finiteNumberFromUnknown, flushStore, headerValue, integerFromUnknown, responsePayloadErrorCode } from "./app-values.js";
import {
  activeOrganizationIdForUser, appendAuthLoginFailureAudit, authenticationClientIp, currentUserId,
  currentUserIdWithoutSessionTouch, findSessionFromCredential, isActiveUserId, isServerAdminUser, legacyUserHeaderAuditScopes,
  loginThrottleDecisionSymbol, operationsRequestStartedAtSymbol, organizationWorkspaceRecordForRequest, permissionsForUser,
  realtimeClientAuthorizationIsCurrent, requireCampaignActiveOrganization, requireCampaignPermission,
  requireCampaignPermissionForUser, requireScenePermission, requireServerAdmin, requireTableDisplayAccess, requireUser,
  workerExecutionUserId,
} from "./request-access.js";
import { normalizeTokenLayerPatch, tokenLayer } from "./request-patches.js";
import {
  canMoveToken, canReadHiddenTokens, createCreatureSight, createSceneReadCache, createTokenVisibilityCache, detectionOwnerSight,
  isTokenVisibleToUser, mapCastAudience, type TokenVisibilityCache, visibleTokensForUser,
  visionSnapshotForUser,
} from "./scene-sight.js";
import { movementContextForUser } from "./movement-context.js";
import { canReadAssetRecord, stageUploadedMapAsset, reusableUploadedAsset, validTokenArt } from "./asset-records.js";
import {
  activateSceneForCampaignSession, captureSceneEditSnapshot, projectSceneResponseForUser, reviewArchiveScenes,
  scenePayloadForUser, withoutSceneEditHistory,
} from "./scene-payloads.js";
import { combatPayloadForUser } from "./combat-payloads.js";
import {
  archiveImportAbortControllerSymbol, archiveImportAssetRestoreSymbol, archiveImportStateSnapshotSymbol,
  archiveStreamAuthenticatedUserSymbol, type BufferedEngineEvent, DurableMutationCoordinator, type MutationEventScope,
  mutationEventScopes, mutationEventScopeSymbol, persistPhasedMutationState, type PreparedCampaignWebhookDispatch,
  type RateLimitConfig, rateLimitConfigFromEnv, readPreparedPreview, registerArchivedCampaignMutationGuard,
  registerDurableMutationFlush, registerIdempotencyReplay, registerPhasedMutationResponseGate, registerRateLimit,
  registerSharedMutationConcurrencyGuard, registerStorageRecoveryMaintenanceGate, runPhasedAuthMutation,
  stageRequestEventsUntilDurableSave, StorageRecoveryMaintenanceGate, type EngineEventDispatchOptions,
} from "./request-durability.js";
import { loginThrottleAccount } from "./account-auth.js";
import { aiThreadVisibility } from "./ai-thread-summaries.js";
import { pluginCanAccessPreparedScenes, pluginCanReadHiddenTokens, proposalVisibleToUser } from "./proposal-changes.js";
import {
  apiBaseUrlForInternalAgent, createConfiguredAiProvider, createConfiguredImageAssetGenerator, type ImageAssetGenerator,
  pngDataUrlBuffer,
} from "./ai-providers.js";
import { makeDogfoodReportBundle, preflightArchiveSystemDependencies } from "./campaign-records.js";
import {
  type AiToolRuntime, type BoardCaptureRequest, boardCaptureRequestTimeoutMs, boardCaptureTtlMs, createAiToolContext,
  type PendingBoardCapture, type StoredBoardCapture,
} from "./ai-tool-context.js";
import { aiToolAvailableToCaller, executeAiTool } from "./ai-tool-execution.js";
import { createAiThreadTools } from "./ai-thread-tools.js";
import {
  campaignIdFromMcpParams, type CampaignImportPayload, isPresentationImage, mcpError, type McpJsonRpcRequest, mcpResult,
  mcpToolCallFromParams, pdfContentImportMaxBytes, repairLegacyMemoryExtractionThreads,
} from "./ai-threads.js";
import { buildCampaignSnapshot } from "./campaign-snapshot.js";
import {
  completeCampaignWebhookDelivery, currentQueuedCampaignWebhookDelivery, failCampaignWebhookDelivery,
  recoverInterruptedCampaignWebhookDeliveries, sendCampaignWebhook,
} from "./campaign-webhook-sender.js";
import { filterRealtimeEvent, TRANSIENT_UNSEQUENCED_REALTIME_EVENTS } from "./realtime-events.js";
import {
  appendPluginEventFailureAudit, commitPluginBridgeTokenMoves, dispatchInstalledPluginEvent, PLUGIN_EVENT_QUEUE_MAX_PENDING,
  pluginEventEnvelope, preparePluginBridgeProposals,
} from "./plugin-events.js";
import { adminRenderingOperations } from "./rendering-operations.js";
import { registerAccountRoutes } from "./account-routes.js";
import { registerOrganizationRoutes } from "./organization-routes.js";
import { registerAdminAiRoutes } from "./admin-ai-routes.js";
import { registerAdminPluginRoutes } from "./admin-plugin-routes.js";
import { registerCampaignMemberRoutes } from "./campaign-member-routes.js";
import { registerSceneTacticalRoutes } from "./scene-tactical-routes.js";
import { registerSceneRoutes } from "./scene-routes.js";
import { registerTokenRoutes } from "./token-routes.js";
import { registerActorRoutes } from "./actor-routes.js";
import { registerItemRoutes } from "./item-routes.js";
import { registerAssetRoutes } from "./asset-routes.js";
import { registerCombatRoutes } from "./combat-routes.js";
import { registerCombatTurnRoutes } from "./combat-turn.js";
import { createMonsterPilot, type MonsterPilotService, registerMonsterPilotRoutes } from "./monster-pilot.js";
import { registerContentImportRoutes } from "./content-import-routes.js";
import { registerProposalRoutes } from "./proposal-routes.js";
import { registerStudioOperations } from "./studio-operations.js";
import { registerAiRoutes } from "./ai-routes.js";
import { registerActorRulesRoutes } from "./actor-rules-routes.js";
import { registerActorRollRoutes } from "./actor-roll-routes.js";
import { registerCampaignRoutes } from "./campaign-routes.js";
export type { GeneratedImageAsset, ImageAssetGenerationInput, ImageAssetGenerator } from "./ai-providers.js";

export interface BuildAppOptions {
  store?: StateStore;
  /** Supplied by the runtime only when it owns the store. */
  releaseStore?: () => void;
  /** Embedded hosts can fail to bind after Fastify is ready. */
  resumeProvidersOnListen?: boolean;
  seedDemoPresentation?: boolean;
  uploadDir?: string;
  assetStorage?: AssetStorage;
  maxAssetBytes?: number;
  aiProvider?: AiProvider;
  pdfTextExtractor?: PdfTextExtractor;
  operationsObservability?: OperationsObservability;
  imageAssetGenerator?: ImageAssetGenerator;
  pluginRegistry?: PluginRuntimeRegistry;
  pluginRoot?: string;
  rateLimit?: Partial<RateLimitConfig>;
  passwordVerifier?: BoundedPasswordVerifier;
  loginAttemptThrottle?: LoginAttemptThrottle;
  requestLogStream?: RequestLogStream;
  webhookTransport?: CampaignWebhookTransport;
  assetScannerTransport?: CampaignWebhookTransport;
  assetCdnPurgeTransport?: CampaignWebhookTransport;
  pushTransport?: PushTransport;
  /** Milliseconds between a monster's actions. Tests use 0. */
  monsterBeatMs?: number;
  /** How long the book reader waits before it asks the AI again. */
  bookRetryMs?: number;
  /** Stands in for D&D Beyond in tests. */
  beyond?: { fetch: typeof fetch; pauseMs: number };
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  if (options.store) return buildAppWithStore(options, options.store, options.releaseStore);
  const store = new FileStateStore();
  const releaseStore = createStoreDisposer(store);
  try {
    return await buildAppWithStore(options, store, releaseStore);
  } catch (error) {
    // Initialization can fail before Fastify takes ownership of the store.
    try { releaseStore(); } catch (secondary) {
      console.error("File store close failed after API startup error", secondary);
    }
    throw error;
  }
}

async function buildAppWithStore(options: BuildAppOptions, store: StateStore, releaseStore?: () => void): Promise<FastifyInstance> {
  const installDemoPresentation = claimFreshDemoState(store.state) && options.seedDemoPresentation && demoSeedEnabled();
  const passwordVerifier = options.passwordVerifier ?? new BoundedPasswordVerifier();
  const loginAttemptThrottle = options.loginAttemptThrottle ?? new LoginAttemptThrottle();
  const operationsObservability = options.operationsObservability ?? new OperationsObservability({ enabled: operationsMetricsEnabled() });
  const durableMutations = new DurableMutationCoordinator();
  const storageRecoveryMaintenance = new StorageRecoveryMaintenanceGate();
  if (recoverInterruptedCampaignWebhookDeliveries(store) > 0) store.save();
  repairLegacyMemoryExtractionThreads(store);
  if (migrateDnd5eSrdStoredArmorClassIntent(store.state).changed > 0) store.save();
  const uploadDir = resolve(options.uploadDir ?? process.env.OTTE_UPLOAD_DIR ?? "uploads");
  const assetStorage = options.assetStorage ?? createAssetStorage({ uploadDir });
  const assetCleanupScheduler = createAssetCleanupScheduler(store, assetStorage, uploadDir, durableMutations);
  const storageBackupScheduler = createStorageBackupScheduler(store, assetStorage, durableMutations.storage, (run) => {
    if (run.status === "skipped") return;
    const durationMs = Math.max(0, Date.parse(run.completedAt) - Date.parse(run.startedAt));
    operationsObservability.recordRecovery("backup", run.status === "succeeded" ? "succeeded" : "failed", Number.isFinite(durationMs) ? durationMs : 0);
  }, uploadDir);
  const maxAssetBytes = options.maxAssetBytes ?? 25 * 1024 * 1024;
  const campaignArchiveStreamLimits = { maxMetadataBytes: campaignArchiveImportMaxBytes(), maxAssetBytes, maxEmbeddedAssetBytes: campaignArchiveEmbeddedAssetMaxBytes(), maxAssetFiles: campaignArchiveAssetMaxFiles() };
  const webhookTransport = options.webhookTransport ?? createCampaignWebhookTransport();
  const hub = new RealtimeHub((event) => operationsObservability.recordRealtime(event));
  const presenceForUser = (campaignId: string, userId: string): CampaignPresence | undefined => {
    const clients = hub.clientsMatching({ campaignId, userId });
    const user = store.state.users.find((candidate) => candidate.id === userId && !candidate.disabledAt);
    const member = store.state.members.find((candidate) => candidate.campaignId === campaignId && candidate.userId === userId);
    if (!user || !member || clients.length === 0) return undefined;
    const connectedAt = clients.map((client) => client.connectedAt ?? nowIso()).sort()[0]!;
    const lastSeenAt = clients
      .map((client) => client.lastSeenAt ?? client.connectedAt ?? connectedAt)
      .sort()
      .at(-1)!;
    const activeSceneIds = [...new Set(clients.map((client) => client.activeSceneId).filter((sceneId): sceneId is string => Boolean(sceneId)))].sort();
    return { campaignId, userId, displayName: user.displayName, role: member.role, connectionCount: clients.length, connectedAt, lastSeenAt, activeSceneIds };
  };
  const tableCalls = new TableCalls(hub, tableCallConfig(process.env), {
    allowed: (client) => realtimeClientAuthorizationIsCurrent(store, client) &&
      canCampaign(store, client.userId!, client.campaignId!, "chat.read") && canCampaign(store, client.userId!, client.campaignId!, "chat.write"),
    name: (campaign, user) => presenceForUser(campaign, user)?.displayName,
  });
  const visiblePresence = (presence: CampaignPresence, viewerId: string): CampaignPresence => {
    if (!presence.activeSceneIds.length) return presence;
    const activeSceneIds = presence.activeSceneIds.filter((id) => store.state.scenes.some((scene) =>
      scene.campaignId === presence.campaignId && scene.id === id && canReadSceneRecord(store, viewerId, scene)));
    return activeSceneIds.length === presence.activeSceneIds.length ? presence : { ...presence, activeSceneIds };
  };
  const campaignPresence = (campaignId: string, viewerId: string): CampaignPresence[] => {
    const userIds = new Set(
      hub
        .clientsMatching({ campaignId })
        .map((client) => client.userId)
        .filter((userId): userId is string => Boolean(userId)),
    );
    return [...userIds]
      .map((userId) => presenceForUser(campaignId, userId))
      .filter((presence): presence is CampaignPresence => Boolean(presence))
      .map((presence) => visiblePresence(presence, viewerId))
      .sort((left, right) => left.displayName.localeCompare(right.displayName) || left.userId.localeCompare(right.userId));
  };
  const broadcastPresence = (envelope: RealtimePresenceEnvelope) => {
    hub.broadcastPresence(envelope, (client) => realtimeClientAuthorizationIsCurrent(store, client), (client, event) => {
      if (!event.presence) return event;
      const presence = visiblePresence(event.presence, client.userId!);
      return presence === event.presence ? event : { ...event, presence };
    });
  };
  const removedPresence = (client: RealtimeClient): CampaignPresence | undefined => {
    if (!client.campaignId || !client.userId) return undefined;
    const user = store.state.users.find((candidate) => candidate.id === client.userId);
    const member = store.state.members.find((candidate) => candidate.campaignId === client.campaignId && candidate.userId === client.userId);
    if (!user || !member) return undefined;
    return { campaignId: client.campaignId, userId: client.userId, displayName: user.displayName, role: member.role, connectionCount: 0, connectedAt: client.connectedAt ?? nowIso(), lastSeenAt: client.lastSeenAt ?? client.connectedAt ?? nowIso(), activeSceneIds: [] };
  };
  const publishPresenceAfterRemoval = (client: RealtimeClient) => {
    if (!client.campaignId || !client.userId) return;
    const current = presenceForUser(client.campaignId, client.userId);
    const presence = current ?? removedPresence(client);
    if (!presence) return;
    broadcastPresence({ channel: "presence", type: current ? "presence.updated" : "presence.left", campaignId: client.campaignId, timestamp: nowIso(), presence });
  };
  const removeRealtimeClient = (client: RealtimeClient) => {
    if (hub.remove(client)) publishPresenceAfterRemoval(client);
  };
  const publishRealtimeRemovals = (removed: RealtimeClient[]) => {
    const unique = new Map<string, RealtimeClient>();
    for (const client of removed) if (client.campaignId && client.userId) unique.set(`${client.campaignId}:${client.userId}`, client);
    for (const client of unique.values()) publishPresenceAfterRemoval(client);
  };
  const disconnectRealtimeSession = (sessionId: string) => publishRealtimeRemovals(hub.disconnectSession(sessionId));
  const disconnectUnauthorizedRealtimeClients = () => publishRealtimeRemovals(hub.disconnectWhere((client) => {
    if (!realtimeClientAuthorizationIsCurrent(store, client)) return true;
    tableCalls.recheck(client);
    const grant = client.presentation;
    if (grant && !store.state.members.some((member) => member.campaignId === client.campaignId && member.userId === client.userId && member.role === "player")) {
      delete client.presentation;
      try {
        client.send(JSON.stringify({ channel: "presentation.revoked", campaignId: client.campaignId, id: grant.id }));
      } catch { return true; }
    }
    return false;
  }));
  let pluginEventQueue = Promise.resolve();
  let pendingPluginEventCount = 0;
  let webhookEventQueue = Promise.resolve();
  let pendingWebhookDeliveryCount = 0;
  type CampaignWebhookDeliveryRevision = Pick<CampaignWebhookDelivery, "id" | "campaignId" | "webhookId" | "updatedAt">;
  const push = createPushNotifier(store, (change) => durableMutations.runExclusive(change), options.pushTransport);
  const broadcastToClients = (event: EngineEvent, refreshFor?: BufferedEngineEvent["refreshFor"]) => {
    const refreshPins = mapPinAccessMayChange(store.state, event);
    const visibilityCache = createTokenVisibilityCache();
    const deckFaces: DeckFaceCache | undefined = event.type === "cardDeck.updated" || event.type === "cardDeck.deleted" ? new Map() : undefined;
    hub.broadcast(event, (candidate, client) => {
      if (!realtimeClientAuthorizationIsCurrent(store, client)) {
        if (client.sessionId) disconnectRealtimeSession(client.sessionId);
        return undefined;
      }
      if (refreshPins || (client.userId && refreshFor?.(client.userId))) {
        return { ...candidate, actorUserId: undefined, targetId: undefined, payload: { refreshRequired: true } };
      }
      return filterRealtimeEvent(store, candidate, client.userId, visibilityCache, deckFaces);
    });
  };
  const prepareWebhookDispatch = (event: EngineEvent) => {
    const webhookEvent = campaignWebhookEnvelope(event);
    if (!webhookEvent) return undefined;
    const available = Math.max(0, CAMPAIGN_WEBHOOK_QUEUE_MAX_PENDING_DELIVERIES - pendingWebhookDeliveryCount);
    if (available === 0) return undefined;
    const subscriptions = store.state.campaignWebhooks
      .filter((candidate) => candidate.campaignId === event.campaignId && candidate.enabled && candidate.eventTypes.includes(webhookEvent.eventType as CampaignWebhookEventType))
      .sort((left, right) => left.id.localeCompare(right.id))
      .slice(0, Math.min(available, CAMPAIGN_WEBHOOK_SUBSCRIPTION_LIMIT_PER_CAMPAIGN))
      .map((candidate) => structuredClone(candidate));
    pendingWebhookDeliveryCount += subscriptions.length;
    const deliveries = subscriptions.map((subscription) => createCampaignWebhookDelivery(store, subscription, webhookEvent));
    return deliveries.length > 0 ? { webhookEvent, subscriptions, deliveries, automatic: true } : undefined;
  };
  const scheduleWebhookDispatch = (prepared: PreparedCampaignWebhookDispatch) => {
    const deliveryRevisions: CampaignWebhookDeliveryRevision[] = prepared.deliveries.map(({ id, campaignId, webhookId, updatedAt }) => ({ id, campaignId, webhookId, updatedAt }));
    mutationEventScopes.exit(() => {
      webhookEventQueue = webhookEventQueue
      .then(async () => {
        for (let index = 0; index < deliveryRevisions.length; index += 1) {
          const subscriptionRevision = prepared.subscriptions[index]!;
          const deliveryRevision = deliveryRevisions[index]!;
          const subscription = await durableMutations.runExclusive(() => {
            const delivery = currentQueuedCampaignWebhookDelivery(store, deliveryRevision);
            if (!delivery) return undefined;
            const current = store.state.campaignWebhooks.find((candidate) => candidate.id === subscriptionRevision.id && candidate.campaignId === subscriptionRevision.campaignId);
            if (current && current.updatedAt === subscriptionRevision.updatedAt && (!prepared.automatic || current.enabled)) {
              return structuredClone(current);
            }
            failCampaignWebhookDelivery(delivery, { errorCode: "subscription_changed" });
            pruneCampaignWebhookLedgers(store, delivery);
            store.save();
            flushStore(store);
            return undefined;
          });
          if (!subscription) continue;

          // Webhook transport is bounded external I/O. Keep it outside the
          // global durable-mutation coordinator so an unavailable integration
          // cannot stall unrelated campaign writes.
          const outcome = await sendCampaignWebhook(webhookTransport, subscription, prepared.webhookEvent);
          await durableMutations.runExclusive(() => {
            const delivery = currentQueuedCampaignWebhookDelivery(store, deliveryRevision);
            if (!delivery) return;
            completeCampaignWebhookDelivery(delivery, outcome);
            pruneCampaignWebhookLedgers(store, delivery);
            store.save();
            flushStore(store);
          });
        }
      })
      .catch(() =>
        durableMutations.runExclusive(() => {
          for (const deliveryRevision of deliveryRevisions) {
            const delivery = currentQueuedCampaignWebhookDelivery(store, deliveryRevision);
            if (!delivery) continue;
            failCampaignWebhookDelivery(delivery, { errorCode: "dispatcher_error" });
            pruneCampaignWebhookLedgers(store, delivery);
          }
          store.save();
          flushStore(store);
        }),
      )
      .finally(() => {
        pendingWebhookDeliveryCount = Math.max(0, pendingWebhookDeliveryCount - prepared.deliveries.length);
      });
      // Observe a failed fallback immediately. Keep the rejected tail for close.
      void webhookEventQueue.catch((err) => app.log.error({ err }, "Webhook dispatch cleanup failed"));
    });
  };
  const createMutationEventScope = (request?: FastifyRequest, parent?: MutationEventScope): MutationEventScope => {
    let prepared = false;
    let settled = false;
    let inheritedEvents: BufferedEngineEvent[] = [];
    let committedEvents: BufferedEngineEvent[] = [];
    let inheritedMoments: MutationEventScope["moments"] = [];
    const dispatches: PreparedCampaignWebhookDispatch[] = [];
    const scope: MutationEventScope = {
      request,
      active: true,
      events: [],
      moments: [],
      manual: [],
      fork: () => createMutationEventScope(request, scope),
      prepare: () => {
        if (prepared || settled) return;
        prepared = true;
        scope.active = false;
        // Preserve earlier checkpoint events until this phase actually commits.
        // Removing exact identities cannot erase a concurrent producer's events.
        inheritedEvents = parent?.events.slice() ?? [];
        inheritedMoments = parent?.moments.slice() ?? [];
        const events = [...inheritedEvents, ...scope.events];
        committedEvents = events.map(({ event, ...options }) => ({ event: sequenceAuthoritativeEvent(event), ...options }));
        dispatches.push(...scope.manual.splice(0));
        for (const { event } of committedEvents) {
          const dispatch = prepareWebhookDispatch(event);
          if (dispatch) dispatches.push(dispatch);
        }
        if (dispatches.length > 0 || committedEvents.some(({ event }, index) => event !== events[index]!.event)) store.save();
      },
      publish: () => {
        if (settled) return;
        settled = true;
        scope.active = false;
        if (parent && inheritedEvents.length > 0) {
          const committed = new Set(inheritedEvents);
          parent.events = parent.events.filter((event) => !committed.has(event));
        }
        scope.events.length = 0;
        if (parent) parent.moments = parent.moments.filter((moment) => !inheritedMoments.includes(moment));
        for (const show of [...inheritedMoments, ...scope.moments.splice(0)]) {
          try {
            show();
          } catch (error) {
            app.log.error(error, "Map animation failed");
          }
        }
        // Transport failures cannot roll back a committed mutation or make its
        // idempotency key execute twice.
        for (const dispatch of dispatches) scheduleWebhookDispatch(dispatch);
        for (const buffered of committedEvents) {
          try {
            dispatchRealtimeAndPluginEvent(buffered);
          } catch (error) {
            app.log.error(error, "Post-persistence event publication failed");
          }
        }
      },
      discard: () => {
        if (settled) return;
        settled = true;
        scope.active = false;
        pendingWebhookDeliveryCount = Math.max(0, pendingWebhookDeliveryCount - [...dispatches, ...scope.manual].reduce((sum, dispatch) => sum + dispatch.deliveries.length, 0));
        scope.events.length = 0;
        scope.moments.length = 0;
        scope.manual.length = 0;
      },
    };
    return scope;
  };
  const dispatchRealtimeAndPluginEvent = ({ event, excludedPluginIds = new Set<string>(), refreshFor }: BufferedEngineEvent) => {
    broadcastToClients(event, refreshFor);
    push.observe(event);
    const pluginEvent = pluginEventEnvelope(event);
    if (!pluginEvent) return;
    const recipients = pluginEventRecipients(store, pluginEvent.campaignId, excludedPluginIds);
    if (!recipients.size) return;
    const pluginSourceEvent = structuredClone(event);
    if (pendingPluginEventCount >= PLUGIN_EVENT_QUEUE_MAX_PENDING) {
      appendPluginEventFailureAudit(store, { event: pluginEvent, reason: "queue_capacity", message: `Plugin event queue is limited to ${PLUGIN_EVENT_QUEUE_MAX_PENDING} pending events` });
      store.save();
      return;
    }
    pendingPluginEventCount += 1;
    mutationEventScopes.exit(() => {
      pluginEventQueue = pluginEventQueue
      .then(() =>
        durableMutations.runExclusive(async () => {
          const scope = createMutationEventScope();
          const fallbackSnapshot = store.restoreDurableState ? undefined : structuredClone(store.state);
          await mutationEventScopes.run(scope, async () => {
            try {
              await dispatchInstalledPluginEvent(
                store,
                pluginRegistry,
                pluginEvent,
                pluginSourceEvent,
                (generatedEvent, originatingPluginId) => {
                  broadcast(generatedEvent, {
                    background: true,
                    excludedPluginIds: new Set([...excludedPluginIds, originatingPluginId]),
                  });
                },
                recipients,
              );
              scope.prepare();
              flushStore(store);
            } catch (error) {
              scope.discard();
              if (store.restoreDurableState) store.restoreDurableState();
              else if (fallbackSnapshot) {
                store.state = fallbackSnapshot;
                store.save();
              }
              throw error;
            }
            scope.publish();
          });
        }),
      )
      .catch((error) =>
        durableMutations.runExclusive(() => {
          appendPluginEventFailureAudit(store, { event: pluginEvent, reason: "dispatcher_error", message: errorMessage(error) });
          store.save();
          flushStore(store);
        }),
      )
      .finally(() => {
        pendingPluginEventCount -= 1;
      });
      void pluginEventQueue.catch((err) => app.log.error({ err }, "Plugin dispatch cleanup failed"));
    });
  };
  const sequenceAuthoritativeEvent = (event: EngineEvent): EngineEvent => {
    // Presence and transient provider progress are recoverable transport state,
    // not durable campaign mutations. Stable AI/agent records (thread/message
    // completion, tools, memory, policy) share the campaign sequence so a gap
    // triggers the same permission-filtered snapshot recovery as table state.
    if (TRANSIENT_UNSEQUENCED_REALTIME_EVENTS.has(event.type)) return event;
    const campaign = store.state.campaigns.find((candidate) => candidate.id === event.campaignId);
    if (!campaign) return event;
    const sequence = Math.max(0, Number.isSafeInteger(campaign.eventSequence) ? campaign.eventSequence! : 0) + 1;
    campaign.eventSequence = sequence;
    return { ...event, sequence };
  };
  let monsterPilot: MonsterPilotService | undefined;
  const broadcast = (event: EngineEvent, options: EngineEventDispatchOptions = {}): void => {
    monsterPilot?.notice(event);
    const currentScope = mutationEventScopes.getStore();
    const dispatchScope = currentScope?.active && (!options.background || !currentScope.request) ? currentScope : undefined;
    const bufferedEvent = { event: structuredClone(event), excludedPluginIds: options.excludedPluginIds, refreshFor: options.refreshFor };
    if (dispatchScope) {
      dispatchScope.events.push(bufferedEvent);
      return;
    }
    const scope = createMutationEventScope();
    scope.events.push(bufferedEvent);
    try {
      scope.prepare();
      flushStore(store);
    } catch (error) {
      scope.discard();
      throw error;
    }
    scope.publish();
  };
  const showMoment: ShowMoment = (draft) => {
    const frozen = draft && freezeMoment(store, draft);
    if (!frozen) return;
    const show = () => deliverMoment(hub, store, frozen, (seat) => realtimeClientAuthorizationIsCurrent(store, seat));
    const scope = mutationEventScopes.getStore();
    if (scope?.active) scope.moments.push(show);
    else show();
  };
  const broadcastAiThreadState = (thread: AiThread, type: "ai.thread.started" | "ai.thread.updated") => {
    const visibility = aiThreadVisibility(thread);
    broadcast(createEvent({ campaignId: thread.campaignId, type, actorUserId: thread.userId, targetId: thread.id, payload: { ...thread, visibility } }));
  };
  const stageManualWebhookDispatch = (webhook: CampaignWebhookSubscription, delivery: CampaignWebhookDelivery, envelope: CampaignWebhookEnvelopeV1) => {
    if (pendingWebhookDeliveryCount >= CAMPAIGN_WEBHOOK_QUEUE_MAX_PENDING_DELIVERIES) {
      failCampaignWebhookDelivery(delivery, { errorCode: "queue_capacity" });
      pruneCampaignWebhookLedgers(store, delivery);
      return;
    }
    pendingWebhookDeliveryCount += 1;
    const prepared = { webhookEvent: structuredClone(envelope), subscriptions: [structuredClone(webhook)], deliveries: [delivery], automatic: false };
    const dispatchScope = mutationEventScopes.getStore();
    if (dispatchScope?.active) dispatchScope.manual.push(prepared);
    else {
      const scope = createMutationEventScope();
      scope.manual.push(prepared);
      try {
        scope.prepare();
        flushStore(store);
      } catch (error) {
        scope.discard();
        throw error;
      }
      scope.publish();
    }
  };
  const aiProvider = options.aiProvider ?? createConfiguredAiProvider();
  const pdfTextExtractor = options.pdfTextExtractor ?? extractPdfTextPages;
  const imageAssetGenerator = options.imageAssetGenerator ?? createConfiguredImageAssetGenerator();
  const pendingBoardCaptures = new Map<string, PendingBoardCapture>();
  const storedBoardCaptures = new Map<string, StoredBoardCapture>();
  const activeAiThreadIds = new Set<string>();
  const aiToolRuntime: AiToolRuntime = { imageAssetGenerator, assetStorage, assetScannerTransport: options.assetScannerTransport, maxAssetBytes, requestBoardCapture, broadcast, aiProvider, keepPicture: keepBoardPicture };
  const pluginRegistry = options.pluginRegistry ?? loadPluginRegistry({ pluginRoot: options.pluginRoot });
  const app = Fastify({
    logger: createRequestLoggerOptions(options.requestLogStream),
    requestTimeout: 300_000, // Bound body delivery, including streamed archives.
    // Legacy content imports can exceed the router's 100-character default.
    routerOptions: { maxParamLength: 512 }
  });
  // Fastify runs close hooks in reverse order, including after a failure.
  // Keep the first failure visible if another cleanup or flush retry fails.
  let shutdownFailed = false;
  function onAppClose(cleanup: () => void | Promise<void>) {
    app.addHook("onClose", async () => {
      try {
        await cleanup();
      } catch (error) {
        if (shutdownFailed) return app.log.error({ err: error }, "Additional API shutdown failure");
        shutdownFailed = true;
        throw error;
      }
    });
  }
  if (releaseStore) onAppClose(releaseStore);
  registerOpenApiRuntimeValidation(app);
  monsterPilot = createMonsterPilot({ app, store, broadcast, durableMutations, aiProvider, beatMs: options.monsterBeatMs });
  aiToolRuntime.runCombat = monsterPilot.runCombat;
  const bookReader = createBookReader({ app, store, durableMutations, aiProvider, retryMs: options.bookRetryMs });
  const beyondCopier = createBeyondCopier({ app, store, durableMutations, ...options.beyond });
  let providersStarted = false;
  const resumeProviders = () => {
    providersStarted = true;
    monsterPilot?.resume();
    bookReader.resume();
  };
  // The primary localhost socket can accept requests before Fastify finishes
  // resolving secondary interfaces. Start work as soon as that first bind succeeds.
  if (options.resumeProvidersOnListen) app.server.once("listening", resumeProviders);
  else app.addHook("onReady", async () => resumeProviders());
  app.addHook("preClose", async () => { monsterPilot?.close(); bookReader.close(); beyondCopier.close(); });
  app.addHook("preValidation", async (request, reply) => {
    if (request.method.toUpperCase() !== "POST" || request.routeOptions.url !== "/api/v1/auth/login") return;
    const decision = loginAttemptThrottle.consume({ account: loginThrottleAccount(request.body), network: authenticationClientIp(request) });
    Reflect.set(request, loginThrottleDecisionSymbol, decision);
    if (decision.allowed) return;
    reply.header("Retry-After", String(decision.retryAfterSeconds));
    if (decision.auditRecommended) {
      await runPhasedAuthMutation(request, store, durableMutations, () => {
        appendAuthLoginFailureAudit(store, { reason: `throttled:${decision.limitedBy.join(",")}`, statusCode: 429 });
        store.save();
        flushStore(store);
      });
    }
    return reply.code(429).send({ error: "login_rate_limited", message: "Too many login attempts. Try again later.", retryAfterSeconds: decision.retryAfterSeconds, limitedBy: decision.limitedBy });
  });
  app.addHook("onRequest", (request, reply, done) => {
    Reflect.set(request, operationsRequestStartedAtSymbol, Date.now());
    const diagnostic = urlSessionTokenDiagnostic(request.url);
    if (diagnostic) {
      reply.header("warning", '299 Open-Tabletop-Engine "sessionToken query authentication is deprecated; use a transport header or WebSocket subprotocol"');
      reply.header("x-otte-auth-compatibility", `url-session-token-${diagnostic.status}`);
      request.log.warn({ authCompatibility: "url_session_token", status: diagnostic.status, policy: diagnostic.policy.mode, configuredValueValid: diagnostic.policy.configuredValueValid }, "URL session token compatibility used");
    }
    legacyUserHeaderAuditScopes.run(new Set(), done);
  });
  const assetReadAudit = createAssetReadAudit(store, durableMutations, (error) => {
    app.log.error(error, "Asset delivery audit append failed");
  });
  let readAuditQueue = Promise.resolve();
  const appendSerializedReadAudit = (actorUserId: string, input: ServerAuditLogInput): void => {
    // Read handlers never mutate primary state. Security-relevant read audits
    // use this narrow append-only sink, serialized with durable writes and
    // flushed independently of the GET response transaction.
    readAuditQueue = readAuditQueue
      .then(() =>
        durableMutations.runExclusive(() => {
          appendServerAuditLog(store, actorUserId, input);
          store.save();
          flushStore(store);
        }),
      )
      .catch((error) => {
        app.log.error(error, "Read audit append failed");
      });
  };
  onAppClose(async () => {
    await readAuditQueue;
    await assetReadAudit.flush();
  });

  app.addHook("onRequest", async (request, reply) => {
    const requestedVersion = opaqueHeaderText(request.headers[apiVersionHeader.toLowerCase()]);
    if (requestedVersion && requestedVersion !== apiVersion) {
      return reply.code(400).send({ error: "unsupported_api_version", message: `Requested API version ${requestedVersion} is not supported by this endpoint`, supportedVersions: [apiVersion] });
    }
  });
  app.addHook("onSend", async (request, reply, payload) => {
    reply.header(apiVersionHeader, apiVersion);
    reply.header("X-Request-Id", request.id);
    disconnectUnauthorizedRealtimeClients();
    if (reply.statusCode === 409 && responsePayloadErrorCode(payload) === "stale_write") {
      operationsObservability.recordStaleWriteConflict();
    }
    return payload;
  });
  // A read may cross the response projection hook synchronously inside
  // reply.send. Never retain its visibility decisions across an await, a
  // different payload or an idempotent replay.
  const sceneReads = new WeakMap<FastifyReply, { payload: object; cache: TokenVisibilityCache }>();
  function sendSceneRead(reply: FastifyReply, userId: string, campaignId: string, read: (cache: TokenVisibilityCache) => object) {
    const cache = createSceneReadCache(userId, campaignId);
    const payload = read(cache);
    sceneReads.set(reply, { payload, cache });
    try { return reply.send(payload); }
    finally { sceneReads.delete(reply); }
  }
  app.addHook("preSerialization", async (request, reply, payload) => {
    const userId = currentUserIdWithoutSessionTouch(store, request.headers);
    if (!userId) return payload;
    // Child scene mutations and revision conflicts can return a whole scene.
    // Apply the same projection as reads before those responses are cached.
    const read = sceneReads.get(reply);
    const cache = read && read.payload === payload && read.cache.snapshot?.userId === userId ? read.cache : undefined;
    return projectSceneResponseForUser(store, userId, payload, undefined, cache);
  });
  app.addHook("onResponse", async (request, reply) => {
    const startedAt = Reflect.get(request, operationsRequestStartedAtSymbol);
    operationsObservability.recordHttp(request.method, reply.statusCode, typeof startedAt === "number" ? Date.now() - startedAt : 0);
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof MissingDiceBindingError) return reply.code(400).send({ error: "missing_dice_binding", message: error.message });
    if (error instanceof SceneVisionBudgetError) return reply.code(422).send({ error: "scene_vision_budget_exceeded", message: error.message });
    if (error instanceof DeclarativeArchiveDependencyError) return reply.code(422).send({ error: error.code, message: error.message, issues: error.issues });
    if (error instanceof DeclarativeSystemStateError) return reply.code(422).send({ error: "invalid_system_state", message: error.message, issues: error.issues });
    if (error instanceof DeclarativeRuntimeError) {
      const status = error.code === "stale_actor" || error.code === "stale_system" ? 409 : error.code === "invalid_request" ? 400 : 422;
      return reply.code(status).send({ error: error.code, message: error.message, issues: error.issues });
    }
    if (error instanceof PluginOperatorMutationError) return reply.code(error.statusCode).send(error.response());
    if (error instanceof UnsupportedSystemCapabilityError) {
      return reply.code(422).send({ error: "unsupported_system_capability", systemId: error.systemId, capability: error.capability, message: error.message });
    }
    request.log.error(error);
    const statusCode = error instanceof Error ? (error as Error & { statusCode?: unknown }).statusCode : undefined;
    if (typeof statusCode === "number" && statusCode >= 400 && statusCode < 500) return reply.send(error);
    return reply.code(500).send({ error: "internal_server_error", message: "Internal server error" });
  });

  app.addContentTypeParser(/^image\/(png|jpeg|webp|gif|svg\+xml)$/i, { parseAs: "buffer", bodyLimit: maxAssetBytes }, (_request, body: Buffer, done) => {
    done(null, body);
  });
  app.addContentTypeParser(["video/webm", "video/mp4"], { parseAs: "buffer", bodyLimit: Math.min(maxAssetBytes, mapVideoLimits.bytes) }, (_request, body: Buffer, done) => {
    done(null, body);
  });
  app.addContentTypeParser(/^audio\/[-+.\w]+$/i, { parseAs: "buffer", bodyLimit: maxAssetBytes }, (_request, body: Buffer, done) => {
    done(null, body);
  });
  app.addContentTypeParser("application/octet-stream", { parseAs: "buffer", bodyLimit: maxAssetBytes }, (_request, body: Buffer, done) => {
    done(null, body);
  });
  app.addContentTypeParser(CAMPAIGN_ARCHIVE_STREAM_CONTENT_TYPE, (_request, payload, done) => {
    parseCampaignArchiveStream(payload, campaignArchiveStreamLimits).then(
      (archive) => done(null, archive),
      (error) => done(error as Error),
    );
  });
  app.addHook("onResponse", async (request) => {
    if (isParsedCampaignArchiveStream(request.body)) await request.body.cleanup();
  });
  app.addHook("onError", async (request) => {
    if (isParsedCampaignArchiveStream(request.body)) await request.body.cleanup();
  });
  app.addContentTypeParser("application/pdf", { parseAs: "buffer", bodyLimit: pdfContentImportMaxBytes() }, (_request, body: Buffer, done) => {
    done(null, body);
  });
  app.addContentTypeParser(/^(text\/html|application\/xhtml\+xml|application\/javascript|text\/javascript|application\/x-javascript|application\/x-msdownload|application\/x-msdos-program|application\/x-sh|application\/x-bat|application\/java-archive)$/i, { parseAs: "buffer", bodyLimit: maxAssetBytes }, (_request, body: Buffer, done) => {
    done(null, body);
  });

  const browserAllowedOrigins = configuredBrowserOrigins();
  await app.register(cors, {
    credentials: true,
    // Reuse a successful browser preflight between turns. Actual requests
    // still go through origin, authentication and campaign access checks.
    maxAge: 60,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE"],
    exposedHeaders: ["x-otte-session-transport", "idempotency-replayed"],
    origin(origin, callback) {
      if (!origin || browserAllowedOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
  });
  // Let CORS handle the browser's unauthenticated preflight. Check the actual
  // upload before parsing a single frame, including on retries after review.
  app.addHook("onRequest", async (request, reply) => {
    if (request.method !== "POST" || request.routeOptions.url !== "/api/v1/import/campaign/stream") return;
    if (workerAuthorizationRequested(request.headers)) {
      const worker = authenticateWorkerPrincipal(request.headers);
      if (!worker.ok) return reply.code(worker.statusCode).send({ error: "worker_authentication_failed", message: worker.message });
    } else {
      const userId = currentUserIdWithoutSessionTouch(store, request.headers);
      if (!userId) return unauthorized(reply, "Bearer session required");
      Reflect.set(request, archiveStreamAuthenticatedUserSymbol, userId);
    }
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Campaign import requires an Idempotency-Key header");
    const contentEncoding = opaqueHeaderText(request.headers["content-encoding"]);
    if (contentEncoding && contentEncoding.toLowerCase() !== "identity") {
      return reply.code(415).send({
        error: "unsupported_campaign_archive_encoding",
        message: "Campaign archive streams must use identity content encoding so compressed and uncompressed limits remain enforceable",
      });
    }
  });
  await app.register(websocket);
  app.addHook("onRequest", async (request, reply) => {
    const credential = sessionCredentialFromRequest(request.url, request.headers);
    if (credential.status === "valid" && credential.source === "cookie") reply.header("cache-control", "private, no-store");
    const decision = cookieSessionMutationOrigin(
      headerValue(request.headers.upgrade)?.toLowerCase() === "websocket" ? "POST" : request.method,
      credential,
      request.headers,
      [...browserAllowedOrigins, ...requestBrowserOrigins(request)],
    );
    if (decision.ok) return;
    return reply.code(403).send({
      error: "cookie_origin_rejected",
      message: "Cookie-authenticated mutations require a same-origin request.",
      reason: decision.reason,
    });
  });
  registerStudioOperations(app);
  registerRateLimit(app, store, { ...rateLimitConfigFromEnv(), ...options.rateLimit });
  registerStorageRecoveryMaintenanceGate(app, storageRecoveryMaintenance);
  registerPhasedMutationResponseGate(app, store, durableMutations);
  const idempotencyFinalizer = registerIdempotencyReplay(app, store);
  registerBeyondUploadPreparation(app, store, beyondCopier, durableMutations, storageRecoveryMaintenance);
  registerSharedMutationConcurrencyGuard(app, store);
  registerArchivedCampaignMutationGuard(app, store);
  app.addHook("onRequest", (request, _reply, done) => {
    const scope = createMutationEventScope(request);
    Reflect.set(request, mutationEventScopeSymbol, scope);
    mutationEventScopes.run(scope, done);
  });
  const drainDurableRequests = registerDurableMutationFlush(app, store, durableMutations, operationsObservability, idempotencyFinalizer);

  app.get("/api/v1/health", async (_request, reply) => {
    const apiCompatibility = WEB_API_COMPATIBILITY_VERSION;
    const buildFingerprint = runtimeApiBuildFingerprint();
    const workerPrincipals = workerIdentityRuntimePosture();
    if (process.env.NODE_ENV === "production" && !workerPrincipals.ready) {
      return reply.code(503).send({ ok: false, version: "0.3.0", service: "open-tabletop-api", apiCompatibility, buildFingerprint, error: "worker_principal_configuration_invalid", workerPrincipals });
    }
    const production = process.env.NODE_ENV === "production";
    const stateReadiness = store.readiness ? await store.readiness() : production ? { ok: false, reason: "durable_state_readiness_unavailable" } : { ok: true };
    const assetReadiness = assetStorage.healthCheck ? await assetStorage.healthCheck() : production ? { ok: false, reason: "asset_storage_readiness_unavailable" } : { ok: true };
    const signingReadiness = production && !envText("OTTE_ASSET_URL_SIGNING_SECRET") ? { ok: false, reason: "asset_signing_secret_missing" } : { ok: true };
    const dependencies = { state: stateReadiness, assets: assetReadiness, assetSigning: signingReadiness };
    if (!stateReadiness.ok || !assetReadiness.ok || !signingReadiness.ok) {
      return reply.code(503).send({ ok: false, version: "0.3.0", service: "open-tabletop-api", apiCompatibility, buildFingerprint, error: "runtime_dependency_unavailable", dependencies });
    }
    const aiPolicy = installationAiPolicy(store.state);
    return { ok: true, version: "0.3.0", service: "open-tabletop-api", apiCompatibility, buildFingerprint, dependencies, storageBackup: storageBackupScheduler.status(), aiPolicy: { enabled: aiPolicy.enabled, status: aiPolicy.status, contextScopes: aiPolicy.contextScopes, retentionDays: aiPolicy.retentionDays } };
  });

  app.get("/api/v1/openapi.json", async () => openApiSpec);

  app.get<{ Params: { captureHandle: string }; Querystring: { token?: string } }>("/api/v1/agent/board-captures/:captureHandle", async (request, reply) => {
    pruneExpiredBoardCaptures();
    const captureId = request.params.captureHandle;
    const capture = storedBoardCaptures.get(captureId);
    if (!capture || capture.token !== request.query.token || Date.parse(capture.expiresAt) <= Date.now()) return notFound(reply, "Board capture not found");
    return reply.header("cache-control", "private, no-store").type("image/png").send(capture.body);
  });

  app.post<{ Params: { captureHandle: string }; Body: { dataUrl?: string; sceneId?: string; width?: number; height?: number; error?: string } }>("/api/v1/agent/board-captures/:captureHandle", { bodyLimit: Math.max(maxAssetBytes, 16 * 1024 * 1024) }, async (request, reply) => {
    const userId = currentUserIdWithoutSessionTouch(store, request.headers);
    if (!userId) return unauthorized(reply, "Missing session token");
    const requestId = request.params.captureHandle;
    const pending = pendingBoardCaptures.get(requestId);
    if (!pending) return notFound(reply, "Board capture request not found");
    if (pending.userId !== userId) return forbidden(reply, "Board capture request belongs to a different user");
    if (!canCampaign(store, userId, pending.campaignId, "scene.read")) return forbidden(reply, "Board access changed");
    if (request.body?.sceneId && pending.sceneId && request.body.sceneId !== pending.sceneId) return badRequest(reply, "Board capture scene changed");
    pendingBoardCaptures.delete(requestId);
    clearTimeout(pending.timer);
    if (request.body?.error) {
      const result: AiBoardCaptureResult = { status: "failed", reason: request.body.error.slice(0, 300), sceneId: pending.sceneId };
      pending.resolve(result);
      return result;
    }
    const decoded = pngDataUrlBuffer(request.body?.dataUrl);
    if (!decoded) {
      const result: AiBoardCaptureResult = { status: "failed", reason: "Client did not submit a PNG data URL.", sceneId: pending.sceneId };
      pending.resolve(result);
      return result;
    }
    if (decoded.length > maxAssetBytes) {
      const result: AiBoardCaptureResult = { status: "failed", reason: `Board capture exceeds ${maxAssetBytes} bytes.`, sceneId: pending.sceneId };
      pending.resolve(result);
      return result;
    }
    const result = keepBoardPicture({ campaignId: pending.campaignId, userId, sceneId: request.body?.sceneId ?? pending.sceneId, body: decoded, width: integerFromUnknown(request.body?.width, 1, 20000), height: integerFromUnknown(request.body?.height, 1, 20000) });
    pending.resolve(result);
    return result;
  });

  const readOnlyMcpTools = new Set([
    "list_proposals", "get_proposal", "search_campaign", "search_memory", "capture_board_view", "look_at_scene",
    "read_account", "read_workspace", "read_campaign", "read_world", "read_handout", "read_campaign_session",
    "read_ai_activity", "read_dice_macro", "read_fog_preset", "read_systems", "read_plugins", "read_content_imports",
    "read_chat", "read_roll", "read_journal", "read_board_state", "read_scene", "read_token", "read_asset",
    "read_combat", "read_encounter", "read_actor", "read_compendium", "simulate_encounter",
  ]);
  app.post<{ Body: McpJsonRpcRequest }>("/api/v1/mcp", async (request, reply) => {
    const id = request.body?.id ?? null;
    const method = request.body?.method;
    if (method === "notifications/initialized" && request.body.id === undefined) return reply.code(202).send();
    if (method === "initialize") {
      return mcpResult(id, { protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "open-tabletop-engine", version: "0.3.0" } });
    }
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (method === "tools/list") {
      const campaignId = campaignIdFromMcpParams(request.body?.params);
      if (!campaignId) return mcpError(id, -32602, "tools/list requires params.campaignId.");
      const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.read");
      if (allowed !== true) return allowed;
      const permissions = permissionsForUser(store, userId, campaignId);
      const tools = createAiThreadTools()
        .filter((tool) => aiToolAvailableToCaller(tool, permissions))
        .map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.parameters ?? { type: "object", properties: {}, additionalProperties: true } }));
      return mcpResult(id, { tools });
    }
    if (method === "tools/call") {
      const call = mcpToolCallFromParams(request.body?.params);
      if (!call.campaignId || !call.name) return mcpError(id, -32602, "tools/call requires params.campaignId and params.name.");
      const allowed = requireCampaignPermission(store, reply, request.headers, call.campaignId, "campaign.read");
      if (allowed !== true) return allowed;
      const campaign = store.state.campaigns.find(row => row.id === call.campaignId);
      if (campaign?.archivedAt && !readOnlyMcpTools.has(call.name)) {
        return reply.code(409).send({ error: "campaign_archived", code: "campaign_read_only", campaignId: campaign.id,
          archivedAt: campaign.archivedAt, message: "Archived campaigns are read-only. Restore the campaign before making changes." });
      }
      const permissions = permissionsForUser(store, userId, call.campaignId);
      const tools = createAiThreadTools();
      const toolContext = createAiToolContext(store, call.campaignId, userId, permissions, aiToolRuntime);
      const result = await executeAiTool(tools, call.name, call.arguments ?? {}, toolContext);
      if (call.name !== "capture_board_view") store.save();
      return mcpResult(id, { content: [{ type: "text", text: JSON.stringify(result.output) }], isError: result.failed });
    }
    return mcpError(id, -32601, `Unsupported MCP method: ${method ?? "missing"}`);
  });

  const adminRoutes: AdminRouteDependencies = {
    store,
    requireServerAdmin: (reply, headers) => requireServerAdmin(store, reply, headers),
    appendAudit: (actorUserId, input) => appendServerAuditLog(store, actorUserId, input),
    appendReadAudit: appendSerializedReadAudit
  };
  registerAdminIdentityRoutes(app, {
    ...adminRoutes, disconnectSession: disconnectRealtimeSession
  });
  registerAdminRetentionRoutes(app, adminRoutes);
  registerAdminAuthRoutes(app, { ...adminRoutes, passwordVerifier, loginAttemptThrottle });
  registerAdminAuditRoutes(app, { ...adminRoutes, flushAssetReadAudit: assetReadAudit.flush });

  registerAdminStorageRoutes(app, {
    ...adminRoutes, assetStorage, uploadDir, durableMutations: durableMutations.storage, operationsObservability, storageBackupScheduler,
    beginRecovery: () => storageRecoveryMaintenance.begin(),
    persistPhase: (request) => persistPhasedMutationState(request, store)
  });

  registerAdminJobRoutes(app, { ...adminRoutes, assetStorage, durableMutations });

  registerAdminAiRoutes(app, { store, aiProvider, assetStorage, uploadDir, broadcast, broadcastAiThreadState, aiToolRuntime, durableMutations });

  registerAdminSystemRoutes(app, adminRoutes);

  app.get("/api/v1/admin/rendering/operations", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const operations = adminRenderingOperations(store);
    appendSerializedReadAudit(adminUserId, { action: "admin.renderingOperations.inspect", targetType: "rendering_operations", after: { totals: operations.totals, budget: operations.budget, authoringOperationCount: operations.authoringOperations.totalCount, staleIssueSceneCount: operations.staleIssueOperations.sceneCount, actionRequired: operations.actionRequired, actionReasons: operations.actionReasons } });
    return operations;
  });

  registerScimRoutes(app, { store, requireServerAdmin: (request, reply) => requireServerAdmin(store, reply, request.headers), appendAdminReadAudit: appendSerializedReadAudit });

  registerAccountRoutes(app, { store, assetStorage, ingestVaultAsset, passwordVerifier, durableMutations, loginAttemptThrottle, disconnectRealtimeSession });

  registerOrganizationRoutes(app, { store, disconnectRealtimeSession });

  app.get("/api/v1/realtime", { websocket: true }, (socket, request) => {
    const url = new URL(request.url ?? "/api/v1/realtime", "http://localhost");
    const campaignId = url.searchParams.get("campaignId") ?? undefined;
    // Websocket requests live until disconnect and therefore cannot own the
    // request-scoped durable mutation gate. Authenticate without touching
    // session or audit state; ordinary bounded HTTP traffic persists activity.
    const session = findSessionFromCredential(store, sessionCredentialFromRequest(request.url, request.headers));
    const userId = session && isActiveUserId(store, session.userId) ? session.userId : currentUserIdWithoutSessionTouch(store, request.headers, request.url);
    const campaign = campaignId ? store.state.campaigns.find((candidate) => candidate.id === campaignId) : undefined;
    const activeOrganizationAllowed = userId && campaign
      ? !campaign.organizationId || activeOrganizationIdForUser(store, userId, session?.activeOrganizationId) === campaign.organizationId
      : false;
    if (!userId || !campaignId || !activeOrganizationAllowed || !canCampaign(store, userId, campaignId, "campaign.read")) {
      socket.send(JSON.stringify({ error: "unauthorized" }));
      socket.close();
      return;
    }
    const connectedAt = nowIso();
    const requestedSceneId = url.searchParams.get("sceneId") ?? undefined;
    const activeSceneId = requestedSceneId && store.state.scenes.some((scene) => scene.id === requestedSceneId && scene.campaignId === campaignId && canReadSceneRecord(store, userId, scene)) ? requestedSceneId : undefined;
    const previouslyConnected = hub.countMatching({ campaignId, userId }) > 0;
    const client: RealtimeClient = { campaignId, userId, sessionId: session?.id, connectedAt, lastSeenAt: connectedAt, activeSceneId, isOpen: () => socket.readyState === socket.OPEN, send: (data: string) => socket.send(data), close: () => socket.close() };
    hub.add(client);
    // Take the sequence after subscribing. Any newer write will also be sent
    // to this socket. Joining the roster never increments the campaign sequence.
    socket.send(JSON.stringify({
      channel: "presence", type: "presence.snapshot", campaignId, timestamp: connectedAt,
      eventSequence: campaign?.eventSequence ?? 0, presences: campaignPresence(campaignId, userId)
    } satisfies RealtimePresenceEnvelope));
    const joinedPresence = presenceForUser(campaignId, userId)!;
    broadcastPresence({ channel: "presence", type: previouslyConnected ? "presence.updated" : "presence.joined", campaignId, timestamp: connectedAt, presence: joinedPresence });
    socket.on("message", (raw) => {
      let message: unknown;
      try {
        message = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!isRecord(message)) return;
      if (message.type === "table.call") return tableCalls.receive(client, message.command);
      if (message.type === "table.signal") {
        receiveTableSignal(hub, {
          allowed: (user, campaign, permission) => canCampaign(store, user, campaign, permission),
          authorized: (seat) => realtimeClientAuthorizationIsCurrent(store, seat),
          name: (campaign, user) => presenceForUser(campaign, user)?.displayName,
          castAudience: (campaign, cast) => mapCastAudience(store, campaign, cast),
        }, client, message.signal);
        return;
      }
      if (message.type === "presentation.dismiss" && client.presentation?.id === message.id) {
        delete client.presentation;
        return;
      }
      if (message.type !== "presence.heartbeat") return;
      if (!realtimeClientAuthorizationIsCurrent(store, client)) {
        if (client.sessionId) disconnectRealtimeSession(client.sessionId);
        else removeRealtimeClient(client);
        return;
      }
      const heartbeatAt = nowIso();
      const previousHeartbeatAt = Date.parse(client.lastSeenAt ?? client.connectedAt ?? heartbeatAt);
      const receivedHeartbeatAt = Date.parse(heartbeatAt);
      operationsObservability.recordRealtimeHeartbeat(Number.isFinite(previousHeartbeatAt) && Number.isFinite(receivedHeartbeatAt) ? Math.max(0, receivedHeartbeatAt - previousHeartbeatAt) : 0);
      client.lastSeenAt = heartbeatAt;
      tableCalls.pulse(client);
      const sceneId = normalizeNonEmptyString(message.sceneId);
      client.activeSceneId = sceneId && store.state.scenes.some((scene) => scene.id === sceneId && scene.campaignId === campaignId && canReadSceneRecord(store, userId, scene)) ? sceneId : undefined;
      const presence = presenceForUser(campaignId, userId);
      if (presence) broadcastPresence({ channel: "presence", type: "presence.updated", campaignId, timestamp: client.lastSeenAt, presence });
    });
    socket.on("close", () => removeRealtimeClient(client));
  });

  registerCampaignWebhookRoutes(app, { store, webhookTransport, requireCampaignPermission, currentUserId, requireExpectedRevision, appendServerAuditLog, nextRevisionTimestamp, hashStableJson, stageManualWebhookDispatch });

  registerCampaignMemberRoutes(app, { store, campaignPresence, broadcast, loginAttemptThrottle, durableMutations, passwordVerifier });

  registerTableRulesRoutes(app, { store, broadcast, currentUserId, requireCampaignPermission });
  registerTableToolsRoutes(app, {
    store, broadcast, hashStableJson,
    logScheduledTime: (session, previousDate) => appendServerAuditLog(store, session.updatedBy, {
      action: "campaign.session.schedule", campaignId: session.campaignId, targetType: "campaign_session", targetId: session.id,
      before: { scheduledFor: previousDate }, after: { scheduledFor: session.scheduledFor },
    }),
    requirePermission: (reply, headers, campaignId, permission) => requireCampaignPermission(store, reply, headers, campaignId, permission),
    currentUserId: (headers) => currentUserId(store, headers)!,
  });
  function sightForRequest() {
    const cache = createTokenVisibilityCache();
    const visible: RulesTokenVisibility = (source, viewer, table, token) => isTokenVisibleToUser(source, viewer, table, token, undefined, cache);
    return { sight: createCreatureSight(store, cache), visible };
  }
  registerAreaSpellRoutes(app, { store, broadcast, showMoment, currentUserId, requireCampaignPermission, sightForRequest });
  registerCombatZoneRoutes(app, { store, broadcast, showMoment, currentUserId, requireCampaignPermission });
  registerOpportunityAttackRoutes(app, { store, broadcast, showMoment, currentUserId, requireCampaignPermission, sightForRequest, canMoveToken, movementContextForUser });
  registerPartyRollRoutes(app, {
    store, broadcast, nextRevisionTimestamp,
    requirePermission: (reply, headers, campaignId, permission) => requireCampaignPermission(store, reply, headers, campaignId, permission),
    currentUserId: (headers) => currentUserId(store, headers)!,
    quickRolls: (actor) => systemQuickRollsForStore(store, actor, actorItems(store, actor)),
  });

  registerCampaignSessionRoutes(app, {
    store,
    requireCampaignPermission: (reply, headers, campaignId, permission) => requireCampaignPermission(store, reply, headers, campaignId, permission),
    requireExpectedRevision,
    currentUserId: (headers) => currentUserId(store, headers)!,
    nextRevisionTimestamp,
    activateScene: (scene, userId, activatedAt) => activateSceneForCampaignSession(store, scene, userId, activatedAt),
    appendAudit: (userId, input) => {
      appendServerAuditLog(store, userId, input);
    },
    broadcast,
  });

  registerCampaignWorldRoutes(app, { store, broadcast, requireCampaignPermission, currentUserId });

  registerAssetRoutes(app, { store, assetStorage, broadcast, maxAssetBytes, assetScannerTransport: options.assetScannerTransport, assetReadAudit, hub, uploadDir });

  registerAdminAssetRoutes(app, {
    ...adminRoutes,
    flushAssetReadAudit: assetReadAudit.flush,
    assetStorage,
    uploadDir,
    assetCleanupScheduler,
    assetCdnPurgeTransport: options.assetCdnPurgeTransport,
    workerAuthorizationRequested,
    authorizeWorker: (reply, headers, request) => authorizeWorkerDispatchRoute(store, reply, headers, request),
    workerExecutionUserId: (reply, execution) => workerExecutionUserId(store, reply, execution),
    appendWorkerAudit: (execution, input) => appendWorkerAuditLog(store, execution, input),
  });

  const imageImports: ImageImportDependencies = {
    store,
    assetStorage,
    maxAssetBytes,
    scannerTransport: webhookTransport,
    requireCampaignPermission,
    currentUserId,
    attachAssetTransaction: (request, transaction, snapshot) => {
      Reflect.set(request, archiveImportAssetRestoreSymbol, transaction);
      Reflect.set(request, archiveImportStateSnapshotSymbol, snapshot);
    },
    broadcast,
  };
  registerUniversalVttImportRoute(app, imageImports);
  registerPageClipRoutes(app, imageImports);
  registerCharacterArtRoutes(app, imageImports);
  registerLibraryCopyRoutes(app, imageImports);

  registerSceneDelegationRoutes(app, {
    store,
    requireSceneUpdate: (reply, headers, campaignId) => requireCampaignPermission(store, reply, headers, campaignId, "scene.update"),
    requireExpectedRevision,
    currentUserId: (headers) => currentUserId(store, headers)!,
    isActiveUserId: (userId) => isActiveUserId(store, userId),
    withoutEditHistory: withoutSceneEditHistory,
    nextRevisionTimestamp,
    appendAudit: (userId, input) => {
      appendServerAuditLog(store, userId, input);
    },
    broadcast,
  });

  registerCallEmbedRoutes(app, {
    requireCampaignRead: (reply, headers, campaignId) => requireCampaignPermission(store, reply, headers, campaignId, "campaign.read"),
    campaignExists: (campaignId) => store.state.campaigns.some((campaign) => campaign.id === campaignId),
  });

  registerTableDisplayRoutes(app, {
    store, createTokenVisibilityCache, scenePayloadForUser, visibleTokensForUser, visionSnapshotForUser, combatPayloadForUser,
    requireAccess: (reply, headers, campaignId) => {
      const userId = requireUser(store, reply, headers);
      if (typeof userId !== "string") return userId;
      return requireTableDisplayAccess(store, reply, headers, userId, campaignId);
    },
  });

  registerPlayerPreviewRoutes(app, {
    store,
    requirePreviewAccess: (reply, headers, scene, projected) => {
      const allowed = requireScenePermission(store, reply, headers, scene, "scene.update");
      if (allowed !== true) return allowed;
      for (const permission of ["campaign.update", "actor.readPrivate"] as const) {
        const permitted = requireCampaignPermission(store, reply, headers, scene.campaignId, permission);
        if (permitted !== true) return permitted;
      }
      if (projected) {
        const activate = requireCampaignPermission(store, reply, headers, scene.campaignId, "scene.activate");
        if (activate !== true) return activate;
      }
      if (projected || scene.foregroundTiles?.length || scene.soundZones?.length || scene.levels || memoryForScene(store.state, scene)) return requireCampaignPermission(store, reply, headers, scene.campaignId, "token.reveal");
      return true;
    },
    requesterUserId: (headers) => currentUserId(store, headers)!,
    canReadScene: canReadSceneRecord,
    canReadCampaign: (userId, campaignId) => canCampaign(store, userId, campaignId, "campaign.read"),
    snapshot: (userId, campaign, sceneId, requesterUserId, projection) => {
      const snapshot = boundCampaignSnapshotHistory(buildCampaignSnapshot(projection ?? store, userId, campaign, { sceneId, assetStorage, pluginRegistry }));
      const requester = buildCampaignSnapshot(store, requesterUserId, campaign, { sceneId, assetStorage, pluginRegistry });
      // Preview access never expands the caller's own read scope. Explicitly
      // select UI fields so private profile, AI, and unrelated campaign data
      // cannot leak when the full campaign snapshot grows new properties.
      const withinCallerScope = <T extends { id: string }>(values: T[], readable: { id: string }[]): T[] => {
        const ids = new Set(readable.map((value) => value.id));
        return values.filter((value) => ids.has(value.id));
      };
      const scenes = withinCallerScope(snapshot.scenes.filter((scene) => scene.id === sceneId), requester.scenes);
      const tokens = withinCallerScope(snapshot.tokens.filter((token) => token.sceneId === sceneId), requester.tokens);
      const tokenIds = new Set(tokens.map((token) => token.id));
      const actorIds = new Set(tokens.flatMap((token) => token.actorId ? [token.actorId] : []));
      const handouts = projection ? [] : withinCallerScope(snapshot.handouts, requester.handouts);
      const assetIds = new Set([...scenes.flatMap((scene) => scene.backgroundAssetId ? [scene.backgroundAssetId] : []),
        ...scenes.flatMap((scene) => scene.foregroundTiles?.flatMap((tile) => tile.imageAssetId ? [tile.imageAssetId] : []) ?? []), ...tokens.flatMap((token) => token.imageAssetId ? [token.imageAssetId] : []), ...handouts.flatMap((handout) => handout.assetIds)]);
      return {
        campaign: { id: campaign.id, name: campaign.name },
        generatedAt: snapshot.generatedAt,
        selectedSceneId: sceneId,
        scenes,
        tokens,
        actors: withinCallerScope(snapshot.actors.filter((actor) => actorIds.has(actor.id)), requester.actors),
        assets: withinCallerScope(snapshot.assets.filter((asset) => assetIds.has(asset.id)), requester.assets),
        vision: snapshot.vision ? { ...withoutDoorActions(snapshot.vision), polygons: snapshot.vision.polygons.filter((polygon) => polygon.source !== "token" || tokenIds.has(polygon.sourceId)) } : undefined,
        chat: projection ? [] : withinCallerScope(snapshot.chat.filter((message) => message.visibility === "public" || message.userId === requesterUserId || message.recipientUserIds.includes(requesterUserId)), requester.chat),
        combats: projection ? [] : withinCallerScope(snapshot.combats.filter((combat) => combat.active), requester.combats).map((combat) => {
          const readable = requester.combats.find((candidate) => candidate.id === combat.id)!;
          const combatants = withinCallerScope(combat.combatants, readable.combatants).map(({ id, tokenId }) => ({ id, ...(tokenId ? { tokenId } : {}) }));
          const ids = new Set(combatants.map((combatant) => combatant.id));
          const current = combat.turnPresentation?.currentCombatantId;
          const next = combat.turnPresentation?.nextCombatantId;
          return {
            id: combat.id, active: combat.active, combatants,
            turnPresentation: {
              ...(current && ids.has(current) && readable.turnPresentation?.currentCombatantId === current ? { currentCombatantId: current } : {}),
              ...(next && ids.has(next) && readable.turnPresentation?.nextCombatantId === next ? { nextCombatantId: next } : {}),
            },
          };
        }),
        handouts,
      };
    },
  });

  registerSceneTacticalRoutes(app, { store, broadcast });

  registerSceneRoutes(app, { store, sendSceneRead, broadcast });

  registerBoardArtRoutes(app, { store, requireUser, validTokenArt, canReadHiddenTokens, broadcast });

  registerTokenRoutes(app, { store, broadcast });

  registerActorRoutes(app, { store, broadcast });

  registerItemRoutes(app, { store, broadcast });

  const contentRoutes = {
    store, broadcast, requireCampaignPermission, currentUserId, requireUser, requireCampaignActiveOrganization
  };
  registerDndInventoryRoutes(app, contentRoutes);
  registerEncounterRewardRoutes(app, contentRoutes);
  registerDndLootRoutes(app, { ...contentRoutes, combatPayloadForUser });
  registerJournalRoutes(app, { ...contentRoutes, requireCampaignPermissionForUser });

  app.post<{ Params: { campaignId: string }; Body: PresentContentRequest }>("/api/v1/campaigns/:campaignId/presentations", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const body = request.body;
    if (!body || !["journal", "handout"].includes(body.targetType) || !Array.isArray(body.recipientUserIds)
      || !body.recipientUserIds.length || body.recipientUserIds.length > 100) return badRequest(reply, "Choose 1 to 100 player seats");
    if (!canCampaign(store, userId, campaignId, body.targetType === "journal" ? "journal.update" : "handout.update")) return forbidden(reply, "Cannot present this content");
    const recipientIds = new Set(body.recipientUserIds);
    const recipientSeats = new Map(store.state.members
      .filter((member) => member.campaignId === campaignId && recipientIds.has(member.userId) && member.role === "player" && isActiveUserId(store, member.userId))
      .map((member) => [member.userId, member]));
    if (recipientSeats.size !== recipientIds.size) {
      return badRequest(reply, "Choose current campaign players");
    }
    if (body.targetType === "journal" || body.pinId !== undefined || body.sceneId !== undefined) {
      const scene = store.state.scenes.find((item) => item.campaignId === campaignId && item.id === body.sceneId);
      if (!scene || !canReadSceneRecord(store, userId, scene) || !scenePayloadForUser(store, userId, scene).mapPins?.some((pin) =>
        pin.id === body.pinId && pin.targetType === body.targetType && pin.targetId === body.targetId)) return notFound(reply, "Map pin is unavailable");
    }
    const handout = body.targetType === "handout" ? store.state.handouts.find((item) => item.campaignId === campaignId && item.id === body.targetId && canReadHandout(store, userId, item)) : undefined;
    const entry = handout ?? (body.targetType === "journal" ? store.state.journals.find((item) => item.campaignId === campaignId && item.id === body.targetId && item.kind !== "folder" && canReadJournalEntry(store, userId, item)) : undefined);
    if (!entry) return notFound(reply, "Content is unavailable");
    if (entry.updatedAt !== body.expectedUpdatedAt) return reply.code(409).send({ error: "stale_write", message: "Content changed. Reopen it before showing it to players." });
    const images = handout ? store.state.assets.filter((asset) => asset.campaignId === campaignId && handout.assetIds.includes(asset.id)
      && isPresentationImage(asset) && canReadAssetRecord(store, userId, asset)).map(({ id: assetId, name }) => ({ assetId, name })) : [];
    const delivered = new Set<string>();
    const expiresAt = Date.now() + PRESENTATION_TTL_MS;
    for (const client of hub.clientsMatching({ campaignId })) {
      const seat = client.userId && recipientSeats.get(client.userId);
      if (!seat || !client.isOpen?.() || !realtimeClientAuthorizationIsCurrent(store, client)) continue;
      const id = randomBytes(24).toString("base64url");
      const envelope: RealtimePresentation = { channel: "presentation", campaignId, id, expiresAt, title: entry.title, body: entry.body, images,
        recipientSeat: { id: seat.id, userId: seat.userId, updatedAt: seat.updatedAt } };
      try {
        client.send(JSON.stringify(envelope));
        client.presentation = { id, expiresAt, handoutId: handout?.id, assetIds: new Set(images.map((image) => image.assetId)) };
        delivered.add(seat.userId);
      } catch {
        hub.remove(client);
      }
    }
    return { deliveredUserIds: [...delivered] };
  });

  registerHandoutRoutes(app, contentRoutes);

  const diceRoutes = { store, broadcast, requireCampaignPermission, currentUserId, requireUser };
  registerDiceRoutes(app, diceRoutes);

  registerCardDeckRoutes(app, {
    store, broadcast, requireExpectedRevision,
    authorize: (reply, headers, campaignId) => requireCampaignPermission(store, reply, headers, campaignId, "campaign.read"),
    currentUserId: (headers) => currentUserId(store, headers)!,
    appendAudit: (userId, input) => appendServerAuditLog(store, userId, input),
  });

  registerRollableTableRoutes(app, { store, broadcast, requireCampaignPermission, currentUserId });

  registerDiceMacroRoutes(app, diceRoutes);

  registerAudioRoutes(app, {
    store, broadcast, requireCampaignPermission, currentUserId, captureSceneEditSnapshot,
    activateScene: (scene, userId, at) => activateSceneForCampaignSession(store, scene, userId, at),
  });

  registerChatRoutes(app, {
    store, broadcast, requireCampaignPermission, requireUser, appendSerializedReadAudit,
    workspaceIdForRequest: (userId, headers) => organizationWorkspaceRecordForRequest(store, userId, headers).id
  });

  registerEncounterRoutes(app, contentRoutes);

  registerCombatRoutes(app, { store, broadcast, showMoment, sightForRequest });
  registerCombatTurnRoutes(app, { store, broadcast });
  registerMonsterPilotRoutes(app, { store, broadcast });

  registerProposalRoutes(app, { store, broadcast, pluginRegistry, assetStorage, uploadDir });

  registerContentImportRoutes(app, { store, broadcast, pdfTextExtractor, durableMutations, aiProvider, broadcastAiThreadState, activeAiThreadIds });

  registerAiRoutes(app, { store, aiProvider, broadcast, durableMutations, broadcastAiThreadState, activeAiThreadIds, aiToolRuntime, toolPictures });

  registerCampaignPluginRoutes(app, { store, pluginRegistry, requireCampaignPermission, requireUser, broadcast });

  app.post<{ Params: { campaignId: string; pluginId: string }; Body: { command: string; args?: string } }>("/api/v1/campaigns/:campaignId/plugins/:pluginId/chat-command", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "chat.write");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Plugin chat commands require an Idempotency-Key header");
    if (!isRecord(request.body)) return badRequest(reply, "Plugin command body must be a JSON object");
    const requestedCommand = typeof request.body.command === "string" ? request.body.command.trim() : "";
    if (!requestedCommand) return badRequest(reply, "Plugin command is required");
    if (requestedCommand.length > 120) return badRequest(reply, "Plugin command must be 120 characters or fewer");
    if (request.body.args !== undefined && typeof request.body.args !== "string") return badRequest(reply, "Plugin command args must be a string");
    const args = typeof request.body.args === "string" ? request.body.args.trim().slice(0, 2000) : "";
    const pluginGrant = findPluginGrant(store, request.params.campaignId, request.params.pluginId);
    const plugin = pluginRegistry.find(request.params.pluginId, pluginVersionFromGrant(pluginGrant));
    if (!plugin) return notFound(reply, "Plugin not found");
    if (!plugin.trust.installable) return forbidden(reply, pluginTrustErrorMessage(plugin));
    const reviewBlock = pluginReviewInstallBlock(store, plugin);
    if (reviewBlock) {
      store.save();
      return forbidden(reply, reviewBlock);
    }
    const compatibilityBlock = pluginCoreCompatibilityBlock(plugin);
    if (compatibilityBlock) return forbidden(reply, compatibilityBlock);
    const identityBlock = pluginGrantIdentityBlock(pluginGrant, plugin);
    if (identityBlock) return forbidden(reply, identityBlock);
    const command = requestedCommand.startsWith("/") ? requestedCommand : `/${requestedCommand}`;
    if (!plugin.chatCommands?.some((item) => item.command === command)) return notFound(reply, "Plugin command not found");
    if (!pluginGrant?.permissions.includes("chat.write")) {
      return forbidden(reply, `Plugin ${plugin.id} lacks chat.write in this campaign`);
    }
    const revision = installationRevision(pluginGrant);
    const canReadTokens = pluginCan(store, request.params.campaignId, plugin.id, "token.read")
      && canCampaign(store, userId, request.params.campaignId, "token.read");
    const canConfigurePlugin = pluginCan(store, request.params.campaignId, plugin.id, "plugin.configure");
    const canReadPluginStorage = canConfigurePlugin && canCampaign(store, userId, request.params.campaignId, "plugin.configure");
    const pluginPermissions = pluginGrant?.permissions ?? [];
    const scenes = canReadTokens
      ? readableScenesForUser(store, userId, request.params.campaignId).filter((scene) => scene.active || pluginCanAccessPreparedScenes(pluginPermissions))
      : [];
    const tokens: PluginCommandTokenContext[] = scenes.flatMap((scene) => {
      const sceneTokens = store.state.tokens.filter((token) => token.sceneId === scene.id);
      return visibleTokensForUser(store, userId, request.params.campaignId, sceneTokens)
        .filter((token) => (!token.hidden && tokenLayer(token) !== "gm") || pluginCanReadHiddenTokens(pluginPermissions))
        .map((token) => ({ id: token.id, name: token.name, sceneId: token.sceneId }));
    });
    let commandResult: PluginChatCommandResult;
    try {
      commandResult = await pluginRegistry.executeChatCommandAsync(plugin.id, { campaignId: request.params.campaignId, pluginId: plugin.id, userId, command, args, permissions: pluginGrant?.permissions ?? [], tokens, storage: { entries: canReadPluginStorage ? pluginStorageSnapshot(store, request.params.campaignId, plugin.id) : [] } }, plugin.version);
    } catch (error) {
      appendPluginCommandFailureAudit(store, { campaignId: request.params.campaignId, userId, plugin, command, reason: "runtime_error", message: errorMessage(error) });
      store.save();
      return reply.code(500).send({ error: "plugin_runtime_error", message: "Plugin command failed" });
    }
    if (!installationIsCurrent(store, request.params.campaignId, plugin.id, revision)) return conflict(reply, "This plugin installation changed during the command.");
    if (commandResult.storage && !canConfigurePlugin) return forbidden(reply, `Plugin ${plugin.id} lacks plugin.configure in this campaign`);
    let storageProposal: { changes: ProposalChange[]; summary: { set: Array<{ key: string; size: number }>; deleted: string[] } };
    try {
      storageProposal = pluginStorageProposalChanges(store, request.params.campaignId, plugin.id, commandResult.storage);
    } catch (error) {
      appendPluginCommandFailureAudit(store, { campaignId: request.params.campaignId, userId, plugin, command, reason: "invalid_storage_mutation", message: errorMessage(error) });
      store.save();
      return reply.code(500).send({ error: "plugin_runtime_error", message: "Plugin command returned invalid storage mutations" });
    }
    const bridgeProposals = preparePluginBridgeProposals(store, request.params.campaignId, plugin, commandResult.bridgeRequests ?? [], { kind: "command", command, actorUserId: userId });
    if (!bridgeProposals.ok) {
      appendPluginCommandFailureAudit(store, { campaignId: request.params.campaignId, userId, plugin, command, reason: bridgeProposals.reason, message: bridgeProposals.message });
      store.save();
      return reply.code(bridgeProposals.statusCode).send(bridgeProposals.payload);
    }
    const tokenMoveEvents = commitPluginBridgeTokenMoves(store, request.params.campaignId, plugin, bridgeProposals.tokenMoves, { kind: "command", command, actorUserId: userId });
    const message = createTimestamped("msg", { campaignId: request.params.campaignId, userId: plugin.id, type: "plugin" as const, body: commandResult.body, visibility: commandResult.visibility, recipientUserIds: [] }) satisfies ChatMessage;
    const proposal: Proposal = createTimestamped("prop", { campaignId: request.params.campaignId, createdByUserId: userId, createdByType: "plugin" as const, sourceId: plugin.id, title: `${plugin.name}: ${command}`, summary: `Review plugin chat output${storageProposal.changes.length > 0 ? " and plugin storage changes" : ""} before applying it to the campaign.`, status: "pending" as const, changesJson: [{ entity: "chat", action: "create", data: { ...message } }, ...storageProposal.changes], diffJson: { pluginId: plugin.id, command, sandbox: plugin.source.sandbox, packageId: plugin.source.packageId, version: plugin.version, checksum: pluginPackageIdentityChecksum(plugin), storageMutation: storageProposal.summary }, approvalRequired: true });
    proposal.history = [proposalHistoryEntry({ action: "created", status: "pending", at: proposal.createdAt, actorUserId: userId, actorType: "plugin", auditAction: "plugin.chatCommand.proposed" })];
    const proposals = [proposal, ...bridgeProposals.proposals];
    Object.assign(proposal.diffJson, pluginProposalStamp(store, proposal.campaignId, plugin.id, proposal.changesJson));
    store.state.proposals.push(...proposals);
    appendServerAuditLog(store, userId, { campaignId: request.params.campaignId, action: "plugin.chatCommand.proposed", targetType: "proposal", targetId: proposal.id, after: { pluginId: plugin.id, command, proposalIds: proposals.map((item) => item.id), changeCount: proposals.reduce((total, item) => total + item.changesJson.length, 0), bridgeCount: commandResult.bridgeRequests?.length ?? 0, storageMutation: storageProposal.summary, packageId: plugin.source.packageId, version: plugin.version, sandbox: plugin.source.sandbox } });
    store.save();
    for (const event of tokenMoveEvents) broadcast(event);
    for (const createdProposal of proposals) {
      broadcast(createEvent({ campaignId: createdProposal.campaignId, type: "proposal.created", actorUserId: userId, targetId: createdProposal.id, payload: createdProposal }));
    }
    const callerPermissions = permissionsForUser(store, userId, request.params.campaignId);
    const visibleProposals = proposals.filter((candidate) => proposalVisibleToUser(store.state, userId, request.params.campaignId, callerPermissions, candidate));
    const hiddenProposalIds = new Set(proposals.filter((candidate) => !visibleProposals.includes(candidate)).map((candidate) => candidate.id));
    return {
      pluginId: plugin.id,
      command,
      proposal: visibleProposals.includes(proposal) ? proposal : undefined,
      proposals: visibleProposals,
      bridgeReceipts: Object.fromEntries(Object.entries(bridgeProposals.receipts).filter(([, receipt]) => !hiddenProposalIds.has(receipt))),
      chat: canReadChatMessage(store, userId, message) ? message : undefined,
      storageMutation: canReadPluginStorage ? storageProposal.summary : undefined,
      approvalRequired: true,
    };
  });

  function appendPluginCommandFailureAudit(store: StateStore, input: { campaignId: string; userId: string; plugin: LoadedPlugin; command: string; reason: string; message: string }) {
    store.state.auditLogs.push(createTimestamped("audit", { campaignId: input.campaignId, actorUserId: input.userId, actorType: "plugin" as const, action: "plugin.chatCommand.failed", targetType: "plugin", targetId: input.plugin.id, after: { pluginId: input.plugin.id, command: input.command, reason: input.reason, message: input.message.slice(0, 200), sandbox: input.plugin.source.sandbox, packageId: input.plugin.source.packageId, version: input.plugin.version, checksum: input.plugin.source.checksum, trustStatus: input.plugin.trust.status } }));
  }

  registerAdminPluginRoutes(app, { store, pluginRegistry, appendReadAudit: appendSerializedReadAudit, durableMutations });
  registerSystemRoutes(app, contentRoutes);
  registerCharacterPlanRoutes(app, contentRoutes);
  registerCharacterRoutes(app, contentRoutes);

  app.post<{ Params: { campaignId: string; systemId: string }; Body: { threatId?: string; customMonsterItemId?: string; name?: string; ownerUserId?: string } }>("/api/v1/campaigns/:campaignId/systems/:systemId/monsters", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.create");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Monster creation requires an Idempotency-Key header");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const system = findRegisteredSystem(store.state, request.params.systemId);
    if (!system) return notFound(reply, "System not found");
    if (system.id !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Monster creation is only supported for the D&D SRD runtime");
    if (request.body.threatId && request.body.customMonsterItemId) return badRequest(reply, "Choose either a bundled threat or a campaign custom monster, not both");
    const customItem = request.body.customMonsterItemId ? store.state.items.find((item) => item.id === request.body.customMonsterItemId && isDndCustomContentItem(item, request.params.campaignId) && item.type === "monster") : undefined;
    if (request.body.customMonsterItemId && !customItem) return notFound(reply, "Campaign custom monster not found");
    if (customItem && !canCampaign(store, userId, request.params.campaignId, "campaign.update")) return forbidden(reply, "Missing permission: campaign.update");
    const bundledThreat = customItem || !request.body.threatId ? undefined : dnd5eSrdEncounterThreat(request.body.threatId);
    if (!customItem && !bundledThreat) return notFound(reply, "Encounter threat not found");
    const customEntry = customItem ? dndCustomContentPayload(customItem).entry : undefined;
    const threat = customEntry ? { id: customEntry.id, systemId: customEntry.provenance.systemId, name: customEntry.name, summary: customEntry.summary, role: "custom", budget: Number(customEntry.data.xp ?? 0), challengeRating: String(customEntry.data.challengeRating ?? "0"), data: cloneRecord(customEntry.data), provenance: cloneCompendiumProvenance(customEntry.provenance) } : bundledThreat!;
    const data = customEntry ? dnd5eCustomMonsterActorData(customEntry) : dnd5eSrdMonsterActorData(threat.id);
    if (!data) return notFound(reply, "Monster stat block not found");
    const ownerUserId = campaignActorOwnerUserId(store, request.params.campaignId, request.body.ownerUserId, userId);
    if (!ownerUserId.ok) return badRequest(reply, ownerUserId.error);
    const actor = createTimestamped("act", { campaignId: request.params.campaignId, systemId: system.id, ownerUserId: ownerUserId.value, type: "monster", name: request.body.name?.trim() || threat.name, data: cloneRecord(data), permissions: {} }) satisfies Actor;
    store.state.actors.push(actor);
    store.save();
    broadcast(createEvent({ campaignId: actor.campaignId, type: "actor.created", targetId: actor.id, payload: actor }));
    const privateDataVisible = canReadActorPrivateData(store, userId, actor.campaignId, actor);
    return { threat, actor: actorPayloadForUser(store, userId, actor), ...(privateDataVisible ? { sheet: systemSheetForStore(store, actor, []) } : {}) };
  });

  function prepareMonsterPlacement(reply: FastifyReply, scene: Scene, userId: string, rawPlacement: unknown, index: number): { actor: Actor; token: Token; result: EncounterMonsterPlacementResult } | FastifyReply {
    const campaignId = scene.campaignId;
    if (!isRecord(rawPlacement)) return badRequest(reply, `Encounter monster placement ${index + 1} must be an object`);
    const threatId = normalizeNonEmptyString(rawPlacement.threatId);
    const customMonsterItemId = normalizeNonEmptyString(rawPlacement.customMonsterItemId);
    if (rawPlacement.threatId !== undefined && !threatId) return badRequest(reply, `Encounter monster placement ${index + 1} threatId must be a non-empty string`);
    if (rawPlacement.customMonsterItemId !== undefined && !customMonsterItemId) return badRequest(reply, `Encounter monster placement ${index + 1} customMonsterItemId must be a non-empty string`);
    if (Boolean(threatId) === Boolean(customMonsterItemId)) return badRequest(reply, `Encounter monster placement ${index + 1} must choose exactly one bundled threat or campaign custom monster`);
    const customItem = customMonsterItemId
      ? store.state.items.find((item) => item.id === customMonsterItemId && isDndCustomContentItem(item, campaignId) && item.type === "monster")
      : undefined;
    if (customMonsterItemId && !customItem) return notFound(reply, `Encounter monster placement ${index + 1} campaign custom monster not found`);
    if (customItem && !canCampaign(store, userId, campaignId, "campaign.update")) return forbidden(reply, "Missing permission: campaign.update");
    const bundledThreat = customItem || !threatId ? undefined : dnd5eSrdEncounterThreat(threatId);
    if (!customItem && !bundledThreat) return notFound(reply, `Encounter monster placement ${index + 1} encounter threat not found`);
    const customEntry = customItem ? dndCustomContentPayload(customItem).entry : undefined;
    const threat = customEntry
      ? { id: customEntry.id, systemId: customEntry.provenance.systemId, name: customEntry.name, summary: customEntry.summary, role: "custom", budget: Number(customEntry.data.xp ?? 0), challengeRating: String(customEntry.data.challengeRating ?? "0"), data: cloneRecord(customEntry.data), provenance: cloneCompendiumProvenance(customEntry.provenance) }
      : bundledThreat!;
    const data = customEntry ? dnd5eCustomMonsterActorData(customEntry) : dnd5eSrdMonsterActorData(threat.id);
    if (!data) return notFound(reply, `Encounter monster placement ${index + 1} monster stat block not found`);
    const ownerUserId = campaignActorOwnerUserId(store, campaignId, rawPlacement.ownerUserId, userId);
    if (!ownerUserId.ok) return badRequest(reply, `Encounter monster placement ${index + 1}: ${ownerUserId.error}`);
    if (rawPlacement.name !== undefined && typeof rawPlacement.name !== "string") return badRequest(reply, `Encounter monster placement ${index + 1} name must be a string`);
    const requestedName = typeof rawPlacement.name === "string" ? rawPlacement.name.trim() : "";
    if (requestedName.length > 160) return badRequest(reply, `Encounter monster placement ${index + 1} name must be at most 160 characters`);
    const x = finiteNumberFromUnknown(rawPlacement.x);
    const y = finiteNumberFromUnknown(rawPlacement.y);
    const width = finiteNumberFromUnknown(rawPlacement.width);
    const height = finiteNumberFromUnknown(rawPlacement.height);
    if (x === undefined || y === undefined) return badRequest(reply, `Encounter monster placement ${index + 1} x and y must be finite numbers`);
    if (width === undefined || height === undefined || width <= 0 || height <= 0) return badRequest(reply, `Encounter monster placement ${index + 1} width and height must be greater than zero`);
    const normalizedLayer = normalizeTokenLayerPatch({ layer: rawPlacement.layer as TokenLayer | undefined });
    if ("error" in normalizedLayer) return badRequest(reply, `Encounter monster placement ${index + 1}: ${normalizedLayer.error}`);
    const disposition = rawPlacement.disposition;
    if (disposition !== undefined && disposition !== "friendly" && disposition !== "neutral" && disposition !== "hostile") {
      return badRequest(reply, `Encounter monster placement ${index + 1} disposition must be friendly, neutral, or hostile`);
    }
    const actor = createTimestamped("act", { campaignId, systemId: DND_5E_SRD_SYSTEM_ID, ownerUserId: ownerUserId.value, type: "monster", name: requestedName || threat.name, data: cloneRecord(data), permissions: {} }) satisfies Actor;
    const token = createTimestamped("tok", {
      sceneId: scene.id,
      actorId: actor.id,
      name: actor.name,
      x,
      y,
      width,
      height,
      rotation: 0,
      elevation: 0,
      layer: normalizedLayer.patch.layer ?? "player",
      hidden: false,
      locked: false,
      visionEnabled: true,
      visionRadius: 160,
      disposition: disposition ?? "hostile",
      ownerUserIds: canReadHiddenTokens(store, userId, campaignId) ? [] : [userId],
      notes: "",
      conditions: [],
      auras: [],
      targetedByUserIds: [],
      metadata: {},
    }) satisfies Token;
    const privateDataVisible = canReadActorPrivateData(store, userId, campaignId, actor);
    return {
      actor,
      token,
      result: {
        threat: threat as unknown as Record<string, unknown>,
        actor: actorPayloadForUser(store, userId, actor),
        sceneToken: token,
        ...(privateDataVisible ? { sheet: systemSheetForStore(store, actor, []) as unknown as Record<string, unknown> } : {}),
      },
    };
  }

  registerCompendiumPlacementRoutes(app, {
    store, prepareMonsterPlacement, nextRevisionTimestamp, stageRequestEventsUntilDurableSave, broadcast,
    requireCampaignPermission: (reply, headers, campaignId, permission) => requireCampaignPermission(store, reply, headers, campaignId, permission),
    currentUserId: (headers) => currentUserId(store, headers),
    actorForUser: (userId, actor) => actorPayloadForUser(store, userId, actor),
    sceneForUser: (userId, scene) => scenePayloadForUser(store, userId, scene),
    canReadScene: (userId, scene) => canReadSceneRecord(store, userId, scene),
    appendAudit: (userId, input) => appendServerAuditLog(store, userId, input),
  });

  app.post<{ Params: { sceneId: string }; Body: EncounterMonsterPlacementBatchInput }>("/api/v1/scenes/:sceneId/encounter-monster-placements", async (request, reply) => {
    const campaignId = campaignIdForScene(store, request.params.sceneId);
    if (!campaignId) return notFound(reply, "Scene not found");
    const actorAllowed = requireCampaignPermission(store, reply, request.headers, campaignId, "actor.create");
    if (actorAllowed !== true) return actorAllowed;
    const tokenAllowed = requireCampaignPermission(store, reply, request.headers, campaignId, "token.create");
    if (tokenAllowed !== true) return tokenAllowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Encounter monster placement requires an Idempotency-Key header");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const rawBody: Record<string, unknown> = isRecord(request.body) ? request.body : {};
    const encounterId = normalizeNonEmptyString(rawBody.encounterId);
    if (!encounterId) return badRequest(reply, "Encounter monster placement requires encounterId");
    const encounterAllowed = requireCampaignPermission(store, reply, request.headers, campaignId, "combat.manage");
    if (encounterAllowed !== true) return encounterAllowed;
    const encounter = store.state.encounters.find((candidate) => candidate.id === encounterId && candidate.campaignId === campaignId);
    if (!encounter) return notFound(reply, "Encounter not found in this campaign");
    const liveSessionResolution = resolveSingleLiveCampaignSession(store.state.campaignSessions, campaignId);
    if (!liveSessionResolution.ok) return conflict(reply, liveSessionResolution.message);
    const systemId = normalizeNonEmptyString(rawBody.systemId);
    if (!systemId) return badRequest(reply, "Encounter monster placement requires systemId");
    const system = findRegisteredSystem(store.state, systemId);
    if (!system) return notFound(reply, "System not found");
    if (system.id !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Monster creation is only supported for the D&D SRD runtime");
    if (!Array.isArray(rawBody.placements) || rawBody.placements.length < 1 || rawBody.placements.length > 100) {
      return badRequest(reply, "Encounter monster placement requires between 1 and 100 placements");
    }
    const scene = store.state.scenes.find((candidate) => candidate.id === request.params.sceneId)!;
    const prepared: Array<{ actor: Actor; token: Token; result: EncounterMonsterPlacementResult }> = [];
    for (const [index, rawPlacement] of rawBody.placements.entries()) {
      const placement = prepareMonsterPlacement(reply, scene, userId, rawPlacement, index);
      if (!("result" in placement)) return placement;
      prepared.push(placement);
    }
    const staging = validateEncounterStaging(reply, store, userId, scene, encounter, systemId, rawBody.expectedEncounterUpdatedAt, prepared);
    if (staging !== true) return staging;
    const placedTokenIds = prepared.map((placement) => placement.token.id);
    if (exceedsSceneVisionBudget(scene.walls, scene.lights, store.state.tokens, scene.id, prepared.map(({ token }) => token))) throw new SceneVisionBudgetError();
    const encounterTokenIdsBefore = [...encounter.tokenIds];
    store.state.actors.push(...prepared.map((placement) => placement.actor));
    store.state.tokens.push(...prepared.map((placement) => placement.token));
    encounter.tokenIds = [...new Set([...encounter.tokenIds, ...placedTokenIds])];
    encounter.updatedAt = nextRevisionTimestamp(encounter.updatedAt);
    const linkedSession = linkEncounterToLiveSession(liveSessionResolution.session, encounter.id, userId, nextRevisionTimestamp(liveSessionResolution.session?.updatedAt ?? encounter.updatedAt));
    scene.updatedAt = nextRevisionTimestamp(scene.updatedAt);
    appendServerAuditLog(store, userId, { campaignId, action: "encounter.tokens.link", targetType: "encounter", targetId: encounter.id, before: { tokenIds: encounterTokenIdsBefore }, after: { addedTokenIds: placedTokenIds, tokenIds: encounter.tokenIds } });
    if (linkedSession) appendServerAuditLog(store, userId, { campaignId, action: "campaign.session.encounterLink", targetType: "campaign_session", targetId: linkedSession.id, after: { encounterId: encounter.id, encounterIds: linkedSession.encounterIds } });
    store.save();
    stageRequestEventsUntilDurableSave(request, () => {
      for (const placement of prepared) {
        broadcast(createEvent({ campaignId, type: "actor.created", targetId: placement.actor.id, payload: placement.actor }));
        broadcast(createEvent({ campaignId, type: "token.created", targetId: placement.token.id, payload: placement.token }));
      }
      broadcast(createEvent({ campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
      broadcast(createEvent({ campaignId, type: "encounter.updated", actorUserId: userId, targetId: encounter.id, payload: encounter }));
      if (linkedSession) broadcast(createEvent({ campaignId, type: "campaign.session.updated", actorUserId: userId, targetId: linkedSession.id, payload: linkedSession }));
    });
    return { placements: prepared.map((placement) => placement.result), scene, encounter, ...(linkedSession ? { campaignSession: sessionForUser(store, userId, linkedSession) } : {}) } satisfies EncounterMonsterPlacementBatchResult;
  });

  registerCharacterImportRoutes(app, contentRoutes);
  registerCharacterManagementRoutes(app, contentRoutes);
  registerDetectionRoutes(app, { ...contentRoutes, isTokenVisibleToUser, projectedSight: detectionOwnerSight, createCreatureSight });
  registerPartyRestRoutes(app, contentRoutes);
  registerDiceFairnessRoutes(app, contentRoutes);
  registerPushNotificationRoutes(app, { store, push, requireUser, sessionId: (headers) => findSessionFromCredential(store, sessionCredentialFromRequest(undefined, headers))?.id });
  registerStrikeDefenseRoutes(app, { ...contentRoutes, combatPayloadForUser, combatActionPayloadForUser, sightForRequest });

  registerCompendiumRoutes(app, contentRoutes);
  registerDndMonsterVariantRoutes(app, contentRoutes);
  registerCustomContentRoutes(app, contentRoutes);
  registerDndHomebrewRoutes(app, contentRoutes);
  registerRulebookRoutes(app, contentRoutes);
  registerBookReadingRoutes(app, { ...contentRoutes, bookReader });
  registerBeyondRoutes(app, { ...contentRoutes, bookReader, beyondCopier });

  registerActorCompendiumRoutes(app, contentRoutes);
  registerActorConditionRoutes(app, contentRoutes);

  registerCalculationOverrideRoutes(app, contentRoutes);

  registerControlledCreatureRoutes(app, { ...contentRoutes, readPreparedPreview, combatPayloadForUser });
  registerCharacterReviewRoutes(app, contentRoutes);

  const reviewedActors = { store, broadcast, requireUser, readPreparedPreview };
  registerSpellPreparationRoutes(app, reviewedActors);

  registerActorProgressionRoutes(app, { ...reviewedActors, showMoment, requireCampaignPermission });

  registerActorRulesRoutes(app, { store, broadcast });

  registerActorRollRoutes(app, { store, broadcast, showMoment, sightForRequest });

  registerSystemInstallRoutes(app, { store, requireCampaignPermission, requireServerAdmin: adminRoutes.requireServerAdmin });

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/dogfood-report-bundle", async (request, reply) => {
    if (workerAuthorizationRequested(request.headers)) {
      const authorization = await authorizePhasedWorkerDispatch(store, durableMutations, request, reply, { method: "GET", path: request.url });
      if (!authorization.ok) return authorization.response;
    } else {
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!isServerAdminUser(store, userId)) {
        const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "campaign.update");
        if (allowed !== true) return allowed;
      }
    }
    flushStore(store);
    return makeDogfoodReportBundle(store.state, request.params.campaignId);
  });

  registerCampaignRoutes(app, { store, durableMutations, assetStorage, ingestVaultAsset, broadcast, sendSceneRead, pluginRegistry, campaignPresence, campaignArchiveStreamLimits });

  app.post<{ Body: CampaignImportPayload }>("/api/v1/import/campaign", { bodyLimit: campaignArchiveImportMaxBytes() }, async (request, reply) => {
    let workerExecution: WorkerJobExecution | undefined;
    let userId: string;
    if (workerAuthorizationRequested(request.headers)) {
      const authorization = authorizeWorkerDispatchRoute(store, reply, request.headers, { method: "POST", path: request.url, body: request.body });
      if (!authorization.ok) return authorization.response;
      workerExecution = authorization.execution;
      const creatorUserId = workerExecutionUserId(store, reply, workerExecution);
      if (typeof creatorUserId !== "string") return creatorUserId;
      userId = creatorUserId;
    } else {
      const authorized = requireUser(store, reply, request.headers);
      if (typeof authorized !== "string") return authorized;
      userId = authorized;
    }
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Campaign import requires an Idempotency-Key header");
    if (!isRecord(request.body)) return badRequest(reply, "Campaign import payload must be an object");
    const payload = request.body as CampaignImportPayload;
    const wrappedPayload = "archive" in payload;
    const archiveShape = validateCampaignArchiveShape(wrappedPayload ? payload.archive : payload, { maxAssetBytes });
    if (!archiveShape.ok) return badRequest(reply, archiveShape.error);
    const mode = wrappedPayload ? (payload.mode ?? "upsert") : "upsert";
    const scope = wrappedPayload ? (payload.scope ?? "all") : "all";
    const regenerateIds = wrappedPayload && payload.regenerateIds === true;
    if (!isArchiveImportMode(mode)) return reply.code(400).send({ error: "unsupported_import_mode", mode });
    if (!isArchiveImportScope(scope)) return reply.code(400).send({ error: "unsupported_import_scope", scope });
    const selectedCollections = normalizeArchiveImportCollections(scope, wrappedPayload ? payload.collections : undefined);
    if (!selectedCollections.ok) return badRequest(reply, selectedCollections.error);
    if (archiveShape.value.format !== "ottx") return reply.code(400).send({ error: "unsupported_archive_format" });
    if (!isSupportedArchiveVersion(archiveShape.value.version)) return reply.code(400).send({ error: "unsupported_archive_version", version: archiveShape.value.version });
    const workspace = organizationWorkspaceRecordForRequest(store, userId, request.headers);
    const archive = normalizeArchiveForImport(archiveShape.value, workspace.id);

    const importWarnings = archiveImportDependencyWarnings(scope, selectedCollections.value, archive);
    const selected = archiveForImportScope(archive, scope, selectedCollections.value);
    const selectedArchive = regenerateIds ? archiveWithRegeneratedIds(selected, {
      userId, organizationId: workspace.id, independent: wrappedPayload && payload.copyName !== undefined,
    }) : selected;
    const scopedArchive = secureArchiveIdentityForImport(store.state, selectedArchive, { userId, organizationId: workspace.id, warnings: importWarnings, allowAccountCreation: isServerAdminUser(store, userId) });
    if (!canRestoreTokenFaces(store, userId, scopedArchive)) return forbidden(reply, "Ask a GM to restore private token faces.");
    const conflicts = findArchiveConflicts(store.state, scopedArchive);
    const referenceProtection = archiveReferenceProtection(store.state, scopedArchive, { requireResolvedReferences: scope === "all", hasSystemRuntimeCapability, normalizedEncounterThreatSelections });
    if (!referenceProtection.ok) return badRequest(reply, referenceProtection.error);
    const protectedCampaignIds = new Set([...existingArchiveCampaignIds(store.state, scopedArchive), ...campaignIdsForArchiveConflicts(store.state, conflicts), ...referenceProtection.campaignIds]);
    if (!workerExecution) {
      for (const campaignId of protectedCampaignIds) {
        const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.update");
        if (allowed !== true) return allowed;
      }
    }
    const reviewed = checkArchiveReview(store.state, {
      userId, organizationId: workspace.id, mode, scope, collections: selectedCollections.value, regenerateIds,
      source: archiveShape.value, incoming: scopedArchive, protectedCampaignIds, conflicts, options: wrappedPayload ? payload : {},
    });
    if (reviewed.status !== 200) return reviewed.status === 400 ? badRequest(reply, reviewed.error) : conflict(reply, reviewed.error);
    if (mode !== "dry_run" && protectedCampaignIds.size > 0) {
      if (!wrappedPayload) return badRequest(reply, "Existing campaign imports require a wrapped payload with expectedUpdatedAt");
      if (protectedCampaignIds.size > 1) return badRequest(reply, "Import one existing campaign at a time so its exact revision can be verified");
      const campaignId = [...protectedCampaignIds][0]!;
      const campaign = store.state.campaigns.find((candidate) => candidate.id === campaignId)!;
      const revision = requireExpectedRevision(reply, {
        resourceType: "campaign",
        resourceId: campaign.id,
        currentUpdatedAt: campaign.updatedAt,
        expectedUpdatedAt: payload.expectedUpdatedAt,
        current: campaign,
        label: "Campaign import",
      });
      if (revision !== true) return revision;
    }
    if (mode === "reject_conflicts" && conflicts.length > 0) {
      return reply.code(409).send({ error: "import_conflict", conflicts });
    }

    const skippedConflicts = mode === "skip_conflicts" ? conflicts : [];
    const archiveToMerge = (reviewed.review?.mode ?? mode) === "skip_conflicts" ? archiveWithoutConflicts(scopedArchive, conflicts) : scopedArchive;
    const archiveToRestore = mode === "dry_run" ? scopedArchive : archiveToMerge;
    const scenesAllowed = reviewArchiveScenes(store, reply, userId, archiveToMerge);
    if (scenesAllowed !== true) return scenesAllowed;
    const operationId = createId("arcimp");
    const stateBeforeImport = store.state;
    preflightArchiveSystemDependencies(stateBeforeImport, archiveToRestore);
    const assetInverseSteps = mode === "dry_run" ? [] : await prepareCampaignArchiveImportAssetSteps(assetStorage, stateBeforeImport, archiveToMerge, operationId);
    let assetRestore: ArchiveAssetRestoreTransaction;
    const archiveRestoreAbort = new AbortController();
    Reflect.set(request, archiveImportAbortControllerSymbol, archiveRestoreAbort);
    try {
      assetRestore = await restoreArchivedAssetFiles(assetStorage, archiveToRestore, {
        dryRun: mode === "dry_run",
        signal: archiveRestoreAbort.signal,
        onTransaction: (transaction) => {
          // Expose the compensation journal before the first object write so
          // onRequestAbort can roll back a restore that is still in flight.
          Reflect.set(request, archiveImportAssetRestoreSymbol, withCampaignArchiveImportRecoveryCleanup(transaction, assetStorage, assetInverseSteps));
        },
      });
      assetRestore = withCampaignArchiveImportRecoveryCleanup(assetRestore, assetStorage, assetInverseSteps);
    } catch (error) {
      await deleteCampaignArchiveImportInverseObjects(assetStorage, assetInverseSteps);
      if (!(error instanceof ArchiveAssetRestoreError)) throw error;
      return badRequest(reply, `Archive asset file restore failed: ${errorMessage(error)}`);
    }
    const restoredAssetFiles = assetRestore.restoredFiles;
    if (mode === "dry_run") {
      return { importedCampaignIds: scopedArchive.data.campaigns.map((item) => item.id), counts: countArchiveRecords(scopedArchive), conflicts, assetFiles: restoredAssetFiles, dryRun: true, importScope: scope, importCollections: selectedCollections.value, importWarnings, review: reviewed.review };
    }
    Reflect.set(request, archiveImportAssetRestoreSymbol, assetRestore);
    Reflect.set(request, archiveImportStateSnapshotSymbol, stateBeforeImport);
    try {
      // Build the complete next state off to the side. A merge exception cannot
      // expose a campaign whose collections were only partly applied.
      const nextState = stateForArchiveMerge(stateBeforeImport, archiveToMerge);
      const counts = mergeArchive(nextState, archiveToMerge);
      advanceImportedDeclarativeBindingRevisions(stateBeforeImport, nextState, nextRevisionTimestamp);
      migrateDnd5eSrdStoredArmorClassIntent(nextState, { initiatedByUserId: userId });
      for (const campaignId of protectedCampaignIds) {
        const previous = stateBeforeImport.campaigns.find((campaign) => campaign.id === campaignId);
        const imported = nextState.campaigns.find((campaign) => campaign.id === campaignId);
        if (previous && imported) imported.updatedAt = nextRevisionTimestamp(previous.updatedAt);
      }
      const operationCampaignIds = [...new Set([...protectedCampaignIds, ...archiveToMerge.data.campaigns.map((campaign) => campaign.id)])];
      const operation = createCampaignArchiveImportOperation({ id: operationId, stateBefore: stateBeforeImport, stateAfter: nextState, archive: archiveToMerge, campaignIds: operationCampaignIds, createdByUserId: userId, mode, scope, collections: selectedCollections.value, assetSteps: assetInverseSteps });
      nextState.campaignArchiveImportOperations = [...stateBeforeImport.campaignArchiveImportOperations, operation];
      const auditedCampaignIds = new Set([...protectedCampaignIds, ...archiveToMerge.data.campaigns.map((campaign) => campaign.id)]);
      for (const campaignId of auditedCampaignIds) {
        nextState.auditLogs.push(createTimestamped("audit", { campaignId, actorUserId: workerExecution ? undefined : userId, actorType: workerExecution ? ("system" as const) : ("user" as const), action: "campaign.import", targetType: "campaign_archive", targetId: campaignId, after: { ...(workerExecution ? { workerId: workerExecution.workerId, jobId: workerExecution.job.id, jobType: workerExecution.job.type } : {}), mode, scope, regenerateIds, importCollections: selectedCollections.value, recordCount: Object.values(counts).reduce((total, count) => total + count, 0), conflictCount: conflicts.length, skippedConflictCount: skippedConflicts.length, restoredAssetFiles } }) satisfies AuditLog);
      }

      // Keep the object compensation journal live through an explicit flush.
      // Idempotent requests may defer replace() persistence until response time,
      // which is too late to safely discard the object rollback snapshots.
      store.replace(nextState);
      store.flush?.();
      broadcastCardDeckChanges(stateBeforeImport.cardDecks, nextState.cardDecks, userId, broadcast);
      return { importedCampaignIds: archiveToMerge.data.campaigns.map((item) => item.id), counts, conflicts, assetFiles: restoredAssetFiles, skippedConflicts, importScope: scope, importCollections: selectedCollections.value, importWarnings, operation: publicCampaignArchiveImportOperation(operation) };
    } catch (error) {
      await rollbackCampaignArchiveImport(store, stateBeforeImport, assetRestore, error);
    }
  });

  app.post<{ Body: ParsedCampaignArchiveStream; Querystring: CampaignArchiveReviewOptions & { mode?: string; scope?: string; collections?: string; regenerateIds?: boolean | string; expectedUpdatedAt?: string } }>("/api/v1/import/campaign/stream", async (request, reply) => {
    if (!isParsedCampaignArchiveStream(request.body)) return badRequest(reply, "Campaign archive stream payload is invalid");
    const parsed = request.body;
    try {
      let workerExecution: WorkerJobExecution | undefined;
      let userId: string;
      if (workerAuthorizationRequested(request.headers)) {
        const authorization = authorizeWorkerDispatchRoute(store, reply, request.headers, { method: "POST", path: request.url, body: request.body });
        if (!authorization.ok) return authorization.response;
        workerExecution = authorization.execution;
        const creatorUserId = workerExecutionUserId(store, reply, workerExecution);
        if (typeof creatorUserId !== "string") return creatorUserId;
        userId = creatorUserId;
      } else {
        const preauthenticated = Reflect.get(request, archiveStreamAuthenticatedUserSymbol);
        const authorized = requireUser(store, reply, request.headers);
        if (typeof authorized !== "string") return authorized;
        if (typeof preauthenticated === "string" && preauthenticated !== authorized) return unauthorized(reply, "Authenticated user changed while parsing campaign archive");
        userId = authorized;
      }

      const archiveShape = validateCampaignArchiveShape(parsed.archive, { maxAssetBytes });
      if (!archiveShape.ok) return badRequest(reply, archiveShape.error);
      const mode = request.query.mode ?? "upsert";
      const scope = request.query.scope ?? "all";
      const regenerateIds = request.query.regenerateIds === true || request.query.regenerateIds === "true";
      const requestedCollections = request.query.collections
        ? (request.query.collections
            .split(",")
            .map((collection) => collection.trim())
            .filter(Boolean) as Array<keyof EngineState>)
        : undefined;
      if (!isArchiveImportMode(mode)) return reply.code(400).send({ error: "unsupported_import_mode", mode });
      if (!isArchiveImportScope(scope)) return reply.code(400).send({ error: "unsupported_import_scope", scope });
      const selectedCollections = normalizeArchiveImportCollections(scope, requestedCollections);
      if (!selectedCollections.ok) return badRequest(reply, selectedCollections.error);
      if (archiveShape.value.format !== "ottx") return reply.code(400).send({ error: "unsupported_archive_format" });
      if (!isSupportedArchiveVersion(archiveShape.value.version)) return reply.code(400).send({ error: "unsupported_archive_version", version: archiveShape.value.version });
      const workspace = organizationWorkspaceRecordForRequest(store, userId, request.headers);
      const stagedArchive = parsed.archiveWithStagedFilePlaceholders();
      const archive = normalizeArchiveForImport({ ...archiveShape.value, manifest: { ...archiveShape.value.manifest, assetFileCount: stagedArchive.files?.length ?? 0 }, files: stagedArchive.files }, workspace.id);

      const importWarnings = archiveImportDependencyWarnings(scope, selectedCollections.value, archive);
      const selected = archiveForImportScope(archive, scope, selectedCollections.value);
      const selectedArchive = regenerateIds ? archiveWithRegeneratedIds(selected, {
        userId, organizationId: workspace.id, independent: request.query.copyName !== undefined,
      }) : selected;
      const scopedArchive = secureArchiveIdentityForImport(store.state, selectedArchive, { userId, organizationId: workspace.id, warnings: importWarnings, allowAccountCreation: isServerAdminUser(store, userId) });
      if (!canRestoreTokenFaces(store, userId, scopedArchive)) return forbidden(reply, "Ask a GM to restore private token faces.");
      const conflicts = findArchiveConflicts(store.state, scopedArchive);
      const referenceProtection = archiveReferenceProtection(store.state, scopedArchive, { requireResolvedReferences: scope === "all", hasSystemRuntimeCapability, normalizedEncounterThreatSelections });
      if (!referenceProtection.ok) return badRequest(reply, referenceProtection.error);
      const protectedCampaignIds = new Set([...existingArchiveCampaignIds(store.state, scopedArchive), ...campaignIdsForArchiveConflicts(store.state, conflicts), ...referenceProtection.campaignIds]);
      if (!workerExecution) {
        for (const campaignId of protectedCampaignIds) {
          const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.update");
          if (allowed !== true) return allowed;
        }
      }
      const reviewed = checkArchiveReview(store.state, {
        userId, organizationId: workspace.id, mode, scope, collections: selectedCollections.value, regenerateIds,
        source: archiveShape.value, streamDigest: parsed.requestDigest, incoming: scopedArchive, protectedCampaignIds, conflicts, options: request.query,
      });
      if (reviewed.status !== 200) return reviewed.status === 400 ? badRequest(reply, reviewed.error) : conflict(reply, reviewed.error);
      if (mode !== "dry_run" && protectedCampaignIds.size > 0) {
        if (protectedCampaignIds.size > 1) return badRequest(reply, "Import one existing campaign at a time so its exact revision can be verified");
        const campaignId = [...protectedCampaignIds][0]!;
        const campaign = store.state.campaigns.find((candidate) => candidate.id === campaignId)!;
        const revision = requireExpectedRevision(reply, {
          resourceType: "campaign",
          resourceId: campaign.id,
          currentUpdatedAt: campaign.updatedAt,
          expectedUpdatedAt: request.query.expectedUpdatedAt,
          current: campaign,
          label: "Campaign import",
        });
        if (revision !== true) return revision;
      }
      if (mode === "reject_conflicts" && conflicts.length > 0) {
        return reply.code(409).send({ error: "import_conflict", conflicts });
      }

      const skippedConflicts = mode === "skip_conflicts" ? conflicts : [];
      const archiveToMerge = (reviewed.review?.mode ?? mode) === "skip_conflicts" ? archiveWithoutConflicts(scopedArchive, conflicts) : scopedArchive;
      const archiveToRestore = mode === "dry_run" ? scopedArchive : archiveToMerge;
      const scenesAllowed = reviewArchiveScenes(store, reply, userId, archiveToMerge);
      if (scenesAllowed !== true) return scenesAllowed;
      const operationId = createId("arcimp");
      const stateBeforeImport = store.state;
      preflightArchiveSystemDependencies(stateBeforeImport, archiveToRestore);
      const assetInverseSteps = mode === "dry_run" ? [] : await prepareCampaignArchiveImportAssetSteps(assetStorage, stateBeforeImport, archiveToMerge, operationId);
      let assetRestore: ArchiveAssetRestoreTransaction;
      const archiveRestoreAbort = new AbortController();
      Reflect.set(request, archiveImportAbortControllerSymbol, archiveRestoreAbort);
      try {
        assetRestore = await restoreStagedArchivedAssetFiles(assetStorage, archiveToRestore, parsed.claimStagedFiles(), {
          dryRun: mode === "dry_run",
          signal: archiveRestoreAbort.signal,
          onTransaction: (transaction) => {
            Reflect.set(request, archiveImportAssetRestoreSymbol, withCampaignArchiveImportRecoveryCleanup(transaction, assetStorage, assetInverseSteps));
          },
        });
        assetRestore = withCampaignArchiveImportRecoveryCleanup(assetRestore, assetStorage, assetInverseSteps);
      } catch (error) {
        await deleteCampaignArchiveImportInverseObjects(assetStorage, assetInverseSteps);
        if (!(error instanceof ArchiveAssetRestoreError)) throw error;
        return badRequest(reply, `Archive asset file restore failed: ${errorMessage(error)}`);
      }
      const restoredAssetFiles = assetRestore.restoredFiles;
      if (mode === "dry_run") {
        return { importedCampaignIds: scopedArchive.data.campaigns.map((item) => item.id), counts: countArchiveRecords(scopedArchive), conflicts, assetFiles: restoredAssetFiles, dryRun: true, importScope: scope, importCollections: selectedCollections.value, importWarnings, review: reviewed.review };
      }

      Reflect.set(request, archiveImportAssetRestoreSymbol, assetRestore);
      Reflect.set(request, archiveImportStateSnapshotSymbol, stateBeforeImport);
      try {
        const nextState = stateForArchiveMerge(stateBeforeImport, archiveToMerge);
        const counts = mergeArchive(nextState, archiveToMerge);
      advanceImportedDeclarativeBindingRevisions(stateBeforeImport, nextState, nextRevisionTimestamp);
        migrateDnd5eSrdStoredArmorClassIntent(nextState, { initiatedByUserId: userId });
        for (const campaignId of protectedCampaignIds) {
          const previous = stateBeforeImport.campaigns.find((campaign) => campaign.id === campaignId);
          const imported = nextState.campaigns.find((campaign) => campaign.id === campaignId);
          if (previous && imported) imported.updatedAt = nextRevisionTimestamp(previous.updatedAt);
        }
        const operationCampaignIds = [...new Set([...protectedCampaignIds, ...archiveToMerge.data.campaigns.map((campaign) => campaign.id)])];
        const operation = createCampaignArchiveImportOperation({ id: operationId, stateBefore: stateBeforeImport, stateAfter: nextState, archive: archiveToMerge, campaignIds: operationCampaignIds, createdByUserId: userId, mode, scope, collections: selectedCollections.value, assetSteps: assetInverseSteps });
        nextState.campaignArchiveImportOperations = [...stateBeforeImport.campaignArchiveImportOperations, operation];
        const auditedCampaignIds = new Set([...protectedCampaignIds, ...archiveToMerge.data.campaigns.map((campaign) => campaign.id)]);
        for (const campaignId of auditedCampaignIds) {
          nextState.auditLogs.push(createTimestamped("audit", { campaignId, actorUserId: workerExecution ? undefined : userId, actorType: workerExecution ? ("system" as const) : ("user" as const), action: "campaign.import", targetType: "campaign_archive", targetId: campaignId, after: { ...(workerExecution ? { workerId: workerExecution.workerId, jobId: workerExecution.job.id, jobType: workerExecution.job.type } : {}), transport: "framed_stream", mode, scope, regenerateIds, importCollections: selectedCollections.value, recordCount: Object.values(counts).reduce((total, count) => total + count, 0), conflictCount: conflicts.length, skippedConflictCount: skippedConflicts.length, restoredAssetFiles } }) satisfies AuditLog);
        }
        store.replace(nextState);
        store.flush?.();
        broadcastCardDeckChanges(stateBeforeImport.cardDecks, nextState.cardDecks, userId, broadcast);
        return { importedCampaignIds: archiveToMerge.data.campaigns.map((item) => item.id), counts, conflicts, assetFiles: restoredAssetFiles, skippedConflicts, importScope: scope, importCollections: selectedCollections.value, importWarnings, operation: publicCampaignArchiveImportOperation(operation) };
      } catch (error) {
        await rollbackCampaignArchiveImport(store, stateBeforeImport, assetRestore, error);
      }
    } finally {
      await parsed.cleanup();
    }
  });

  function requestBoardCapture(input: BoardCaptureRequest): Promise<AiBoardCaptureResult> {
    pruneExpiredBoardCaptures();
    if (hub.countMatching({ campaignId: input.campaignId, userId: input.userId }) === 0) {
      return Promise.resolve({ status: "board_capture_unavailable", reason: "No live web client is connected for this user and campaign.", sceneId: input.sceneId });
    }
    const requestId = createId("capreq");
    const expiresAt = new Date(Date.now() + boardCaptureRequestTimeoutMs()).toISOString();
    return new Promise<AiBoardCaptureResult>((resolve) => {
      const timer = setTimeout(() => {
        pendingBoardCaptures.delete(requestId);
        resolve({ status: "board_capture_unavailable", reason: "Timed out waiting for the live web client to capture the board.", sceneId: input.sceneId });
      }, boardCaptureRequestTimeoutMs());
      pendingBoardCaptures.set(requestId, { ...input, resolve, timer });
      // This transient request needs its answer before the calling tool can
      // commit. Send it directly through the normal per-seat visibility filter.
      broadcastToClients(createEvent({ campaignId: input.campaignId, type: "agent.boardCaptureRequested", actorUserId: input.userId, targetId: input.sceneId, payload: { requestId, userId: input.userId, sceneId: input.sceneId, expiresAt } }));
    });
  }

  function keepBoardPicture(input: Pick<StoredBoardCapture, "campaignId" | "userId" | "sceneId" | "body" | "width" | "height">): AiBoardCaptureResult {
    pruneExpiredBoardCaptures();
    const id = createId("cap");
    const token = randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + boardCaptureTtlMs()).toISOString();
    storedBoardCaptures.set(id, { ...input, id, token, createdAt: nowIso(), expiresAt });
    return { status: "captured", captureId: id, imageUrl: `${apiBaseUrlForInternalAgent()}/api/v1/agent/board-captures/${id}?token=${encodeURIComponent(token)}`, expiresAt, sceneId: input.sceneId, width: input.width, height: input.height, mimeType: "image/png" };
  }

  /** The pictures a tool's output points to, for the model to look at. Only what the same person asked for. */
  function toolPictures(userId: string, output: unknown): string[] {
    const captureId = isRecord(output) ? output.captureId : undefined;
    const capture = typeof captureId === "string" ? storedBoardCaptures.get(captureId) : undefined;
    return capture?.userId === userId ? [`data:image/png;base64,${capture.body.toString("base64")}`] : [];
  }

  function pruneExpiredBoardCaptures(): void {
    const now = Date.now();
    for (const [id, capture] of storedBoardCaptures.entries()) {
      if (Date.parse(capture.expiresAt) <= now) storedBoardCaptures.delete(id);
    }
  }

  async function ingestVaultAsset(target: StateStore, writer: Pick<AssetStorage, "put">, campaignId: string, sourceName: string, body: Buffer, kind: "demo" | "starter") {
    const mimeType = "image/webp";
    if (!body.length || body.length > maxAssetBytes) throw new Error(`Bundled asset is outside the upload size limit: ${sourceName}`);
    const scan = await scanUploadedAsset(body, mimeType, sourceName, { externalTransport: options.assetScannerTransport });
    if (scan.blocked) throw new Error(`Bundled asset was blocked by the upload scanner: ${sourceName}`);
    const checksum = checksumForBuffer(body);
    const duplicate = reusableUploadedAsset(target, campaignId, checksum, body.length, mimeType);
    if (duplicate) return duplicate;
    const persisted = await stageUploadedMapAsset(target, writer, { campaignId, body, mimeType, sourceName, checksum, folder: `${kind}/ember-vault`, tags: [kind], security: scan.security, prepared: await starterRenditions(checksum) });
    if (persisted.quotaExceeded) throw Object.assign(new Error(persisted.quotaExceeded.message), { statusCode: 413 });
    if (persisted.renditionWarnings.length) throw new Error(persisted.renditionWarnings[0]!.message);
    target.state.assets.push(persisted.asset);
    return persisted.asset;
  }

  if (installDemoPresentation) {
    const { writer, transaction } = stageNewAssets(assetStorage);
    try {
      flushStore(store);
      const staged = new MemoryStateStore(structuredClone(store.state));
      const installed = await seedDemoPresentation(staged, (id, name, bytes) => ingestVaultAsset(staged, writer, id, name, bytes, "demo"));
      if (installed) {
        try {
          store.replace(staged.state);
        } catch (error) {
          store.restoreDurableState?.();
          throw error;
        }
        await transaction.commit();
      }
    } catch (error) {
      await transaction.rollback().catch((err) => app.log.warn({ err }, "Unable to remove staged Ember Vault assets"));
      app.log.warn({ err: error }, "Unable to install the Ember Vault demo presentation");
    }
  }

  assetCleanupScheduler.start();
  storageBackupScheduler.start();
  const pushSchedule = maintenanceSchedule(() => push.maintain().catch((err) => app.log.error({ err }, "Push reminders failed")), true, 5 * 60);
  pushSchedule.start();
  onAppClose(() => {
    // The registry also contains children belonging to other live hosts.
    if (providersStarted) return stopLocalCodexAppServers();
  });
  // The last flush must run even if a failed dispatcher reported an error.
  onAppClose(() => flushStore(store));
  onAppClose(async () => {
    const drained = await Promise.allSettled([
      assetCleanupScheduler.stop(), storageBackupScheduler.stop(), pushSchedule.stop(),
    ]);
    await drainDurableRequests();
    await monsterPilot?.idle();
    // A plugin may publish another event while its own dispatch is finishing.
    // Drain that tail before settling the deliveries it enqueued.
    let tail: Promise<void>;
    do {
      tail = pluginEventQueue;
      drained.push(...await Promise.allSettled([tail]));
    } while (tail !== pluginEventQueue);
    // A withdrawn device can still enqueue a write after webhook persistence
    // fails. Neither delivery queue may outlive the store.
    drained.push(...await Promise.allSettled([webhookEventQueue, push.settled()]));
    const failed = drained.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
  });

  return app;
}
