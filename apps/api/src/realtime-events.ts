import { apiContractPolicy } from "@open-tabletop/api-contracts";
import {
  type Actor, type AiMemoryFact, aiMemoryFactStatus, type CharacterTransfer, type ChatMessage, type Combat, type DiceMacro,
  type DiceRoll, type Encounter, type EngineEvent, type Handout, type JournalEntry, type MapAsset, normalizeAiMemoryFact,
  type Proposal, type Scene, type Token, withoutRunSteps,
} from "@open-tabletop/core";
import { areaSpellSeat } from "./area-spell-access.js";
import { canReadAssetRecord } from "./asset-records.js";
import {
  campaignIdForScene, canAccessPreparedScenes, canCampaign, canReadActorPrivateData, canReadEncounter, canReadHandout,
  canReadJournalEntry, canReadSceneRecord, canReadStoredChatMessage, canReadStoredDiceRoll, encounterPayloadForUser,
  handoutPayloadForUser, inventoryEventForUser, journalPayloadForUser, readableScenesForUser, redactedActorPayload,
} from "./campaign-record-access.js";
import { characterTransferInvolves } from "./campaign-snapshot.js";
import type { DeckFaceCache } from "./card-deck.js";
import { cardDeckEventForUser } from "./card-deck-routes.js";
import { characterPlanEventForReader } from "./character-plan-routes.js";
import { combatPayloadForUser } from "./combat-payloads.js";
import { detectionAccess, detectionSeat } from "./detection.js";
import { doorManager } from "./door-offers.js";
import { opportunitySeat } from "./opportunity-access.js";
import { publicCampaignMember } from "./organizations.js";
import { partyRollForUser } from "./party-roll-routes.js";
import { proposalVisibleToUser } from "./proposal-changes.js";
import { permissionsForUser } from "./request-access.js";
import { isRecord } from "./route-input.js";
import { projectSceneResponseForUser, scenePayloadForUser, withoutSceneEditHistory } from "./scene-payloads.js";
import { isTokenVisibleToUser, type TokenVisibilityCache } from "./scene-sight.js";
import type { StateStore } from "./store.js";
import { ruleManager } from "./table-rules-preview.js";
import { tableToolsForEvent } from "./table-tools.js";

export const TRANSIENT_UNSEQUENCED_REALTIME_EVENTS = new Set<string>(apiContractPolicy.realtime.transientUnsequencedEventTypes);

function levelRefreshEvent(event: EngineEvent): EngineEvent {
  return { ...event, type: "scene.levels.changed", targetId: event.campaignId, actorUserId: undefined, payload: { refreshRequired: true } };
}

export function filterRealtimeEvent(
  store: StateStore, event: Readonly<EngineEvent>, userId: string | undefined, visibilityCache?: TokenVisibilityCache, deckFaces?: DeckFaceCache,
): EngineEvent | undefined {
  if (!userId || !canCampaign(store, userId, event.campaignId, "campaign.read")) return undefined;
  if (event.type === "scene.levels.changed") return canCampaign(store, userId, event.campaignId, "scene.read")
    ? redactedRealtimeEvent(event, { refreshRequired: true }) : undefined;
  if (event.type === "fogPresets.updated") return canCampaign(store, userId, event.campaignId, "token.reveal")
    ? redactedRealtimeEvent(event, { refreshRequired: true }) : undefined;
  if (event.type === "scene.doors.changed") {
    const pending = store.state.doorRequests.some((row) => row.campaignId === event.campaignId && row.userId === userId && Date.parse(row.expiresAt) > Date.now());
    return pending || doorManager(store, userId, event.campaignId) ? redactedRealtimeEvent(event, { refreshRequired: true }) : undefined;
  }
  if (event.type.startsWith("campaign.member.") && isRecord(event.payload) && "source" in event.payload && !canCampaign(store, userId, event.campaignId, "campaign.update")) {
    return redactedRealtimeEvent(event, publicCampaignMember(event.payload));
  }
  if (event.type === "tableRules.updated") {
    return ruleManager(store, event.campaignId, userId) ? redactedRealtimeEvent(event, { refreshRequired: true }) : undefined;
  }
  if (event.type === "tableTools.updated") {
    const safety = isRecord(event.payload) && event.payload.safety === true;
    return redactedRealtimeEvent(event, tableToolsForEvent(store.state, event.campaignId, userId, safety));
  }
  if (event.type === "cardDeck.updated" || event.type === "cardDeck.deleted") {
    return cardDeckEventForUser(store, event, userId, deckFaces);
  }
  if (event.type === "areaSpell.updated" || event.type === "combatZone.updated") {
    const manager = areaSpellSeat(store, event.campaignId, userId);
    return manager && manager.role !== "player" ? redactedRealtimeEvent(event, { refreshRequired: true }) : undefined;
  }
  if (event.type === "opportunityAttack.updated") {
    const manager = opportunitySeat(store, event.campaignId, userId);
    return manager && manager.role !== "player" ? redactedRealtimeEvent(event, { refreshRequired: true }) : undefined;
  }
  // Party invitations invalidate the affected seats through refreshFor only.
  if (event.type === "partyRest.updated") return;
  if (event.type === "detection.updated") {
    const seat = detectionSeat(store, event.campaignId, userId);
    const access = seat && event.targetId && detectionAccess(store, seat, event.targetId, isTokenVisibleToUser);
    if (!access) return;
    const notify = access.canJudge && access.actor.ownerUserId === event.actorUserId && isRecord(event.payload) && event.payload.playerCheck === true;
    const refreshSheet = isRecord(event.payload) && event.payload.refreshSheet === true;
    return { ...event, targetId: undefined, actorUserId: undefined,
      payload: { ...(notify && { playerCheck: access.token.name }), ...(refreshSheet && { refreshSheet: true }) } };
  }
  if (event.type === "partyRoll.updated") {
    const request = store.state.partyRollRequests.find((entry) => entry.id === event.targetId && entry.campaignId === event.campaignId);
    const visible = request && partyRollForUser(store, userId, request);
    return visible ? redactedRealtimeEvent(event, visible) : undefined;
  }
  if (event.type === "agent.boardCaptureRequested") {
    const payload = isRecord(event.payload) ? event.payload : {};
    return payload.userId === userId ? event : undefined;
  }
  if (event.type.startsWith("contentImport.") && !canCampaign(store, userId, event.campaignId, "campaign.update")) return undefined;
  if (event.type.startsWith("world.")) {
    if (!canCampaign(store, userId, event.campaignId, "world.read")) return undefined;
    if (canCampaign(store, userId, event.campaignId, "world.update")) return event;
    const payload = isRecord(event.payload) ? event.payload : undefined;
    const wrappedRecord = payload && isRecord(payload.record) ? payload.record : undefined;
    const graphRecord = wrappedRecord ?? (payload && typeof payload.kind === "string" && typeof payload.lifecycle === "string" ? payload : undefined);
    if (graphRecord) {
      if (graphRecord.visibility !== "public") return { ...event, targetId: undefined, payload: { refreshRequired: true } };
      return wrappedRecord ? { ...event, payload: { record: wrappedRecord, deletedRelationIds: [] } } : event;
    }
    const relation = payload && typeof payload.sourceRecordId === "string" && typeof payload.targetRecordId === "string" ? payload : undefined;
    if (relation) {
      if (relation.visibility !== "public") return { ...event, targetId: undefined, payload: { refreshRequired: true } };
      const publicEndpoint = (recordId: string) => store.state.worldRecords.some((record) => record.id === recordId && record.campaignId === event.campaignId && record.visibility === "public");
      if (!publicEndpoint(relation.sourceRecordId as string) || !publicEndpoint(relation.targetRecordId as string)) return { ...event, targetId: undefined, payload: { refreshRequired: true } };
    }
    return event;
  }
  if (event.type.startsWith("campaign.session.")) {
    if (canCampaign(store, userId, event.campaignId, "campaign.update")) return event;
    const payload = isRecord(event.payload) ? withoutRunSteps(event.payload) : {};
    if (canAccessPreparedScenes(store, userId, event.campaignId)) return redactedRealtimeEvent(event, payload);
    if (event.type === "campaign.session.completed") return redactedRealtimeEvent(event, { refreshRequired: true });
    if (payload.status !== "live") return undefined;
    const allowedScenes = new Set(readableScenesForUser(store, userId, event.campaignId).map((scene) => scene.id));
    const sceneIds = Array.isArray(payload.sceneIds) ? payload.sceneIds.filter((id) => allowedScenes.has(id)) : [];
    return redactedRealtimeEvent(event, { ...payload, agenda: "", notes: "", sceneIds, encounterIds: [], recapProposalId: undefined, recapJournalId: undefined });
  }
  if (event.type.startsWith("audio.")) {
    if (canAccessPreparedScenes(store, userId, event.campaignId)) return event;
    const payload = isRecord(event.payload) ? event.payload : {};
    if (payload.playing === true) return event;
    return redactedRealtimeEvent(event, { id: event.targetId, campaignId: event.campaignId, playing: false, redacted: true });
  }
  if (event.type.startsWith("journal.")) {
    const journal = journalEntryFromRealtimeEvent(store, event);
    if (!journal) return canCampaign(store, userId, event.campaignId, "journal.readSecret") ? event : undefined;
    return canReadJournalEntry(store, userId, journal) ? redactedRealtimeEvent(event, journalPayloadForUser(store, userId, journal)) : undefined;
  }
  if (event.type.startsWith("handout.")) {
    const payload = isRecord(event.payload) ? (event.payload as unknown as Handout) : undefined;
    const handout = store.state.handouts.find((item) => item.id === event.targetId && item.campaignId === event.campaignId) ?? payload;
    return handout && canReadHandout(store, userId, handout) ? redactedRealtimeEvent(event, handoutPayloadForUser(store, userId, handout)) : undefined;
  }
  if (event.type.startsWith("asset.")) {
    const asset = assetFromRealtimeEvent(store, event);
    if (!asset) return undefined;
    if (event.type === "asset.deleted" && canAccessPreparedScenes(store, userId, event.campaignId)) {
      return redactedRealtimeEvent(event, asset);
    }
    return canReadAssetRecord(store, userId, asset) ? redactedRealtimeEvent(event, asset) : undefined;
  }
  if (event.type.startsWith("ai.memory.")) {
    const payload = isRecord(event.payload) ? (event.payload as unknown as AiMemoryFact) : undefined;
    const rawFact = store.state.aiMemory.find((item) => item.id === event.targetId && item.campaignId === event.campaignId) ?? payload;
    if (!rawFact) return undefined;
    const fact = normalizeAiMemoryFact(rawFact);
    if (canCampaign(store, userId, event.campaignId, "ai.readGmMemory")) return redactedRealtimeEvent(event, fact);
    return canCampaign(store, userId, event.campaignId, "ai.readPublicMemory") && fact.visibility === "public" && aiMemoryFactStatus(fact) === "approved" ? redactedRealtimeEvent(event, fact) : undefined;
  }
  if (event.type.startsWith("dice.macro.")) {
    const macro = diceMacroFromRealtimeEvent(store, event);
    if (!macro || !canCampaign(store, userId, event.campaignId, "dice.roll")) return undefined;
    if (macro.visibility === "public" || canCampaign(store, userId, event.campaignId, "campaign.update")) {
      return redactedRealtimeEvent(event, macro);
    }
    const payload = isRecord(event.payload) ? event.payload : undefined;
    if (event.type === "dice.macro.updated" && payload?.previousVisibility === "public") {
      return { ...event, type: "dice.macro.deleted", payload: { id: macro.id, campaignId: macro.campaignId, redacted: true } };
    }
    return undefined;
  }
  if (event.type === "dice.roll.created") {
    const roll = diceRollFromRealtimeEvent(store, event);
    if (!roll || !canCampaign(store, userId, roll.campaignId, "chat.read")) return undefined;
    return canReadStoredDiceRoll(store, userId, roll) ? event : undefined;
  }
  if (event.type.startsWith("ai.thread.") || event.type.startsWith("ai.evaluation.") || event.type.startsWith("ai.message.") || event.type.startsWith("ai.reasoning.") || event.type.startsWith("ai.activity.") || event.type.startsWith("ai.tool.")) {
    const payload = isRecord(event.payload) ? event.payload : {};
    if (payload.visibility === "gm_only" && event.actorUserId !== userId && !canCampaign(store, userId, event.campaignId, "ai.readGmMemory") && !canCampaign(store, userId, event.campaignId, "chat.moderate")) return undefined;
    return event;
  }
  if (event.type.startsWith("proposal.") || event.type.startsWith("ai.proposal.")) {
    const proposal = proposalFromRealtimeEvent(store, event);
    if (proposal) return canReceiveProposalRealtimeEvent(store, userId, proposal) ? redactedRealtimeEvent(event, projectSceneResponseForUser(store, userId, event.payload)) : undefined;
    return canReceiveProposalRealtimeFeed(store, userId, event.campaignId) ? event : undefined;
  }
  if (event.type === "character.plan.updated") return characterPlanEventForReader(store, event, userId);
  if (event.type.startsWith("character.transfer.")) {
    const payload = isRecord(event.payload) ? (event.payload as unknown as CharacterTransfer) : undefined;
    const transfer = store.state.characterTransfers.find((candidate) => candidate.id === event.targetId && candidate.campaignId === event.campaignId) ?? payload;
    if (!transfer || transfer.campaignId !== event.campaignId || !canCampaign(store, userId, event.campaignId, "actor.read")) return undefined;
    const visible = canCampaign(store, userId, event.campaignId, "actor.update") || characterTransferInvolves(transfer, userId);
    return visible ? redactedRealtimeEvent(event, transfer) : undefined;
  }
  if (event.type.startsWith("actor.")) {
    if (!canCampaign(store, userId, event.campaignId, "actor.read")) return undefined;
    const actor = actorFromRealtimeEvent(store, event);
    if (actor && event.type === "actor.updated" && !canAccessPreparedScenes(store, userId, event.campaignId) &&
      store.state.tokens.some((token) => token.actorId === actor.id && store.state.scenes.some((floor) => floor.id === token.sceneId && floor.levels))) {
      // Actor ownership can change which seats follow a token between floors.
      return levelRefreshEvent(event);
    }
    if (!actor) return canReadActorPrivateData(store, userId, event.campaignId) ? event : redactedRealtimeEvent(event, redactedTargetPayload(event.targetId));
    if (canReadActorPrivateData(store, userId, actor.campaignId, actor)) return event;
    return redactedRealtimeEvent(event, redactedActorPayload(actor));
  }
  if (event.type.startsWith("item.")) return inventoryEventForUser(store, userId, event);
  if (event.type.startsWith("encounter.")) {
    const payload = isRecord(event.payload) ? (event.payload as unknown as Encounter & { previouslyActive?: boolean }) : undefined;
    const encounter = store.state.encounters.find((item) => item.id === event.targetId && item.campaignId === event.campaignId) ?? payload;
    if (!encounter) return undefined;
    const previouslyActive = payload?.previouslyActive === true;
    if (!canReadEncounter(store, userId, encounter) && !(event.type === "encounter.deleted" && previouslyActive && canCampaign(store, userId, encounter.campaignId, "campaign.read"))) {
      return undefined;
    }
    return redactedRealtimeEvent(event, encounterPayloadForUser(store, userId, encounter));
  }
  if (event.type.startsWith("combat.")) {
    const combat = combatFromRealtimeEvent(store, event);
    return combat ? redactedRealtimeEvent(event, combatPayloadForUser(store, userId, combat)) : undefined;
  }
  if (event.type.startsWith("chat.message.")) {
    const message = event.payload as Partial<ChatMessage> | undefined;
    const campaignId = message?.campaignId ?? event.campaignId;
    if (!canCampaign(store, userId, campaignId, "chat.read")) return undefined;
    if (!message?.id || !message.userId || !message.type || typeof message.body !== "string" || !message.visibility || !Array.isArray(message.recipientUserIds)) return undefined;
    return canReadStoredChatMessage(store, userId, message as ChatMessage) ? event : undefined;
  }
  if (event.type.startsWith("scene.")) {
    const scene = event.payload as Partial<Scene> | undefined;
    const storedScene = store.state.scenes.find((candidate) => candidate.id === (scene?.id ?? event.targetId) && candidate.campaignId === event.campaignId);
    const readableScene = storedScene ?? (scene?.campaignId === event.campaignId && typeof scene.active === "boolean" ? (scene as Scene) : undefined);
    if (readableScene && !canReadSceneRecord(store, userId, readableScene)) {
      return event.type === "scene.activated" && readableScene.levels ? levelRefreshEvent(event) : undefined;
    }
    if (!readableScene && !canAccessPreparedScenes(store, userId, event.campaignId)) return undefined;
    if (scene && (Array.isArray(scene.activationHistory) || Array.isArray(scene.annotations) || Array.isArray(scene.coverOverrides) || Array.isArray(scene.foregroundTiles) || scene.levels || scene.sceneMix !== undefined || scene.scenePhases !== undefined || scene.soundZones !== undefined || Array.isArray(scene.walls))) return redactedRealtimeEvent(event, scenePayloadForUser(store, userId, scene as Scene, visibilityCache));
    if (scene && "fogHistory" in scene && !canCampaign(store, userId, event.campaignId, "token.reveal")) {
      const { fogHistory: _fogHistory, ...playerScene } = scene;
      return { ...event, payload: withoutSceneEditHistory(playerScene as Scene) };
    }
    if (scene && "sceneEditHistory" in scene) return { ...event, payload: withoutSceneEditHistory(scene as Scene) };
    return event;
  }
  if (!event.type.startsWith("token.")) return event;
  if (event.type === "token.moved.batch") {
    const payload = isRecord(event.payload) ? event.payload : undefined;
    const sceneId = typeof payload?.sceneId === "string" ? payload.sceneId : event.targetId;
    if (!sceneId || !Array.isArray(payload?.tokens)) return undefined;
    const campaignId = campaignIdForScene(store, sceneId) ?? event.campaignId;
    if (!canCampaign(store, userId, campaignId, "campaign.read")) return undefined;
    const scene = store.state.scenes.find((candidate) => candidate.id === sceneId && candidate.campaignId === campaignId);
    if (!scene || !canReadSceneRecord(store, userId, scene)) return undefined;
    const tokens = payload.tokens.filter((candidate): candidate is Token => isRecord(candidate) && typeof candidate.id === "string" && candidate.sceneId === sceneId)
      .filter((token) => isTokenVisibleToUser(store, userId, campaignId, token, undefined, visibilityCache));
    if (tokens.length === 0) return { ...event, type: "scene.updated", targetId: sceneId, payload: { id: sceneId, redacted: true } };
    return redactedRealtimeEvent(event, { sceneId, tokens, movedAt: payload.movedAt });
  }
  const token = event.payload as Partial<Token> | undefined;
  if (!token?.sceneId) return event;
  const campaignId = campaignIdForScene(store, token.sceneId) ?? event.campaignId;
  if (!canCampaign(store, userId, campaignId, "campaign.read")) return undefined;
  const scene = store.state.scenes.find((candidate) => candidate.id === token.sceneId && candidate.campaignId === campaignId);
  // A creation, assignment or deletion can grant or revoke a whole floor.
  // Refresh the old seat too, even when it can no longer read that floor.
  if (scene?.levels && event.type !== "token.moved" && !canAccessPreparedScenes(store, userId, campaignId)) {
    return canCampaign(store, userId, campaignId, "scene.read") ? levelRefreshEvent(event) : undefined;
  }
  if (!scene || !canReadSceneRecord(store, userId, scene)) return undefined;
  if (isTokenVisibleToUser(store, userId, campaignId, token as Token, undefined, visibilityCache)) return event;
  return { ...event, type: "scene.updated", targetId: token.sceneId, payload: { id: token.sceneId, redacted: true } };
}

export function journalEntryFromRealtimeEvent(store: StateStore, event: EngineEvent): JournalEntry | undefined {
  const payload = isRecord(event.payload) ? event.payload : undefined;
  const payloadId = typeof payload?.id === "string" ? payload.id : undefined;
  const id = payloadId ?? event.targetId;
  return store.state.journals.find((journal) => journal.id === id && journal.campaignId === event.campaignId) ?? (isJournalEntryPayload(payload, event.campaignId) ? (payload as unknown as JournalEntry) : undefined);
}

function isJournalEntryPayload(payload: Record<string, unknown> | undefined, campaignId: string): boolean {
  if (!payload) return false;
  return typeof payload.id === "string" && payload.campaignId === campaignId && typeof payload.title === "string" && typeof payload.body === "string" && typeof payload.visibility === "string" && Array.isArray(payload.visibleToUserIds) && Array.isArray(payload.visibleToActorIds) && Array.isArray(payload.tags);
}

export function diceRollFromRealtimeEvent(store: StateStore, event: EngineEvent): DiceRoll | undefined {
  const payload = isRecord(event.payload) ? event.payload : undefined;
  const payloadId = typeof payload?.id === "string" ? payload.id : undefined;
  const id = payloadId ?? event.targetId;
  return store.state.rolls.find((roll) => roll.id === id && roll.campaignId === event.campaignId) ?? (isDiceRollPayload(payload, event.campaignId) ? (payload as unknown as DiceRoll) : undefined);
}

function isDiceRollPayload(payload: Record<string, unknown> | undefined, campaignId: string): boolean {
  if (!payload) return false;
  return typeof payload.id === "string" && payload.campaignId === campaignId && typeof payload.userId === "string" && typeof payload.formula === "string" && (payload.visibility === "public" || payload.visibility === "gm_only" || payload.visibility === "whisper") && Array.isArray(payload.terms) && typeof payload.total === "number";
}

function assetFromRealtimeEvent(store: StateStore, event: EngineEvent): MapAsset | undefined {
  const payload = isRecord(event.payload) ? event.payload : undefined;
  const payloadId = typeof payload?.id === "string" ? payload.id : undefined;
  const id = payloadId ?? event.targetId;
  return store.state.assets.find((asset) => asset.id === id && asset.campaignId === event.campaignId) ?? (isMapAssetPayload(payload, event.campaignId) ? (payload as unknown as MapAsset) : undefined);
}

function isMapAssetPayload(payload: Record<string, unknown> | undefined, campaignId: string): boolean {
  return Boolean(payload && typeof payload.id === "string" && payload.campaignId === campaignId && typeof payload.name === "string" && typeof payload.url === "string" && typeof payload.mimeType === "string" && typeof payload.sizeBytes === "number");
}

function diceMacroFromRealtimeEvent(store: StateStore, event: EngineEvent): DiceMacro | undefined {
  const payload = isRecord(event.payload) ? event.payload : undefined;
  const payloadId = typeof payload?.id === "string" ? payload.id : undefined;
  const id = payloadId ?? event.targetId;
  return store.state.diceMacros.find((macro) => macro.id === id && macro.campaignId === event.campaignId) ?? (isDiceMacroPayload(payload, event.campaignId) ? (payload as unknown as DiceMacro) : undefined);
}

function isDiceMacroPayload(payload: Record<string, unknown> | undefined, campaignId: string): boolean {
  return Boolean(payload && typeof payload.id === "string" && payload.campaignId === campaignId && typeof payload.createdBy === "string" && typeof payload.name === "string" && typeof payload.formula === "string" && (payload.visibility === "public" || payload.visibility === "gm_only"));
}

export function proposalFromRealtimeEvent(store: StateStore, event: EngineEvent): Proposal | undefined {
  const payload = isRecord(event.payload) ? event.payload : undefined;
  const payloadId = typeof payload?.id === "string" ? payload.id : undefined;
  const id = payloadId ?? event.targetId;
  return store.state.proposals.find((proposal) => proposal.id === id && proposal.campaignId === event.campaignId) ?? (isProposalPayload(payload, event.campaignId) ? (payload as unknown as Proposal) : undefined);
}

function isProposalPayload(payload: Record<string, unknown> | undefined, campaignId: string): boolean {
  if (!payload) return false;
  return typeof payload.id === "string" && payload.campaignId === campaignId && typeof payload.title === "string" && typeof payload.summary === "string" && typeof payload.status === "string" && Array.isArray(payload.changesJson) && isRecord(payload.diffJson) && typeof payload.approvalRequired === "boolean";
}

function canReceiveProposalRealtimeEvent(store: StateStore, userId: string, proposal: Proposal): boolean {
  const permissions = permissionsForUser(store, userId, proposal.campaignId);
  return (proposal.createdByType !== "plugin" && proposal.createdByUserId === userId) || proposalVisibleToUser(store.state, userId, proposal.campaignId, permissions, proposal);
}

function canReceiveProposalRealtimeFeed(store: StateStore, userId: string, campaignId: string): boolean {
  return canCampaign(store, userId, campaignId, "campaign.update") || canCampaign(store, userId, campaignId, "ai.applyChanges");
}

function actorFromRealtimeEvent(store: StateStore, event: EngineEvent): Actor | undefined {
  const payload = isRecord(event.payload) ? event.payload : undefined;
  const payloadId = typeof payload?.id === "string" ? payload.id : undefined;
  const id = payloadId ?? event.targetId;
  return store.state.actors.find((actor) => actor.id === id && actor.campaignId === event.campaignId) ?? (isActorPayload(payload, event.campaignId) ? (payload as unknown as Actor) : undefined);
}

function isActorPayload(payload: Record<string, unknown> | undefined, campaignId: string): boolean {
  if (!payload) return false;
  return typeof payload.id === "string" && payload.campaignId === campaignId && typeof payload.systemId === "string" && typeof payload.type === "string" && typeof payload.name === "string" && isRecord(payload.data) && isRecord(payload.permissions);
}

function combatFromRealtimeEvent(store: StateStore, event: EngineEvent): Combat | undefined {
  const payload = isRecord(event.payload) ? event.payload : undefined;
  const combatId = typeof payload?.id === "string" ? payload.id : event.targetId;
  return combatId ? store.state.combats.find((combat) => combat.id === combatId && combat.campaignId === event.campaignId) : undefined;
}

function redactedTargetPayload(targetId: string | undefined): Record<string, unknown> {
  return targetId ? { id: targetId, redacted: true } : { redacted: true };
}

function redactedRealtimeEvent(event: EngineEvent, payload: unknown): EngineEvent {
  return { ...event, payload };
}
