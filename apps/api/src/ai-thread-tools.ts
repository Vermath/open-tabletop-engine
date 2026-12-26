import type { AiBoardCaptureResult, AiToolContext, AiToolDefinition } from "@open-tabletop/ai-core";
import {
  aiMemoryFactStatus, createTimestamped, type JournalEntry, type ProposalChange, type Scene, type Token,
} from "@open-tabletop/core";
import { draftActorTokenRosterChanges } from "./ai-actor-roster.js";
import { draftWholeEncounter, simulateEncounter, lookAtScene, paintDraftedCreature } from "./ai-encounter-tools.js";
import {
  DRAFT_SCENE_GRID_SIZE_DESCRIPTION, DRAFT_SCENE_HEIGHT_DESCRIPTION, DRAFT_SCENE_WIDTH_DESCRIPTION,
  GENERATED_MAP_SIZE_DESCRIPTION, tokenCoordinatesFromGridCenter,
} from "./ai-scene-drafts.js";
import { mapReadingForScene, sourceImageUrlForInternalAgent } from "./ai-tool-context.js";
import {
  actorReadToolSummary, draftAiEditLayerApplyToolOutput, draftDiceMacroToolOutput, draftFogPresetToolOutput,
  readAccountToolOutput, readAiActivityToolOutput, readBoardStateToolOutput, readCampaignSessionToolOutput,
  readCampaignToolOutput, readContentImportsToolOutput, readDiceMacroToolOutput, readFogPresetToolOutput, readHandoutToolOutput,
  readOnlyToolStore, readPluginsToolOutput, readSystemsToolOutput, readWorkspaceToolOutput, readWorldToolOutput,
  searchCampaignToolOutput, tokenForCampaign,
} from "./ai-tool-outputs.js";
import {
  type ActorReadToolOutput, type AssetReadToolOutput, type BoardStateToolOutput, type ChatReadToolOutput,
  type CombatReadToolOutput, type CompendiumToolOutput, type EncounterReadToolOutput, isGeneratedImageAssetToolOutput,
  isToolErrorOutput, type JournalReadToolOutput, type MemorySearchToolOutput, type MemoryToolOutput, missingPermissionToolOutput,
  type ProposalToolOutput, type RollReadToolOutput, type SceneReadToolOutput, type TokenReadToolOutput, toolError,
  type ToolErrorOutput,
} from "./ai-tool-results.js";
import {
  enumStringFromRecord, recordFromRecord, rollVisibilityFromRecord, saveOutcomesFromRecord, stringArrayFromRecord,
  visibilityFromRecord,
} from "./app-values.js";
import {
  actorIsAdversary, canReadAssetRecord, gridlessMapGenerationPrompt, imageAssetForCampaign, inferredSourceAssetKind,
  reusableTokenArtAsset, tokenArtAssetTags, tokenArtReuseKeyForRequest,
} from "./asset-records.js";
import {
  canReadChatMessage, canReadDiceRoll, canReadEncounter, canReadJournalEntry, readableScenesForUser,
} from "./campaign-record-access.js";
import { combatPayloadForUser } from "./combat-payloads.js";
import { settleTokens } from "./encounter-design.js";
import { type Footprint, groundUnder, markPoint, settleFootprint } from "./map-reading.js";
import { blockedAgentProposalChange, isProposalChange, missingProposalChangePermission } from "./proposal-changes.js";
import { normalizeAssetFolder, normalizeAssetTags, tokenLayer } from "./request-patches.js";
import { booleanFromRecord, isRecord, numberFromRecord, stringFromRecord } from "./route-input.js";
import { visibleTokensForUser } from "./scene-sight.js";
import { cloneJsonValue } from "./stable-json.js";
import type { StateStore } from "./store.js";
import { compendiumEntriesForSystem, DEFAULT_SYSTEM_ID } from "./system-catalog.js";

/** The scene a proposal creates, whether or not it has been applied yet. */
function draftedScene(context: AiToolContext, proposalId: string): Scene | undefined {
  const proposal = context.state.proposals.find((item) => item.id === proposalId && item.campaignId === context.campaignId);
  const scene = proposal?.changesJson.find((change) => change.entity === "scene" && change.action === "create" && typeof change.data.id === "string")?.data;
  return scene ? { ...(scene as unknown as Scene), name: String(scene.name ?? "AI"), metadata: isRecord(scene.metadata) ? scene.metadata : {} } : undefined;
}

const maxPlacements = 100;

function sceneHasFight(context: AiToolContext, sceneId: string): boolean {
  const here = new Set(context.state.tokens.filter((token) => token.sceneId === sceneId).map((token) => token.id));
  return context.state.combats.some((combat) => combat.active && combat.campaignId === context.campaignId && combat.combatants.some((combatant) => combatant.tokenId && here.has(combatant.tokenId)));
}

/** A scene this caller may read. Tools that show every token are for people who run the table. */
function sceneForTool(context: AiToolContext, sceneId: string | undefined): Scene | undefined {
  const readable = readableScenesForUser(readOnlyToolStore(context), context.userId, context.campaignId);
  return sceneId ? readable.find((item) => item.id === sceneId) : (readable.find((item) => item.active) ?? readable[0]);
}

export function createAiThreadTools(): AiToolDefinition[] {
  return [
    {
      name: "create_proposal",
      description: "Create a pending OpenTabletop proposal for GM approval.",
      requiredPermissions: ["ai.proposeChanges"],
      parameters: { type: "object", properties: { title: { type: "string", description: "Short GM-facing proposal title." }, summary: { type: "string", description: "Concise proposal summary." }, changes: { type: "array", description: "OpenTabletop proposal changes that will require GM approval.", items: { type: "object", additionalProperties: true } } }, required: ["title", "summary"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const title = stringFromRecord(request, "title") ?? "AI Tool Proposal";
        const summary = stringFromRecord(request, "summary") ?? title;
        const changes = Array.isArray(request.changes) ? request.changes.filter(isProposalChange) : [];
        const blocked = blockedAgentProposalChange(changes);
        if (blocked) return toolError("blocked_critical_action", blocked);
        const missingPermission = missingProposalChangePermission(changes, context.permissions);
        if (missingPermission) return missingPermissionToolOutput(missingPermission);
        const proposalId = await context.createProposal({ title, summary, changes });
        return { proposalId, title, changeCount: changes.length };
      },
    },
    {
      name: "list_proposals",
      description: "List bounded campaign proposals visible to the caller without approving or applying them.",
      requiredPermissions: ["campaign.read"],
      parameters: { type: "object", properties: { status: { type: "string", description: "Optional proposal status filter.", enum: ["pending", "approved", "rejected", "applied"] }, limit: { type: "number", description: "Maximum proposals to return, from 1 to 20." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        return context.listProposals?.({ status: enumStringFromRecord(request, "status", ["pending", "approved", "rejected", "applied"]), limit: numberFromRecord(request, "limit", 1, 20) }) ?? toolError("tool_unavailable", { toolName: "list_proposals" });
      },
    },
    {
      name: "get_proposal",
      description: "Read a single campaign proposal and its changes without approving or applying it.",
      requiredPermissions: ["campaign.read"],
      parameters: { type: "object", properties: { proposalId: { type: "string", description: "Proposal id." } }, required: ["proposalId"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        const proposalId = stringFromRecord(request, "proposalId");
        if (!proposalId) return toolError("invalid_tool_input", { message: "proposalId is required." });
        return context.getProposal?.({ proposalId }) ?? toolError("tool_unavailable", { toolName: "get_proposal" });
      },
    },
    {
      name: "revise_proposal",
      description: "Revise an existing pending proposal's title, summary, or proposed changes without approving it.",
      requiredPermissions: ["ai.proposeChanges"],
      parameters: { type: "object", properties: { proposalId: { type: "string", description: "Pending proposal id." }, title: { type: "string", description: "Optional replacement title." }, summary: { type: "string", description: "Optional replacement summary." }, changes: { type: "array", description: "Optional replacement proposal changes.", items: { type: "object", additionalProperties: true } } }, required: ["proposalId"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        const proposalId = stringFromRecord(request, "proposalId");
        if (!proposalId) return toolError("invalid_tool_input", { message: "proposalId is required." });
        const changes = Array.isArray(request.changes) ? request.changes.filter(isProposalChange) : undefined;
        const blocked = changes ? blockedAgentProposalChange(changes) : undefined;
        if (blocked) return toolError("blocked_critical_action", blocked);
        if (changes) {
          const missingPermission = missingProposalChangePermission(changes, context.permissions);
          if (missingPermission) return missingPermissionToolOutput(missingPermission);
        }
        return context.reviseProposal?.({ proposalId, title: stringFromRecord(request, "title"), summary: stringFromRecord(request, "summary"), changes }) ?? toolError("tool_unavailable", { toolName: "revise_proposal" });
      },
    },
    {
      name: "apply_approved_proposal",
      description: "Apply an already approved proposal. This never approves proposals and must be followed by board verification if board state changed.",
      requiredPermissions: ["ai.applyChanges"],
      parameters: { type: "object", properties: { proposalId: { type: "string", description: "Approved proposal id to apply." } }, required: ["proposalId"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        const proposalId = stringFromRecord(request, "proposalId");
        if (!proposalId) return toolError("invalid_tool_input", { message: "proposalId is required." });
        return context.applyApprovedProposal?.({ proposalId }) ?? toolError("tool_unavailable", { toolName: "apply_approved_proposal" });
      },
    },
    {
      name: "read_account",
      description: "Read the current user's redacted account, session, MFA, organization, and campaign-membership context.",
      requiredPermissions: ["campaign.read"],
      parameters: { type: "object", properties: {}, additionalProperties: false },
      async execute(_input: unknown, context: AiToolContext): Promise<unknown> {
        return readAccountToolOutput(context);
      },
    },
    {
      name: "read_workspace",
      description: "Read redacted organization workspace defaults and membership context for the active campaign workspace.",
      requiredPermissions: ["campaign.read"],
      parameters: { type: "object", properties: {}, additionalProperties: false },
      async execute(_input: unknown, context: AiToolContext): Promise<unknown> {
        return readWorkspaceToolOutput(context);
      },
    },
    {
      name: "read_campaign",
      description: "Read campaign metadata, permissions, member summaries, active scene, campaign counts, and proposal status totals.",
      requiredPermissions: ["campaign.read"],
      parameters: { type: "object", properties: {}, additionalProperties: false },
      async execute(_input: unknown, context: AiToolContext): Promise<unknown> {
        return readCampaignToolOutput(context);
      },
    },
    {
      name: "read_world",
      description: "Read campaign worlds by id or text search without changing world records.",
      requiredPermissions: ["world.read"],
      parameters: { type: "object", properties: { worldId: { type: "string", description: "Optional world id to inspect." }, query: { type: "string", description: "Optional world name or description search." }, limit: { type: "number", description: "Maximum worlds to return, from 1 to 20." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        return readWorldToolOutput(context, { worldId: stringFromRecord(request, "worldId"), query: stringFromRecord(request, "query") ?? "", limit: numberFromRecord(request, "limit", 1, 20) ?? 10 });
      },
    },
    {
      name: "read_handout",
      description: "Read campaign handouts visible to the caller, including actor- and user-targeted handouts.",
      requiredPermissions: ["handout.read"],
      parameters: { type: "object", properties: { handoutId: { type: "string", description: "Optional visible handout id to inspect." }, query: { type: "string", description: "Optional handout title, body, or tag search." }, limit: { type: "number", description: "Maximum handouts to return, from 1 to 20." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        return readHandoutToolOutput(context, { handoutId: stringFromRecord(request, "handoutId"), query: stringFromRecord(request, "query") ?? "", limit: numberFromRecord(request, "limit", 1, 20) ?? 10 });
      },
    },
    {
      name: "search_campaign",
      description: "Search permission-filtered campaign worlds, scenes, actors, items, journals, handouts, encounters, memory, chat, and rolls.",
      requiredPermissions: ["campaign.read"],
      parameters: { type: "object", properties: { query: { type: "string", description: "Required text search query, from 1 to 200 characters." }, types: { type: "array", description: "Optional result types to include.", items: { type: "string", enum: ["world", "scene", "actor", "item", "journal", "handout", "encounter", "memory", "chat", "roll"] } }, worldId: { type: "string", description: "Optional world id scope." }, limit: { type: "number", description: "Maximum results to return, from 1 to 100." } }, required: ["query"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        return searchCampaignToolOutput(context, { query: stringFromRecord(request, "query") ?? "", types: stringArrayFromRecord(request, "types"), worldId: stringFromRecord(request, "worldId"), limit: numberFromRecord(request, "limit", 1, 100) ?? 50 });
      },
    },
    {
      name: "read_campaign_session",
      description: "Read campaign preparation sessions visible to campaign managers without changing session state.",
      requiredPermissions: ["campaign.update"],
      parameters: { type: "object", properties: { sessionId: { type: "string", description: "Optional campaign session id to inspect." }, status: { type: "string", description: "Optional session status filter.", enum: ["planned", "live", "completed"] }, limit: { type: "number", description: "Maximum sessions to return, from 1 to 20." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        return readCampaignSessionToolOutput(context, { sessionId: stringFromRecord(request, "sessionId"), status: enumStringFromRecord(request, "status", ["planned", "live", "completed"]), limit: numberFromRecord(request, "limit", 1, 20) ?? 10 });
      },
    },
    {
      name: "read_ai_activity",
      description: "Read bounded AI thread, proposal, memory, evaluation, and tool-call activity visible to the caller.",
      requiredPermissions: ["ai.use"],
      parameters: { type: "object", properties: { limit: { type: "number", description: "Maximum rows per activity collection, from 1 to 20." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        return readAiActivityToolOutput(context, numberFromRecord(request, "limit", 1, 20) ?? 10);
      },
    },
    {
      name: "read_dice_macro",
      description: "Read visible campaign dice macros without changing them.",
      requiredPermissions: ["dice.roll"],
      parameters: { type: "object", properties: { macroId: { type: "string", description: "Optional dice macro id to inspect." }, query: { type: "string", description: "Optional name or formula search." }, limit: { type: "number", description: "Maximum macros to return, from 1 to 20." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        return readDiceMacroToolOutput(context, { macroId: stringFromRecord(request, "macroId"), query: stringFromRecord(request, "query") ?? "", limit: numberFromRecord(request, "limit", 1, 20) ?? 10 });
      },
    },
    {
      name: "draft_dice_macro",
      description: "Draft a pending proposal to create, update, or delete a campaign dice macro for GM approval.",
      requiredPermissions: ["ai.proposeChanges", "campaign.update"],
      parameters: { type: "object", properties: { action: { type: "string", description: "Dice macro change action.", enum: ["create", "update", "delete"] }, macroId: { type: "string", description: "Existing macro id for update or delete." }, name: { type: "string", description: "Macro display name for create or update." }, formula: { type: "string", description: "Dice formula for create or update." }, visibility: { type: "string", description: "Macro visibility.", enum: ["public", "gm_only"] } }, required: ["action"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        return draftDiceMacroToolOutput(context, request);
      },
    },
    {
      name: "read_fog_preset",
      description: "Read campaign fog presets and bounded region samples.",
      requiredPermissions: ["token.reveal"],
      parameters: { type: "object", properties: { presetId: { type: "string", description: "Optional fog preset id to inspect." }, sceneId: { type: "string", description: "Optional source scene id search." }, limit: { type: "number", description: "Maximum presets to return, from 1 to 20." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        return readFogPresetToolOutput(context, { presetId: stringFromRecord(request, "presetId"), sceneId: stringFromRecord(request, "sceneId"), limit: numberFromRecord(request, "limit", 1, 20) ?? 10 });
      },
    },
    {
      name: "draft_fog_preset",
      description: "Draft a pending proposal to create, update, or delete a fog preset for GM approval.",
      requiredPermissions: ["ai.proposeChanges", "token.reveal"],
      parameters: { type: "object", properties: { action: { type: "string", description: "Fog preset change action.", enum: ["create", "update", "delete"] }, presetId: { type: "string", description: "Existing preset id for update or delete." }, name: { type: "string", description: "Preset name for create or update." }, description: { type: "string", description: "Optional preset description." }, sceneId: { type: "string", description: "Optional source scene id." }, regions: { type: "array", description: "Fog preset regions for create or update.", items: { type: "object", additionalProperties: true } } }, required: ["action"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        return draftFogPresetToolOutput(context, request);
      },
    },
    {
      name: "read_systems",
      description: "Read available rules systems plus templates, origins, encounter threats, compendium entries, and actor-sheet context.",
      requiredPermissions: ["actor.read"],
      parameters: { type: "object", properties: { systemId: { type: "string", description: "Optional rules system id." }, actorId: { type: "string", description: "Optional actor id for sheet and advancement context." }, includeDetails: { type: "boolean", description: "When true, include templates, origins, threats, and compendium summaries." }, limit: { type: "number", description: "Maximum detailed rows per collection, from 1 to 50." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        return readSystemsToolOutput(context, { systemId: stringFromRecord(request, "systemId"), actorId: stringFromRecord(request, "actorId"), includeDetails: booleanFromRecord(request, "includeDetails") ?? false, limit: numberFromRecord(request, "limit", 1, 50) ?? 20 });
      },
    },
    {
      name: "read_plugins",
      description: "Read installed campaign plugin grants, review records, and storage summaries. Agents cannot install, configure, sync, or execute plugins through this tool.",
      requiredPermissions: ["plugin.configure"],
      parameters: { type: "object", properties: { pluginId: { type: "string", description: "Optional plugin id to inspect." }, includeStorage: { type: "boolean", description: "When true, include redacted plugin storage keys and value sizes." }, limit: { type: "number", description: "Maximum plugins or storage entries to return, from 1 to 20." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        return readPluginsToolOutput(context, { pluginId: stringFromRecord(request, "pluginId"), includeStorage: booleanFromRecord(request, "includeStorage") ?? false, limit: numberFromRecord(request, "limit", 1, 20) ?? 10 });
      },
    },
    {
      name: "read_content_imports",
      description: "Read content-import preview/apply/rollback state and bounded entity summaries. Agents cannot apply, roll back, or delete imports directly.",
      requiredPermissions: ["campaign.update"],
      parameters: { type: "object", properties: { importId: { type: "string", description: "Optional content import id to inspect." }, status: { type: "string", description: "Optional import status filter.", enum: ["previewed", "applied", "rolled_back", "deleted"] }, limit: { type: "number", description: "Maximum imports to return, from 1 to 20." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        return readContentImportsToolOutput(context, { importId: stringFromRecord(request, "importId"), status: enumStringFromRecord(request, "status", ["previewed", "applied", "rolled_back", "deleted"] as const), limit: numberFromRecord(request, "limit", 1, 20) ?? 10 });
      },
    },
    {
      name: "send_chat_message",
      description: "Draft a plain, emote, OOC, GM, or whisper chat message using the campaign's approval mode.",
      requiredPermissions: ["ai.proposeChanges", "chat.write"],
      parameters: { type: "object", properties: { body: { type: "string", description: "Message body." }, sceneId: { type: "string", description: "Optional scene id to associate with the message." }, type: { type: "string", description: "Message type.", enum: ["plain", "emote", "whisper", "gm", "ooc"] }, visibility: { type: "string", description: "Message visibility.", enum: ["public", "gm_only", "whisper"] }, recipientUserIds: { type: "array", description: "Whisper recipient user ids.", items: { type: "string" } } }, required: ["body"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        const body = stringFromRecord(request, "body");
        if (!body) return toolError("invalid_tool_input", { message: "body is required." });
        return context.sendChatMessage?.({ body, sceneId: stringFromRecord(request, "sceneId"), type: enumStringFromRecord(request, "type", ["plain", "emote", "whisper", "gm", "ooc"]), visibility: rollVisibilityFromRecord(request, "visibility", request.type === "whisper" ? "whisper" : "public"), recipientUserIds: stringArrayFromRecord(request, "recipientUserIds") }) ?? toolError("tool_unavailable", { toolName: "send_chat_message" });
      },
    },
    {
      name: "target_token",
      description: "Draft a proposal to target or untarget a visible token for the current user.",
      requiredPermissions: ["ai.proposeChanges", "token.update"],
      parameters: { type: "object", properties: { tokenId: { type: "string", description: "Visible token id." }, targeted: { type: "boolean", description: "Whether the token should be targeted." } }, required: ["tokenId", "targeted"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        const tokenId = stringFromRecord(request, "tokenId");
        const targeted = booleanFromRecord(request, "targeted");
        if (!tokenId || targeted === undefined) return toolError("invalid_tool_input", { message: "tokenId and targeted are required." });
        return context.targetToken?.({ tokenId, targeted }) ?? toolError("tool_unavailable", { toolName: "target_token" });
      },
    },
    {
      name: "draft_ai_edit_layer_apply",
      description: "Legacy migration tool: draft a pending proposal that applies an existing AI edit scene layer onto its target scene for GM approval. Do not create new AI edit layers.",
      requiredPermissions: ["ai.proposeChanges", "scene.update", "token.create"],
      parameters: { type: "object", properties: { aiEditSceneId: { type: "string", description: "AI edit scene id. Defaults to the latest AI edit layer for targetSceneId or the active scene." }, targetSceneId: { type: "string", description: "Target main scene id when aiEditSceneId is omitted." }, title: { type: "string", description: "Optional proposal title." }, summary: { type: "string", description: "Optional proposal summary." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        return draftAiEditLayerApplyToolOutput(context, request);
      },
    },
    {
      name: "simulate_encounter",
      description: "Play a D&D fight a few hundred times against the actual party, with their sheets and the monsters' stat blocks, and see how often they win, how many fall and what health is left. Changes nothing. Use it to compare line-ups before draft_encounter, or when the GM asks whether the party could take something on.",
      requiredPermissions: ["ai.proposeChanges", "campaign.update"],
      parameters: { type: "object", properties: {
        monsters: { type: "array", description: "The line-up to try.", items: { type: "object", properties: { id: { type: "string", description: "Stat block id or name, such as goblin-warrior." }, count: { type: "number", description: "How many." } }, required: ["id"], additionalProperties: false } },
        partyActorIds: { type: "array", description: "Characters who take part. Leave it out for the whole party.", items: { type: "string" } },
        difficulty: { type: "string", description: "What the verdict is measured against. Leave it out for a fair fight.", enum: ["easy", "medium", "hard", "deadly"] },
      }, required: ["monsters"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        return simulateEncounter(context, isRecord(input) ? input : {});
      },
    },
    {
      name: "draft_encounter",
      description: "Build a complete encounter in one proposal: a new scene with a painted map, monsters with stat blocks and art, the party's tokens, and everyone standing where the map has room. Choose monsters that fit the story by id from read_compendium. This is the tool for any request to make a fight, ambush or battle.",
      requiredPermissions: ["ai.proposeChanges", "campaign.update", "scene.create", "actor.create", "token.create"],
      parameters: { type: "object", properties: {
        name: { type: "string", description: "Encounter name." },
        summary: { type: "string", description: "What happens in the encounter." },
        difficulty: { type: "string", description: "Estimated encounter difficulty. Leave it out for a fair fight the party should win.", enum: ["easy", "medium", "hard", "deadly"] },
        monsters: { type: "array", description: "Who the party meets. Name monsters that suit the story; read_compendium lists them. Without them, the host picks one kind from the summary and the party's level.", items: { type: "object", properties: { id: { type: "string", description: "Stat block id or name, such as goblin-warrior." }, count: { type: "number", description: "How many." } }, required: ["id"], additionalProperties: false } },
        exactMonsters: { type: "boolean", description: "True only when the GM asked for exactly these monsters. Otherwise the fight is played out against the party first, and one that goes badly comes back with fair numbers to use instead." },
        partyActorIds: { type: "array", description: "Characters who take part. Leave it out for the whole party; pass an empty array for none.", items: { type: "string" } },
        mapPrompt: { type: "string", description: "What the top-down battle map shows: terrain, cover, entrances, light, and open ground on both sides of the main feature." },
        generateArt: { type: "boolean", description: "Paint the map and the monsters. In the agent panel this is on unless you turn it off." },
        objectives: { type: "array", description: "What the party can achieve.", items: { type: "string" } },
        sceneName: { type: "string", description: "Optional companion scene name." },
        sceneWidth: { type: "number", description: "Optional companion scene width in tabletop units." },
        sceneHeight: { type: "number", description: "Optional companion scene height in tabletop units." },
        gridSize: { type: "number", description: "Optional companion scene grid size in tabletop units." },
      }, required: ["name", "summary"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput | ToolErrorOutput> {
        return draftWholeEncounter(context, isRecord(input) ? input : {});
      },
    },
    {
      name: "draft_journal_entry",
      description: "Draft a pending journal-entry proposal for GM approval.",
      requiredPermissions: ["ai.proposeChanges", "journal.create"],
      parameters: { type: "object", properties: { title: { type: "string", description: "Journal entry title." }, body: { type: "string", description: "Journal entry body." }, visibility: { type: "string", description: "Who can read the journal entry after approval.", enum: ["public", "gm_only"] }, tags: { type: "array", description: "Optional journal tags.", items: { type: "string" } } }, required: ["title", "body"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput> {
        const request = isRecord(input) ? input : {};
        const title = stringFromRecord(request, "title") ?? "AI Draft Journal";
        const body = stringFromRecord(request, "body") ?? "AI drafted journal entry.";
        const visibility = visibilityFromRecord(request, "visibility", "gm_only");
        const tags = stringArrayFromRecord(request, "tags");
        const journal = createTimestamped("jnl", { campaignId: context.campaignId, title, body, visibility, visibleToUserIds: [], visibleToActorIds: [], tags: tags.length > 0 ? tags : ["ai"], createdBy: context.userId, updatedBy: context.userId }) satisfies JournalEntry;
        const proposalId = await context.createProposal({ title: `Journal: ${title}`, summary: body.slice(0, 240), changes: [{ entity: "journal", action: "create", data: journal }] });
        return { proposalId, title: `Journal: ${title}`, changeCount: 1 };
      },
    },
    {
      name: "draft_scene",
      description: "Draft a pending scene proposal for GM approval.",
      requiredPermissions: ["ai.proposeChanges", "scene.create"],
      parameters: { type: "object", properties: { name: { type: "string", description: "Scene name." }, width: { type: "number", description: DRAFT_SCENE_WIDTH_DESCRIPTION }, height: { type: "number", description: DRAFT_SCENE_HEIGHT_DESCRIPTION }, gridSize: { type: "number", description: DRAFT_SCENE_GRID_SIZE_DESCRIPTION } }, required: ["name"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput> {
        const request = isRecord(input) ? input : {};
        const name = stringFromRecord(request, "name") ?? "AI Draft Scene";
        const width = numberFromRecord(request, "width", 100, 10000) ?? 1200;
        const height = numberFromRecord(request, "height", 100, 10000) ?? 800;
        const gridSize = numberFromRecord(request, "gridSize", 10, 200) ?? 50;
        const scene = createTimestamped("scn", { campaignId: context.campaignId, name, width, height, gridType: "square" as const, gridSize, active: false, sortOrder: context.state.scenes.filter((item) => item.campaignId === context.campaignId).length, fog: [], fogHistory: [], walls: [], lights: [], annotations: [], metadata: { source: "ai_tool" } }) satisfies Scene;
        const proposalId = await context.createProposal({ title: `Scene: ${name}`, summary: `Create scene ${name}.`, changes: [{ entity: "scene", action: "create", data: scene }] });
        return { proposalId, title: `Scene: ${name}`, changeCount: 1, sceneId: scene.id };
      },
    },
    {
      name: "draft_token_update",
      description: "Draft a pending token update proposal for GM approval.",
      requiredPermissions: ["ai.proposeChanges", "token.update"],
      parameters: { type: "object", properties: { tokenId: { type: "string", description: "Token id to update." }, name: { type: "string", description: "Optional new token name." }, x: { type: "number", description: "Optional x position." }, y: { type: "number", description: "Optional y position." }, layer: { type: "string", description: "Optional token layer.", enum: ["map", "player", "gm"] }, hidden: { type: "boolean", description: "Optional hidden flag." }, disposition: { type: "string", description: "Optional token disposition.", enum: ["friendly", "neutral", "hostile"] } }, required: ["tokenId"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const tokenId = stringFromRecord(request, "tokenId");
        const token = tokenId ? tokenForCampaign(context, tokenId) : undefined;
        if (!tokenId || !token) return toolError("not_found", { entity: "token", id: tokenId ?? "" });
        const scene = context.state.scenes.find((item) => item.id === token.sceneId);
        const data: Record<string, unknown> = {};
        const name = stringFromRecord(request, "name");
        if (name) data.name = name;
        const x = numberFromRecord(request, "x", 0, scene?.width ?? 10000);
        const y = numberFromRecord(request, "y", 0, scene?.height ?? 10000);
        if (x !== undefined) data.x = x;
        if (y !== undefined) data.y = y;
        const layer = enumStringFromRecord(request, "layer", ["map", "player", "gm"]);
        if (layer) data.layer = layer;
        const hidden = booleanFromRecord(request, "hidden");
        if (hidden !== undefined) data.hidden = hidden;
        const disposition = enumStringFromRecord(request, "disposition", ["friendly", "neutral", "hostile"]);
        if (disposition) data.disposition = disposition;
        if (Object.keys(data).length === 0) return toolError("empty_change", { entity: "token", id: token.id });
        const proposalId = await context.createProposal({ title: `Token: ${token.name}`, summary: `Update token ${token.name}.`, changes: [{ entity: "token", action: "update", id: token.id, data }] });
        return { proposalId, title: `Token: ${token.name}`, changeCount: 1 };
      },
    },
    {
      name: "place_tokens",
      description: "Move tokens to cells of a scene, all in one proposal. Columns and rows are the numbers around the picture from look_at_scene. Tokens settle on the nearest free cell with solid ground.",
      requiredPermissions: ["ai.proposeChanges", "scene.update", "token.update"],
      parameters: { type: "object", properties: {
        sceneId: { type: "string", description: "Scene the tokens are on. Defaults to the active scene." },
        placements: { type: "array", description: "Where each token goes. The cell is the one its middle stands on.", items: { type: "object", properties: { tokenId: { type: "string", description: "Token id." }, column: { type: "number", description: "Column number." }, row: { type: "number", description: "Row number." }, allowHazard: { type: "boolean", description: "True for creatures that swim or fly over what others cannot stand on." } }, required: ["tokenId", "column", "row"], additionalProperties: false } },
      }, required: ["placements"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const scene = sceneForTool(context, stringFromRecord(request, "sceneId"));
        if (!scene) return toolError("not_found", { entity: "scene", id: stringFromRecord(request, "sceneId") ?? "active" });
        const placements = (Array.isArray(request.placements) ? request.placements : []).filter(isRecord).slice(0, maxPlacements);
        const standing = context.state.tokens.filter((token) => token.sceneId === scene.id && tokenLayer(token) !== "map");
        const moving = new Map<string, { token: Token; column: number; row: number; allowHazard: boolean }>();
        for (const placement of placements) {
          const tokenId = stringFromRecord(placement, "tokenId") ?? "";
          const token = standing.find((item) => item.id === tokenId);
          if (!token) return toolError("not_found", { entity: "token", id: tokenId });
          moving.set(token.id, { token, column: Math.floor(Number(placement.column)), row: Math.floor(Number(placement.row)), allowHazard: placement.allowHazard === true });
        }
        if (!moving.size) return toolError("empty_change", { entity: "token", id: "" });
        const reading = await mapReadingForScene(context, scene);
        const taken: Footprint[] = standing.filter((token) => !moving.has(token.id));
        const settled: string[] = [];
        const changes = [...moving.values()].map(({ token, column, row, allowHazard }): ProposalChange => {
          const center = markPoint(scene, { column, row });
          const wanted = { ...tokenCoordinatesFromGridCenter(scene, token.width, token.height, center.x, center.y), width: token.width, height: token.height };
          const spot = settleFootprint(scene, wanted, taken, reading, allowHazard);
          taken.push(spot);
          if (spot.x !== wanted.x || spot.y !== wanted.y) settled.push(token.name);
          return { entity: "token", action: "update", id: token.id, data: { x: spot.x, y: spot.y } };
        });
        const title = `Place tokens on ${scene.name}`;
        const proposalId = await context.createProposal({ title, summary: `Move ${changes.length} ${changes.length === 1 ? "token" : "tokens"} on ${scene.name}.`, changes });
        return { proposalId, title, changeCount: changes.length, sceneId: scene.id, ...(settled.length ? { movedToClearGround: settled } : {}) };
      },
    },
    {
      name: "draft_actor_token_roster",
      description: "Draft a pending proposal that creates character sheets, monster actors, and linked tokens directly on the target scene for GM approval.",
      requiredPermissions: ["ai.proposeChanges", "actor.create", "actor.update", "token.create"],
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short roster title." },
          summary: { type: "string", description: "GM-facing summary of the roster draft." },
          sceneId: { type: "string", description: "Target scene id; tokens are drafted directly into this scene." },
          generateArt: { type: "boolean", description: "When true, generate stored token/portrait art for new roster actors unless reusable art is found." },
          sourceAssetId: { type: "string", description: "Optional reference image asset id used as the visual style, composition, or sketch-layout source for generated roster art." },
          artQuality: { type: "string", description: "Requested roster art render quality.", enum: ["auto", "low", "medium", "high"] },
          artOutputFormat: { type: "string", description: "Requested roster art raster output format.", enum: ["png", "jpeg", "webp"] },
          actors: { type: "array", description: "Actors to create or reuse. To place an existing party member, pass actorId or existingActorId with token settings; otherwise exact-name matches for existing character actors are reused unless createNew is true. Each new actor may include ref, name, systemId, templateId, threatId, data, type, ownerUserId, and optional token settings. Give each token a column and row as numbered in look_at_scene, or x/y or centerX/centerY as desired grid-cell centers; token width/height values 1-8 are interpreted as grid-cell footprints. A token without a position stands with its side. Nobody is placed on another creature, in water, over a drop or inside a wall unless token.allowHazard is true, for creatures that swim or fly.", items: { type: "object", additionalProperties: true } },
        },
        required: ["actors"],
        additionalProperties: false,
      },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const draft = await draftActorTokenRosterChanges(context, request);
        if (isToolErrorOutput(draft)) return draft;
        const proposalTitle = `Roster: ${draft.title}`;
        const proposalId = await context.createProposal({ title: proposalTitle, summary: draft.summary, changes: draft.changes });
        return { proposalId, title: proposalTitle, changeCount: draft.changes.length, sceneId: draft.sceneId, actorCount: draft.actorCount, reusedActorCount: draft.reusedActorCount, tokenCount: draft.tokenCount, itemCount: draft.itemCount, sourceAssetId: stringFromRecord(request, "sourceAssetId"), ...(draft.missingArt.length ? { missingArt: draft.missingArt, artProblem: draft.artProblem } : {}), ...(draft.movedToClearGround.length ? { movedToClearGround: draft.movedToClearGround } : {}) };
      },
    },
    {
      name: "generate_map_asset",
      description: "Generate a map image asset and draft a pending proposal that stores it and applies it to the target scene background when a scene is available. Use asset-library-only output only when the user explicitly asks for a detached/library asset.",
      requiredPermissions: ["ai.proposeChanges", "scene.update"],
      parameters: { type: "object", properties: { prompt: { type: "string", description: "Visual prompt for the generated battlemap." }, name: { type: "string", description: "Asset and proposal display name." }, sceneId: { type: "string", description: "Scene id that should receive this generated map as its background. In the agent panel this defaults to the selected scene when available." }, proposalId: { type: "string", description: "Pending proposal that creates the scene which should receive this map. The map joins that proposal instead of a new one." }, sourceAssetId: { type: "string", description: "Optional reference image asset id used as the visual style, composition, or sketch-layout source for the generated map." }, size: { type: "string", description: GENERATED_MAP_SIZE_DESCRIPTION, enum: ["auto", "1024x1024", "1536x1024", "1024x1536", "2048x2048", "2048x1152"] }, quality: { type: "string", description: "Requested render quality.", enum: ["auto", "low", "medium", "high"] }, outputFormat: { type: "string", description: "Requested raster output format.", enum: ["png", "jpeg", "webp"] } }, required: ["prompt"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const prompt = stringFromRecord(request, "prompt");
        if (!prompt) return toolError("invalid_tool_input", { message: "Prompt is required." });
        const draftId = stringFromRecord(request, "proposalId");
        const drafted = draftId ? draftedScene(context, draftId) : undefined;
        if (draftId && !drafted) return toolError("not_found", { entity: "proposal", id: draftId });
        const sceneId = drafted?.id ?? stringFromRecord(request, "sceneId");
        const targetScene = () => context.state.scenes.find((item) => item.id === sceneId && item.campaignId === context.campaignId);
        let scene: Scene | undefined = sceneId ? targetScene() : undefined;
        if (sceneId && !scene && !drafted) return toolError("not_found", { entity: "scene", id: sceneId });
        const sourceAssetId = stringFromRecord(request, "sourceAssetId");
        const sourceAsset = sourceAssetId ? imageAssetForCampaign(context, sourceAssetId) : undefined;
        if (sourceAssetId && !sourceAsset) return toolError("not_found", { entity: "asset", id: sourceAssetId });
        const sourceImageUrl = sourceAsset ? await sourceImageUrlForInternalAgent(context, sourceAsset) : undefined;
        if (isToolErrorOutput(sourceImageUrl)) return sourceImageUrl;
        const name = stringFromRecord(request, "name") ?? `${drafted?.name ?? scene?.name ?? "AI"} Generated Map`;
        const generated = await context.generateImageAsset({ kind: "map", prompt: gridlessMapGenerationPrompt(prompt), name, folder: "maps/generated", tags: ["ai", "generated", "map"], size: enumStringFromRecord(request, "size", ["auto", "1024x1024", "1536x1024", "1024x1536", "2048x2048", "2048x1152"]), quality: enumStringFromRecord(request, "quality", ["auto", "low", "medium", "high"]), outputFormat: enumStringFromRecord(request, "outputFormat", ["png", "jpeg", "webp"]), sourceImageUrl, sourceImageMimeType: sourceAsset?.mimeType });
        if (isToolErrorOutput(generated)) return generated;
        if (!isGeneratedImageAssetToolOutput(generated)) return toolError("image_generation_failed", { message: "Generated image asset output was invalid." });
        // Look at the finished map before anyone is put on it.
        const lookedAt = targetScene() ?? drafted;
        const reading = lookedAt && await mapReadingForScene(context, lookedAt, generated.asset);
        const changes: ProposalChange[] = [{ entity: "asset", action: "create", data: { ...generated.asset } }];
        const background = (target: Pick<Scene, "id" | "metadata">) => ({ backgroundAssetId: generated.asset.id, metadata: { ...target.metadata, generatedBackgroundAssetId: generated.asset.id, generatedBackgroundPrompt: generated.sourcePrompt, generatedBackgroundAppliedToSceneId: target.id, ...(reading ? { mapReading: reading } : {}) } });
        const result = { assetId: generated.asset.id, sceneId, sourceAssetId: sourceAsset?.id, provider: generated.provider, model: generated.model, revisedPrompt: generated.revisedPrompt, ...(reading ? { mapSquares: reading.rows } : {}) };
        // Painting takes a while. Someone may have edited, applied or rejected the draft meanwhile, or painted its monsters.
        if (draftId && context.reviseProposal) {
          const revised = await context.reviseProposal({
            proposalId: draftId,
            changes: (current) => {
              const draftedTokens = current.filter((change) => change.entity === "token" && change.action === "create" && change.data.sceneId === sceneId).map((change) => change.data as unknown as Token);
              const settled = new Map(reading && drafted ? settleTokens(drafted, draftedTokens, reading).map((token) => [token.id, token]) : []);
              return [...changes, ...current.map((change) => {
                if (change.action !== "create") return change;
                if (change.entity === "scene" && change.data.id === sceneId) return { ...change, data: { ...change.data, ...background(change.data as unknown as Scene) } };
                const token = change.entity === "token" ? settled.get(String(change.data.id)) : undefined;
                return token ? { ...change, data: { ...change.data, x: token.x, y: token.y } } : change;
              })];
            },
          });
          if (!isToolErrorOutput(revised)) return { proposalId: draftId, title: context.state.proposals.find((item) => item.id === draftId)?.title ?? name, changeCount: 1, ...result };
          if (revised.error !== "proposal_not_pending") return revised;
        }
        // An approved draft can no longer change, but it may not be applied yet. Its
        // map waits as its own proposal and still knows which scene it is for.
        const current = draftId ? context.state.proposals.find((item) => item.id === draftId && item.campaignId === context.campaignId) : undefined;
        if (sceneId) scene = targetScene() ?? (current?.status === "approved" ? drafted : undefined);
        if (scene) changes.push({ entity: "scene", action: "update", id: scene.id, data: background(scene) });
        const movedTokens: string[] = [];
        // A new map can put a river under someone, so they step aside. During a fight their place matters, so they stay.
        if (scene && reading && context.permissions.includes("token.update") && !sceneHasFight(context, scene.id)) {
          const standing = context.state.tokens.filter((token) => token.sceneId === scene!.id && tokenLayer(token) !== "map");
          const stranded = standing.filter((token) => groundUnder(scene!, reading, token) !== "clear");
          for (const token of settleTokens(scene, stranded, reading, standing.filter((item) => !stranded.includes(item)))) {
            changes.push({ entity: "token", action: "update", id: token.id, data: { x: token.x, y: token.y } });
            movedTokens.push(token.name);
          }
        }
        const title = `Generated map: ${name}`;
        const proposalId = await context.createProposal({ title, summary: generated.revisedPrompt ?? prompt, changes });
        return { proposalId, title, changeCount: changes.length, ...result, sceneId: scene?.id, ...(movedTokens.length ? { movedToClearGround: movedTokens } : {}) };
      },
    },
    {
      name: "generate_token_asset",
      description: "Generate token art and draft a pending proposal that stores it and applies it to the target token plus its linked actor when those targets are available. For new actor/token batches, prefer draft_actor_token_roster with generateArt enabled.",
      requiredPermissions: ["ai.proposeChanges", "token.update"],
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string", description: "Visual prompt for the generated token art. Leave it out with a threatId to paint the creature as its stat block describes it." },
          name: { type: "string", description: "Asset and proposal display name." },
          tokenId: { type: "string", description: "Token id that should receive this generated art. In the agent panel this defaults to the selected token when available, and the linked actor is updated too." },
          proposalId: { type: "string", description: "Drafted encounter whose creatures should receive this art. Use it with threatId." },
          threatId: { type: "string", description: "Which kind of creature in that draft the art shows. All of them share it." },
          sourceAssetId: { type: "string", description: "Optional reference image asset id used as the visual style, composition, or sketch-layout source for the generated token art." },
          reuseKey: { type: "string", description: "Optional stable creature or character art reuse key. Matching generated token art is reused before creating new art." },
          reuseExisting: { type: "boolean", description: "When false, always generate new art even if reusable art exists." },
          size: { type: "string", description: "Requested output size.", enum: ["auto", "1024x1024", "2048x2048"] },
          quality: { type: "string", description: "Requested render quality.", enum: ["auto", "low", "medium", "high"] },
          outputFormat: { type: "string", description: "Requested raster output format.", enum: ["png", "jpeg", "webp"] },
        },
        required: [],
        additionalProperties: false,
      },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const prompt = stringFromRecord(request, "prompt");
        const draftId = stringFromRecord(request, "proposalId");
        if (!prompt && !draftId) return toolError("invalid_tool_input", { message: "Prompt is required." });
        if (draftId || !prompt) return paintDraftedCreature(context, request, prompt, draftId ?? "");
        const tokenId = stringFromRecord(request, "tokenId");
        const token = tokenId ? tokenForCampaign(context, tokenId) : undefined;
        if (tokenId && !token) return toolError("not_found", { entity: "token", id: tokenId });
        const actor = token?.actorId ? context.state.actors.find((item) => item.id === token.actorId && item.campaignId === context.campaignId) : undefined;
        const sourceAssetId = stringFromRecord(request, "sourceAssetId");
        const sourceAsset = sourceAssetId ? imageAssetForCampaign(context, sourceAssetId) : undefined;
        if (sourceAssetId && !sourceAsset) return toolError("not_found", { entity: "asset", id: sourceAssetId });
        const sourceImageUrl = sourceAsset ? await sourceImageUrlForInternalAgent(context, sourceAsset) : undefined;
        if (isToolErrorOutput(sourceImageUrl)) return sourceImageUrl;
        const name = stringFromRecord(request, "name") ?? `${token?.name ?? "AI"} Generated Token`;
        const reuseKey = tokenArtReuseKeyForRequest(request, token, actor);
        const reuseExisting = booleanFromRecord(request, "reuseExisting") ?? true;
        const reusedAsset = reuseExisting && reuseKey ? reusableTokenArtAsset(context, reuseKey) : undefined;
        if (reusedAsset) {
          const changes: ProposalChange[] = [];
          if (token) changes.push({ entity: "token", action: "update", id: token.id, data: { imageAssetId: reusedAsset.id } });
          if (actor) changes.push({ entity: "actor", action: "update", id: actor.id, data: { imageAssetId: reusedAsset.id } });
          if (changes.length === 0) return toolError("invalid_tool_input", { message: "tokenId is required when reusing token art." });
          const title = `Reuse token art: ${name}`;
          const proposalId = await context.createProposal({ title, summary: `Reuse stored generated token art ${reusedAsset.name}.`, changes });
          return { proposalId, title, changeCount: changes.length, assetId: reusedAsset.id, reusedAssetId: reusedAsset.id, tokenId: token?.id, actorId: actor?.id };
        }
        const generated = await context.generateImageAsset({ kind: "token", prompt, name, folder: actor && actorIsAdversary(actor, token) ? "tokens/adversaries" : "tokens/generated", tags: tokenArtAssetTags(actor, token, reuseKey), size: enumStringFromRecord(request, "size", ["auto", "1024x1024", "2048x2048"]), quality: enumStringFromRecord(request, "quality", ["auto", "low", "medium", "high"]), outputFormat: enumStringFromRecord(request, "outputFormat", ["png", "jpeg", "webp"]), sourceImageUrl, sourceImageMimeType: sourceAsset?.mimeType });
        if (isToolErrorOutput(generated)) return generated;
        if (!isGeneratedImageAssetToolOutput(generated)) return toolError("image_generation_failed", { message: "Generated image asset output was invalid." });
        const changes: ProposalChange[] = [{ entity: "asset", action: "create", data: { ...generated.asset } }];
        if (token) {
          changes.push({ entity: "token", action: "update", id: token.id, data: { imageAssetId: generated.asset.id } });
        }
        if (actor) {
          changes.push({ entity: "actor", action: "update", id: actor.id, data: { imageAssetId: generated.asset.id } });
        }
        const title = `Generated token: ${name}`;
        const proposalId = await context.createProposal({ title, summary: generated.revisedPrompt ?? prompt, changes });
        return { proposalId, title, changeCount: changes.length, assetId: generated.asset.id, tokenId: token?.id, actorId: actor?.id, sourceAssetId: sourceAsset?.id, provider: generated.provider, model: generated.model, revisedPrompt: generated.revisedPrompt };
      },
    },
    {
      name: "modify_asset_image",
      description: "Generate a new image asset using an existing campaign image asset as the visual reference, then draft a pending proposal to store the result and apply it to the same scene background, selected token, and linked actor when those targets match. Use asset_only only when the user explicitly asks for a detached/library edit.",
      requiredPermissions: ["ai.proposeChanges", "scene.update", "token.update", "actor.update"],
      parameters: {
        type: "object",
        properties: {
          assetId: { type: "string", description: "Source image asset id. Defaults to the selected asset in the in-app agent panel when available." },
          prompt: { type: "string", description: "Edit instructions for the source image." },
          name: { type: "string", description: "Generated asset and proposal display name." },
          sceneId: { type: "string", description: "Scene id to check for source-asset usage. If its background uses the source asset, the proposal updates that background to the generated asset." },
          tokenId: { type: "string", description: "Token id to update with the generated asset. The linked actor image is updated too when present." },
          kind: { type: "string", description: "Generated asset kind.", enum: ["map", "token"] },
          applyTo: { type: "string", description: "Use same_usage by default so generated edits apply to matching scene/token/actor targets. Use asset_only only for explicit detached/library edits.", enum: ["same_usage", "asset_only"] },
          size: { type: "string", description: "Requested output size.", enum: ["auto", "1024x1024", "1536x1024", "1024x1536", "2048x2048", "2048x1152"] },
          quality: { type: "string", description: "Requested render quality.", enum: ["auto", "low", "medium", "high"] },
          outputFormat: { type: "string", description: "Requested raster output format.", enum: ["png", "jpeg", "webp"] },
        },
        required: ["prompt"],
        additionalProperties: false,
      },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const prompt = stringFromRecord(request, "prompt");
        if (!prompt) return toolError("invalid_tool_input", { message: "Prompt is required." });
        const tokenId = stringFromRecord(request, "tokenId");
        const token = tokenId ? tokenForCampaign(context, tokenId) : undefined;
        if (tokenId && !token) return toolError("not_found", { entity: "token", id: tokenId });
        const sceneId = stringFromRecord(request, "sceneId");
        const scene = sceneId ? context.state.scenes.find((item) => item.id === sceneId && item.campaignId === context.campaignId) : token ? context.state.scenes.find((item) => item.id === token.sceneId && item.campaignId === context.campaignId) : context.state.scenes.find((item) => item.campaignId === context.campaignId && item.active);
        if (sceneId && !scene) return toolError("not_found", { entity: "scene", id: sceneId });
        const sourceAssetId = stringFromRecord(request, "assetId") ?? token?.imageAssetId ?? scene?.backgroundAssetId;
        const sourceAsset = sourceAssetId ? imageAssetForCampaign(context, sourceAssetId) : undefined;
        if (!sourceAssetId || !sourceAsset) return toolError("not_found", { entity: "asset", id: sourceAssetId ?? "" });
        const actor = token?.actorId ? context.state.actors.find((item) => item.id === token.actorId && item.campaignId === context.campaignId) : undefined;
        const kind = (enumStringFromRecord(request, "kind", ["map", "token"]) ?? inferredSourceAssetKind(sourceAsset, scene)) as "map" | "token";
        const applyTo = enumStringFromRecord(request, "applyTo", ["same_usage", "asset_only"]) ?? "same_usage";
        const name = stringFromRecord(request, "name") ?? `${sourceAsset.name} AI Edit`;
        const sourceImageUrl = await sourceImageUrlForInternalAgent(context, sourceAsset);
        if (isToolErrorOutput(sourceImageUrl)) return sourceImageUrl;
        const generated = await context.generateImageAsset({ kind, prompt: `Modify this source image: ${prompt}`, name, folder: normalizeAssetFolder(sourceAsset.folder) ?? (kind === "map" ? "maps/generated" : "tokens/generated"), tags: normalizeAssetTags([...(sourceAsset.tags ?? []), "ai", "generated", "asset-edit", kind, `source:${sourceAsset.id}`]), size: enumStringFromRecord(request, "size", ["auto", "1024x1024", "1536x1024", "1024x1536", "2048x2048", "2048x1152"]), quality: enumStringFromRecord(request, "quality", ["auto", "low", "medium", "high"]), outputFormat: enumStringFromRecord(request, "outputFormat", ["png", "jpeg", "webp"]), sourceImageUrl, sourceImageMimeType: sourceAsset.mimeType });
        if (isToolErrorOutput(generated)) return generated;
        if (!isGeneratedImageAssetToolOutput(generated)) return toolError("image_generation_failed", { message: "Generated image asset output was invalid." });
        const changes: ProposalChange[] = [{ entity: "asset", action: "create", data: { ...generated.asset } }];
        if (applyTo === "same_usage" && scene?.backgroundAssetId === sourceAsset.id) {
          changes.push({ entity: "scene", action: "update", id: scene.id, data: { backgroundAssetId: generated.asset.id, metadata: { ...scene.metadata, modifiedBackgroundSourceAssetId: sourceAsset.id, modifiedBackgroundAssetId: generated.asset.id, modifiedBackgroundPrompt: generated.sourcePrompt } } });
        }
        if (applyTo === "same_usage" && token) {
          changes.push({ entity: "token", action: "update", id: token.id, data: { imageAssetId: generated.asset.id } });
          if (actor && (actor.imageAssetId === sourceAsset.id || token.imageAssetId === sourceAsset.id)) {
            changes.push({ entity: "actor", action: "update", id: actor.id, data: { imageAssetId: generated.asset.id } });
          }
        }
        const title = `Modified asset: ${name}`;
        const proposalId = await context.createProposal({ title, summary: generated.revisedPrompt ?? prompt, changes });
        return { proposalId, title, changeCount: changes.length, assetId: generated.asset.id, sourceAssetId: sourceAsset.id, sceneId: scene?.id, tokenId: token?.id, actorId: actor?.id, provider: generated.provider, model: generated.model, revisedPrompt: generated.revisedPrompt };
      },
    },
    {
      name: "draft_actor_update",
      description: "Draft a pending actor update proposal for GM approval.",
      requiredPermissions: ["ai.proposeChanges", "actor.update"],
      parameters: { type: "object", properties: { actorId: { type: "string", description: "Actor id to update." }, name: { type: "string", description: "Optional new actor name." }, data: { type: "object", description: "Optional actor data patch.", additionalProperties: true } }, required: ["actorId"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ProposalToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const actorId = stringFromRecord(request, "actorId");
        const actor = actorId ? context.state.actors.find((item) => item.id === actorId && item.campaignId === context.campaignId) : undefined;
        if (!actorId || !actor) return toolError("not_found", { entity: "actor", id: actorId ?? "" });
        const data: Record<string, unknown> = {};
        const name = stringFromRecord(request, "name");
        if (name) data.name = name;
        const actorData = recordFromRecord(request, "data");
        if (actorData) data.data = { ...actor.data, ...actorData };
        if (Object.keys(data).length === 0) return toolError("empty_change", { entity: "actor", id: actor.id });
        const proposalId = await context.createProposal({ title: `Actor: ${actor.name}`, summary: `Update actor ${actor.name}.`, changes: [{ entity: "actor", action: "update", id: actor.id, data }] });
        return { proposalId, title: `Actor: ${actor.name}`, changeCount: 1 };
      },
    },
    {
      name: "create_memory",
      description: "Save a campaign memory fact. It awaits GM approval unless the host returns autoApproved true.",
      requiredPermissions: ["ai.proposeChanges"],
      parameters: { type: "object", properties: { text: { type: "string", description: "Durable campaign fact to remember." }, visibility: { type: "string", description: "Who can read the memory after approval.", enum: ["public", "gm_only"] }, sourceIds: { type: "array", description: "Optional source ids that support this fact.", items: { type: "string" } } }, required: ["text"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<MemoryToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const text = stringFromRecord(request, "text");
        if (!text) return toolError("invalid_tool_input", { message: "Memory text is required." });
        const visibility = visibilityFromRecord(request, "visibility", "gm_only");
        const sourceIds = stringArrayFromRecord(request, "sourceIds");
        const memoryId = await context.createMemory({ text, visibility, sourceIds });
        return { memoryId, visibility };
      },
    },
    {
      name: "search_memory",
      description: "Search approved campaign memory visible to the caller.",
      requiredPermissions: ["ai.readPublicMemory"],
      parameters: { type: "object", properties: { query: { type: "string", description: "Text to search for in approved campaign memory." }, visibility: { type: "string", description: "Memory visibility scope to search.", enum: ["public", "gm_only", "any"] }, limit: { type: "number", description: "Maximum memory facts to return, from 1 to 10." } }, required: ["query"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<MemorySearchToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const query = stringFromRecord(request, "query") ?? "";
        const requestedVisibility = enumStringFromRecord(request, "visibility", ["public", "gm_only", "any"] as const) ?? "public";
        const canReadGm = context.permissions.includes("ai.readGmMemory");
        if ((requestedVisibility === "gm_only" || requestedVisibility === "any") && !canReadGm) return missingPermissionToolOutput("ai.readGmMemory");
        const limit = numberFromRecord(request, "limit", 1, 10) ?? 5;
        const normalizedQuery = query.toLocaleLowerCase();
        const memories = context.state.aiMemory
          .filter((memory) => memory.campaignId === context.campaignId && aiMemoryFactStatus(memory) === "approved")
          .filter((memory) => {
            if (requestedVisibility === "public") return memory.visibility === "public";
            if (requestedVisibility === "gm_only") return memory.visibility === "gm_only";
            return memory.visibility === "public" || memory.visibility === "gm_only";
          })
          .filter((memory) => memory.text.toLocaleLowerCase().includes(normalizedQuery) || memory.sourceIds.some((sourceId) => sourceId.toLocaleLowerCase().includes(normalizedQuery)))
          .slice(0, limit)
          .map((memory) => ({ id: memory.id, text: memory.text, visibility: memory.visibility, sourceIds: memory.sourceIds, approvedByUserId: memory.approvedByUserId, createdAt: memory.createdAt, updatedAt: memory.updatedAt }));
        return { query, visibility: requestedVisibility, count: memories.length, memories };
      },
    },
    {
      name: "read_chat",
      description: "Read bounded chat messages visible to the caller without posting messages or exposing hidden whispers.",
      requiredPermissions: ["chat.read"],
      parameters: { type: "object", properties: { query: { type: "string", description: "Optional text to search in visible chat bodies." }, sceneId: { type: "string", description: "Optional scene id to restrict chat results." }, visibility: { type: "string", description: "Visibility scope to search.", enum: ["public", "gm_only", "whisper", "any"] }, limit: { type: "number", description: "Maximum messages to return, from 1 to 20." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ChatReadToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const query = stringFromRecord(request, "query") ?? "";
        const sceneId = stringFromRecord(request, "sceneId");
        const requestedVisibility = enumStringFromRecord(request, "visibility", ["public", "gm_only", "whisper", "any"] as const) ?? "public";
        const limit = numberFromRecord(request, "limit", 1, 20) ?? 10;
        if (sceneId && !context.state.scenes.some((scene) => scene.campaignId === context.campaignId && scene.id === sceneId)) return toolError("not_found", { entity: "scene", id: sceneId });
        const normalizedQuery = query.toLocaleLowerCase();
        const visibilityStore = { state: context.state, save: () => undefined, replace: () => undefined } satisfies StateStore;
        const messages = context.state.chat
          .filter((message) => message.campaignId === context.campaignId)
          .filter((message) => canReadChatMessage(visibilityStore, context.userId, message))
          .filter((message) => !sceneId || message.sceneId === sceneId)
          .filter((message) => requestedVisibility === "any" || message.visibility === requestedVisibility)
          .filter((message) => !normalizedQuery || message.body.toLocaleLowerCase().includes(normalizedQuery))
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))
          .slice(0, limit)
          .map((message) => ({ id: message.id, sceneId: message.sceneId, userId: message.userId, type: message.type, body: message.body, visibility: message.visibility, recipientUserIds: message.visibility === "whisper" ? message.recipientUserIds : [], rollId: message.rollId, createdAt: message.createdAt, updatedAt: message.updatedAt }));
        return { query, sceneId, visibility: requestedVisibility, count: messages.length, messages };
      },
    },
    {
      name: "read_roll",
      description: "Read bounded dice roll history visible to the caller without rolling dice or posting chat.",
      requiredPermissions: ["chat.read"],
      parameters: { type: "object", properties: { query: { type: "string", description: "Optional text to search in roll formula, label, or linked visible chat body." }, visibility: { type: "string", description: "Visibility scope to search.", enum: ["public", "gm_only", "whisper", "any"] }, limit: { type: "number", description: "Maximum rolls to return, from 1 to 20." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<RollReadToolOutput> {
        const request = isRecord(input) ? input : {};
        const query = stringFromRecord(request, "query") ?? "";
        const requestedVisibility = enumStringFromRecord(request, "visibility", ["public", "gm_only", "whisper", "any"] as const) ?? "public";
        const limit = numberFromRecord(request, "limit", 1, 20) ?? 10;
        const normalizedQuery = query.toLocaleLowerCase();
        const visibilityStore = { state: context.state, save: () => undefined, replace: () => undefined } satisfies StateStore;
        const rolls = context.state.rolls
          .filter((roll) => roll.campaignId === context.campaignId)
          .map((roll) => ({ roll, message: context.state.chat.find((message) => message.rollId === roll.id && message.campaignId === roll.campaignId) }))
          .filter(({ roll, message }) => canReadDiceRoll(visibilityStore, context.userId, roll, message))
          .filter(({ roll }) => requestedVisibility === "any" || roll.visibility === requestedVisibility)
          .filter(({ roll, message }) => {
            if (!normalizedQuery) return true;
            return roll.formula.toLocaleLowerCase().includes(normalizedQuery) || (roll.label?.toLocaleLowerCase().includes(normalizedQuery) ?? false) || (message?.body.toLocaleLowerCase().includes(normalizedQuery) ?? false);
          })
          .sort((left, right) => right.roll.createdAt.localeCompare(left.roll.createdAt) || right.roll.id.localeCompare(left.roll.id))
          .slice(0, limit)
          .map(({ roll, message }) => ({ id: roll.id, userId: roll.userId, formula: roll.formula, label: roll.label, visibility: roll.visibility, total: roll.total, termCount: roll.terms.length, messageId: message?.id, messageBody: message?.body, createdAt: roll.createdAt, updatedAt: roll.updatedAt }));
        return { query, visibility: requestedVisibility, count: rolls.length, rolls };
      },
    },
    {
      name: "read_journal",
      description: "Read campaign journal entries visible to the caller without creating or changing entries.",
      requiredPermissions: ["journal.read"],
      parameters: { type: "object", properties: { query: { type: "string", description: "Optional text to search for in visible journal title, body, or tags." }, visibility: { type: "string", description: "Journal visibility scope to search.", enum: ["public", "gm_only", "any"] }, limit: { type: "number", description: "Maximum journal entries to return, from 1 to 10." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<JournalReadToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const query = stringFromRecord(request, "query") ?? "";
        const requestedVisibility = enumStringFromRecord(request, "visibility", ["public", "gm_only", "any"] as const) ?? "public";
        const canReadSecret = context.permissions.includes("journal.readSecret");
        if (requestedVisibility === "gm_only" && !canReadSecret) return missingPermissionToolOutput("journal.readSecret");
        const limit = numberFromRecord(request, "limit", 1, 10) ?? 5;
        const normalizedQuery = query.toLocaleLowerCase();
        const visibilityStore = readOnlyToolStore(context);
        const entries = context.state.journals
          .filter((journal) => journal.campaignId === context.campaignId)
          .filter((journal) => canReadJournalEntry(visibilityStore, context.userId, journal))
          .filter((journal) => {
            if (requestedVisibility === "public") return journal.visibility !== "gm_only";
            if (requestedVisibility === "gm_only") return journal.visibility === "gm_only";
            return true;
          })
          .filter((journal) => {
            if (!normalizedQuery) return true;
            return journal.title.toLocaleLowerCase().includes(normalizedQuery) || journal.body.toLocaleLowerCase().includes(normalizedQuery) || journal.tags.some((tag) => tag.toLocaleLowerCase().includes(normalizedQuery));
          })
          .slice(0, limit)
          .map((journal) => ({ id: journal.id, title: journal.title, body: journal.body, visibility: journal.visibility, tags: journal.tags, revision: journal.revision ?? 1, canonStatus: journal.canonStatus ?? "draft", createdAt: journal.createdAt, updatedAt: journal.updatedAt }));
        return { query, visibility: requestedVisibility, count: entries.length, entries };
      },
    },
    {
      name: "read_board_state",
      description: "Read structured board state for the active or selected scene, including map metadata, grid, visible tokens, layers, fog, walls, lights, annotations, selected tokens, and active combat summary.",
      requiredPermissions: ["scene.read", "token.read"],
      parameters: { type: "object", properties: { sceneId: { type: "string", description: "Optional scene id to inspect. Defaults to the active campaign scene." }, selectedTokenIds: { type: "array", description: "Optional token ids currently selected by the user.", items: { type: "string" } } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<BoardStateToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const sceneId = stringFromRecord(request, "sceneId");
        const selectedTokenIds = stringArrayFromRecord(request, "selectedTokenIds");
        const visibilityStore = readOnlyToolStore(context);
        const readableScenes = readableScenesForUser(visibilityStore, context.userId, context.campaignId);
        const scene = sceneId ? readableScenes.find((item) => item.id === sceneId) : (readableScenes.find((item) => item.active) ?? readableScenes[0]);
        if (!scene) return toolError("not_found", { entity: "scene", id: sceneId ?? "active" });
        return readBoardStateToolOutput(context, scene, selectedTokenIds);
      },
    },
    {
      name: "capture_board_view",
      description: "Request a live web client screenshot of the current board for visual verification. Returns board_capture_unavailable when no matching client is connected.",
      requiredPermissions: ["scene.read"],
      parameters: { type: "object", properties: { sceneId: { type: "string", description: "Optional scene id to capture. Defaults to the active or selected board shown in the connected web client." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<AiBoardCaptureResult | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const sceneId = stringFromRecord(request, "sceneId");
        const visibilityStore = readOnlyToolStore(context);
        const readableScenes = readableScenesForUser(visibilityStore, context.userId, context.campaignId);
        const scene = sceneId ? readableScenes.find((item) => item.id === sceneId) : (readableScenes.find((item) => item.active) ?? readableScenes[0]);
        if (!scene) return toolError("not_found", { entity: "scene", id: sceneId ?? "active" });
        if (!context.captureBoardView) {
          return { status: "board_capture_unavailable", reason: "Board capture is not configured for this AI tool context.", sceneId: scene.id };
        }
        return context.captureBoardView({ sceneId: scene.id });
      },
    },
    {
      name: "look_at_scene",
      description: "See a scene: a picture of its map with numbered columns and rows and every token as a numbered ring, plus who each ring is, what they stand on, and who has no art. Works without a connected browser. Use it before placing anyone on a map and again when you are done.",
      requiredPermissions: ["scene.read", "token.read", "scene.update"],
      parameters: { type: "object", properties: { sceneId: { type: "string", description: "Scene to look at. Defaults to the active scene." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<Record<string, unknown> | ToolErrorOutput> {
        const sceneId = stringFromRecord(isRecord(input) ? input : {}, "sceneId");
        const scene = sceneForTool(context, sceneId);
        if (!scene) return toolError("not_found", { entity: "scene", id: sceneId ?? "active" });
        return lookAtScene(context, scene);
      },
    },
    {
      name: "read_scene",
      description: "Read safe scene structure visible to the caller, including map dimensions, grid, fog/wall/light counts, and bounded geometry samples.",
      requiredPermissions: ["scene.read"],
      parameters: { type: "object", properties: { sceneId: { type: "string", description: "Optional scene id to inspect. When omitted, returns visible scenes for the campaign." }, activeOnly: { type: "boolean", description: "When true, return only active scenes." }, limit: { type: "number", description: "Maximum scenes to return, from 1 to 10." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<SceneReadToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const sceneId = stringFromRecord(request, "sceneId");
        const activeOnly = booleanFromRecord(request, "activeOnly") ?? false;
        const limit = numberFromRecord(request, "limit", 1, 10) ?? 5;
        const visibilityStore = readOnlyToolStore(context);
        const readableScenes = readableScenesForUser(visibilityStore, context.userId, context.campaignId);
        if (sceneId && !readableScenes.some((scene) => scene.id === sceneId)) return toolError("not_found", { entity: "scene", id: sceneId });
        const scenes = readableScenes
          .filter((scene) => !sceneId || scene.id === sceneId)
          .filter((scene) => !activeOnly || scene.active)
          .sort((left, right) => Number(right.active) - Number(left.active) || left.sortOrder - right.sortOrder || left.name.localeCompare(right.name))
          .slice(0, limit)
          .map((scene) => ({
            id: scene.id,
            name: scene.name,
            active: scene.active,
            width: scene.width,
            height: scene.height,
            gridType: scene.gridType,
            gridSize: scene.gridSize,
            backgroundAssetId: scene.backgroundAssetId,
            fogRegionCount: scene.fog.length,
            wallCount: scene.walls.length,
            terrainWallCount: scene.walls.filter((wall) => wall.kind === "terrain").length,
            lightCount: scene.lights.length,
            fogSamples: scene.fog.slice(0, 5).map((fog) => ({ id: fog.id, shape: fog.shape ?? "circle", mode: fog.mode ?? "reveal", hidden: fog.hidden, x: fog.x, y: fog.y, radius: fog.radius, pointCount: fog.points?.length ?? 0 })),
            wallSamples: scene.walls.slice(0, 5).map((wall) => ({ id: wall.id, kind: wall.kind ?? "wall", x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2, blocksVision: wall.blocksVision, blocksMovement: wall.blocksMovement ?? wall.kind !== "terrain" })),
            lightSamples: scene.lights.slice(0, 5).map((light) => ({ id: light.id, x: light.x, y: light.y, radius: light.radius, brightRadius: light.brightRadius, dimRadius: light.dimRadius, color: light.color, intensity: light.intensity })),
            createdAt: scene.createdAt,
            updatedAt: scene.updatedAt,
          }));
        return { sceneId, activeOnly, count: scenes.length, scenes };
      },
    },
    {
      name: "read_token",
      description: "Read bounded visible token placement metadata for the caller without changing token, actor, or scene state.",
      requiredPermissions: ["token.read"],
      parameters: { type: "object", properties: { tokenId: { type: "string", description: "Optional visible token id to inspect. When omitted, returns visible campaign tokens." }, sceneId: { type: "string", description: "Optional scene id to restrict token results." }, query: { type: "string", description: "Optional token name, actor id, or disposition search." }, limit: { type: "number", description: "Maximum tokens to return, from 1 to 20." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<TokenReadToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const tokenId = stringFromRecord(request, "tokenId");
        const sceneId = stringFromRecord(request, "sceneId");
        const query = stringFromRecord(request, "query") ?? "";
        const limit = numberFromRecord(request, "limit", 1, 20) ?? 10;
        const visibilityStore = readOnlyToolStore(context);
        const readableScenes = readableScenesForUser(visibilityStore, context.userId, context.campaignId);
        if (sceneId && !readableScenes.some((scene) => scene.id === sceneId)) return toolError("not_found", { entity: "scene", id: sceneId });
        const campaignSceneIds = new Set(readableScenes.map((scene) => scene.id));
        const normalizedQuery = query.toLocaleLowerCase();
        const visibleTokens = visibleTokensForUser(
          visibilityStore,
          context.userId,
          context.campaignId,
          context.state.tokens.filter((token) => campaignSceneIds.has(token.sceneId)),
        );
        if (tokenId && !visibleTokens.some((token) => token.id === tokenId)) return toolError("not_found", { entity: "token", id: tokenId });
        const tokens = visibleTokens
          .filter((token) => !tokenId || token.id === tokenId)
          .filter((token) => !sceneId || token.sceneId === sceneId)
          .filter((token) => {
            if (!normalizedQuery) return true;
            return token.name.toLocaleLowerCase().includes(normalizedQuery) || (token.actorId?.toLocaleLowerCase().includes(normalizedQuery) ?? false) || token.disposition.includes(normalizedQuery);
          })
          .sort((left, right) => left.sceneId.localeCompare(right.sceneId) || left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
          .slice(0, limit)
          .map((token) => ({ id: token.id, sceneId: token.sceneId, actorId: token.actorId, name: token.name, x: token.x, y: token.y, width: token.width, height: token.height, rotation: token.rotation, elevation: token.elevation, layer: tokenLayer(token), hidden: token.hidden, locked: token.locked, visionEnabled: token.visionEnabled, visionRadius: token.visionRadius, brightVisionRadius: token.brightVisionRadius, dimVisionRadius: token.dimVisionRadius, senses: cloneJsonValue(token.senses ?? []) as Token["senses"], disposition: token.disposition, imageAssetId: token.imageAssetId, createdAt: token.createdAt, updatedAt: token.updatedAt }));
        return { tokenId, sceneId, query, count: tokens.length, tokens };
      },
    },
    {
      name: "read_asset",
      description: "Read bounded campaign asset metadata visible to the caller, including mime type, size, lifecycle, and scan status without serving bytes or generating delivery URLs.",
      requiredPermissions: ["scene.read"],
      parameters: { type: "object", properties: { assetId: { type: "string", description: "Optional asset id to inspect. When omitted, returns campaign assets." }, query: { type: "string", description: "Optional asset name, mime type, lifecycle status, or security scan search." }, limit: { type: "number", description: "Maximum assets to return, from 1 to 10." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<AssetReadToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const assetId = stringFromRecord(request, "assetId");
        const query = stringFromRecord(request, "query") ?? "";
        const limit = numberFromRecord(request, "limit", 1, 10) ?? 5;
        const visibilityStore = readOnlyToolStore(context);
        if (assetId && !context.state.assets.some((asset) => asset.campaignId === context.campaignId && asset.id === assetId && canReadAssetRecord(visibilityStore, context.userId, asset))) return toolError("not_found", { entity: "asset", id: assetId });
        const normalizedQuery = query.toLocaleLowerCase();
        const assets = context.state.assets
          .filter((asset) => asset.campaignId === context.campaignId)
          .filter((asset) => canReadAssetRecord(visibilityStore, context.userId, asset))
          .filter((asset) => !assetId || asset.id === assetId)
          .filter((asset) => {
            if (!normalizedQuery) return true;
            const lifecycleStatus = asset.lifecycle?.status ?? "active";
            const scanStatus = asset.security?.status ?? "unscanned";
            return asset.name.toLocaleLowerCase().includes(normalizedQuery) || asset.mimeType.toLocaleLowerCase().includes(normalizedQuery) || lifecycleStatus.includes(normalizedQuery) || scanStatus.includes(normalizedQuery);
          })
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.name.localeCompare(right.name))
          .slice(0, limit)
          .map((asset) => ({ id: asset.id, name: asset.name, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes, checksum: asset.checksum, url: asset.url, storageProvider: asset.storage?.provider ?? "external", lifecycleStatus: asset.lifecycle?.status ?? "active", expiresAt: asset.lifecycle?.expiresAt, storageDeletedAt: asset.lifecycle?.storageDeletedAt, securityStatus: asset.security?.status ?? "unscanned", securityScanner: asset.security?.scanner, securityFindingCount: asset.security?.findings.length ?? 0, highSecurityFindingCount: asset.security?.findings.filter((finding) => finding.severity === "high").length ?? 0, createdAt: asset.createdAt, updatedAt: asset.updatedAt }));
        return { assetId, query, count: assets.length, assets };
      },
    },
    {
      name: "read_combat",
      description: "Read active or recent combat state visible to the caller, including round, turn order, and bounded combatant metadata.",
      requiredPermissions: ["campaign.read"],
      parameters: { type: "object", properties: { combatId: { type: "string", description: "Optional combat id to inspect. When omitted, returns campaign combats." }, activeOnly: { type: "boolean", description: "When true, return only active combats." }, limit: { type: "number", description: "Maximum combats to return, from 1 to 10." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<CombatReadToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const combatId = stringFromRecord(request, "combatId");
        const activeOnly = booleanFromRecord(request, "activeOnly") ?? false;
        const limit = numberFromRecord(request, "limit", 1, 10) ?? 5;
        if (combatId && !context.state.combats.some((combat) => combat.campaignId === context.campaignId && combat.id === combatId)) return toolError("not_found", { entity: "combat", id: combatId });
        const contextStore = { state: context.state, save: () => undefined, replace: () => undefined } satisfies StateStore;
        const combats = context.state.combats
          .filter((combat) => combat.campaignId === context.campaignId)
          .filter((combat) => !combatId || combat.id === combatId)
          .filter((combat) => !activeOnly || combat.active)
          .sort((left, right) => Number(right.active) - Number(left.active) || right.updatedAt.localeCompare(left.updatedAt))
          .slice(0, limit)
          .map((combat) => {
            const visibleCombat = combatPayloadForUser(contextStore, context.userId, combat);
            return {
              id: visibleCombat.id,
              encounterId: visibleCombat.encounterId,
              active: visibleCombat.active,
              round: visibleCombat.round,
              turnIndex: visibleCombat.turnIndex,
              combatantCount: visibleCombat.combatants.length,
              currentCombatantId: visibleCombat.turnPresentation?.currentCombatantId,
              combatants: visibleCombat.combatants.slice(0, 12).map((combatant) => ({ id: combatant.id, tokenId: combatant.tokenId, actorId: combatant.actorId, name: combatant.name, initiative: combatant.initiative, defeated: combatant.defeated, readiness: combatant.readiness ?? "normal", ...(combatant.conditions ? { conditions: combatant.conditions } : {}), ...(combatant.deathSaveSuccesses !== undefined ? { deathSaveSuccesses: combatant.deathSaveSuccesses } : {}), ...(combatant.deathSaveFailures !== undefined ? { deathSaveFailures: combatant.deathSaveFailures } : {}), ...(combatant.resourceLabel !== undefined ? { resourceLabel: combatant.resourceLabel } : {}), ...(combatant.resourceUsed !== undefined ? { resourceUsed: combatant.resourceUsed } : {}) })),
              createdAt: visibleCombat.createdAt,
              updatedAt: visibleCombat.updatedAt,
            };
          });
        return { combatId, activeOnly, count: combats.length, combats };
      },
    },
    {
      name: "read_encounter",
      description: "Read bounded encounter prep metadata visible to the caller, including summary, difficulty, and token references without changing campaign state.",
      requiredPermissions: ["campaign.read"],
      parameters: { type: "object", properties: { encounterId: { type: "string", description: "Optional encounter id to inspect. When omitted, returns campaign encounters." }, query: { type: "string", description: "Optional encounter name, summary, or difficulty search." }, limit: { type: "number", description: "Maximum encounters to return, from 1 to 10." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<EncounterReadToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const encounterId = stringFromRecord(request, "encounterId");
        const query = stringFromRecord(request, "query") ?? "";
        const limit = numberFromRecord(request, "limit", 1, 10) ?? 5;
        const visibilityStore = readOnlyToolStore(context);
        if (encounterId && !context.state.encounters.some((encounter) => encounter.campaignId === context.campaignId && encounter.id === encounterId && canReadEncounter(visibilityStore, context.userId, encounter))) return toolError("not_found", { entity: "encounter", id: encounterId });
        const normalizedQuery = query.toLocaleLowerCase();
        const encounters = context.state.encounters
          .filter((encounter) => encounter.campaignId === context.campaignId)
          .filter((encounter) => canReadEncounter(visibilityStore, context.userId, encounter))
          .filter((encounter) => !encounterId || encounter.id === encounterId)
          .filter((encounter) => {
            if (!normalizedQuery) return true;
            return encounter.name.toLocaleLowerCase().includes(normalizedQuery) || encounter.summary.toLocaleLowerCase().includes(normalizedQuery) || (encounter.difficulty?.toLocaleLowerCase().includes(normalizedQuery) ?? false);
          })
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.name.localeCompare(right.name))
          .slice(0, limit)
          .map((encounter) => ({ id: encounter.id, name: encounter.name, summary: encounter.summary, difficulty: encounter.difficulty, tokenCount: encounter.tokenIds.length, tokenIds: encounter.tokenIds.slice(0, 20), createdAt: encounter.createdAt, updatedAt: encounter.updatedAt }));
        return { encounterId, query, count: encounters.length, encounters };
      },
    },
    {
      name: "read_actor",
      description: "Read bounded actor sheet metadata visible to the caller, including tracked pools, conditions, owned item summaries, and system quick-action ids.",
      requiredPermissions: ["actor.read"],
      parameters: { type: "object", properties: { actorId: { type: "string", description: "Optional actor id to inspect. When omitted, returns visible campaign actors." }, query: { type: "string", description: "Optional actor name or type search." }, limit: { type: "number", description: "Maximum actors to return, from 1 to 10." } }, additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<ActorReadToolOutput | ToolErrorOutput> {
        const request = isRecord(input) ? input : {};
        const actorId = stringFromRecord(request, "actorId");
        const query = stringFromRecord(request, "query") ?? "";
        const limit = numberFromRecord(request, "limit", 1, 10) ?? 5;
        if (actorId && !context.state.actors.some((actor) => actor.campaignId === context.campaignId && actor.id === actorId)) return toolError("not_found", { entity: "actor", id: actorId });
        const normalizedQuery = query.toLocaleLowerCase();
        const actors = context.state.actors
          .filter((actor) => actor.campaignId === context.campaignId)
          .filter((actor) => !actorId || actor.id === actorId)
          .filter((actor) => {
            if (!normalizedQuery) return true;
            return actor.name.toLocaleLowerCase().includes(normalizedQuery) || actor.type.toLocaleLowerCase().includes(normalizedQuery) || actor.systemId.toLocaleLowerCase().includes(normalizedQuery);
          })
          .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
          .slice(0, limit)
          .map((actor) => actorReadToolSummary(context, actor));
        return { actorId, query, count: actors.length, actors };
      },
    },
    {
      name: "roll_dice",
      description: "Roll dice through the campaign dice engine and draft the result plus chat card using the campaign's approval mode.",
      requiredPermissions: ["ai.proposeChanges", "dice.roll", "chat.write"],
      parameters: { type: "object", properties: { formula: { type: "string", description: "Dice formula such as 1d20+5." }, label: { type: "string", description: "Optional roll label." }, visibility: { type: "string", description: "Chat visibility for the roll.", enum: ["public", "gm_only", "whisper"] } }, required: ["formula"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext) {
        const request = isRecord(input) ? input : {};
        const formula = stringFromRecord(request, "formula") ?? "1d20";
        const label = stringFromRecord(request, "label");
        const visibility = rollVisibilityFromRecord(request, "visibility", "public");
        return context.rollDice({ formula, label, visibility });
      },
    },
    {
      name: "use_actor_action",
      description: "Draft a visible actor's system quick action, resource consumption, optional target effect, and action roll for GM approval.",
      requiredPermissions: ["ai.proposeChanges", "actor.read", "actor.update", "dice.roll", "chat.write"],
      parameters: {
        type: "object",
        properties: {
          actorId: { type: "string", description: "Actor id that owns the action." },
          actionRollId: { type: "string", description: "Exact system action roll id from visible actor context." },
          actionName: { type: "string", description: "Optional action label to resolve when an exact roll id is not available." },
          targetActorId: { type: "string", description: "Optional target actor id for applying damage or healing." },
          applyEffect: { type: "boolean", description: "When true, apply damage or healing roll totals to the target actor's tracked pool." },
          saveOutcomes: { type: "object", description: "Optional D&D save outcomes by target actor id. Use only when the GM/user already resolved the save.", additionalProperties: { type: "string", enum: ["success", "failure"] } },
          spellSlotLevel: { type: "number", description: "Optional spell slot level for upcasting a leveled spell action." },
          resourceAmount: { type: "number", description: "Optional rules-resource amount for variable-pool actions such as Lay On Hands." },
          useFreeResource: { type: "boolean", description: "When true, use a class feature or species free casting resource instead of a spell slot when supported." },
          visibility: { type: "string", description: "Chat visibility for the action roll.", enum: ["public", "gm_only", "whisper"] },
        },
        required: ["actorId"],
        additionalProperties: false,
      },
      async execute(input: unknown, context: AiToolContext) {
        const request = isRecord(input) ? input : {};
        const actorId = stringFromRecord(request, "actorId") ?? "";
        const actionRollId = stringFromRecord(request, "actionRollId");
        const actionName = stringFromRecord(request, "actionName");
        const targetActorId = stringFromRecord(request, "targetActorId");
        const applyEffect = booleanFromRecord(request, "applyEffect") ?? false;
        const saveOutcomes = saveOutcomesFromRecord(request, "saveOutcomes");
        const spellSlotLevel = numberFromRecord(request, "spellSlotLevel", 1, 9);
        const resourceAmount = numberFromRecord(request, "resourceAmount", 1, 999);
        const useFreeResource = booleanFromRecord(request, "useFreeResource") ?? false;
        const visibility = rollVisibilityFromRecord(request, "visibility", "public");
        return context.useActorAction({ actorId, actionRollId, actionName, targetActorId, applyEffect, saveOutcomes, spellSlotLevel, resourceAmount, useFreeResource, visibility });
      },
    },
    {
      name: "run_combat",
      description: "Start a fight on a scene with the server playing the monsters, or hand the monsters of a running fight over (monsters_on) or back to the GM (monsters_off). The monsters then take their own turns: they move, attack, roll and speak without further tool calls. Use it only when the person asks to start or run a fight.",
      requiredPermissions: ["ai.proposeChanges", "combat.manage", "actor.update", "token.move", "dice.roll"],
      parameters: { type: "object", properties: {
        action: { type: "string", description: "What to do.", enum: ["start", "monsters_on", "monsters_off"] },
        sceneId: { type: "string", description: "Scene to fight on. Defaults to the one on the table." },
        tokenIds: { type: "array", description: "Who takes part. Leave it out for everyone on the scene with a sheet or stat block.", items: { type: "string" } },
        style: { type: "string", description: "How hard the monsters try: gentle for new players, fair for a tense fight sensible players win, tough to play for keeps. Fair unless asked.", enum: ["gentle", "fair", "tough"] },
      }, required: ["action"], additionalProperties: false },
      async execute(input: unknown, context: AiToolContext): Promise<unknown> {
        const request = isRecord(input) ? input : {};
        const action = enumStringFromRecord(request, "action", ["start", "monsters_on", "monsters_off"] as const);
        if (!action) return toolError("invalid_tool_input", { message: "action is required." });
        if (!context.runCombat) return toolError("approval_required", { message: "The person reviews every change themselves. Ask them to start the fight from the Combat panel and choose AI monsters there." });
        // The turn opted in at startup, but the caller's permissions are refreshed for every tool.
        if (!context.permissions.includes("ai.applyChanges")) return missingPermissionToolOutput("ai.applyChanges");
        return context.runCombat({ action, sceneId: stringFromRecord(request, "sceneId"), tokenIds: stringArrayFromRecord(request, "tokenIds"), style: enumStringFromRecord(request, "style", ["gentle", "fair", "tough"] as const) });
      },
    },
    {
      name: "read_compendium",
      description: "Read a permission-safe rules compendium summary for a supported system.",
      requiredPermissions: ["actor.read"],
      parameters: { type: "object", properties: { systemId: { type: "string", description: "Rules system id. Prefer dnd-5e-srd; legacy demo systems generic-fantasy, stellar-frontiers, and mystic-noir remain available." } }, additionalProperties: false },
      async execute(input: unknown): Promise<CompendiumToolOutput> {
        const request = isRecord(input) ? input : {};
        const systemId = stringFromRecord(request, "systemId") ?? DEFAULT_SYSTEM_ID;
        const entries = compendiumEntriesForSystem(systemId).map((entry) => ({ id: entry.id, type: entry.type, name: entry.name, summary: entry.summary, provenance: entry.provenance }));
        return { systemId, entries };
      },
    },
  ];
}
