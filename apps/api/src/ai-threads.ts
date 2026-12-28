import { studioOperation } from "./studio-operations.js";
import {
  type AiMessage, type AiProviderRequest, type AiReasoningEffort, buildPermissionFilteredContext,
  filterPermissionFilteredContextByScopes, type PermissionFilteredContext,
} from "@open-tabletop/ai-core";
import type { CampaignArchiveReviewOptions } from "@open-tabletop/api-contracts";
import {
  type Actor, type AiCitation, type AiContextScope, type AiMemoryFact, aiMemoryFactStatus, type AiSourceReference, type AiThread,
  type AiToolCall, applyProposal, approveProposal, type Campaign, type CampaignArchive, createEvent, createTimestamped,
  type EngineState, type MapAsset, nowIso, type PermissionName, type Proposal, type Visibility,
} from "@open-tabletop/core";
import type { RulesActionResolutionResult } from "@open-tabletop/system-sdk";
import type { FastifyReply, FastifyRequest } from "fastify";
import { aiRetentionExpiresAt, installationAiPolicy, resolveEffectiveAiPolicy, validateAiContextScopes } from "./ai-safety.js";
import { AGENT_SCENE_SIZE_GUIDANCE } from "./ai-scene-drafts.js";
import { aiProviderErrorMessage, finalizeAiUsage } from "./ai-thread-summaries.js";
import { type AiToolRuntime, enrichAiContextWithSystemActions } from "./ai-tool-context.js";
import type { AutoAppliedProposalToolOutput } from "./ai-tool-results.js";
import { elapsedMs } from "./app-values.js";
import { isAssetDeliverable } from "./asset-operations.js";
import { assertDeclarativeSystemStateCandidate } from "./declarative-system-state.js";
import { normalizeOperatorTargetSetHash, operatorTargetSetHash } from "./operator-mutation.js";
import {
  broadcastProposalEntityChanges, linkAppliedRecapToSessionState, missingProposalChangePermission, prepareProposalChanges,
  proposalAppliedEntityRefs, proposalToolSummary, proposalTouchesBoardState,
} from "./proposal-changes.js";
import { permissionsForUser } from "./request-access.js";
import { badRequest } from "./route-errors.js";
import { isRecord } from "./route-input.js";
import { envNumber } from "./runtime-settings.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

export interface AgentThreadBody {
  prompt: string;
  expectedUpdatedAt: string;
  surface?: string;
  approvalMode?: "manual" | "auto";
  model?: string;
  reasoningEffort?: AiReasoningEffort;
  contextScopes?: AiContextScope[];
  selectedSceneId?: string;
  selectedAssetId?: string;
  selectedTokenIds?: string[];
  messages?: Array<{ role?: string; content?: string }>;
}

export interface McpJsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
}

export interface CampaignCreateBody extends Partial<Campaign> {
  permissionTemplate?: unknown;
  starterContent?: unknown;
  starterAdventure?: "ember-vault";
}

export interface CampaignOwnershipTransferBody {
  targetUserId?: unknown;
  expectedUpdatedAt?: unknown;
  reason?: unknown;
}

export interface Dnd5eSrdConcentrationEndBody {
  prepare?: boolean;
  preparedPreviewKey?: string;
  expectedActorUpdatedAt?: Record<string, string>;
  expectedCombatUpdatedAt?: Record<string, string>;
  reason?: string;
}

export type CampaignImportPayload = CampaignArchive | (CampaignArchiveReviewOptions & { archive: CampaignArchive; mode?: "upsert" | "reject_conflicts" | "skip_conflicts" | "dry_run"; scope?: "all" | "assets_only" | "selected_collections"; collections?: Array<keyof EngineState>; regenerateIds?: boolean; expectedUpdatedAt?: string });

export function pdfContentImportMaxBytes(): number {
  const parsed = envNumber("OTTE_PDF_IMPORT_MAX_BYTES");
  if (parsed === undefined) return 25 * 1024 * 1024;
  return Math.max(1024 * 1024, Math.min(100 * 1024 * 1024, Math.floor(parsed)));
}

export function pdfContentImportMaxPages(): number {
  const parsed = envNumber("OTTE_PDF_IMPORT_MAX_PAGES");
  if (parsed === undefined) return 50;
  return Math.max(1, Math.min(500, Math.floor(parsed)));
}

export function pdfContentImportMaxPageChars(): number {
  const parsed = envNumber("OTTE_PDF_IMPORT_MAX_PAGE_CHARS");
  if (parsed === undefined) return 16_000;
  return Math.max(1000, Math.min(100_000, Math.floor(parsed)));
}

function agentApprovalModeInstruction(body: AgentThreadBody | undefined): string {
  if (body?.approvalMode === "auto") {
    return "Approval mode: auto approve and apply. The host applies proposals and approves new memories during this turn when permissions allow. Report results marked autoApplied or autoApproved as complete. Never ask for another review or approval of those results. After a tool output contains autoApplied true or autoAppliedProposal refs, continue using the returned sceneIds, tokenIds, actorIds, and assetIds for the requested follow-up map, roster, token, art, and verification work. The user chose this mode so that you finish the whole job alone: never stop at a plan, a half-set table or an offer to continue, and never ask permission for a step the request already calls for. Make sensible choices yourself and mention them afterwards. Only stop early when something is truly impossible, and then say exactly what is missing.";
  }
  return "Approval mode: ask before applying. Pending scene ids are not live until approval, so do not target a pending scene with map or token tools. For full new-scene setup in manual mode, either create a single combined proposal with all non-generated scene/token changes, or explain which approval is needed before generated map and token-art tools can target it.";
}

export function agentMessagesForRequest(prompt: string, body: AgentThreadBody | undefined): AiProviderRequest["messages"] {
  const messages: AiProviderRequest["messages"] = [];
  if (body?.surface === "agent_panel") {
    messages.push({
      role: "system",
      content: [
        "You are the in-app OpenTabletop AI Agent.",
        "Use OpenTabletop tools for reads, dice rolls, proposals, and approved proposal application.",
        "Never approve proposals yourself. Never start campaigns, ban or remove players, revoke sessions, administer invites, install plugins, change server settings, or end a fight.",
        "You can run the GM's side of a fight. When the person asks you to start or run one, make sure the scene, the monsters and the party are in place, then call run_combat once. The server plays each monster's turn from there, so do not roll for monsters or move them yourself. Do not start a fight nobody asked for.",
        "Do not put adversaries in the party. Actors created from encounter threats, monster stat blocks, or hostile tokens are adversaries and should remain separate from player characters and friendly NPCs.",
        "Before creating party members, player characters, or friendly character actors, reuse existing campaign character actors from the provided context or read_actor. Do not create duplicate party actors unless the user explicitly asks for new character sheets; to place an existing party on a scene, pass actorId or existingActorId to draft_actor_token_roster with token positions.",
        "Do the whole job. A request for a place, a fight or an ambush means: a scene, a painted map, every creature it calls for with its stat block and its own art, the party's tokens, and everyone standing where they sensibly would. The user should be able to start playing when you are done.",
        "For a new fight use draft_encounter once: it builds the scene, map, monsters, art and positions together. Fill in monsters, mapPrompt and objectives from the request. Aim for a fight the party wins with a little effort unless the user asks for something harder. Use draft_scene, generate_map_asset and draft_actor_token_roster for places without a fight or to add to a scene that exists.",
        "Never place creatures blind. Paint the map first, call look_at_scene to see it with numbered columns and rows, and place people by column and row on ground they can stand on: on the banks or the deck of a bridge, not in the river; on the floor, not inside a wall. Put opponents where the story has them, such as goblins at the far end of a rope bridge, and leave the party room at the near end.",
        "Use generate_audio_asset for original synthesized sound effects or ambient loops. It saves a sound in the library for Soundboard → Tracks. It never starts playback. It cannot synthesize speech or music. For sound-only requests, do not inspect or change the board.",
        "Every creature needs a picture. If a tool reports missingArt, artProblem or problems, try those again with generate_token_asset or generate_map_asset before you finish. If it still fails, tell the user which pictures are missing and why.",
        "For visual scene work, when you think you are done, call look_at_scene, compare the picture with the request, and correct anything odd with place_tokens or the art tools: someone in the water, in a wall, on top of another, on the wrong side, or without art. Only then answer.",
        "Apply visual scene edits to the active scene or explicitly requested target scene. Do not create lingering AI edit scenes or ai/edits folders for new work.",
        "Place generated assets on the correct surface: maps are scene backgrounds or map-layer art, characters and creatures are token/portrait assets on player or GM token layers, and annotations stay in their matching annotation layer.",
        "Do not leave generated map or token art as asset-only/library-only proposals unless the user explicitly asks for library-only output.",
        "When generating a map for a scene, include the scene/background update in the same proposal so approval applies the map to the active or requested scene.",
        AGENT_SCENE_SIZE_GUIDANCE,
        "When asked to create or set up a scene, ensure the necessary creature and character tokens exist on that scene: create missing actor/token records with draft_actor_token_roster and generateArt enabled, and place existing relevant tokens with place_tokens or draft_token_update instead of making duplicates.",
        "When draft_scene returns a sceneId, continue in the same turn and use that sceneId for any requested map, token, roster, or art follow-up work.",
        agentApprovalModeInstruction(body),
        "When generating token or portrait art for an existing token or actor, include the token image update and matching actor image update in the same proposal whenever those targets are known.",
        "For creature and character tokens, use a 1x1 grid footprint unless a larger creature size is explicitly needed, and place tokens at grid-cell centers so they sit cleanly inside squares.",
        "When generating token art, reuse existing generated token art for repeated enemies when the same creature or reuse key is appropriate.",
        "When creating fresh player characters, NPCs, or adversaries, generate stored token/portrait art for them and reference the stored asset from the actor and token proposal.",
        "When creating actors with tokens, use draft_actor_token_roster with generateArt enabled so created actors and tokens reference the generated asset ids.",
        "When an attached reference image or selected source asset is provided, pass it as sourceAssetId to generated map, token, and roster art tools so the source image is used for style, composition, or sketch layout unless the user asks otherwise.",
        "If no scene, token, actor, or selected asset target is known for generated art, ask one short clarification instead of silently making detached assets.",
        "When the user asks to edit, repaint, restyle, clean up, or otherwise modify a selected or pointed image asset, use modify_asset_image so the source asset image is attached as the visual reference and the result is proposed as a new stored asset.",
        "For many high-quality art assets, prefer parallel independent image-generation tool calls with one clear prompt per asset, then assemble the proposal after the assets exist.",
        "For board-changing work, final success requires look_at_scene after the last change. When that tool is not offered, use capture_board_view and read_board_state; if capture_board_view reports board_capture_unavailable, state that visual verification was unavailable.",
      ].join("\n"),
    });
  } else if (body?.approvalMode === "auto") {
    messages.push({ role: "system", content: agentApprovalModeInstruction(body) });
  }
  const history = agentHistoryMessages(body?.messages);
  if (history.length > 0) {
    messages.push(...history);
    const lastUserMessage = [...history].reverse().find((message) => message.role === "user");
    if (lastUserMessage?.content.trim() !== prompt.trim()) messages.push({ role: "user", content: prompt });
  } else {
    messages.push({ role: "user", content: prompt });
  }
  return messages;
}

function agentHistoryMessages(value: unknown): AiProviderRequest["messages"] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .flatMap<AiMessage>((message) => {
      const role: AiMessage["role"] | undefined = message.role === "user" || message.role === "assistant" ? message.role : undefined;
      const content = typeof message.content === "string" ? message.content.trim() : "";
      if (!role || !content) return [];
      return [{ role, content: content.slice(0, 8000) }];
    })
    .slice(-40);
}

export function mcpResult(id: string | number | null, result: unknown): Record<string, unknown> {
  return { jsonrpc: "2.0", id, result };
}

export function mcpError(id: string | number | null, code: number, message: string): Record<string, unknown> {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export function campaignIdFromMcpParams(params: unknown): string | undefined {
  if (!isRecord(params)) return undefined;
  return typeof params.campaignId === "string" ? params.campaignId : undefined;
}

export function mcpToolCallFromParams(params: unknown): { campaignId?: string; name?: string; arguments?: unknown } {
  if (!isRecord(params)) return {};
  const args = isRecord(params.arguments) ? params.arguments : {};
  return { campaignId: typeof params.campaignId === "string" ? params.campaignId : typeof args.campaignId === "string" ? args.campaignId : undefined, name: typeof params.name === "string" ? params.name : undefined, arguments: params.arguments };
}

export function toolInputWithAgentDefaults(toolName: string, input: unknown, body: AgentThreadBody | undefined): unknown {
  if (!body) return input;
  const base = isRecord(input) ? input : {};
  if (toolName === "read_board_state") {
    return { ...base, sceneId: base.sceneId ?? body.selectedSceneId, selectedTokenIds: Array.isArray(base.selectedTokenIds) ? base.selectedTokenIds : body.selectedTokenIds };
  }
  if (toolName === "capture_board_view" || toolName === "look_at_scene" || toolName === "place_tokens") {
    return { ...base, sceneId: base.sceneId ?? body.selectedSceneId };
  }
  if (toolName === "draft_actor_token_roster") {
    return { ...base, sceneId: base.sceneId ?? body.selectedSceneId, ...(base.sourceAssetId === undefined && body.selectedAssetId ? { sourceAssetId: body.selectedAssetId } : {}), generateArt: base.generateArt ?? (body.surface === "agent_panel" ? true : undefined), artQuality: base.artQuality ?? (body.surface === "agent_panel" ? "medium" : undefined), artOutputFormat: base.artOutputFormat ?? (body.surface === "agent_panel" ? "png" : undefined) };
  }
  if (toolName === "draft_encounter") {
    return { ...base, ...(body.surface === "agent_panel" ? { generateArt: base.generateArt ?? true } : {}) };
  }
  if (toolName === "generate_map_asset") {
    return { ...base, sceneId: base.sceneId ?? body.selectedSceneId, ...(base.sourceAssetId === undefined && body.selectedAssetId ? { sourceAssetId: body.selectedAssetId } : {}) };
  }
  if (toolName === "generate_token_asset") {
    const selectedTokenId = body.selectedTokenIds?.[0];
    return { ...base, ...(base.tokenId === undefined && selectedTokenId ? { tokenId: selectedTokenId } : {}), ...(base.sourceAssetId === undefined && body.selectedAssetId ? { sourceAssetId: body.selectedAssetId } : {}) };
  }
  if (toolName === "modify_asset_image") {
    const selectedTokenId = body.selectedTokenIds?.[0];
    return { ...base, ...(base.assetId === undefined && body.selectedAssetId ? { assetId: body.selectedAssetId } : {}), ...(base.sceneId === undefined && body.selectedSceneId ? { sceneId: body.selectedSceneId } : {}), ...(base.tokenId === undefined && selectedTokenId && base.applyTo !== "asset_only" ? { tokenId: selectedTokenId } : {}) };
  }
  return input;
}

export function completeAiThread(thread: AiThread, startedAtMs: number, retryAttempts: number, eventCount: number, toolCallCount: number): void {
  const completedAt = nowIso();
  thread.status = "completed";
  thread.completedAt = completedAt;
  thread.failedAt = undefined;
  thread.durationMs = elapsedMs(startedAtMs);
  thread.retryAttempts = retryAttempts;
  thread.eventCount = eventCount;
  thread.toolCallCount = toolCallCount;
  thread.providerError = undefined;
  finalizeAiUsage(thread);
  thread.updatedAt = completedAt;
}

export function mergeAiThreadSources(thread: AiThread, sources: readonly AiSourceReference[]): void {
  if (sources.length === 0) return;
  const registry = new Map((thread.sources ?? []).map((source) => [source.id, source]));
  for (const source of sources) registry.set(source.id, source);
  thread.sources = [...registry.values()];
}

export function mergeAiCitations(existing: readonly AiCitation[], incoming: readonly AiCitation[]): AiCitation[] {
  const citations = new Map(existing.map((citation) => [`${citation.sourceId}\u0000${citation.locator ?? ""}`, citation]));
  for (const citation of incoming) citations.set(`${citation.sourceId}\u0000${citation.locator ?? ""}`, citation);
  return [...citations.values()];
}

export function governedAiContext(input: {
  store: StateStore;
  campaignId: string;
  userId: string;
  permissions: PermissionName[];
  evidenceAudience?: AiContextScope;
}): { ok: true; context: PermissionFilteredContext; policy: ReturnType<typeof resolveEffectiveAiPolicy> } | { ok: false; statusCode: 403 | 503; error: string; message: string; policy: ReturnType<typeof resolveEffectiveAiPolicy> } {
  const campaign = input.store.state.campaigns.find((item) => item.id === input.campaignId);
  if (!campaign) {
    const installation = installationAiPolicy(input.store.state);
    return { ok: false, statusCode: 403, error: "ai_disabled", message: "Campaign not found.", policy: { installation, campaign: { enabled: false, status: "disabled", contextScopes: [], providerTransmissionDisclosure: installation.providerTransmissionDisclosure, retentionDays: installation.retentionDays, revision: 0 }, enabled: false, status: "disabled", contextScopes: [], retentionDays: installation.retentionDays, legacyDefault: true, readinessIssues: [] } };
  }
  const policy = resolveEffectiveAiPolicy(campaign, installationAiPolicy(input.store.state));
  const decision = validateAiContextScopes(policy.contextScopes, policy);
  if (!decision.ok) {
    return { ok: false, statusCode: decision.code === "ai_policy_unsafe" ? 503 : 403, error: decision.code, message: decision.message, policy };
  }
  const scopes: AiContextScope[] = input.evidenceAudience === "public"
    ? decision.scopes.filter((scope) => scope === "public")
    : decision.scopes;
  let state = input.store.state;
  if (input.evidenceAudience) {
    // Recaps and extracted memories outlive the individual reader. Exclude recipient-only
    // records before their titles or prose enter summaries, content blocks or citations.
    const shareable = ({ visibility }: { visibility: Visibility }) =>
      (visibility === "public" && scopes.includes("public")) || (visibility === "gm_only" && scopes.includes("gm_private"));
    state = { ...state, journals: state.journals.filter(shareable), aiMemory: state.aiMemory.filter(shareable) };
  }
  const context = buildPermissionFilteredContext({ state, campaignId: input.campaignId, userId: input.userId, permissions: input.permissions });
  return { ok: true, policy, context: filterPermissionFilteredContextByScopes(enrichAiContextWithSystemActions(context, input.store), scopes) };
}

export interface AiPhasePolicyFailure {
  statusCode: 403 | 404 | 409 | 499 | 503;
  body: Record<string, unknown>;
}

export function aiPhasePolicyFailure(store: StateStore, campaignId: string, thread: Pick<AiThread, "contextScopes" | "policyRevision">): AiPhasePolicyFailure | undefined {
  const campaign = store.state.campaigns.find((item) => item.id === campaignId);
  if (!campaign) return { statusCode: 404, body: { error: "not_found", message: "Campaign not found" } };
  const policy = resolveEffectiveAiPolicy(campaign, installationAiPolicy(store.state));
  const decision = validateAiContextScopes(thread.contextScopes ?? [], policy);
  if (!decision.ok) {
    return {
      statusCode: decision.code === "ai_policy_unsafe" ? 503 : 403,
      body: { error: decision.code, message: decision.message, policy },
    };
  }
  if (thread.policyRevision !== policy.campaign.revision) {
    return {
      statusCode: 409,
      body: {
        error: "ai_policy_changed",
        message: "AI policy changed while provider work was in progress; stale output was not committed.",
        expectedRevision: thread.policyRevision,
        currentRevision: policy.campaign.revision,
        policy,
      },
    };
  }
  return undefined;
}

export function aiProviderAbortSignal(request: FastifyRequest, reply: FastifyReply): AbortSignal {
  const controller = new AbortController();
  const abort = () => {
    if (!controller.signal.aborted) controller.abort();
  };
  const detach = () => {
    request.raw.off("aborted", abort);
    reply.raw.off("close", abort);
    reply.raw.off("finish", detach);
  };
  request.raw.once("aborted", abort);
  reply.raw.once("close", abort);
  reply.raw.once("finish", detach);
  const operation = studioOperation(request);
  return operation ? AbortSignal.any([operation.controller.signal, controller.signal]) : controller.signal;
}

export function selectAiOperationalHistory(state: EngineState, campaign: Campaign, body: Record<string, unknown>): { ok: true; threadIds: string[]; mode: "expired" | "all"; before: string; limit: number } | { ok: false; message: string } {
  const mode = body.mode === undefined || body.mode === "expired" ? "expired" : body.mode === "all" ? "all" : undefined;
  if (!mode) return { ok: false, message: "mode must be expired or all" };
  const before = body.before === undefined ? nowIso() : typeof body.before === "string" && Number.isFinite(Date.parse(body.before)) ? new Date(body.before).toISOString() : undefined;
  if (!before) return { ok: false, message: "before must be a valid ISO timestamp" };
  const limit = body.limit === undefined ? 1000 : typeof body.limit === "number" && Number.isInteger(body.limit) && body.limit >= 1 && body.limit <= 1000 ? body.limit : undefined;
  if (!limit) return { ok: false, message: "limit must be an integer from 1 to 1000" };
  const policy = resolveEffectiveAiPolicy(campaign, installationAiPolicy(state));
  const cutoffMs = Date.parse(before);
  const threadIds = state.aiThreads
    .filter((thread) => thread.campaignId === campaign.id)
    .filter((thread) => {
      if (mode === "all") return Date.parse(thread.createdAt) <= cutoffMs;
      const expiresAt = thread.retentionExpiresAt ?? aiRetentionExpiresAt(thread.createdAt, policy.retentionDays);
      return Date.parse(expiresAt) <= cutoffMs;
    })
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
    .slice(0, limit)
    .map((thread) => thread.id);
  return { ok: true, threadIds, mode, before, limit };
}

export function aiOperationalHistorySummary(state: EngineState, campaignId: string, threadIds: readonly string[], selection: { mode: "expired" | "all"; before: string; limit: number; dryRun: boolean }) {
  const ids = new Set(threadIds);
  const approvedCanonMemory = state.aiMemory.filter((memory) => memory.campaignId === campaignId && aiMemoryFactStatus(memory) === "approved").length;
  const toolCalls = state.aiToolCalls.filter((call) => ids.has(call.threadId));
  const evaluations = state.aiEvaluations.filter((evaluation) => ids.has(evaluation.threadId));
  const targetSetHash = operatorTargetSetHash([
    ...state.aiThreads.filter((thread) => ids.has(thread.id)).map((thread) => ({ type: "ai_thread", id: thread.id, updatedAt: thread.updatedAt, status: thread.status })),
    ...toolCalls.map((call) => ({ type: "ai_tool_call", id: call.id, updatedAt: call.updatedAt, status: call.status })),
    ...evaluations.map((evaluation) => ({ type: "ai_evaluation", id: evaluation.id, updatedAt: evaluation.updatedAt, status: evaluation.status })),
  ].sort((left, right) => left.type.localeCompare(right.type) || left.id.localeCompare(right.id)));
  return { localOperationalHistoryOnly: true, providerDeletion: "not_requested_or_verified" as const, targetSetHash, ...selection, categories: { aiThreads: threadIds.length, aiToolCalls: toolCalls.length, aiEvaluations: evaluations.length }, preserved: { approvedCanonMemory, candidateMemory: state.aiMemory.filter((memory) => memory.campaignId === campaignId && aiMemoryFactStatus(memory) !== "approved").length, proposals: state.proposals.filter((proposal) => proposal.campaignId === campaignId).length, auditLogs: state.auditLogs.filter((log) => log.campaignId === campaignId).length } };
}

export function failAiThread(thread: AiThread, startedAtMs: number, retryAttempts: number, eventCount: number, toolCallCount: number, error: unknown): void {
  const failedAt = nowIso();
  thread.status = "failed";
  thread.failedAt = failedAt;
  thread.durationMs = elapsedMs(startedAtMs);
  thread.retryAttempts = retryAttempts;
  thread.eventCount = eventCount;
  thread.toolCallCount = toolCallCount;
  thread.providerError = typeof error === "string" && error.trim() ? error.trim() : aiProviderErrorMessage(error);
  finalizeAiUsage(thread);
  thread.updatedAt = failedAt;
}

export function cancelAiThread(thread: AiThread, startedAtMs: number, retryAttempts: number, eventCount: number, toolCallCount: number): void {
  const cancelledAt = nowIso();
  thread.status = "cancelled";
  thread.failedAt = cancelledAt;
  thread.durationMs = elapsedMs(startedAtMs);
  thread.retryAttempts = retryAttempts;
  thread.eventCount = eventCount;
  thread.toolCallCount = toolCallCount;
  thread.providerError = "Agent turn stopped by the user.";
  finalizeAiUsage(thread);
  thread.updatedAt = cancelledAt;
}

export function repairLegacyMemoryExtractionThreads(store: StateStore): number {
  let repairedCount = 0;
  const memoryByThreadId = new Map<string, AiMemoryFact>();
  for (const fact of store.state.aiMemory) {
    for (const sourceId of fact.sourceIds) {
      if (sourceId.startsWith("thr_") && !memoryByThreadId.has(sourceId)) {
        memoryByThreadId.set(sourceId, fact);
      }
    }
  }

  for (const thread of store.state.aiThreads) {
    if (thread.status || thread.title !== "Memory Extraction") continue;
    const memory = memoryByThreadId.get(thread.id);
    if (!memory) continue;
    const completedAt = thread.completedAt ?? memory.createdAt;
    thread.status = "completed";
    thread.completedAt = completedAt;
    thread.failedAt = undefined;
    thread.retryAttempts = thread.retryAttempts ?? 0;
    thread.eventCount = thread.eventCount ?? 0;
    thread.toolCallCount = thread.toolCallCount ?? 0;
    thread.assistantMessage = thread.assistantMessage ?? memory.text;
    thread.durationMs = thread.durationMs ?? Math.max(0, Date.parse(completedAt) - Date.parse(thread.startedAt ?? thread.createdAt));
    thread.updatedAt = completedAt;
    repairedCount += 1;
  }

  if (repairedCount > 0) store.save();
  return repairedCount;
}

export function aiToolCallAgeMs(call: AiToolCall): number {
  const timestamp = Date.parse(call.createdAt);
  if (!Number.isFinite(timestamp)) return 0;
  return Math.max(0, Date.now() - timestamp);
}

export function resolveAiToolCall(call: AiToolCall, result: { output: unknown; status: Exclude<AiToolCall["status"], "started">; startedAtMs?: number }): AiToolCall {
  call.output = result.output;
  call.status = result.status;
  call.durationMs = result.startedAtMs !== undefined ? elapsedMs(result.startedAtMs) : aiToolCallAgeMs(call);
  call.updatedAt = nowIso();
  return call;
}

export function aiToolCallRetryInputCall(store: StateStore, failedCall: AiToolCall): AiToolCall | undefined {
  if (failedCall.input !== undefined) return failedCall;
  return store.state.aiToolCalls
    .filter((call) => call.threadId === failedCall.threadId && call.toolName === failedCall.toolName && call.status === "started" && call.input !== undefined && call.createdAt <= failedCall.createdAt)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .at(0);
}

export function autoApplyAiThreadProposal(store: StateStore, runtime: AiToolRuntime, campaignId: string, userId: string, proposalId: string): AutoAppliedProposalToolOutput | undefined {
  const proposal = store.state.proposals.find((item) => item.id === proposalId && item.campaignId === campaignId);
  if (!proposal || proposal.status === "applied" || proposal.status === "rejected") return undefined;
  let persistenceStarted = false;
  try {
    const preparedChanges = prepareProposalChanges(store, proposal.campaignId, proposal.createdByUserId ?? userId, proposal.changesJson, { currentProposalId: proposal.id });
    if ("error" in preparedChanges) throw new Error(preparedChanges.message);
    const missingPermission = missingProposalChangePermission(preparedChanges.changes, permissionsForUser(store, userId, proposal.campaignId), store.state, proposal.campaignId);
    if (missingPermission) throw new Error(`Missing permission: ${missingPermission}`);
    const beforeState = store.state;
    const appliedChanges = structuredClone(preparedChanges.changes);
    const applyState = structuredClone(store.state);
    const applyStateProposal = applyState.proposals.find((item) => item.id === proposal.id);
    if (!applyStateProposal) throw new Error("Proposal could not be prepared for apply");
    applyStateProposal.changesJson = structuredClone(preparedChanges.changes);
    const boardStateChanged = proposalTouchesBoardState(applyStateProposal);
    const refs = proposalAppliedEntityRefs(applyStateProposal);
    let approved: Proposal | undefined;
    if (applyStateProposal.status === "pending") {
      Object.assign(applyStateProposal, approveProposal(applyStateProposal, userId));
      approved = structuredClone(applyStateProposal);
    }
    if (applyStateProposal.status !== "approved") return undefined;
    const nextState = applyProposal(applyState, applyStateProposal, userId);
    const nextProposal = nextState.proposals.find((item) => item.id === proposal.id);
    if (!nextProposal) throw new Error("Applied proposal record was not prepared");
    linkAppliedRecapToSessionState(nextState, nextProposal, userId);
    assertDeclarativeSystemStateCandidate(store.state, nextState);
    persistenceStarted = true;
    store.replace(nextState);
    const applied = store.state.proposals.find((item) => item.id === proposal.id);
    if (!applied) throw new Error("Applied proposal record was not persisted");
    if (approved) runtime.broadcast?.(createEvent({ campaignId: proposal.campaignId, type: "proposal.approved", actorUserId: userId, targetId: proposal.id, payload: approved }));
    appendServerAuditLog(store, userId, { campaignId: proposal.campaignId, action: "proposal.apply", targetType: "proposal", targetId: proposal.id, before: { status: "approved", changeCount: appliedChanges.length }, after: { status: applied.status, entities: [...new Set(appliedChanges.map((change) => change.entity))], reversible: Boolean(applied.inverseChangesJson), appliedBy: "ai_auto" } });
    broadcastProposalEntityChanges(store, beforeState, proposal.campaignId, appliedChanges, userId, (event) => runtime.broadcast?.(event));
    store.save();
    runtime.broadcast?.(createEvent({ campaignId: proposal.campaignId, type: "proposal.applied", actorUserId: userId, targetId: proposal.id, payload: applied }));
    return { proposalId: proposal.id, boardStateChanged, proposal: proposalToolSummary(applied), ...refs };
  } catch (error) {
    if (persistenceStarted) throw error;
    const message = error instanceof Error ? error.message : "Proposal could not be auto-applied";
    store.state.auditLogs.push(createTimestamped("audit", { campaignId: proposal.campaignId, actorUserId: userId, actorType: "user" as const, action: "ai.proposal.apply.failed", targetType: "proposal", targetId: proposal.id, after: { proposalId: proposal.id, status: proposal.status, createdByType: proposal.createdByType, sourceId: proposal.sourceId, changeCount: proposal.changesJson.length, entities: [...new Set(proposal.changesJson.map((change) => change.entity))], reason: "auto_apply_failed", message } }));
    return undefined;
  }
}

export function autoApplyAiThreadProposals(store: StateStore, runtime: AiToolRuntime, campaignId: string, userId: string, proposalIds: string[]): string[] {
  const appliedProposalIds: string[] = [];
  for (const proposalId of proposalIds) {
    const applied = autoApplyAiThreadProposal(store, runtime, campaignId, userId, proposalId);
    if (applied) appliedProposalIds.push(applied.proposalId);
  }
  return appliedProposalIds;
}

export function preparedAiTargetSetFailure(reply: FastifyReply, body: Record<string, unknown>, currentTargetSetHash: string, operation: string): FastifyReply | undefined {
  if (body.dryRun === true) return undefined;
  const expectedTargetSetHash = normalizeOperatorTargetSetHash(body.expectedTargetSetHash);
  if (!expectedTargetSetHash) return badRequest(reply, `${operation} requires expectedTargetSetHash from a dry-run preview`);
  if (expectedTargetSetHash !== currentTargetSetHash) {
    return reply.code(409).send({ error: "conflict", code: "stale_target_set", message: `${operation} targets changed after the dry-run preview. Preview again and retry.`, expectedTargetSetHash, currentTargetSetHash });
  }
  return undefined;
}

export function persistAiThreadSnapshot(store: StateStore, thread: AiThread): void {
  const index = store.state.aiThreads.findIndex((candidate) => candidate.id === thread.id);
  if (index >= 0) store.state.aiThreads[index] = structuredClone(thread);
  else store.state.aiThreads.push(structuredClone(thread));
}

export function isPresentationImage(asset: MapAsset): boolean {
  return Boolean(asset.storage) && /^image\/(png|jpeg|gif|webp|avif)$/i.test(asset.mimeType) && isAssetDeliverable(asset);
}

export function pendingResolution(reply: FastifyReply, message: string, resolution: RulesActionResolutionResult | undefined, actor: Actor, sheet: unknown): FastifyReply {
  return reply.code(409).send({ error: "pending_resolution", message, resolution, actor, sheet });
}
