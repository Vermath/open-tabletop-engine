import type { AiBoardCaptureResult, AiToolContext, PermissionFilteredContext } from "@open-tabletop/ai-core";
import {
  type Actor, type AiMemoryFact, applyProposal, type ChatMessage, createEvent, createTimestamped, type DiceRoll, type EngineEvent,
  type EngineState, type Item, type MapAsset, type MessageType, normalizeAiMemoryFact, nowIso, type PermissionName, type Proposal,
  type ProposalChange, proposalHistoryEntry, type Token, type TokenLayer,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID, dnd5eSrdEncounterThreats, dnd5eSrdMonsterActorData, dnd5eSrdNaturalD20FromRollTerms,
  resolveDnd5eSrdAction, type SystemActionUseResult,
} from "@open-tabletop/system-sdk";
import {
  dnd5eSrdCommitInputMessage, dnd5eSrdResolutionWithConcentrationCleanups, systemRollTargetActorIds,
} from "./actor-action-resolution.js";
import { calculationOverrideContextForActor, systemActionOptions, systemQuickRollsForStore } from "./actor-runtime.js";
import { type ImageAssetGenerator, rasterMimeTypeForGeneratedImage } from "./ai-providers.js";
import { agentTokenDimensionFromRecord, rosterFallbackTokenCenter, tokenCoordinatesFromGridCenter } from "./ai-scene-drafts.js";
import { normalizeActionLookup, resolveSystemActionRoll } from "./ai-tool-outputs.js";
import {
  isGeneratedImageAssetToolOutput, isToolErrorOutput, missingPermissionToolOutput, toolError, type ToolErrorOutput,
} from "./ai-tool-results.js";
import { deepFreeze, enumStringFromRecord, recordFromRecord } from "./app-values.js";
import { checksumForBuffer } from "./archive-operations.js";
import { assetQuotaExceeded, defaultAssetLifecycle } from "./asset-operations.js";
import {
  adoptAiGeneratedAssets, imageAssetForCampaign, normalizeGeneratedAssetName, normalizeTokenArtReuseKey,
  registerAiGeneratedAssetForRollback, reusableTokenArtAsset, rosterActorArtPrompt, tokenArtAssetTags,
} from "./asset-records.js";
import type { AssetStorage } from "./asset-storage.js";
import { actorItems, canReadActorPrivateData, canUpdateActorForUser } from "./campaign-record-access.js";
import { campaignIdForToken } from "./campaign-records.js";
import { createTemplateItems } from "./character-portability.js";
import { applySystemRollEffect } from "./combat-rules.js";
import { declarativeRuntimeForActor, isDeclarativeSystem } from "./declarative-system-host.js";
import { assertDeclarativeSystemStateCandidate } from "./declarative-system-state.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import type { SystemRollPoolEffectResult } from "./pending-combat-action.js";
import type { FairActionRollResult } from "./prepared-actor-roll.js";
import {
  broadcastProposalEntityChanges, linkAppliedRecapToSessionState, missingProposalChangePermission, normalizeProposalChanges,
  prepareProposalChanges, proposalToolSummary, proposalTouchesBoardState, proposalVisibleToUser, visibleProposalsForUser,
} from "./proposal-changes.js";
import { isServerAdminUser, permissionsForUser } from "./request-access.js";
import { normalizeAssetFolder, normalizeAssetTags, tokenLayer } from "./request-patches.js";
import { booleanFromRecord, isRecord, numberFromRecord, stringFromRecord } from "./route-input.js";
import { envNumber } from "./runtime-settings.js";
import { canReadHiddenTokens, isTokenVisibleToUser } from "./scene-sight.js";
import { appendServerAuditLog } from "./server-audit.js";
import { cloneRecord } from "./stable-json.js";
import type { StateStore } from "./store.js";
import { characterTemplatesForSystem, systemActionFormula, systemQuickRolls, useSystemAction } from "./system-catalog.js";

type OpenTabletopAiToolContext = AiToolContext & { sourceImageDataUrlForAsset?(asset: MapAsset): Promise<string | undefined> };

export interface AiToolRuntime {
  imageAssetGenerator: ImageAssetGenerator;
  assetStorage: AssetStorage;
  maxAssetBytes: number;
  requestBoardCapture?: (input: BoardCaptureRequest) => Promise<AiBoardCaptureResult>;
  broadcast?: (event: EngineEvent) => void;
}

export interface BoardCaptureRequest {
  campaignId: string;
  userId: string;
  sceneId?: string;
}

export interface PendingBoardCapture {
  campaignId: string;
  userId: string;
  sceneId?: string;
  resolve(result: AiBoardCaptureResult): void;
  timer: ReturnType<typeof setTimeout>;
}

export interface StoredBoardCapture {
  id: string;
  token: string;
  campaignId: string;
  userId: string;
  sceneId?: string;
  body: Buffer;
  width?: number;
  height?: number;
  createdAt: string;
  expiresAt: string;
}

export function boardCaptureRequestTimeoutMs(): number {
  const parsed = envNumber("OTTE_BOARD_CAPTURE_TIMEOUT_MS");
  if (parsed === undefined) return 15_000;
  return Math.max(1_000, Math.min(60_000, Math.floor(parsed)));
}

export function boardCaptureTtlMs(): number {
  const parsed = envNumber("OTTE_BOARD_CAPTURE_TTL_MS");
  if (parsed === undefined) return 5 * 60_000;
  return Math.max(30_000, Math.min(30 * 60_000, Math.floor(parsed)));
}

function normalizeRosterActorLookup(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function findReusableRosterActor(context: AiToolContext, actorInput: Record<string, unknown>, input: { name: string; systemId: string; adversary: boolean }): Actor | ToolErrorOutput | undefined {
  const explicitActorId = stringFromRecord(actorInput, "actorId") ?? stringFromRecord(actorInput, "existingActorId");
  if (explicitActorId) {
    const actor = context.state.actors.find((item) => item.id === explicitActorId && item.campaignId === context.campaignId);
    return actor ?? toolError("not_found", { entity: "actor", id: explicitActorId });
  }
  if (input.adversary || booleanFromRecord(actorInput, "createNew") === true) return undefined;
  const requestedType = stringFromRecord(actorInput, "type");
  if (requestedType && !["character", "pc", "player"].includes(requestedType)) return undefined;
  const lookupName = normalizeRosterActorLookup(input.name);
  if (!lookupName) return undefined;
  return context.state.actors.filter((actor) => actor.campaignId === context.campaignId && actor.systemId === input.systemId && actor.type === "character").find((actor) => normalizeRosterActorLookup(actor.name) === lookupName);
}

export async function draftActorTokenRosterChanges(context: AiToolContext, request: Record<string, unknown>): Promise<{ title: string; summary: string; changes: ProposalChange[]; sceneId: string; actorCount: number; reusedActorCount: number; tokenCount: number; itemCount: number } | ToolErrorOutput> {
  const actorInputs = Array.isArray(request.actors) ? request.actors.filter(isRecord) : [];
  if (actorInputs.length === 0) return toolError("invalid_tool_input", { message: "actors must include at least one actor." });
  const sceneId = stringFromRecord(request, "sceneId");
  const targetScene = sceneId ? context.state.scenes.find((scene) => scene.id === sceneId && scene.campaignId === context.campaignId) : (context.state.scenes.find((scene) => scene.campaignId === context.campaignId && scene.active) ?? context.state.scenes.find((scene) => scene.campaignId === context.campaignId));
  if (!targetScene) return toolError("not_found", { entity: "scene", id: sceneId ?? "" });
  const campaign = context.state.campaigns.find((item) => item.id === context.campaignId);
  const title = stringFromRecord(request, "title") ?? "AI actor and token roster";
  const summary = stringFromRecord(request, "summary") ?? `Create ${actorInputs.length} actors and requested tokens.`;
  const changes: ProposalChange[] = [];
  const generatedArtByReuseKey = new Map<string, MapAsset>();
  const generateArt = booleanFromRecord(request, "generateArt") ?? false;
  const artQuality = enumStringFromRecord(request, "artQuality", ["auto", "low", "medium", "high"]);
  const artOutputFormat = enumStringFromRecord(request, "artOutputFormat", ["png", "jpeg", "webp"]);
  const sourceAssetId = stringFromRecord(request, "sourceAssetId");
  const sourceAsset = sourceAssetId ? imageAssetForCampaign(context, sourceAssetId) : undefined;
  if (sourceAssetId && !sourceAsset) return toolError("not_found", { entity: "asset", id: sourceAssetId });
  const sourceImageUrl = sourceAsset ? await sourceImageUrlForInternalAgent(context, sourceAsset) : undefined;
  if (isToolErrorOutput(sourceImageUrl)) return sourceImageUrl;
  let reusedActorCount = 0;
  let tokenCount = 0;
  let itemCount = 0;

  for (const [index, actorInput] of actorInputs.entries()) {
    const systemId = stringFromRecord(actorInput, "systemId") ?? campaign?.defaultSystemId ?? "generic-fantasy";
    const name = stringFromRecord(actorInput, "name") ?? `AI Actor ${index + 1}`;
    const ref = stringFromRecord(actorInput, "ref") ?? `actor_${index + 1}`;
    const templateId = stringFromRecord(actorInput, "templateId");
    const threatId = stringFromRecord(actorInput, "threatId");
    const requestedOwnerUserId = stringFromRecord(actorInput, "ownerUserId");
    const ownerUserId = requestedOwnerUserId ?? context.userId;
    let adversary = Boolean(threatId) || stringFromRecord(actorInput, "type") === "monster" || stringFromRecord(actorInput, "type") === "adversary";
    let actor: Actor | undefined;
    let reusedActor = false;
    let items: Item[] = [];

    const reusableActor = findReusableRosterActor(context, actorInput, { name, systemId, adversary });
    if (isToolErrorOutput(reusableActor)) return reusableActor;
    if (reusableActor) {
      actor = reusableActor;
      adversary = actor.type === "monster" || actor.type === "adversary";
      reusedActor = true;
      reusedActorCount += 1;
    } else if (templateId) {
      const template = characterTemplatesForSystem(systemId).find((item) => item.id === templateId);
      if (!template) return toolError("not_found", { entity: "character_template", id: templateId, systemId });
      actor = createTimestamped("act", { campaignId: context.campaignId, systemId: template.systemId, ownerUserId, type: template.actorType, name, data: cloneRecord(template.data), permissions: {} }) satisfies Actor;
      items = createTemplateItems(context.campaignId, actor, template);
    } else if (threatId) {
      if (systemId !== DND_5E_SRD_SYSTEM_ID) return toolError("invalid_tool_input", { message: "threatId roster actors require dnd-5e-srd." });
      const threat = dnd5eSrdEncounterThreats().find((item) => item.id === threatId);
      if (!threat) return toolError("not_found", { entity: "encounter_threat", id: threatId });
      const data = dnd5eSrdMonsterActorData(threat.id);
      if (!data) return toolError("not_found", { entity: "monster_stat_block", id: threatId });
      adversary = true;
      actor = createTimestamped("act", { campaignId: context.campaignId, systemId, ownerUserId, type: "monster", name, data: cloneRecord(data), permissions: {} }) satisfies Actor;
    } else {
      const data = recordFromRecord(actorInput, "data") ? cloneRecord(recordFromRecord(actorInput, "data")!) : { level: 1, hp: { current: 8, max: 8 } };
      actor = createTimestamped("act", { campaignId: context.campaignId, systemId, ownerUserId, type: stringFromRecord(actorInput, "type") ?? "character", name, data, permissions: {} }) satisfies Actor;
    }

    const artPrompt = stringFromRecord(actorInput, "artPrompt") ?? (generateArt ? rosterActorArtPrompt(actor, adversary) : undefined);
    const artReuseKey = normalizeTokenArtReuseKey(stringFromRecord(actorInput, "reuseKey") ?? threatId ?? (adversary ? name.replace(/\s+\d+$/, "") : ref));
    const actorImageAsset = actor.imageAssetId ? context.state.assets.find((asset) => asset.id === actor.imageAssetId && asset.campaignId === context.campaignId) : undefined;
    const existingArt = actorImageAsset ?? (artReuseKey ? (reusableTokenArtAsset(context, artReuseKey) ?? generatedArtByReuseKey.get(artReuseKey)) : undefined);
    let actorArt = existingArt;
    if (!actorArt && artPrompt) {
      const generated = await context.generateImageAsset({ kind: "token", prompt: artPrompt, name: `${name} Token Art`, folder: adversary ? "tokens/adversaries" : "tokens/generated", tags: tokenArtAssetTags(actor, undefined, artReuseKey), quality: artQuality, outputFormat: artOutputFormat, sourceImageUrl, sourceImageMimeType: sourceAsset?.mimeType });
      if (isToolErrorOutput(generated)) return generated;
      if (!isGeneratedImageAssetToolOutput(generated)) return toolError("image_generation_failed", { message: "Generated image asset output was invalid." });
      actorArt = generated.asset;
      if (artReuseKey) generatedArtByReuseKey.set(artReuseKey, actorArt);
      changes.push({ entity: "asset", action: "create", data: { ...actorArt } });
    }

    if (reusedActor) {
      if (actorArt && actor.imageAssetId !== actorArt.id) changes.push({ entity: "actor", action: "update", id: actor.id, data: { imageAssetId: actorArt.id } });
    } else {
      const actorData = actorArt ? { ...actor, imageAssetId: actorArt.id, metadata: { source: "ai_roster", ref } } : { ...actor, metadata: { source: "ai_roster", ref } };
      changes.push({ entity: "actor", action: "create", data: actorData });
      for (const item of items) {
        changes.push({ entity: "item", action: "create", data: { ...item } });
        itemCount += 1;
      }
    }

    const tokenInput = recordFromRecord(actorInput, "token") ?? (adversary ? {} : undefined);
    if (tokenInput) {
      const disposition = (enumStringFromRecord(tokenInput, "disposition", ["friendly", "neutral", "hostile"]) ?? (adversary ? "hostile" : "friendly")) as Token["disposition"];
      const tokenWidth = agentTokenDimensionFromRecord(tokenInput, "width", targetScene);
      const tokenHeight = agentTokenDimensionFromRecord(tokenInput, "height", targetScene);
      const fallbackCenter = rosterFallbackTokenCenter(targetScene, index, adversary);
      const tokenCenterX = numberFromRecord(tokenInput, "centerX", 0, targetScene.width) ?? numberFromRecord(tokenInput, "x", 0, targetScene.width) ?? fallbackCenter.x;
      const tokenCenterY = numberFromRecord(tokenInput, "centerY", 0, targetScene.height) ?? numberFromRecord(tokenInput, "y", 0, targetScene.height) ?? fallbackCenter.y;
      const tokenPosition = tokenCoordinatesFromGridCenter(targetScene, tokenWidth, tokenHeight, tokenCenterX, tokenCenterY);
      const token = createTimestamped("tok", { sceneId: targetScene.id, actorId: actor.id, name: stringFromRecord(tokenInput, "name") ?? actor.name, x: tokenPosition.x, y: tokenPosition.y, width: tokenWidth, height: tokenHeight, rotation: numberFromRecord(tokenInput, "rotation", 0, 360) ?? 0, layer: (enumStringFromRecord(tokenInput, "layer", ["map", "player", "gm"]) ?? "player") as TokenLayer, hidden: booleanFromRecord(tokenInput, "hidden") ?? false, locked: booleanFromRecord(tokenInput, "locked") ?? false, visionEnabled: booleanFromRecord(tokenInput, "visionEnabled") ?? true, visionRadius: numberFromRecord(tokenInput, "visionRadius", 0, 10000) ?? 160, disposition, imageAssetId: actorArt?.id, ownerUserIds: [requestedOwnerUserId ?? actor.ownerUserId ?? ownerUserId], notes: stringFromRecord(tokenInput, "notes"), conditions: [], auras: [], targetedByUserIds: [], metadata: { source: "ai_roster", actorRef: ref, role: adversary ? "adversary" : "party" } }) satisfies Token;
      changes.push({ entity: "token", action: "create", data: { ...token } });
      tokenCount += 1;
    }
  }

  return { title, summary, changes, sceneId: targetScene.id, actorCount: actorInputs.length, reusedActorCount, tokenCount, itemCount };
}

export type AiToolMutationRunner = <T>(operation: () => Promise<T> | T) => Promise<T>;

export function createAiToolContext(
  store: StateStore,
  campaignId: string,
  userId: string,
  permissions: PermissionName[],
  runtime: AiToolRuntime,
  signal?: AbortSignal,
  sourceId?: string,
  runMutation: AiToolMutationRunner = async (operation) => operation(),
): AiToolContext {
  const refreshMutationPermissions = (context: OpenTabletopAiToolContext): PermissionName[] => {
    const current = permissionsForUser(store, userId, campaignId);
    context.permissions = current;
    refreshAiToolContextState(context, store.state);
    return current;
  };
  const createAiProposal: AiToolContext["createProposal"] = async ({ title, summary, changes }) => {
    const created = await runMutation(() => {
      const currentPermissions = refreshMutationPermissions(context);
      if (!currentPermissions.includes("ai.proposeChanges")) throw new Error("Missing permission: ai.proposeChanges");
      const normalizedChanges = normalizeProposalChanges(changes, campaignId, userId, store.state);
      const missingPermission = missingProposalChangePermission(normalizedChanges, currentPermissions);
      if (missingPermission) throw new Error(`Missing permission: ${missingPermission}`);
      const proposal: Proposal = createTimestamped("prop", { campaignId, createdByUserId: userId, createdByType: "ai" as const, sourceId, title, summary, status: "pending" as const, changesJson: normalizedChanges, diffJson: { source: "ai_tool" }, approvalRequired: true });
      proposal.history = [proposalHistoryEntry({ action: "created", status: "pending", at: proposal.createdAt, actorUserId: userId, actorType: "ai", auditAction: "ai.proposal.created" })];
      store.state.proposals.push(proposal);
      return { proposalId: proposal.id, changes: normalizedChanges };
    });
    adoptAiGeneratedAssets(created.changes);
    return created.proposalId;
  };

  const context: OpenTabletopAiToolContext = {
    campaignId,
    userId,
    permissions,
    state: aiToolStateSnapshot(store.state),
    signal,
    sourceImageDataUrlForAsset: async (asset) => {
      if (!asset.mimeType.startsWith("image/")) return undefined;
      const body = await runtime.assetStorage.read(asset);
      if (!body) return undefined;
      return `data:${asset.mimeType};base64,${body.toString("base64")}`;
    },
    createProposal: createAiProposal,
    listProposals: async ({ status, limit }) => {
      const proposals = visibleProposalsForUser(store.state, userId, campaignId, permissions).filter((proposal) => !status || proposal.status === status);
      return {
        status,
        count: proposals.length,
        proposals: proposals
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.id.localeCompare(left.id))
          .slice(0, Math.max(1, Math.min(20, limit ?? 10)))
          .map(proposalToolSummary),
      };
    },
    getProposal: async ({ proposalId }) => {
      const proposal = store.state.proposals.find((item) => item.id === proposalId && item.campaignId === campaignId);
      if (!proposal) return toolError("not_found", { entity: "proposal", id: proposalId });
      if (!proposalVisibleToUser(store.state, userId, campaignId, permissions, proposal)) return toolError("not_found", { entity: "proposal", id: proposalId });
      return { proposal: proposalToolSummary(proposal), changes: proposal.changesJson };
    },
    reviseProposal: async ({ proposalId, title, summary, changes }) => {
      const revised = await runMutation(() => {
        refreshMutationPermissions(context);
        const proposal = store.state.proposals.find((item) => item.id === proposalId && item.campaignId === campaignId);
        if (!proposal) return toolError("not_found", { entity: "proposal", id: proposalId });
        if (!proposalVisibleToUser(store.state, userId, campaignId, context.permissions, proposal)) return toolError("not_found", { entity: "proposal", id: proposalId });
        if (proposal.status !== "pending") return toolError("proposal_not_pending", { proposalId, status: proposal.status });
        // Revising someone else's pending proposal rewrites what they asked for; that needs apply authority.
        if (proposal.createdByUserId !== userId && !context.permissions.includes("ai.applyChanges")) return missingPermissionToolOutput("ai.applyChanges");
        const nextChanges = changes ? normalizeProposalChanges(changes, campaignId, userId, store.state) : proposal.changesJson;
        const preparedChanges = prepareProposalChanges(store, campaignId, userId, nextChanges, { currentProposalId: proposal.id });
        if ("error" in preparedChanges) return toolError(preparedChanges.error, { message: preparedChanges.message });
        const missingPermission = missingProposalChangePermission(preparedChanges.changes, context.permissions);
        if (missingPermission) return missingPermissionToolOutput(missingPermission);
        proposal.title = title ?? proposal.title;
        proposal.summary = summary ?? proposal.summary;
        proposal.changesJson = preparedChanges.changes;
        proposal.updatedAt = nowIso();
        proposal.history = [...(proposal.history ?? []), proposalHistoryEntry({ action: "revised", status: proposal.status, at: proposal.updatedAt, actorUserId: userId, actorType: "ai", auditAction: "ai.proposal.revised" })];
        store.save();
        runtime.broadcast?.(createEvent({ campaignId, type: "proposal.updated", actorUserId: userId, targetId: proposal.id, payload: proposal }));
        return { proposal: proposalToolSummary(proposal), changes: proposal.changesJson };
      });
      if ("changes" in revised) adoptAiGeneratedAssets(revised.changes as ProposalChange[]);
      return revised;
    },
    applyApprovedProposal: async ({ proposalId }) => {
      return runMutation(() => {
        refreshMutationPermissions(context);
        if (!context.permissions.includes("ai.applyChanges")) return missingPermissionToolOutput("ai.applyChanges");
        const proposal = store.state.proposals.find((item) => item.id === proposalId && item.campaignId === campaignId);
        if (!proposal) return toolError("not_found", { entity: "proposal", id: proposalId });
        if (proposal.status !== "approved") return toolError("proposal_not_approved", { proposalId, status: proposal.status });
        const preparedChanges = prepareProposalChanges(store, proposal.campaignId, proposal.createdByUserId ?? userId, proposal.changesJson, { currentProposalId: proposal.id });
        if ("error" in preparedChanges) return toolError(preparedChanges.error, { message: preparedChanges.message });
        const missingPermission = missingProposalChangePermission(preparedChanges.changes, context.permissions);
        if (missingPermission) return missingPermissionToolOutput(missingPermission);
        const beforeState = store.state;
        const appliedChanges = structuredClone(preparedChanges.changes);
        const applyState = structuredClone(store.state);
        const applyStateProposal = applyState.proposals.find((item) => item.id === proposal.id);
        if (!applyStateProposal) return toolError("proposal_apply_incomplete", { proposalId });
        applyStateProposal.changesJson = structuredClone(preparedChanges.changes);
        const boardStateChanged = proposalTouchesBoardState(applyStateProposal);
        const nextState = applyProposal(applyState, applyStateProposal, userId);
        const nextProposal = nextState.proposals.find((item) => item.id === proposal.id);
        if (!nextProposal) return toolError("proposal_apply_incomplete", { proposalId });
        linkAppliedRecapToSessionState(nextState, nextProposal, userId);
        assertDeclarativeSystemStateCandidate(store.state, nextState);
        store.replace(nextState);
        refreshAiToolContextState(context, store.state);
        const applied = store.state.proposals.find((item) => item.id === proposalId);
        if (!applied) return toolError("proposal_apply_incomplete", { proposalId });
        appendServerAuditLog(store, userId, { campaignId, action: "proposal.apply", targetType: "proposal", targetId: applied.id, before: { status: "approved", changeCount: appliedChanges.length }, after: { status: applied.status, entities: [...new Set(appliedChanges.map((change) => change.entity))], reversible: Boolean(applied.inverseChangesJson), appliedBy: "ai_tool" } });
        broadcastProposalEntityChanges(store, beforeState, campaignId, appliedChanges, userId, (event) => runtime.broadcast?.(event));
        store.save();
        runtime.broadcast?.(createEvent({ campaignId, type: "proposal.applied", actorUserId: userId, targetId: proposal.id, payload: applied }));
        return { proposal: proposalToolSummary(applied), boardStateChanged };
      });
    },
    createMemory: async ({ text, visibility, sourceIds }) => {
      return runMutation(() => {
        if (!refreshMutationPermissions(context).includes("ai.proposeChanges")) throw new Error("Missing permission: ai.proposeChanges");
        const memory = normalizeAiMemoryFact(createTimestamped("mem", { campaignId, text: text.slice(0, 500), type: "ai_suggestion" as const, visibility, sourceIds, source: { type: "ai_tool" }, createdBy: "ai" as const, status: "candidate" as const }) satisfies AiMemoryFact);
        store.state.aiMemory.push(memory);
        return memory.id;
      });
    },
    generateImageAsset: async ({ kind, prompt, name, folder, tags, size, quality, outputFormat, sourceImageUrl, sourceImageMimeType }) => {
      const sourcePrompt = prompt.trim();
      if (!sourcePrompt) return { error: "invalid_tool_input", message: "Prompt is required." };
      const generated = await runtime.imageAssetGenerator.generate({ kind, prompt: sourcePrompt, name, size, quality, outputFormat, sourceImageUrl, sourceImageMimeType, campaignId, userId, signal, providerLoginAllowed: isServerAdminUser(store, userId) });
      if (signal?.aborted) return { error: "tool_cancelled", message: "Agent turn stopped by the user." };
      if (generated.body.length === 0) return { error: "image_generation_failed", message: "Generated image body was empty." };
      const rasterMimeType = rasterMimeTypeForGeneratedImage(generated.body);
      if (!rasterMimeType) {
        return { error: "image_generation_failed", message: "Generated image was not a raster PNG, JPEG, or WebP image. Codex app-server must return actual image-generation output, not SVG, HTML, text, or placeholder markup." };
      }
      if (generated.body.length > runtime.maxAssetBytes) {
        return { error: "asset_too_large", message: `Generated asset exceeds ${runtime.maxAssetBytes} bytes.`, sizeBytes: generated.body.length };
      }
      const quotaExceeded = assetQuotaExceeded(store, campaignId, generated.body.length);
      if (quotaExceeded) return { error: quotaExceeded.error, message: quotaExceeded.message, quotaBytes: quotaExceeded.quotaBytes, usedBytes: quotaExceeded.usedBytes, incomingBytes: quotaExceeded.incomingBytes };
      const asset: MapAsset = createTimestamped("asset", { campaignId, name: normalizeGeneratedAssetName(name, kind), url: "", mimeType: rasterMimeType, sizeBytes: generated.body.length, checksum: checksumForBuffer(generated.body), folder: normalizeAssetFolder(folder), tags: normalizeAssetTags(tags), lifecycle: defaultAssetLifecycle(), security: { status: "clean" as const, scanner: "ai-generated-asset", scannedAt: nowIso(), findings: [] } });
      registerAiGeneratedAssetForRollback(asset, async () => {
        await runtime.assetStorage.delete(asset);
      });
      asset.storage = await runtime.assetStorage.put(asset, generated.body);
      if (signal?.aborted) return { error: "tool_cancelled", message: "Agent turn stopped by the user." };
      asset.url = `/api/v1/assets/${asset.id}/blob`;
      asset.security = { status: "clean", scanner: "ai-generated-asset", scannedAt: nowIso(), findings: [{ code: "ai_generated_asset", severity: "low", message: `${kind === "map" ? "Map" : "Token"} image generated by ${generated.provider}; review before use.` }] };
      // Generating can take minutes. Callers decide what to do with the image from what the campaign looks like now.
      refreshAiToolContextState(context, store.state);
      return { asset, provider: generated.provider, model: generated.model, revisedPrompt: generated.revisedPrompt, sourcePrompt: generated.sourcePrompt };
    },
    rollDice: async ({ formula, label, visibility }) => {
      const fairRoll = rollFormulaWithFairness(formula);
      const rolled = fairRoll.rolled;
      const roll = createTimestamped("roll", { campaignId, userId, formula, label, visibility, terms: rolled.terms, total: rolled.total, fairness: fairRoll.fairness }) satisfies DiceRoll;
      const message = createTimestamped("msg", { campaignId, userId, type: "roll" as const, body: `${label ? `${label}: ` : ""}${formula} = ${roll.total}`, visibility, recipientUserIds: [], rollId: roll.id }) satisfies ChatMessage;
      const proposalId = await createAiProposal({
        title: label ? `Roll: ${label}` : `Roll ${formula}`,
        summary: `${formula} = ${roll.total}. Publish the verified result to campaign roll history and chat after approval.`,
        changes: [
          { entity: "roll", action: "create", data: { ...roll } },
          { entity: "chat", action: "create", data: { ...message } },
        ],
      });
      return { proposalId, rollId: roll.id, formula: roll.formula, label: roll.label, total: roll.total, visibility: roll.visibility, approvalRequired: true };
    },
    sendChatMessage: async ({ body, sceneId, type, visibility, recipientUserIds }) => {
      if (sceneId && !store.state.scenes.some((scene) => scene.id === sceneId && scene.campaignId === campaignId)) return toolError("not_found", { entity: "scene", id: sceneId });
      const messageType = type === "emote" || type === "ooc" || type === "gm" || type === "whisper" ? type : "plain";
      const resolvedVisibility = messageType === "whisper" ? "whisper" : visibility;
      if (resolvedVisibility === "whisper") {
        const campaignUserIds = new Set(store.state.members.filter((member) => member.campaignId === campaignId).map((member) => member.userId));
        const invalidRecipient = recipientUserIds.find((recipientId) => !campaignUserIds.has(recipientId));
        if (recipientUserIds.length === 0) return toolError("invalid_tool_input", { message: "Whisper messages require recipientUserIds." });
        if (invalidRecipient) return toolError("not_found", { entity: "recipient_user", id: invalidRecipient });
      }
      const message = createTimestamped("msg", { campaignId, sceneId, userId, type: messageType as MessageType, body, visibility: resolvedVisibility, recipientUserIds: resolvedVisibility === "whisper" ? [...new Set(recipientUserIds)].sort() : [] }) satisfies ChatMessage;
      const proposalId = await createAiProposal({ title: messageType === "whisper" ? "Send private chat message" : "Send campaign chat message", summary: "Publish the drafted chat message after human review.", changes: [{ entity: "chat", action: "create", data: { ...message } }] });
      return { proposalId, messageId: message.id, type: message.type, visibility: message.visibility, recipientUserIds: message.recipientUserIds, sceneId: message.sceneId, approvalRequired: true };
    },
    targetToken: async ({ tokenId, targeted }) => {
      const tokenCampaignId = campaignIdForToken(store, tokenId);
      if (tokenCampaignId !== campaignId) return toolError("not_found", { entity: "token", id: tokenId });
      const token = store.state.tokens.find((item) => item.id === tokenId);
      if (!token) return toolError("not_found", { entity: "token", id: tokenId });
      if (!isTokenVisibleToUser(store, userId, campaignId, token)) return toolError("not_found", { entity: "token", id: tokenId });
      if (!canReadHiddenTokens(store, userId, campaignId) && tokenLayer(token) !== "player") return missingPermissionToolOutput("token.read");
      const targetedByUserIds = new Set(token.targetedByUserIds ?? []);
      if (targeted) targetedByUserIds.add(userId);
      else targetedByUserIds.delete(userId);
      const nextTargets = [...targetedByUserIds].sort();
      const proposalId = await createAiProposal({ title: targeted ? `Target ${token.name}` : `Untarget ${token.name}`, summary: targeted ? `Mark ${token.name} as targeted by the current user.` : `Remove the current user's target marker from ${token.name}.`, changes: [{ entity: "token", action: "update", id: token.id, data: { targetedByUserIds: nextTargets } }] });
      return { proposalId, tokenId: token.id, targeted, targetedByUserIds: nextTargets };
    },
    captureBoardView: async ({ sceneId }) => {
      if (!runtime.requestBoardCapture) {
        return { status: "board_capture_unavailable", reason: "Board capture is not configured for this server.", sceneId };
      }
      return runtime.requestBoardCapture({ campaignId, userId, sceneId });
    },
    useActorAction: async ({ actorId, actionRollId, actionName, targetActorId, applyEffect, saveOutcomes, spellSlotLevel, resourceAmount, useFreeResource, visibility }) => {
      const actor = store.state.actors.find((item) => item.id === actorId && item.campaignId === campaignId);
      if (!actor) return toolError("not_found", { entity: "actor", id: actorId });
      if (!canUpdateActorForUser(store, userId, actor)) return missingPermissionToolOutput("actor.update");
      if (!canReadActorPrivateData(store, userId, campaignId, actor)) return missingPermissionToolOutput("actor.readPrivate");
      if (isDeclarativeSystem(store.state, actor.systemId)) {
        if (targetActorId || applyEffect || saveOutcomes || spellSlotLevel !== undefined || resourceAmount !== undefined || useFreeResource) return toolError("invalid_tool_input", { message: "This system uses its declared roll and mandatory cost; target effects and resource overrides are unsupported." });
        const runtime = declarativeRuntimeForActor(store.state, actor);
        const snapshot = structuredClone(actor);
        const quickRolls = runtime.quickRolls(snapshot);
        const action = actionRollId ? quickRolls.find((entry) => entry.id === actionRollId) : quickRolls.find((entry) => actionName && (normalizeActionLookup(entry.label) === normalizeActionLookup(actionName) || normalizeActionLookup(entry.id) === normalizeActionLookup(actionName)));
        if (!action) return toolError("not_found", { entity: "actor_action", id: actionRollId ?? actionName ?? "", availableActions: quickRolls });
        if (!action.available) return toolError("conflict", { message: "The declared action is currently unavailable.", issues: action.issues });
        const { campaignId: _bindingCampaignId, ...expectedSystem } = runtime.binding;
        const plan = runtime.prepareAction(snapshot, { rollId: action.id, expectedActorUpdatedAt: snapshot.updatedAt, expectedSystem });
        const fairRoll = rollFormulaWithFairness(plan.roll.formula);
        const roll = createTimestamped("roll", { campaignId, userId, actorId: actor.id, formula: plan.roll.formula, label: `${actor.name} ${plan.roll.label}`, visibility, terms: fairRoll.rolled.terms, total: fairRoll.rolled.total, fairness: fairRoll.fairness }) satisfies DiceRoll;
        const message = createTimestamped("msg", { campaignId, userId, type: "roll" as const, body: `${actor.name} ${plan.roll.label}: ${roll.formula} = ${roll.total}`, visibility, recipientUserIds: [], rollId: roll.id }) satisfies ChatMessage;
        const changes: ProposalChange[] = [...(plan.actorChanged ? [{ entity: "actor" as const, action: "update" as const, id: actor.id, data: { data: plan.actorData } }] : []), { entity: "roll", action: "create", data: roll }, { entity: "chat", action: "create", data: message }];
        const proposalId = await createAiProposal({ title: `Actor action: ${actor.name} ${plan.roll.label}`, summary: `${actor.name} ${plan.roll.label}: ${roll.formula} = ${roll.total}.`, changes });
        return { proposalId, changeCount: changes.length, actorId: actor.id, systemId: actor.systemId, system: plan.system, actionRollId: action.id, rollId: roll.id, formula: roll.formula, label: plan.roll.label, total: roll.total, visibility, consumed: [], updatedItems: [], ...(plan.cost ? { cost: plan.cost } : {}) };
      }
      const items = actorItems(store, actor);
      const calculationContext = calculationOverrideContextForActor(store, actor, items);
      const quickRolls = systemQuickRolls(actor, items, calculationContext);
      const action = resolveSystemActionRoll(quickRolls, actionRollId, actionName);
      if (!action) {
        return toolError("not_found", { entity: "actor_action", id: actionRollId ?? actionName ?? "", availableActions: quickRolls.map((item) => ({ rollId: item.id, label: item.label, formula: item.formula })) });
      }
      const actionOptions = systemActionOptions(spellSlotLevel, resourceAmount, useFreeResource);
      const resolvedFormula = systemActionFormula(actor, items, action.id, actionOptions, calculationContext) ?? action.formula;
      if (actor.systemId === DND_5E_SRD_SYSTEM_ID) {
        const targetActorIds = systemRollTargetActorIds(undefined, targetActorId, applyEffect ? actor.id : undefined);
        const targetActors: Actor[] = [];
        for (const id of targetActorIds) {
          const target = store.state.actors.find((item) => item.id === id && item.campaignId === campaignId);
          if (!target) return toolError("not_found", { entity: "target_actor", id });
          if (!canReadActorPrivateData(store, userId, campaignId, target)) return missingPermissionToolOutput("actor.readPrivate");
          targetActors.push(target);
        }
        const activeCombat = store.state.combats.find((combat) => combat.campaignId === campaignId && combat.active);
        const resolutionOptions = { ...actionOptions, consumeResources: true, applyEffect: Boolean(applyEffect), commit: true, saveOutcomes };
        let resolution = resolveDnd5eSrdAction({ actor, items, roll: { ...action, formula: resolvedFormula }, targets: targetActors.map((target) => ({ actor: target, items: actorItems(store, target), saveOutcome: saveOutcomes?.[target.id] })), combat: activeCombat, options: resolutionOptions, now: nowIso() });
        if (resolution.blocked) return toolError("conflict", { message: resolution.blocked.reason, resolution });
        const pendingMessage = dnd5eSrdCommitInputMessage(resolution, Boolean(applyEffect));
        if (pendingMessage) return toolError("pending_resolution", { message: pendingMessage, resolution });
        const rolledResults = resolution.rolls.map((resolutionRoll): FairActionRollResult => ({ resolutionRoll, ...rollFormulaWithFairness(resolutionRoll.formula) }));
        const defaultRollTotal = rolledResults[0]?.rolled.total;
        const rollTotalByTarget = new Map<string, number>();
        const naturalD20ByTarget = new Map<string, number>();
        for (const result of rolledResults) {
          if (result.resolutionRoll.targetActorId) {
            rollTotalByTarget.set(result.resolutionRoll.targetActorId, result.rolled.total);
            const naturalD20 = dnd5eSrdNaturalD20FromRollTerms(result.rolled.terms);
            if (naturalD20 !== undefined) naturalD20ByTarget.set(result.resolutionRoll.targetActorId, naturalD20);
          }
        }
        resolution = resolveDnd5eSrdAction({ actor, items, roll: { ...action, formula: resolvedFormula }, targets: targetActors.map((target) => ({ actor: target, items: actorItems(store, target), saveOutcome: saveOutcomes?.[target.id], rollTotal: rollTotalByTarget.get(target.id) ?? defaultRollTotal, ...(naturalD20ByTarget.has(target.id) ? { naturalD20: naturalD20ByTarget.get(target.id)! } : {}) })), combat: activeCombat, options: resolutionOptions, now: nowIso() });
        if (resolution.blocked) return toolError("conflict", { message: resolution.blocked.reason, resolution });
        const finalPendingMessage = dnd5eSrdCommitInputMessage(resolution, Boolean(applyEffect));
        if (finalPendingMessage) return toolError("pending_resolution", { message: finalPendingMessage, resolution });
        resolution = dnd5eSrdResolutionWithConcentrationCleanups(store, campaignId, resolution);
        for (const actorUpdate of resolution.actorUpdates) {
          const updatedActor = store.state.actors.find((item) => item.id === actorUpdate.actorId && item.campaignId === campaignId);
          if (!updatedActor) return toolError("not_found", { entity: "actor", id: actorUpdate.actorId });
          if (!canUpdateActorForUser(store, userId, updatedActor)) return missingPermissionToolOutput("actor.update");
        }
        const actorDataUpdates = new Map<string, Record<string, unknown>>();
        for (const actorUpdate of resolution.actorUpdates) actorDataUpdates.set(actorUpdate.actorId, actorUpdate.after);
        const roll = createTimestamped("roll", { campaignId, userId, actorId: actor.id, formula: resolution.rolls[0]?.formula ?? resolvedFormula, label: `${actor.name} ${action.label}`, visibility, terms: rolledResults[0]?.rolled.terms ?? [], total: rolledResults[0]?.rolled.total ?? 0, fairness: rolledResults[0]?.fairness }) satisfies DiceRoll;
        const message = createTimestamped("msg", { campaignId, userId, type: "roll" as const, body: `${actor.name} ${action.label}: ${roll.formula} = ${roll.total}`, visibility, recipientUserIds: [], rollId: roll.id }) satisfies ChatMessage;
        const changes: ProposalChange[] = [...[...actorDataUpdates].map(([updatedActorId, data]) => ({ entity: "actor" as const, action: "update" as const, id: updatedActorId, data: { data } })), ...resolution.itemUpdates.map((item) => ({ entity: "item" as const, action: "update" as const, id: item.id, data: { data: item.data } })), { entity: "roll", action: "create", data: roll }, { entity: "chat", action: "create", data: message }];
        const proposalId = await createAiProposal({ title: `Actor action: ${actor.name} ${action.label}`, summary: `Draft ${actor.name} ${action.label}: ${roll.formula} = ${roll.total}.`, changes });
        return {
          proposalId,
          changeCount: changes.length,
          actorId: actor.id,
          systemId: actor.systemId,
          actionRollId: action.id,
          rollId: roll.id,
          formula: roll.formula,
          label: action.label,
          total: roll.total,
          visibility: roll.visibility,
          slotLevel: resolution.usage?.slotLevel,
          consumed: resolution.resourceConsumption,
          updatedItems: resolution.itemUpdates.map((item) => {
            const data = isRecord(item.data) ? item.data : {};
            return { id: item.id, name: item.name, quantity: typeof data.quantity === "number" ? data.quantity : undefined };
          }),
          effect: resolution.effects[0],
          effects: resolution.effects,
          resolution,
        };
      }
      let usage: SystemActionUseResult;
      try {
        usage = useSystemAction(actor, items, action.id, actionOptions);
      } catch (error) {
        return toolError("conflict", { message: error instanceof Error ? error.message : "System action resources are unavailable" });
      }
      const actorDataUpdates = new Map<string, Record<string, unknown>>();
      let itemUpdates: Item[] = [];
      let effect: SystemRollPoolEffectResult | undefined;
      if (usage.consumed.length > 0 || usage.items.length > 0) {
        actorDataUpdates.set(actor.id, usage.data);
        itemUpdates = usage.items;
      }
      const fairRoll = rollFormulaWithFairness(resolvedFormula);
      const rolled = fairRoll.rolled;
      if (applyEffect) {
        const target = store.state.actors.find((item) => item.id === (targetActorId ?? actor.id) && item.campaignId === campaignId);
        if (!target) return toolError("not_found", { entity: "target_actor", id: targetActorId ?? actor.id });
        if (!canUpdateActorForUser(store, userId, target)) return missingPermissionToolOutput("actor.update");
        if (!canReadActorPrivateData(store, userId, campaignId, target)) return missingPermissionToolOutput("actor.readPrivate");
        const targetForEffect = { ...target, data: actorDataUpdates.get(target.id) ?? target.data };
        const applied = applySystemRollEffect(targetForEffect, action, rolled.total);
        if ("error" in applied) return toolError(applied.error, { message: applied.message });
        actorDataUpdates.set(target.id, applied.data);
        effect = applied.effect as SystemRollPoolEffectResult;
      }
      const roll = createTimestamped("roll", { campaignId, userId, actorId: actor.id, formula: resolvedFormula, label: `${actor.name} ${action.label}`, visibility, terms: rolled.terms, total: rolled.total, fairness: fairRoll.fairness }) satisfies DiceRoll;
      const message = createTimestamped("msg", { campaignId, userId, type: "roll" as const, body: `${actor.name} ${action.label}: ${resolvedFormula} = ${roll.total}`, visibility, recipientUserIds: [], rollId: roll.id }) satisfies ChatMessage;
      const changes: ProposalChange[] = [...[...actorDataUpdates].map(([updatedActorId, data]) => ({ entity: "actor" as const, action: "update" as const, id: updatedActorId, data: { data } })), ...itemUpdates.map((item) => ({ entity: "item" as const, action: "update" as const, id: item.id, data: { data: item.data } })), { entity: "roll", action: "create", data: roll }, { entity: "chat", action: "create", data: message }];
      const proposalId = await createAiProposal({ title: `Actor action: ${actor.name} ${action.label}`, summary: `Draft ${actor.name} ${action.label}: ${resolvedFormula} = ${roll.total}.`, changes });
      return {
        proposalId,
        changeCount: changes.length,
        actorId: actor.id,
        systemId: actor.systemId,
        actionRollId: action.id,
        rollId: roll.id,
        formula: roll.formula,
        label: action.label,
        total: roll.total,
        visibility: roll.visibility,
        slotLevel: usage.slotLevel,
        consumed: usage.consumed,
        updatedItems: usage.items.map((item) => {
          const data = isRecord(item.data) ? item.data : {};
          return { id: item.id, name: item.name, quantity: typeof data.quantity === "number" ? data.quantity : undefined };
        }),
        effect,
      };
    },
  };
  return context;
}

function aiToolStateSnapshot(state: EngineState): EngineState {
  return deepFreeze(structuredClone(state) as EngineState);
}

export function refreshAiToolContextState(context: AiToolContext, state: EngineState): void {
  context.state = aiToolStateSnapshot(state);
}

export function enrichAiContextWithSystemActions(context: PermissionFilteredContext, store: StateStore): PermissionFilteredContext {
  if (!context.actors) return context;
  return {
    ...context,
    actors: context.actors.map((summary) => {
      if (!summary.privateDataVisible) return summary;
      const actor = store.state.actors.find((item) => item.id === summary.id && item.campaignId === context.campaignId);
      if (!actor) return summary;
      const items = actorItems(store, actor);
      return { ...summary, systemId: actor.systemId, actions: systemQuickRollsForStore(store, actor, items).map((action) => ({ rollId: action.id, label: action.label, formula: action.formula })) };
    }),
  };
}

export async function sourceImageUrlForInternalAgent(context: AiToolContext, asset: MapAsset): Promise<string | ToolErrorOutput> {
  const resolver = (context as OpenTabletopAiToolContext).sourceImageDataUrlForAsset;
  const dataUrl = resolver ? await resolver(asset) : undefined;
  if (dataUrl) return dataUrl;
  return toolError("asset_bytes_unavailable", { entity: "asset", id: asset.id, message: "Source image bytes are unavailable, so the image generator cannot attach this asset as a visual reference." });
}
