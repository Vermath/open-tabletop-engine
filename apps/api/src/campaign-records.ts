import { checkAssetDestinations } from "./asset-reservations.js";
import {
  type Campaign, type CampaignArchive, type CampaignArchiveSystemRequirement, type EngineState, type MapAsset, makeArchive, nowIso,
  detachTokenReferences, permissionsForRole, type Scene,
} from "@open-tabletop/core";
import type { StoredBookReading } from "@open-tabletop/api-contracts";
import type { FastifyReply } from "fastify";
import { countOptionalBy, recordFromRecord, recordKeys } from "./app-values.js";
import { mergeArchive, stateForArchiveMerge } from "./archive-operations.js";
import { campaignIdForScene } from "./campaign-record-access.js";
import { assertDeclarativeArchiveDependencies, declarativeArchiveSystemRequirement } from "./declarative-system-archive.js";
import { isDeclarativeSystem } from "./declarative-system-host.js";
import { registeredSystems } from "./registries.js";
import { tokenLayer } from "./request-patches.js";
import { staleWriteConflict } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, forbidden, notFound } from "./route-errors.js";
import { isRecord, numberFromRecord } from "./route-input.js";
import type { StateStore } from "./store.js";
import type { TokenMoveBatchCommandFailure } from "./token-move-command.js";

export function campaignDeletionAuditSummary(store: StateStore, campaign: Campaign) {
  const sceneIds = new Set(store.state.scenes.filter((scene) => scene.campaignId === campaign.id).map((scene) => scene.id));
  const threadIds = new Set(store.state.aiThreads.filter((thread) => thread.campaignId === campaign.id).map((thread) => thread.id));
  return {
    id: campaign.id,
    name: campaign.name,
    visibility: campaign.visibility,
    defaultSystemId: campaign.defaultSystemId,
    scenes: sceneIds.size,
    members: store.state.members.filter((member) => member.campaignId === campaign.id).length,
    invites: store.state.invites.filter((invite) => invite.campaignId === campaign.id).length,
    assets: store.state.assets.filter((asset) => asset.campaignId === campaign.id).length,
    tokens: store.state.tokens.filter((token) => sceneIds.has(token.sceneId)).length,
    actors: store.state.actors.filter((actor) => actor.campaignId === campaign.id).length,
    journals: store.state.journals.filter((journal) => journal.campaignId === campaign.id).length,
    chatMessages: store.state.chat.filter((message) => message.campaignId === campaign.id).length,
    diceRolls: store.state.rolls.filter((roll) => roll.campaignId === campaign.id).length,
    combats: store.state.combats.filter((combat) => combat.campaignId === campaign.id).length,
    proposals: store.state.proposals.filter((proposal) => proposal.campaignId === campaign.id).length,
    aiThreads: threadIds.size,
    pluginStorageEntries: store.state.pluginStorage.filter((entry) => entry.campaignId === campaign.id).length,
    scimGroupRoleMappings: store.state.scimGroupRoleMappings.filter((mapping) => mapping.campaignId === campaign.id).length,
  };
}

export function campaignLifecycleAuditSummary(campaign: Campaign): Record<string, unknown> {
  return { id: campaign.id, name: campaign.name, visibility: campaign.visibility, defaultSystemId: campaign.defaultSystemId, archived: Boolean(campaign.archivedAt), archivedAt: campaign.archivedAt, archivedByUserId: campaign.archivedByUserId, restoredAt: campaign.restoredAt, restoredByUserId: campaign.restoredByUserId };
}

export function campaignUpdateAuditSummary(campaign: Campaign): Record<string, unknown> {
  return { id: campaign.id, name: campaign.name, descriptionLength: campaign.description.length, visibility: campaign.visibility, defaultSystemId: campaign.defaultSystemId, aiModel: campaign.aiModel };
}

export function sceneDeletionAuditSummary(store: StateStore, scene: Scene) {
  return { id: scene.id, campaignId: scene.campaignId, name: scene.name, folder: scene.folder, active: scene.active, width: scene.width, height: scene.height, gridSize: scene.gridSize, tokens: store.state.tokens.filter((token) => token.sceneId === scene.id).length, sceneChatMessages: store.state.chat.filter((message) => message.sceneId === scene.id).length, fogRegions: scene.fog.length, fogHistoryEntries: scene.fogHistory?.length ?? 0, walls: scene.walls.length, lights: scene.lights.length, annotations: scene.annotations?.length ?? 0, difficultTerrainRegions: scene.difficultTerrain?.length ?? 0, coverOverrides: scene.coverOverrides?.length ?? 0, sourceFogPresets: store.state.fogPresets.filter((preset) => preset.sourceSceneId === scene.id).length };
}

function campaignJob(job: EngineState["jobs"][number], campaignId: string, assetIds: Set<string>) {
  if (job.exportArtifacts?.some(({ asset }) => asset.campaignId === campaignId)) return true;
  const payload = job.payload;
  if (!isRecord(payload)) return false;
  if (payload.campaignId === campaignId) return true;
  if (job.type === "campaign.import" && isRecord(payload.archive)) {
    const { manifest, data } = payload.archive;
    return (isRecord(manifest) && manifest.campaignId === campaignId) ||
      (isRecord(data) && Array.isArray(data.campaigns) && data.campaigns.some((row) => isRecord(row) && row.id === campaignId));
  }
  // A reviewed maintenance job cannot be split without invalidating its target hash.
  return (job.type === "asset.storage.migrate" || job.type === "asset.storage.cleanup") &&
    Array.isArray(payload.assetIds) && payload.assetIds.some((id) => assetIds.has(id));
}

/** Return server-owned temporary files to dispose of only after the deletion commits. */
export function removeCampaignRecords(store: StateStore, campaignId: string): MapAsset[] {
  const sceneIds = new Set(store.state.scenes.filter((scene) => scene.campaignId === campaignId).map((scene) => scene.id));
  const threadIds = new Set(store.state.aiThreads.filter((thread) => thread.campaignId === campaignId).map((thread) => thread.id));

  const assetIds = new Set(store.state.assets.filter((asset) => asset.campaignId === campaignId).map((asset) => asset.id));
  checkAssetDestinations(store, [...assetIds]);
  const temporary: MapAsset[] = [];
  store.state.jobs = store.state.jobs.filter((job) => {
    if (!campaignJob(job, campaignId, assetIds)) return true;
    for (const { asset } of job.exportArtifacts ?? []) {
      if (asset.campaignId === campaignId) temporary.push(asset);
    }
    return false;
  });
  // Archive rollback is atomic across its campaign set. Never let an old
  // inverse resurrect a deleted campaign or modify its surviving siblings.
  store.state.campaignArchiveImportOperations = store.state.campaignArchiveImportOperations.filter((operation) => {
    if (!operation.campaignIds.includes(campaignId)) return true;
    for (const step of operation.assetSteps) {
      if (step.inverseAsset && !step.rolledBackAt) temporary.push(step.inverseAsset);
    }
    return false;
  });
  store.state.idempotencyRecords = store.state.idempotencyRecords.filter(({ path }) => {
    const match = /^\/api\/v1\/(campaigns|scenes|assets|ai\/threads)\/([^/?]+)/.exec(path);
    if (!match) return true;
    let id: string;
    try { id = decodeURIComponent(match[2]!); } catch { return true; }
    if (match[1] === "campaigns") return id !== campaignId;
    if (match[1] === "scenes") return !sceneIds.has(id);
    return !(match[1] === "assets" ? assetIds : threadIds).has(id);
  });
  store.state.emailOutbox = store.state.emailOutbox.filter((email) => email.metadata?.campaignId !== campaignId);
  store.state.campaigns = store.state.campaigns.filter((item) => item.id !== campaignId);
  store.state.members = store.state.members.filter((item) => item.campaignId !== campaignId);
  store.state.invites = store.state.invites.filter((item) => item.campaignId !== campaignId);
  store.state.scimGroupRoleMappings = store.state.scimGroupRoleMappings.filter((item) => item.campaignId !== campaignId);
  store.state.worlds = store.state.worlds.filter((item) => item.campaignId !== campaignId);
  store.state.worldRecords = store.state.worldRecords.filter((row) => row.campaignId !== campaignId);
  store.state.worldRelations = store.state.worldRelations.filter((row) => row.campaignId !== campaignId);
  store.state.scenes = store.state.scenes.filter((item) => item.campaignId !== campaignId);
  store.state.sceneMemories = store.state.sceneMemories.filter((item) => item.campaignId !== campaignId);
  store.state.doorRequests = store.state.doorRequests.filter((item) => item.campaignId !== campaignId);
  store.state.assets = store.state.assets.filter((item) => item.campaignId !== campaignId);
  store.state.tokens = store.state.tokens.filter((item) => !sceneIds.has(item.sceneId));
  store.state.tokenFaceSets = store.state.tokenFaceSets.filter((set) => set.campaignId !== campaignId);
  store.state.actors = store.state.actors.filter((item) => item.campaignId !== campaignId);
  store.state.calculationOverrides = store.state.calculationOverrides.filter((row) => row.campaignId !== campaignId);
  store.state.characterTransfers = store.state.characterTransfers.filter((row) => row.campaignId !== campaignId);
  store.state.dndRulesMutations = store.state.dndRulesMutations.filter((row) => row.campaignId !== campaignId);
  store.state.pendingAdvancements = store.state.pendingAdvancements.filter((row) => row.campaignId !== campaignId);
  store.state.characterPlans = store.state.characterPlans.filter((row) => row.campaignId !== campaignId);
  store.state.characterHistories = store.state.characterHistories.filter((row) => row.campaignId !== campaignId);
  store.state.partyRests = store.state.partyRests.filter((row) => row.campaignId !== campaignId);
  store.state.detectionChecks = store.state.detectionChecks.filter((row) => row.campaignId !== campaignId);
  store.state.diceReviews = store.state.diceReviews.filter((row) => row.campaignId !== campaignId);
  store.state.items = store.state.items.filter((item) => item.campaignId !== campaignId);
  store.state.journals = store.state.journals.filter((item) => item.campaignId !== campaignId);
  store.state.handouts = store.state.handouts.filter((item) => item.campaignId !== campaignId);
  store.state.chat = store.state.chat.filter((item) => item.campaignId !== campaignId);
  store.state.rolls = store.state.rolls.filter((item) => item.campaignId !== campaignId);
  store.state.rollableTables = store.state.rollableTables.filter((table) => table.campaignId !== campaignId);
  store.state.cardDecks = store.state.cardDecks.filter((deck) => deck.campaignId !== campaignId);
  store.state.diceMacros = store.state.diceMacros.filter((item) => item.campaignId !== campaignId);
  store.state.audioTracks = store.state.audioTracks.filter((item) => item.campaignId !== campaignId);
  store.state.encounters = store.state.encounters.filter((item) => item.campaignId !== campaignId);
  store.state.areaSpells = store.state.areaSpells.filter((entry) => entry.campaignId !== campaignId);
  store.state.combatZones = store.state.combatZones.filter((row) => row.campaignId !== campaignId);
  store.state.opportunityAttacks = store.state.opportunityAttacks.filter((entry) => entry.campaignId !== campaignId);
  store.state.partyRollRequests = store.state.partyRollRequests.filter((entry) => entry.campaignId !== campaignId);
  store.state.tableRules = store.state.tableRules.filter((entry) => entry.campaignId !== campaignId);
  store.state.tableTools = store.state.tableTools.filter((entry) => entry.campaignId !== campaignId);
  store.state.tableClocks = store.state.tableClocks.filter((clock) => clock.campaignId !== campaignId);
  store.state.campaignSessions = store.state.campaignSessions.filter((item) => item.campaignId !== campaignId);
  store.state.combats = store.state.combats.filter((item) => item.campaignId !== campaignId);
  store.state.proposals = store.state.proposals.filter((item) => item.campaignId !== campaignId);
  store.state.aiThreads = store.state.aiThreads.filter((item) => item.campaignId !== campaignId);
  store.state.aiEvaluations = store.state.aiEvaluations.filter((item) => item.campaignId !== campaignId);
  store.state.aiMemory = store.state.aiMemory.filter((item) => item.campaignId !== campaignId);
  store.state.aiToolCalls = store.state.aiToolCalls.filter((item) => !threadIds.has(item.threadId));
  store.state.auditLogs = store.state.auditLogs.filter((item) => item.campaignId !== campaignId);
  store.state.permissionGrants = store.state.permissionGrants.filter((item) => item.campaignId !== campaignId);
  store.state.pluginStorage = store.state.pluginStorage.filter((item) => item.campaignId !== campaignId);
  store.state.pluginRecoveries = store.state.pluginRecoveries.filter((item) => item.campaignId !== campaignId);
  store.state.contentImports = store.state.contentImports.filter((item) => item.campaignId !== campaignId);
  store.state.fogPresets = store.state.fogPresets.filter((item) => item.campaignId !== campaignId);
  store.state.campaignWebhooks = store.state.campaignWebhooks.filter((item) => item.campaignId !== campaignId);
  dropReadings(store, (row) => row.campaignId === campaignId);
  store.state.campaignWebhookDeliveries = store.state.campaignWebhookDeliveries.filter((item) => item.campaignId !== campaignId);
  return temporary;
}

export function removeSceneRecords(store: StateStore, sceneId: string): void {
  const campaignId = campaignIdForScene(store, sceneId);
  if (!campaignId) return;
  const removedAt = nowIso();
  const tokenIds = new Set(store.state.tokens.filter((token) => token.sceneId === sceneId).map((token) => token.id));

  store.state.scenes = store.state.scenes.filter((item) => item.id !== sceneId);
  store.state.sceneMemories = store.state.sceneMemories.filter((item) => item.sceneId !== sceneId);
  store.state.doorRequests = store.state.doorRequests.filter((item) => item.sceneId !== sceneId);
  store.state.tokens = store.state.tokens.filter((item) => item.sceneId !== sceneId);
  store.state.detectionChecks = store.state.detectionChecks.filter((row) => row.sceneId !== sceneId);
  store.state.combatZones = store.state.combatZones.filter((row) => row.sceneId !== sceneId);
  detachTokenReferences(store.state, campaignId, tokenIds, removedAt);
  // A named preset owns its regions even when its source is later removed.
  for (const preset of store.state.fogPresets) {
    if (preset.sourceSceneId !== sceneId) continue;
    delete preset.sourceSceneId;
    preset.updatedAt = nextRevisionTimestamp(preset.updatedAt);
  }
  store.state.campaignSessions = store.state.campaignSessions.map((session) => (session.sceneIds.includes(sceneId) ? { ...session, sceneIds: session.sceneIds.filter((id) => id !== sceneId), updatedAt: removedAt } : session));
}

export function campaignIdForToken(store: StateStore, tokenId: string): string | undefined {
  const token = store.state.tokens.find((item) => item.id === tokenId);
  return token ? campaignIdForScene(store, token.sceneId) : undefined;
}

export function campaignSceneIds(store: StateStore, campaignId: string): string[] {
  return store.state.scenes.filter((scene) => scene.campaignId === campaignId).map((scene) => scene.id);
}

export function preflightArchiveSystemDependencies(state: EngineState, archive: CampaignArchive): void {
  const candidate = stateForArchiveMerge(state, archive);
  mergeArchive(candidate, archive);
  assertDeclarativeArchiveDependencies(state, candidate, archive);
}

export function systemRequirementsForCampaign(store: StateStore, campaignId: string): CampaignArchiveSystemRequirement[] {
  const campaign = store.state.campaigns.find((item) => item.id === campaignId);
  const ids = new Set<string>();
  if (campaign?.defaultSystemId) ids.add(campaign.defaultSystemId);
  for (const binding of campaign?.systemBindings ?? []) ids.add(binding.systemId);
  for (const actor of store.state.actors) if (actor.campaignId === campaignId) ids.add(actor.systemId);
  for (const item of store.state.items) if (item.campaignId === campaignId) ids.add(item.systemId);
  const registered = registeredSystems(store.state);
  return [...ids].sort().flatMap((systemId): CampaignArchiveSystemRequirement[] => {
    if (isDeclarativeSystem(store.state, systemId)) return [declarativeArchiveSystemRequirement(store.state, campaignId, systemId)];
    const system = registered.find((entry) => entry.id === systemId);
    if (!system) return [];
    const { id, name, version, compatibleCore, capabilities } = system;
    return [{ id, name, version, compatibleCore, capabilities }];
  });
}

export function makeDogfoodReportBundle(state: EngineState, campaignId: string): Record<string, unknown> {
  const archive = makeArchive(state, campaignId);
  const data = archive.data;
  const campaign = data.campaigns[0];
  if (!campaign) throw new Error(`Campaign not found: ${campaignId}`);
  const usersById = new Map(data.users.map((user) => [user.id, user]));
  const tokensByScene = countOptionalBy(data.tokens, (token) => token.sceneId);
  const journalsByVisibility = countOptionalBy(data.journals, (journal) => journal.visibility);
  const handoutsByVisibility = countOptionalBy(data.handouts, (handout) => handout.visibility);

  return {
    format: "otte-dogfood-report-bundle",
    version: "0.3.0",
    exportedAt: nowIso(),
    privacy: { mode: "redacted", omitted: ["user emails", "password hashes", "sessions and auth identities", "OAuth and reset tokens", "invite tokens", "journal and handout bodies", "chat message bodies", "AI assistant messages", "AI memory text", "AI tool inputs and outputs", "content import raw entity data", "asset bytes and URLs"], note: "Attach this bundle to outside dogfood reports when the full campaign archive would expose table content or credentials." },
    sourceArchive: { format: archive.format, version: archive.version, schemaVersion: archive.manifest.schemaVersion, assetCount: archive.manifest.assetCount },
    campaign: { id: campaign.id, name: campaign.name, defaultSystemId: campaign.defaultSystemId, visibility: campaign.visibility, createdAt: campaign.createdAt, updatedAt: campaign.updatedAt },
    counts: { users: data.users.length, members: data.members.length, scenes: data.scenes.length, assets: data.assets.length, tokens: data.tokens.length, actors: data.actors.length, items: data.items.length, journals: data.journals.length, handouts: data.handouts.length, chat: data.chat.length, rolls: data.rolls.length, encounters: data.encounters.length, combats: data.combats.length, proposals: data.proposals.length, aiThreads: data.aiThreads.length, aiEvaluations: data.aiEvaluations.length, aiMemory: data.aiMemory.length, aiToolCalls: data.aiToolCalls.length, auditLogs: data.auditLogs.length, contentImports: data.contentImports.length, pluginStorage: data.pluginStorage.length },
    members: data.members.map((member) => ({ id: member.id, userId: member.userId, displayName: usersById.get(member.userId)?.displayName, role: member.role, permissionCount: permissionsForRole(member.role).length })),
    scenes: data.scenes.map((scene) => ({ id: scene.id, name: scene.name, active: scene.active, gridType: scene.gridType, dimensions: { width: scene.width, height: scene.height, gridSize: scene.gridSize }, tokenCount: tokensByScene.get(scene.id) ?? 0, wallCount: scene.walls.length, lightCount: scene.lights.length, fogRegionCount: scene.fog.length })),
    assets: data.assets.map((asset) => ({ id: asset.id, name: asset.name, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes, lifecycleStatus: asset.lifecycle?.status, securityStatus: asset.security?.status })),
    actors: data.actors.map((actor) => {
      const hp = recordFromRecord(actor.data, "hp");
      return { id: actor.id, name: actor.name, type: actor.type, systemId: actor.systemId, ownerUserId: actor.ownerUserId, itemCount: data.items.filter((item) => item.actorId === actor.id).length, hp: hp ? { current: numberFromRecord(hp, "current", 0, 100000), max: numberFromRecord(hp, "max", 0, 100000) } : undefined, dataKeys: recordKeys(actor.data) };
    }),
    tokens: data.tokens.map((token) => ({ id: token.id, sceneId: token.sceneId, actorId: token.actorId, name: token.name, disposition: token.disposition, layer: tokenLayer(token), hidden: token.hidden, locked: token.locked, visionEnabled: token.visionEnabled, hasStatusMarkers: recordKeys(isRecord(token.metadata.statusMarkers) ? token.metadata.statusMarkers : {}).length > 0 })),
    journals: data.journals.map((journal) => ({ id: journal.id, title: journal.title, visibility: journal.visibility, bodyLength: journal.body.length, tags: journal.tags, createdBy: journal.createdBy, updatedBy: journal.updatedBy })),
    handouts: data.handouts.map((handout) => ({ id: handout.id, title: handout.title, visibility: handout.visibility, bodyLength: handout.body.length, assetCount: handout.assetIds.length })),
    visibilitySummary: { journals: Object.fromEntries(journalsByVisibility), handouts: Object.fromEntries(handoutsByVisibility) },
    recentChat: data.chat.slice(-20).map((message) => ({ id: message.id, sceneId: message.sceneId, userId: message.userId, type: message.type, visibility: message.visibility, bodyLength: message.body.length, rollId: message.rollId, createdAt: message.createdAt })),
    combats: data.combats.map((combat) => ({ id: combat.id, encounterId: combat.encounterId, active: combat.active, round: combat.round, turnIndex: combat.turnIndex, combatantCount: combat.combatants.length, defeatedCount: combat.combatants.filter((combatant) => combatant.defeated).length })),
    proposals: data.proposals.map((proposal) => ({ id: proposal.id, createdByType: proposal.createdByType, sourceId: proposal.sourceId, status: proposal.status, approvalRequired: proposal.approvalRequired, changeCount: proposal.changesJson.length, entityTypes: [...new Set(proposal.changesJson.map((change) => change.entity))], titleLength: proposal.title.length, summaryLength: proposal.summary.length })),
    ai: {
      threads: data.aiThreads.map((thread) => ({ id: thread.id, provider: thread.provider, status: thread.status, durationMs: thread.durationMs, retryAttempts: thread.retryAttempts, eventCount: thread.eventCount, toolCallCount: thread.toolCallCount, advertisedToolNames: thread.advertisedToolNames ?? thread.advertisedTools?.map((tool) => tool.name) ?? [], assistantMessageLength: thread.assistantMessage?.length ?? 0, providerErrorLength: thread.providerError?.length ?? 0 })),
      evaluations: data.aiEvaluations.map((evaluation) => ({ id: evaluation.id, name: evaluation.name, status: evaluation.status, score: evaluation.score, checkResults: evaluation.checks.map((check) => ({ name: check.name, status: check.status })) })),
      memory: data.aiMemory.map((memory) => ({ id: memory.id, visibility: memory.visibility, textLength: memory.text.length, sourceCount: memory.sourceIds.length, approved: Boolean(memory.approvedByUserId) })),
      toolCalls: data.aiToolCalls.map((toolCall) => ({ id: toolCall.id, threadId: toolCall.threadId, toolName: toolCall.toolName, status: toolCall.status, durationMs: toolCall.durationMs, retried: Boolean(toolCall.retry) })),
    },
    contentImports: data.contentImports.map((batch) => ({ id: batch.id, status: batch.status, source: { sourceType: batch.source.sourceType, adapterId: batch.source.adapterId, sourceName: batch.source.sourceName, license: batch.source.license }, selectedEntityIds: batch.selectedEntityIds, appliedRecords: batch.appliedRecords, entities: batch.entities.map((entity) => ({ id: entity.id, kind: entity.kind, name: entity.name, selectedByDefault: entity.selectedByDefault, warnings: entity.warnings, dataKeys: recordKeys(entity.data) })), createdAt: batch.createdAt, updatedAt: batch.updatedAt, appliedAt: batch.appliedAt, rolledBackAt: batch.rolledBackAt })),
    recentAudit: data.auditLogs.slice(-50).map((log) => ({ id: log.id, actorType: log.actorType, actorUserId: log.actorUserId, action: log.action, targetType: log.targetType, targetId: log.targetId, createdAt: log.createdAt })),
  };
}

export function sendTokenMoveBatchCommandFailure(reply: FastifyReply, failure: TokenMoveBatchCommandFailure): FastifyReply {
  if (failure.kind === "bad_request") return badRequest(reply, failure.message);
  if (failure.kind === "not_found") return notFound(reply, failure.message);
  if (failure.kind === "forbidden") return forbidden(reply, failure.message);
  return staleWriteConflict(reply, failure);
}

/** The text and the entries go away together, so nothing of the book stays behind. */
export function dropReadings(store: StateStore, gone: (row: StoredBookReading) => boolean): void {
  const ids = new Set(store.state.bookReadings.filter(gone).map((row) => row.id));
  if (!ids.size) return;
  store.state.bookReadings = store.state.bookReadings.filter((row) => !ids.has(row.id));
  store.state.bookReadingPages = store.state.bookReadingPages.filter((row) => !ids.has(row.readingId));
  store.state.bookReadingEntries = store.state.bookReadingEntries.filter((row) => !ids.has(row.readingId));
}
