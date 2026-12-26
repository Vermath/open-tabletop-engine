import {
  type Actor, type AiMemoryFact, aiMemoryFactStatus, type AiThread, type AiToolCall, type AreaSpell, type AudioTrack,
  type AuditLog, type CalculationOverride, type Campaign, type CampaignPresence, type CampaignSession, type CardDeck,
  type CharacterTransfer, type ChatMessage, type Combat, type CombatZone, type ContentImportBatch, createEvent, type DiceMacro,
  type DiceRoll, type Encounter, type FogPreset, type Handout, type Item, type JournalEntry, type MapAsset, normalizeAiMemoryFact,
  nowIso, type OpportunityAttack, type PartyRollRequest, type Proposal, type RollableTable, type Scene, type Token,
  type VisionSnapshot, type World, type WorldRecord, type WorldRelation, withoutRunSteps,
} from "@open-tabletop/core";
import { assetDeliveryBatchSize } from "@open-tabletop/api-contracts";
import type { CharacterTemplate } from "@open-tabletop/system-sdk";
import type { FastifyReply, FastifyRequest } from "fastify";
import { summarizeAiUsage, visibleAiOperationalThreads } from "./ai-thread-summaries.js";
import { areaSpellsForUser } from "./area-spell-access.js";
import { assetStoredBytes, campaignAssetStorageInfo } from "./asset-operations.js";
import { readableAssetIdsForUser } from "./asset-records.js";
import type { AssetStorage } from "./asset-storage.js";
import {
  actorPayloadForUser, canAccessPreparedScenes, canCampaign, canReadActorPrivateData, canReadHandout, canReadJournalEntry,
  characterAudienceChange, handoutPayloadForUser, journalPayloadForUser, readableScenesForUser, visibleChatHistory,
  visibleEncountersForUser, visibleItemsForUser,
} from "./campaign-record-access.js";
import type { CampaignRouteDependencies } from "./campaign-route-types.js";
import { visibleCardDecks } from "./card-deck.js";
import { characterPlansForReader } from "./character-plan-routes.js";
import { countBy } from "./collection-counts.js";
import { combatAuditForUser, combatPayloadForUser } from "./combat-payloads.js";
import { combatZonesForUser } from "./combat-zone-state.js";
import { sortTimestampsDesc } from "./operation-summary.js";
import { opportunitiesForUser } from "./opportunity-access.js";
import { campaignMemberList } from "./organizations.js";
import { partyRestForUser } from "./party-rest-scope.js";
import { partyRollsForUser } from "./party-roll-routes.js";
import { pluginCampaignInfo } from "./plugin-catalog.js";
import type { PluginRuntimeRegistry } from "./plugin-runtime.js";
import { visibleProposalsForUser } from "./proposal-changes.js";
import { isActiveUserId, memberSessionInfo, permissionsForUser, requireCampaignActiveOrganization, requireUser } from "./request-access.js";
import { requireExpectedRevision, staleWriteConflict } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { campaignActorsById } from "./system-actor-access.js";
import { visibleRollableTables } from "./rollable-tables.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import { scenePayloadForUser } from "./scene-payloads.js";
import {
  createSceneReadCache, isTokenVisibleToUser, type TokenVisibilityCache, visibleTokensForUser, visionSnapshotForUser,
} from "./scene-sight.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";
import { characterTemplatesForSystem, hasSystemRuntimeCapability } from "./system-catalog.js";
import { registeredSystemDetails, systemRuntimeInfo } from "./system-details.js";
import { tableRulesForUser } from "./table-rules-preview.js";
import { tableToolsForUser } from "./table-tools.js";
import { tokenFaceSetsForUser } from "./token-faces.js";
import { publicUser, type PublicUser } from "./user-profile.js";

export interface CharacterTransferCreateBody {
  toUserId?: unknown;
  expectedUpdatedAt?: unknown;
}

export interface CharacterTransferResolutionBody {
  expectedUpdatedAt?: unknown;
}

export function characterOfferIsAuthorized(store: StateStore, actor: Actor): boolean {
  if (actor.characterClaimOffered !== true) return false;
  // A starter-created offer belongs to the campaign owner.
  const managerId = actor.characterClaimOfferedByUserId ?? store.state.campaigns.find((campaign) => campaign.id === actor.campaignId)?.ownerUserId;
  return Boolean(managerId && isActiveUserId(store, managerId) && isCharacterClaimManager(store, actor.campaignId, managerId)
    && canReadActorPrivateData(store, managerId, actor.campaignId, actor));
}

export function isCharacterClaimManager(store: StateStore, campaignId: string, userId: string): boolean {
  const member = store.state.members.find((entry) => entry.campaignId === campaignId && entry.userId === userId);
  return Boolean(member && ["owner", "gm", "assistant_gm"].includes(member.role)
    && canCampaign(store, userId, campaignId, "actor.update") && canCampaign(store, userId, campaignId, "token.update"));
}

export function characterTransferInvolves(transfer: CharacterTransfer, userId: string): boolean {
  return transfer.fromUserId === userId || transfer.toUserId === userId || transfer.initiatedByUserId === userId;
}

/** Callers require actor.read. Only actor managers can see transfers between other people. */
export function characterTransfersForReader(store: StateStore, userId: string, campaignId: string): CharacterTransfer[] {
  const canManageActors = canCampaign(store, userId, campaignId, "actor.update");
  return store.state.characterTransfers
    .filter((transfer) => transfer.campaignId === campaignId && (canManageActors || characterTransferInvolves(transfer, userId)))
    .sort(sortTimestampsDesc);
}

export async function resolveCharacterTransferRequest(store: StateStore, broadcast: CampaignRouteDependencies["broadcast"], request: FastifyRequest<{ Params: { campaignId: string; transferId: string }; Body: CharacterTransferResolutionBody }>, reply: FastifyReply, resolution: "accepted" | "declined" | "cancelled"): Promise<unknown> {
  const userId = requireUser(store, reply, request.headers);
  if (typeof userId !== "string") return userId;
  const resolutionLabel = resolution === "accepted" ? "acceptance" : resolution === "declined" ? "decline" : "cancellation";
  if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, `Character transfer ${resolutionLabel} requires an Idempotency-Key header`);
  const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, request.params.campaignId);
  if (activeOrganization !== true) return activeOrganization;
  const transfer = store.state.characterTransfers.find((candidate) => candidate.id === request.params.transferId && candidate.campaignId === request.params.campaignId);
  if (!transfer) return notFound(reply, "Character transfer not found");
  if (resolution === "cancelled") {
    const actor = store.state.actors.find((candidate) => candidate.id === transfer.actorId && candidate.campaignId === transfer.campaignId);
    if (transfer.initiatedByUserId !== userId && actor?.ownerUserId !== userId) {
      return forbidden(reply, "Only the transfer initiator or current character owner can cancel this character transfer");
    }
  } else if (transfer.toUserId !== userId) {
    return forbidden(reply, "Only the transfer recipient can accept or decline this character transfer");
  }
  if (transfer.status !== "pending") return conflict(reply, `Character transfer is already ${transfer.status}`);
  const transferRevision = requireExpectedRevision(reply, { resourceType: "character_transfer", resourceId: transfer.id, currentUpdatedAt: transfer.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: transfer, label: "Character transfer" });
  if (transferRevision !== true) return transferRevision;
  const actor = store.state.actors.find((candidate) => candidate.id === transfer.actorId && candidate.campaignId === transfer.campaignId);
  if (!actor && resolution !== "cancelled") return conflict(reply, "Character transfer actor no longer exists");
  if (resolution === "accepted" && actor && actor.updatedAt !== transfer.actorUpdatedAt) {
    return staleWriteConflict(reply, { resourceType: "actor", resourceId: actor.id, expectedUpdatedAt: transfer.actorUpdatedAt, currentUpdatedAt: actor.updatedAt, current: actorPayloadForUser(store, userId, actor) });
  }
  const resolvedAt = nextRevisionTimestamp(transfer.updatedAt);
  transfer.status = resolution;
  transfer.resolvedAt = resolvedAt;
  transfer.resolvedByUserId = userId;
  transfer.updatedAt = resolvedAt;
  const audienceChange = resolution === "accepted" && actor ? characterAudienceChange(store, actor, userId) : undefined;
  if (resolution === "accepted" && actor) {
    actor.ownerUserId = userId;
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
  }
  appendServerAuditLog(store, userId, { campaignId: transfer.campaignId, action: resolution === "accepted" ? "actor.transfer.accept" : resolution === "declined" ? "actor.transfer.decline" : "actor.transfer.cancel", targetType: "character_transfer", targetId: transfer.id, before: { status: "pending", actorUpdatedAt: transfer.actorUpdatedAt }, after: { status: transfer.status, actorId: transfer.actorId, toUserId: transfer.toUserId, actorUpdatedAt: actor?.updatedAt } });
  store.save();
  if (resolution === "accepted" && actor) {
    broadcast(createEvent({ campaignId: actor.campaignId, type: "actor.updated", actorUserId: userId, targetId: actor.id, payload: actor }), audienceChange);
  }
  broadcast(createEvent({ campaignId: transfer.campaignId, type: "character.transfer.resolved", actorUserId: userId, targetId: transfer.id, payload: transfer }));
  return { transfer, actor: resolution === "accepted" && actor ? actorPayloadForUser(store, userId, actor) : undefined };
}

interface CampaignSnapshotResult {
  generatedAt: string;
  /** Cursor clients persist; any non-consecutive event requires a fresh snapshot. */
  eventSequence: number;
  realtimeRecovery: "refetch_snapshot_on_gap";
  user: PublicUser;
  campaign: Campaign;
  members: ReturnType<typeof memberSessionInfo>[];
  presences?: CampaignPresence[];
  areaSpells: AreaSpell[];
  combatZones: CombatZone[];
  opportunityAttacks: OpportunityAttack[];
  partyRollRequests: PartyRollRequest[];
  partyRest?: ReturnType<typeof partyRestForUser>;
  tableRules?: ReturnType<typeof tableRulesForUser>;
  tokenFaceSets?: ReturnType<typeof tokenFaceSetsForUser>;
  tableTools: ReturnType<typeof tableToolsForUser>;
  campaignSessions: CampaignSession[];
  worlds: World[];
  worldRecords: WorldRecord[];
  worldRelations: WorldRelation[];
  scenes: Scene[];
  selectedSceneId?: string;
  activeSceneId?: string;
  vision?: VisionSnapshot;
  tokens: Token[];
  fogPresets: FogPreset[];
  assets: MapAsset[];
  actors: Actor[];
  calculationOverrides: CalculationOverride[];
  characterPlans: ReturnType<typeof characterPlansForReader>;
  characterTransfers: CharacterTransfer[];
  items: Item[];
  journals: JournalEntry[];
  handouts: Handout[];
  chat: ChatMessage[];
  rolls: DiceRoll[];
  diceMacros: DiceMacro[];
  rollableTables: RollableTable[];
  cardDecks: CardDeck[];
  encounters: Encounter[];
  combats: Combat[];
  proposals: Proposal[];
  memory: AiMemoryFact[];
  bundled: CampaignSnapshotBundled;
}

interface CampaignSnapshotBundled {
  mediaDelivery?: "session" | "signed";
  assetStorage?: Record<string, unknown> & { mediaDeliveryBatchSize?: number };
  audioTracks?: AudioTrack[];
  plugins?: ReturnType<typeof pluginCampaignInfo>[];
  systems?: Array<ReturnType<typeof systemRuntimeInfo>>;
  characterTemplates?: CharacterTemplate[];
  contentImports?: ContentImportBatch[];
  aiThreads?: AiThread[];
  aiUsage?: ReturnType<typeof summarizeAiUsage>;
  aiToolCalls?: AiToolCall[];
  combatAudit?: AuditLog[];
}

/**
 * Server-composed, permission-filtered campaign snapshot. Collapses the web client's
 * per-collection fan-out into one payload while reusing the exact filters each list
 * route applies, so a caller never sees state a dedicated endpoint would withhold.
 */
export function buildCampaignSnapshot(store: StateStore, userId: string, campaign: Campaign, options: {
  sceneId?: string; assetStorage?: AssetStorage; pluginRegistry: PluginRuntimeRegistry; visibilityCache?: TokenVisibilityCache;
}): CampaignSnapshotResult {
  const campaignId = campaign.id;
  const permissions = permissionsForUser(store, userId, campaignId);
  const canReadCampaign = canCampaign(store, userId, campaignId, "campaign.read");
  const canWorld = canCampaign(store, userId, campaignId, "world.read");
  const canScene = canCampaign(store, userId, campaignId, "scene.read");
  const canActor = canCampaign(store, userId, campaignId, "actor.read");
  const canJournal = canCampaign(store, userId, campaignId, "journal.read");
  const canHandout = canCampaign(store, userId, campaignId, "handout.read");
  const canChat = canCampaign(store, userId, campaignId, "chat.read");
  const canDice = canCampaign(store, userId, campaignId, "dice.roll");
  const canManage = canCampaign(store, userId, campaignId, "campaign.update");
  const canReveal = canCampaign(store, userId, campaignId, "token.reveal");
  const canAiOperations = canCampaign(store, userId, campaignId, "ai.proposeChanges");
  const canMemory = canCampaign(store, userId, campaignId, "ai.readPublicMemory") || canCampaign(store, userId, campaignId, "ai.readGmMemory");
  const canMemoryGm = canCampaign(store, userId, campaignId, "ai.readGmMemory");
  const canViewPrep = canAccessPreparedScenes(store, userId, campaignId);

  const scenes = canScene ? readableScenesForUser(store, userId, campaignId) : [];
  const activeScene = scenes.find((scene) => scene.active);
  const selectedScene = (options.sceneId ? scenes.find((scene) => scene.id === options.sceneId) : undefined) ?? activeScene ?? scenes[0];
  const campaignSceneIds = new Set(scenes.map((scene) => scene.id));
  const visibilityCache = options.visibilityCache ?? createSceneReadCache(userId, campaignId);
  const tokens = canScene
    ? visibleTokensForUser(store, userId, campaignId, { sceneIds: campaignSceneIds }, visibilityCache)
    : [];
  const vision = canScene && selectedScene ? visionSnapshotForUser(store, userId, campaignId, selectedScene, visibilityCache) : undefined;
  const readableAssetIds = canScene ? readableAssetIdsForUser(store, userId, campaignId, visibilityCache) : new Set<string>();
  const readableAssets = canScene ? store.state.assets.filter((asset) => asset.campaignId === campaignId && readableAssetIds.has(asset.id)) : [];
  const readableWorldRecords = canWorld ? store.state.worldRecords.filter((record) => record.campaignId === campaignId && (canManage || record.visibility === "public")) : [];
  const readableWorldRecordIds = new Set(readableWorldRecords.map((record) => record.id));
  const readableWorldRelations = canWorld ? store.state.worldRelations.filter((relation) => relation.campaignId === campaignId && (canManage || relation.visibility === "public") && readableWorldRecordIds.has(relation.sourceRecordId) && readableWorldRecordIds.has(relation.targetRecordId)) : [];

  const history = canChat ? visibleChatHistory(store, userId, campaignId) : undefined;
  const overrides = canActor ? store.state.calculationOverrides.filter((entry) => entry.campaignId === campaignId) : [];
  const overrideActors = campaignActorsById(store.state.actors, campaignId, new Set(overrides.map((entry) => entry.actorId)));
  const sessions = store.state.campaignSessions.filter((session) => session.campaignId === campaignId && (canViewPrep || session.status === "live"));
  const activeEncounterIds = new Set<string>();
  if (!canViewPrep && sessions.length) {
    for (const combat of store.state.combats) {
      if (combat.campaignId === campaignId && combat.active && combat.encounterId !== undefined) activeEncounterIds.add(combat.encounterId);
    }
  }

  const systems = registeredSystemDetails(store, campaign);
  const activeSystemId = systems.find((system) => system.active)?.id ?? systems[0]?.id;
  const activeCombat = store.state.combats.find((combat) => combat.campaignId === campaignId && combat.active);
  const aiThreads = canAiOperations ? visibleAiOperationalThreads(store, userId, campaignId) : [];
  const aiThreadIds = new Set(aiThreads.map((thread) => thread.id));
  const signedMedia = process.env.OTTE_ASSET_CDN_BASE_URL?.trim() || process.env.OTTE_PUBLIC_URL?.trim();
  const bundled: CampaignSnapshotBundled = {
    // Proxied clients can use their current cookie for media, even when the
    // API host is private. Explicit public or CDN delivery remains opt-in.
    mediaDelivery: signedMedia ? "signed" : "session",
    ...(canScene ? { assetStorage: canViewPrep ? campaignAssetStorageInfo(store, campaignId, options.assetStorage) : { campaignId, assetCount: readableAssets.length, activeAssetCount: readableAssets.filter((asset) => asset.lifecycle?.status !== "deleted").length, usedBytes: readableAssets.filter((asset) => asset.lifecycle?.status !== "deleted").reduce((total, asset) => total + assetStoredBytes(asset), 0), allBytes: readableAssets.reduce((total, asset) => total + assetStoredBytes(asset), 0), lifecycleCounts: countBy(readableAssets, (asset) => asset.lifecycle?.status ?? "active"), providerCounts: countBy(readableAssets, (asset) => asset.storage?.provider ?? "external"), largestAssets: [] } } : {}),
    ...(canReadCampaign
      ? {
          audioTracks: store.state.audioTracks.filter((track) => track.campaignId === campaignId && (canViewPrep || track.playing)),
          plugins: options.pluginRegistry.list().map((plugin) => pluginCampaignInfo(store, options.pluginRegistry, campaignId, plugin)),
          systems,
          combatAudit: activeCombat ? combatAuditForUser(store, userId, activeCombat) : [],
        }
      : {}),
    ...(canActor && activeSystemId && hasSystemRuntimeCapability(activeSystemId, "character-templates") ? { characterTemplates: characterTemplatesForSystem(activeSystemId) } : {}),
    ...(canManage ? { contentImports: store.state.contentImports.filter((item) => item.campaignId === campaignId && item.status !== "deleted") } : {}),
    ...(canAiOperations ? { aiThreads, aiUsage: summarizeAiUsage(campaignId, aiThreads), aiToolCalls: store.state.aiToolCalls.filter((call) => aiThreadIds.has(call.threadId)) } : {}),
  };
  // The v1 bundle has a closed schema. Advertise this capability inside its
  // extensible, seat-specific storage summary so older validators accept it.
  if (signedMedia && bundled.assetStorage) bundled.assetStorage.mediaDeliveryBatchSize = assetDeliveryBatchSize;

  return {
    generatedAt: nowIso(),
    eventSequence: Number.isSafeInteger(campaign.eventSequence) ? campaign.eventSequence! : 0,
    realtimeRecovery: "refetch_snapshot_on_gap",
    user: publicUser(store.state.users.find((candidate) => candidate.id === userId)!),
    campaign,
    members: campaignMemberList(store, campaignId, canManage),
    combatZones: combatZonesForUser(store, campaignId, userId),
    areaSpells: areaSpellsForUser(store, campaignId, userId, (source, viewer, table, token) => isTokenVisibleToUser(source, viewer, table, token, undefined, visibilityCache)),
    opportunityAttacks: opportunitiesForUser(store, campaignId, userId, (source, viewer, table, token) => isTokenVisibleToUser(source, viewer, table, token, undefined, visibilityCache)),
    partyRollRequests: partyRollsForUser(store, userId, campaignId),
    tableRules: tableRulesForUser(store, campaignId, userId),
    tokenFaceSets: tokenFaceSetsForUser(store, userId, campaignId, tokens),
    partyRest: partyRestForUser(store, campaignId, userId),
    tableTools: tableToolsForUser(store.state, campaignId, userId),
    campaignSessions: canManage ? sessions : canViewPrep ? sessions.map(withoutRunSteps) : sessions.map((session) => ({
      ...withoutRunSteps(session), agenda: "", notes: "",
      encounterIds: session.encounterIds.filter((id) => activeEncounterIds.has(id)),
      sceneIds: session.sceneIds.filter((id) => campaignSceneIds.has(id)),
    })),
    worlds: canWorld ? store.state.worlds.filter((world) => world.campaignId === campaignId) : [],
    worldRecords: readableWorldRecords,
    worldRelations: readableWorldRelations,
    scenes: scenes.map((scene) => scenePayloadForUser(store, userId, scene, visibilityCache)),
    ...(selectedScene ? { selectedSceneId: selectedScene.id } : {}),
    ...(activeScene ? { activeSceneId: activeScene.id } : {}),
    ...(vision ? { vision } : {}),
    tokens,
    fogPresets: canReveal ? store.state.fogPresets.filter((preset) => preset.campaignId === campaignId) : [],
    assets: readableAssets,
    actors: canActor ? store.state.actors.filter((actor) => actor.campaignId === campaignId).map((actor) => actorPayloadForUser(store, userId, actor)) : [],
    calculationOverrides: overrides.filter((override) => {
      const actor = overrideActors.get(override.actorId);
      return Boolean(actor && canReadActorPrivateData(store, userId, campaignId, actor));
    }),
    characterPlans: canActor ? characterPlansForReader(store, campaignId, userId) : [],
    characterTransfers: canActor ? characterTransfersForReader(store, userId, campaignId) : [],
    items: canActor ? visibleItemsForUser(store, userId, campaignId) : [],
    journals: canJournal ? store.state.journals.filter((entry) => entry.campaignId === campaignId && canReadJournalEntry(store, userId, entry)).map((entry) => journalPayloadForUser(store, userId, entry)) : [],
    handouts: canHandout ? store.state.handouts.filter((handout) => handout.campaignId === campaignId && canReadHandout(store, userId, handout)).map((handout) => handoutPayloadForUser(store, userId, handout)) : [],
    chat: history?.chat ?? [],
    rolls: history?.rolls ?? [],
    rollableTables: canDice || canManage ? visibleRollableTables(store, campaignId, userId, canManage) : [],
    cardDecks: visibleCardDecks(store.state, campaignId, userId),
    diceMacros: canDice ? store.state.diceMacros.filter((macro) => macro.campaignId === campaignId && (macro.visibility === "public" || canManage)) : [],
    encounters: visibleEncountersForUser(store, userId, campaignId),
    combats: store.state.combats.filter((combat) => combat.campaignId === campaignId).map((combat) => combatPayloadForUser(store, userId, combat)),
    proposals: visibleProposalsForUser(store.state, userId, campaignId, permissions),
    memory: canMemory
      ? store.state.aiMemory
          .filter((item) => item.campaignId === campaignId)
          .map(normalizeAiMemoryFact)
          .filter((item) => canMemoryGm || (item.visibility === "public" && aiMemoryFactStatus(item) === "approved"))
      : [],
    bundled,
  };
}
