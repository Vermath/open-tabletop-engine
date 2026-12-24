import {
  type AiMemoryFact, aiMemoryFactStatus, type AudioTrack, type AuditLog, type ChatMessage, createEvent, createTimestamped,
  type DiceRoll, type Encounter, type EngineEvent, type Handout, type Item, normalizeAiMemoryFact, normalizeHandout,
  type PermissionName, type Proposal, type ProposalChange, proposalHistoryEntry, type Scene, type Token,
} from "@open-tabletop/core";
import { isPluginEventType, type PluginEventEnvelope, pluginEventPermission } from "@open-tabletop/plugin-sdk";
import { campaignIdForScene, canCampaign, canReadSceneRecord, linkedRollMessages } from "./campaign-record-access.js";
import {
  findPluginGrant, pluginCan, pluginCoreCompatibilityBlock, pluginGrantIdentityBlock, pluginReviewForDisplay,
  pluginReviewInstallBlockForReview, pluginVersionFromGrant,
} from "./plugin-catalog.js";
import {
  installationIsCurrent, installationRevision, pluginProposalStamp, pluginStorageChangeProblem,
} from "./plugin-installation-guards.js";
import {
  type LoadedPlugin, type PluginBridgeRequest, pluginPackageIdentityChecksum, type PluginRuntimeRegistry,
} from "./plugin-runtime.js";
import {
  pluginCanAccessPreparedScenes, pluginCanReadHiddenTokens, prepareProposalChanges, proposalVisibleToPluginGrant,
} from "./proposal-changes.js";
import { diceRollFromRealtimeEvent, journalEntryFromRealtimeEvent, proposalFromRealtimeEvent } from "./realtime-events.js";
import { tokenLayer } from "./request-patches.js";
import { errorMessage } from "./route-errors.js";
import { isRecord, stringFromRecord } from "./route-input.js";
import { movementContextForUser } from "./movement-context.js";
import { canMoveToken, isTokenVisibleToUser, rememberSceneSight } from "./scene-sight.js";
import type { StateStore } from "./store.js";
import {
  commitPreparedTokenMoveBatchCommand, type PreparedTokenMoveBatchCommand, prepareTokenMoveBatchCommand,
  type TokenMoveBatchCommandFailure,
} from "./token-move-command.js";

export const PLUGIN_EVENT_QUEUE_MAX_PENDING = 256;

export function pluginEventEnvelope(event: EngineEvent): PluginEventEnvelope | undefined {
  if (!isPluginEventType(event.type)) return undefined;
  return { id: event.id, campaignId: event.campaignId, type: event.type, actorUserId: event.actorUserId, targetId: event.targetId, timestamp: event.timestamp, causationId: event.causationId, correlationId: event.correlationId };
}

function pluginEventVisibleToGrant(store: StateStore, event: EngineEvent, permissions: PermissionName[]): boolean {
  const has = (permission: PermissionName) => permissions.includes(permission);
  if (event.type === "campaign.updated" || event.type.startsWith("campaign.member.")) return true;
  if (event.type.startsWith("campaign.session.")) return has("campaign.update");
  if (event.type.startsWith("world.")) return true;
  if (event.type.startsWith("journal.")) {
    const journal = journalEntryFromRealtimeEvent(store, event);
    return Boolean(journal && (journal.visibility === "public" || has("journal.readSecret")));
  }
  if (event.type.startsWith("handout.")) {
    const handout = handoutFromPluginEvent(store, event);
    return Boolean(handout && (handout.visibility === "public" || has("handout.readSecret")));
  }
  if (event.type.startsWith("scene.")) {
    const scene = sceneFromPluginEvent(store, event);
    return Boolean(scene && (scene.active || pluginCanAccessPreparedScenes(permissions)));
  }
  if (event.type.startsWith("token.")) {
    const token = tokenFromPluginEvent(store, event);
    if (!token) return false;
    const scene = store.state.scenes.find((candidate) => candidate.id === token.sceneId && candidate.campaignId === event.campaignId);
    if (!scene || (!scene.active && !pluginCanAccessPreparedScenes(permissions))) return false;
    if ((token.hidden || tokenLayer(token) === "gm") && !pluginCanReadHiddenTokens(permissions)) return false;
    return true;
  }
  if (event.type.startsWith("actor.")) return true;
  if (event.type.startsWith("item.")) {
    const item = itemFromPluginEvent(store, event);
    return Boolean(item && (!item.actorId || has("actor.readPrivate")));
  }
  if (event.type.startsWith("chat.message.") || event.type === "dice.roll.created") {
    const allowed = (entry: ChatMessage | DiceRoll) => entry.visibility === "public" || has("chat.moderate") ||
      (entry.visibility !== "whisper" && (has("journal.readSecret") || has("ai.readGmMemory")));
    let roll: DiceRoll | undefined;
    if (event.type === "dice.roll.created") roll = diceRollFromRealtimeEvent(store, event);
    else {
      const message = chatMessageFromPluginEvent(store, event);
      if (!message || !allowed(message)) return false;
      if (!message.rollId) return true;
      roll = store.state.rolls.find((row) => row.campaignId === message.campaignId && row.id === message.rollId);
    }
    return Boolean(roll && (!roll.requiresChatModeration || has("chat.moderate")) && allowed(roll) && linkedRollMessages(store, roll).every(allowed));
  }
  if (event.type.startsWith("audio.")) {
    const track = audioTrackFromPluginEvent(store, event);
    return Boolean(track && (track.playing || pluginCanAccessPreparedScenes(permissions)));
  }
  if (event.type.startsWith("combat.")) return true;
  if (event.type.startsWith("encounter.")) {
    const encounter = encounterFromPluginEvent(store, event);
    if (!encounter) return false;
    if (pluginCanAccessPreparedScenes(permissions)) return true;
    const payload = isRecord(event.payload) ? event.payload : undefined;
    if (event.type === "encounter.deleted" && payload?.previouslyActive === true) return true;
    return store.state.combats.some((combat) => combat.campaignId === event.campaignId && combat.active && combat.encounterId === encounter.id);
  }
  if (event.type.startsWith("proposal.") || event.type === "ai.proposal.created") {
    const proposal = proposalFromRealtimeEvent(store, event);
    return Boolean(proposal && proposalVisibleToPluginGrant(store, proposal, permissions));
  }
  if (event.type.startsWith("contentImport.")) return has("campaign.update");
  if (event.type.startsWith("ai.memory.")) {
    const memory = aiMemoryFromPluginEvent(store, event);
    if (!memory) return false;
    if (has("ai.readGmMemory")) return true;
    return has("ai.readPublicMemory") && memory.visibility === "public" && aiMemoryFactStatus(memory) === "approved";
  }
  if (event.type.startsWith("ai.thread.") || event.type.startsWith("ai.evaluation.") || event.type.startsWith("ai.message.") || event.type.startsWith("ai.reasoning.") || event.type.startsWith("ai.activity.") || event.type.startsWith("ai.tool.")) {
    const payload = isRecord(event.payload) ? event.payload : undefined;
    if (payload?.visibility === "public") return true;
    return payload?.visibility === "gm_only" && (has("ai.readGmMemory") || has("chat.moderate"));
  }
  // New plugin event families must define an explicit record-visibility rule.
  return false;
}

function sceneFromPluginEvent(store: StateStore, event: EngineEvent): Scene | undefined {
  const stored = store.state.scenes.find((scene) => scene.id === event.targetId && scene.campaignId === event.campaignId);
  if (stored) return stored;
  const payload = isRecord(event.payload) ? event.payload : undefined;
  if (!payload || payload.id !== event.targetId || payload.campaignId !== event.campaignId || typeof payload.active !== "boolean") return undefined;
  return payload as unknown as Scene;
}

function tokenFromPluginEvent(store: StateStore, event: EngineEvent): Token | undefined {
  const stored = store.state.tokens.find((token) => token.id === event.targetId && campaignIdForScene(store, token.sceneId) === event.campaignId);
  if (stored) return stored;
  const payload = isRecord(event.payload) ? event.payload : undefined;
  if (!payload || payload.id !== event.targetId || typeof payload.sceneId !== "string") return undefined;
  return payload as unknown as Token;
}

function handoutFromPluginEvent(store: StateStore, event: EngineEvent): Handout | undefined {
  const stored = store.state.handouts.find((handout) => handout.id === event.targetId && handout.campaignId === event.campaignId);
  if (stored) return normalizeHandout(stored);
  const payload = isRecord(event.payload) ? event.payload : undefined;
  if (!payload || payload.id !== event.targetId || payload.campaignId !== event.campaignId) return undefined;
  if (payload.visibility !== "public" && payload.visibility !== "gm_only" && payload.visibility !== "specific_players" && payload.visibility !== "specific_characters") return undefined;
  return normalizeHandout(payload as unknown as Handout);
}

function itemFromPluginEvent(store: StateStore, event: EngineEvent): Item | undefined {
  const stored = store.state.items.find((item) => item.id === event.targetId && item.campaignId === event.campaignId);
  if (stored) return stored;
  const payload = isRecord(event.payload) ? event.payload : undefined;
  if (!payload || payload.id !== event.targetId || payload.campaignId !== event.campaignId) return undefined;
  if (payload.actorId !== undefined && typeof payload.actorId !== "string") return undefined;
  return payload as unknown as Item;
}

function audioTrackFromPluginEvent(store: StateStore, event: EngineEvent): AudioTrack | undefined {
  const stored = store.state.audioTracks.find((track) => track.id === event.targetId && track.campaignId === event.campaignId);
  if (stored) return stored;
  const payload = isRecord(event.payload) ? event.payload : undefined;
  if (!payload || payload.id !== event.targetId || payload.campaignId !== event.campaignId || typeof payload.playing !== "boolean") return undefined;
  return payload as unknown as AudioTrack;
}

function encounterFromPluginEvent(store: StateStore, event: EngineEvent): Encounter | undefined {
  const stored = store.state.encounters.find((encounter) => encounter.id === event.targetId && encounter.campaignId === event.campaignId);
  if (stored) return stored;
  const payload = isRecord(event.payload) ? event.payload : undefined;
  if (!payload || payload.id !== event.targetId || payload.campaignId !== event.campaignId || !Array.isArray(payload.tokenIds)) return undefined;
  return payload as unknown as Encounter;
}

function aiMemoryFromPluginEvent(store: StateStore, event: EngineEvent): AiMemoryFact | undefined {
  const stored = store.state.aiMemory.find((memory) => memory.id === event.targetId && memory.campaignId === event.campaignId);
  if (stored) return normalizeAiMemoryFact(stored);
  const payload = isRecord(event.payload) ? event.payload : undefined;
  if (!payload || payload.id !== event.targetId || payload.campaignId !== event.campaignId) return undefined;
  if (payload.visibility !== "public" && payload.visibility !== "gm_only") return undefined;
  return normalizeAiMemoryFact(payload as unknown as AiMemoryFact);
}

function chatMessageFromPluginEvent(store: StateStore, event: EngineEvent): ChatMessage | undefined {
  const stored = store.state.chat.find((message) => message.id === event.targetId && message.campaignId === event.campaignId);
  if (stored) return stored;
  const payload = isRecord(event.payload) ? event.payload : undefined;
  if (!payload || payload.id !== event.targetId || payload.campaignId !== event.campaignId) return undefined;
  if (payload.visibility !== "public" && payload.visibility !== "gm_only" && payload.visibility !== "whisper") return undefined;
  return payload as unknown as ChatMessage;
}

export async function dispatchInstalledPluginEvent(
  store: StateStore,
  pluginRegistry: PluginRuntimeRegistry,
  event: PluginEventEnvelope,
  sourceEvent: EngineEvent,
  publishGeneratedEvent: (event: EngineEvent, originatingPluginId: string) => void,
  recipients: ReadonlyMap<string, string>,
): Promise<void> {
  for (const [pluginId, revision] of recipients) {
    const grant = findPluginGrant(store, event.campaignId, pluginId);
    if (!grant || installationRevision(grant) !== revision) continue;
    const plugin = pluginRegistry.find(grant.subjectId, pluginVersionFromGrant(grant));
    if (!plugin?.eventSubscriptions?.some((subscription) => subscription.type === event.type)) continue;
    if (!grant.permissions.includes(pluginEventPermission(event.type))) continue;
    if (!pluginEventVisibleToGrant(store, sourceEvent, grant.permissions)) continue;
    if (!plugin.trust.installable) continue;
    if (pluginReviewInstallBlockForReview(plugin, pluginReviewForDisplay(store, plugin))) continue;
    if (pluginCoreCompatibilityBlock(plugin)) continue;
    if (pluginGrantIdentityBlock(grant, plugin)) continue;
    try {
      const result = await pluginRegistry.executeEventAsync(plugin.id, { campaignId: event.campaignId, pluginId: plugin.id, permissions: [...grant.permissions], event }, plugin.version);
      if (!installationIsCurrent(store, event.campaignId, plugin.id, revision)) continue;
      const prepared = preparePluginBridgeProposals(store, event.campaignId, plugin, result.bridgeRequests, { kind: "event", eventType: event.type, eventId: event.id, actorUserId: event.actorUserId });
      if (!prepared.ok) throw new Error(prepared.message);
      if (prepared.proposals.length === 0 && prepared.tokenMoves.length === 0) continue;
      const tokenMoveEvents = commitPluginBridgeTokenMoves(store, event.campaignId, plugin, prepared.tokenMoves, { kind: "event", eventType: event.type, eventId: event.id, actorUserId: event.actorUserId });
      store.state.proposals.push(...prepared.proposals);
      store.state.auditLogs.push(createTimestamped("audit", { campaignId: event.campaignId, actorUserId: plugin.id, actorType: "plugin" as const, action: "plugin.event.proposed", targetType: "plugin", targetId: plugin.id, after: { eventId: event.id, eventType: event.type, proposalIds: prepared.proposals.map((proposal) => proposal.id), tokenMoveCount: prepared.tokenMoves.length, bridgeCount: result.bridgeRequests.length, packageId: plugin.source.packageId, version: plugin.version } }));
      store.save();
      for (const tokenMoveEvent of tokenMoveEvents) publishGeneratedEvent(tokenMoveEvent, plugin.id);
      for (const proposal of prepared.proposals) {
        publishGeneratedEvent(createEvent({ campaignId: proposal.campaignId, type: "proposal.created", actorUserId: event.actorUserId, targetId: proposal.id, payload: proposal, causationId: event.id, correlationId: event.correlationId ?? event.id }), plugin.id);
      }
    } catch (error) {
      appendPluginEventFailureAudit(store, { event, plugin, reason: "runtime_or_bridge_error", message: errorMessage(error) });
      store.save();
    }
  }
}

type PluginBridgeTrigger = { kind: "command"; command: string; actorUserId?: string } | { kind: "event"; eventType: string; eventId: string; actorUserId?: string };

interface PreparedPluginBridgeTokenMove {
  requestId: string;
  prepared: PreparedTokenMoveBatchCommand;
}

type PluginBridgePreparationFailure = {
  ok: false;
  reason: "missing_permission" | "invalid_changes" | "invalid_token_move" | "token_not_found" | "conflict";
  message: string;
  statusCode: 400 | 403 | 404 | 409 | 500;
  payload: Record<string, unknown>;
};

export function preparePluginBridgeProposals(store: StateStore, campaignId: string, plugin: LoadedPlugin, requests: PluginBridgeRequest[], trigger: PluginBridgeTrigger): { ok: true; proposals: Proposal[]; tokenMoves: PreparedPluginBridgeTokenMove[]; receipts: Record<string, string> } | PluginBridgePreparationFailure {
  const proposals: Proposal[] = [];
  const tokenMoves: PreparedPluginBridgeTokenMove[] = [];
  const receipts: Record<string, string> = {};
  const createdEntityIds = new Set<string>();
  const movedTokenIds = new Set<string>();
  for (const request of requests) {
    if (request.kind === "token.move.batch") {
      if (!pluginCan(store, campaignId, plugin.id, "token.move")) {
        return pluginBridgeFailure(403, "missing_permission", `Plugin ${plugin.id} lacks token.move in this campaign`);
      }
      const actorUserId = trigger.actorUserId;
      if (!actorUserId || !canCampaign(store, actorUserId, campaignId, "token.move")) {
        return pluginBridgeFailure(403, "missing_permission", "The triggering user lacks token.move in this campaign");
      }
      const scene = store.state.scenes.find((candidate) => candidate.id === request.sceneId && candidate.campaignId === campaignId);
      if (!scene || !canReadSceneRecord(store, actorUserId, scene)) {
        return pluginBridgeFailure(404, "token_not_found", "Scene not found");
      }
      const preparedMove = prepareTokenMoveBatchCommand({
        scene,
        tokens: store.state.tokens,
        request: request.input,
        canReadToken: (token) => isTokenVisibleToUser(store, actorUserId, campaignId, token),
        canMoveToken: (token) => canMoveToken(store, actorUserId, campaignId, token),
        movementContext: () => movementContextForUser(store, actorUserId, scene),
      });
      if (!preparedMove.ok) return pluginTokenMoveBridgeFailure(preparedMove.error);
      for (const change of preparedMove.value.changes) {
        if (movedTokenIds.has(change.token.id)) {
          return pluginBridgeFailure(400, "invalid_token_move", `Plugin bridge moves token ${change.token.id} more than once`);
        }
        movedTokenIds.add(change.token.id);
      }
      tokenMoves.push({ requestId: request.requestId, prepared: preparedMove.value });
      receipts[request.requestId] = preparedMove.value.movedAt;
      continue;
    }

    const requiredPermission: PermissionName = request.kind === "proposal.create" ? "ai.proposeChanges" : "chat.write";
    if (!pluginCan(store, campaignId, plugin.id, requiredPermission)) {
      return pluginBridgeFailure(403, "missing_permission", `Plugin ${plugin.id} lacks ${requiredPermission} in this campaign`);
    }
    const rawChanges: ProposalChange[] = request.kind === "proposal.create" ? request.input.changes : [{ entity: "chat", action: "create", data: createTimestamped("msg", { campaignId, userId: plugin.id, type: "plugin" as const, body: request.input.body, visibility: request.input.visibility, recipientUserIds: [] }) }];
    const prepared = prepareProposalChanges(store, campaignId, plugin.id, rawChanges);
    if ("error" in prepared) return pluginBridgeFailure(500, "invalid_changes", prepared.message);
    const storageProblem = pluginStorageChangeProblem(store, campaignId, plugin.id, prepared.changes);
    if (storageProblem) return pluginBridgeFailure(403, "missing_permission", storageProblem);
    for (const change of prepared.changes) {
      if (change.action !== "create") continue;
      const id = stringFromRecord(change.data, "id");
      if (!id) continue;
      const key = `${change.entity}:${id}`;
      if (createdEntityIds.has(key)) return pluginBridgeFailure(500, "invalid_changes", `Plugin bridge creates duplicate ${change.entity} id: ${id}`);
      createdEntityIds.add(key);
    }
    const title = request.kind === "proposal.create" ? request.input.title : `${plugin.name}: reviewed chat output`;
    const summary = request.kind === "proposal.create" ? request.input.summary : "Review this plugin-generated chat message before it is posted to the campaign.";
    const proposal: Proposal = createTimestamped("prop", { campaignId, createdByUserId: trigger.actorUserId, createdByType: "plugin" as const, sourceId: plugin.id, title, summary, status: "pending" as const, changesJson: prepared.changes, diffJson: { pluginId: plugin.id, bridgeRequestId: request.requestId, trigger: trigger.kind === "command" ? { kind: "command", command: trigger.command } : { kind: "event", eventType: trigger.eventType, eventId: trigger.eventId }, packageId: plugin.source.packageId, version: plugin.version, checksum: pluginPackageIdentityChecksum(plugin) }, approvalRequired: true });
    proposal.history = [proposalHistoryEntry({ action: "created", status: "pending", at: proposal.createdAt, actorUserId: plugin.id, actorType: "plugin", auditAction: trigger.kind === "command" ? "plugin.command.bridge.proposed" : "plugin.event.bridge.proposed" })];
    Object.assign(proposal.diffJson, pluginProposalStamp(store, campaignId, plugin.id, proposal.changesJson));
    proposals.push(proposal);
    receipts[request.requestId] = proposal.id;
  }
  return { ok: true, proposals, tokenMoves, receipts };
}

function pluginBridgeFailure(statusCode: PluginBridgePreparationFailure["statusCode"], reason: PluginBridgePreparationFailure["reason"], message: string, payload?: Record<string, unknown>): PluginBridgePreparationFailure {
  return { ok: false, reason, message, statusCode, payload: payload ?? { error: statusCode === 500 ? "plugin_runtime_error" : reason, message } };
}

function pluginTokenMoveBridgeFailure(failure: TokenMoveBatchCommandFailure): PluginBridgePreparationFailure {
  if (failure.kind === "bad_request") return pluginBridgeFailure(400, "invalid_token_move", failure.message);
  if (failure.kind === "not_found") return pluginBridgeFailure(404, "token_not_found", failure.message);
  if (failure.kind === "forbidden") return pluginBridgeFailure(403, "missing_permission", failure.message);
  return pluginBridgeFailure(409, "conflict", failure.message, {
    error: "conflict",
    code: "stale_write",
    message: failure.message,
    resourceType: failure.resourceType,
    resourceId: failure.resourceId,
    expectedUpdatedAt: failure.expectedUpdatedAt,
    currentUpdatedAt: failure.currentUpdatedAt,
    current: failure.current,
  });
}

export function commitPluginBridgeTokenMoves(store: StateStore, campaignId: string, plugin: LoadedPlugin, tokenMoves: PreparedPluginBridgeTokenMove[], trigger: PluginBridgeTrigger): EngineEvent[] {
  return tokenMoves.map(({ requestId, prepared }) => {
    const committed = commitPreparedTokenMoveBatchCommand(prepared, (floor, travellers, checked) => rememberSceneSight(store, floor, travellers, checked), store.state.combats);
    store.state.auditLogs.push(createTimestamped("audit", {
      campaignId,
      actorUserId: plugin.id,
      actorType: "plugin" as const,
      action: "token.move.batch",
      targetType: "scene",
      targetId: prepared.scene.id,
      before: { tokens: prepared.beforePositions },
      after: {
        pluginId: plugin.id,
        bridgeRequestId: requestId,
        triggeringUserId: trigger.actorUserId,
        trigger: trigger.kind === "command" ? { kind: "command", command: trigger.command } : { kind: "event", eventType: trigger.eventType, eventId: trigger.eventId },
        movedAt: committed.result.movedAt,
        ...(prepared.checkedPlan ? { movementPlan: prepared.checkedPlan } : {}),
        tokens: committed.result.tokens.map((token) => ({ tokenId: token.id, x: token.x, y: token.y, updatedAt: token.updatedAt })),
      },
    }) satisfies AuditLog);
    return createEvent({
      campaignId,
      type: "token.moved.batch",
      actorUserId: trigger.actorUserId,
      targetId: prepared.scene.id,
      payload: committed.eventPayload,
      ...(trigger.kind === "event" ? { causationId: trigger.eventId, correlationId: trigger.eventId } : {}),
    });
  });
}

export function appendPluginEventFailureAudit(store: StateStore, input: { event: PluginEventEnvelope; plugin?: LoadedPlugin; reason: string; message: string }): void {
  store.state.auditLogs.push(createTimestamped("audit", { campaignId: input.event.campaignId, actorUserId: input.plugin?.id, actorType: input.plugin ? ("plugin" as const) : ("system" as const), action: "plugin.event.failed", targetType: input.plugin ? "plugin" : "plugin_dispatcher", targetId: input.plugin?.id ?? input.event.id, after: { eventId: input.event.id, eventType: input.event.type, reason: input.reason, message: input.message.slice(0, 200), packageId: input.plugin?.source.packageId, version: input.plugin?.version } }));
}
