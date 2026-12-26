import type { AiToolContext } from "@open-tabletop/ai-core";
import {
  type Actor, aiMemoryFactStatus, createTimestamped, type DiceMacro, type EngineState, type FogPreset, type Item,
  normalizeHandout, nowIso, type ProposalChange, type Scene, type SceneAnnotationKind, type SceneAnnotationLayer, type Token,
  type TokenLayer, type User, withoutRunSteps,
} from "@open-tabletop/core";
import { rollFormula } from "@open-tabletop/dice-engine";
import { DND_5E_SRD_SYSTEM_ID, dnd5eSrdCharacterOrigins } from "@open-tabletop/system-sdk";
import { calculationOverrideContextForActor, systemQuickRollsForStore, systemSheetForStore } from "./actor-runtime.js";
import { AI_EDIT_SCENE_FOLDER, findAiEditSceneForTarget } from "./ai-scene-drafts.js";
import { aiThreadUsesGmPrivateContext } from "./ai-thread-summaries.js";
import {
  type ActorReadToolOutput, aiToolErrorCode, type BoardStateToolOutput, type ProposalToolOutput, toolError, type ToolErrorOutput,
} from "./ai-tool-results.js";
import { enumStringFromRecord, titleCase } from "./app-values.js";
import { actorItems, canReadActorPrivateData, canReadHandout } from "./campaign-record-access.js";
import { campaignSearchResults, normalizeCampaignSearchTypes } from "./campaign-search.js";
import { countBy } from "./collection-counts.js";
import { combatPayloadForUser } from "./combat-payloads.js";
import { inviteStatus } from "./organizations.js";
import { proposalPermissionsIncludePrepAccess, proposalToolSummary, visibleProposalsForUser } from "./proposal-changes.js";
import { registeredSystems } from "./registries.js";
import { cloneFogPresetRegion, fogPresetRegionsFromInput, tokenLayer } from "./request-patches.js";
import { isRecord, stringFromRecord } from "./route-input.js";
import { scenePayloadForUser } from "./scene-payloads.js";
import { visibleTokensForUser } from "./scene-sight.js";
import { cloneJsonValue } from "./stable-json.js";
import type { StateStore } from "./store.js";
import {
  advancementOptionsForActor, characterTemplatesForSystem, compendiumEntriesForSystem, encounterThreatsForSystem,
  hasSystemRuntimeCapability,
} from "./system-catalog.js";
import { systemRuntimeInfo } from "./system-details.js";

export function readAccountToolOutput(context: AiToolContext): unknown {
  const user = context.state.users.find((item) => item.id === context.userId);
  if (!user) return toolError("not_found", { entity: "user", id: context.userId });
  const sessions = context.state.sessions.filter((session) => session.userId === context.userId);
  const identities = context.state.identities.filter((identity) => identity.userId === context.userId);
  return {
    user: redactedUserToolSummary(user),
    mfa: { totpEnabled: Boolean(user.mfa?.totpEnabledAt), recoveryCodeCount: user.mfa?.recoveryCodeHashes?.length ?? 0 },
    sessions: {
      count: sessions.length,
      recent: sessions
        .slice()
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .slice(0, 5)
        .map((session) => ({ id: session.id, createdAt: session.createdAt, updatedAt: session.updatedAt, expiresAt: session.expiresAt, lastSeenAt: session.lastSeenAt, activeOrganizationId: session.activeOrganizationId })),
    },
    identities: identities.map((identity) => ({ id: identity.id, provider: identity.provider, issuer: identity.issuer, subject: identity.subject, email: identity.email, createdAt: identity.createdAt, updatedAt: identity.updatedAt })),
    campaignMemberships: context.state.members.filter((member) => member.userId === context.userId).map((member) => ({ campaignId: member.campaignId, role: member.role, createdAt: member.createdAt, updatedAt: member.updatedAt })),
  };
}

export function readWorkspaceToolOutput(context: AiToolContext): unknown {
  const campaign = context.state.campaigns.find((item) => item.id === context.campaignId);
  if (!campaign) return toolError("not_found", { entity: "campaign", id: context.campaignId });
  const organization = context.state.organizations.find((item) => item.id === campaign.organizationId);
  const members = organization ? context.state.organizationMembers.filter((member) => member.organizationId === organization.id) : [];
  const callerMembership = members.find((member) => member.userId === context.userId);
  const canManageWorkspace = Boolean(organization?.ownerUserId === context.userId || callerMembership?.role === "owner" || callerMembership?.role === "admin");
  const visibleMembers = canManageWorkspace ? members : members.filter((member) => member.userId === context.userId);
  return { organization: organization ? { id: organization.id, name: organization.name, ownerUserId: organization.ownerUserId, defaultSystemId: organization.defaultSystemId, defaultCampaignVisibility: organization.defaultCampaignVisibility, defaultPermissionTemplate: organization.defaultPermissionTemplate, defaultInviteRole: organization.defaultInviteRole, defaultSceneName: organization.defaultSceneName, defaultSceneFolder: organization.defaultSceneFolder, defaultSceneWidth: organization.defaultSceneWidth, defaultSceneHeight: organization.defaultSceneHeight, defaultSceneGridSize: organization.defaultSceneGridSize, createdAt: organization.createdAt, updatedAt: organization.updatedAt } : undefined, members: visibleMembers.map((member) => ({ id: member.id, userId: member.userId, role: member.role, user: rosterUserToolSummary(context.state.users.find((user) => user.id === member.userId)), createdAt: member.createdAt, updatedAt: member.updatedAt })), memberCount: visibleMembers.length };
}

export function readCampaignToolOutput(context: AiToolContext): unknown {
  const campaign = context.state.campaigns.find((item) => item.id === context.campaignId);
  if (!campaign) return toolError("not_found", { entity: "campaign", id: context.campaignId });
  const canViewPrep = proposalPermissionsIncludePrepAccess(context.permissions);
  const scenes = context.state.scenes.filter((scene) => scene.campaignId === campaign.id && (canViewPrep || scene.active));
  const sceneIds = new Set(scenes.map((scene) => scene.id));
  const proposals = visibleProposalsForUser(context.state, context.userId, campaign.id, context.permissions);
  const members = context.state.members.filter((member) => member.campaignId === campaign.id);
  const canManageCampaign = context.permissions.includes("campaign.update");
  return {
    campaign: { id: campaign.id, organizationId: campaign.organizationId, name: campaign.name, description: campaign.description, visibility: campaign.visibility, defaultSystemId: campaign.defaultSystemId, archivedAt: campaign.archivedAt, createdAt: campaign.createdAt, updatedAt: campaign.updatedAt },
    permissions: [...context.permissions].sort(),
    activeScene: scenes.find((scene) => scene.active) ? { id: scenes.find((scene) => scene.active)?.id, name: scenes.find((scene) => scene.active)?.name } : undefined,
    counts: {
      members: members.length,
      invites: canManageCampaign ? context.state.invites.filter((invite) => invite.campaignId === campaign.id && inviteStatus(invite) === "pending").length : undefined,
      scenes: scenes.length,
      ...(canViewPrep ? { aiEditLayers: scenes.filter((scene) => scene.folder === AI_EDIT_SCENE_FOLDER).length, tokens: context.state.tokens.filter((token) => sceneIds.has(token.sceneId)).length, actors: context.state.actors.filter((actor) => actor.campaignId === campaign.id).length, items: context.state.items.filter((item) => item.campaignId === campaign.id).length, journals: context.state.journals.filter((journal) => journal.campaignId === campaign.id).length, assets: context.state.assets.filter((asset) => asset.campaignId === campaign.id).length, encounters: context.state.encounters.filter((encounter) => encounter.campaignId === campaign.id).length, combats: context.state.combats.filter((combat) => combat.campaignId === campaign.id).length } : {}),
      proposals: proposals.length,
    },
    members: members.map((member) => ({ id: member.id, userId: member.userId, role: member.role, user: rosterUserToolSummary(context.state.users.find((user) => user.id === member.userId)), createdAt: member.createdAt, updatedAt: member.updatedAt })),
    invites: canManageCampaign ? context.state.invites.filter((invite) => invite.campaignId === campaign.id).map((invite) => ({ id: invite.id, email: invite.email, role: invite.role, status: inviteStatus(invite), expiresAt: invite.expiresAt, createdAt: invite.createdAt, updatedAt: invite.updatedAt })) : undefined,
    aiEditLayers: canViewPrep ? scenes.filter((scene) => scene.folder === AI_EDIT_SCENE_FOLDER).map((scene) => ({ id: scene.id, name: scene.name, targetSceneId: stringFromRecord(scene.metadata, "targetSceneId"), backgroundAssetId: scene.backgroundAssetId, tokenCount: context.state.tokens.filter((token) => token.sceneId === scene.id).length, updatedAt: scene.updatedAt })) : [],
    proposalStatusCounts: countBy(proposals, (proposal) => proposal.status),
  };
}

export function readWorldToolOutput(context: AiToolContext, input: { worldId?: string; query: string; limit: number }): unknown {
  const normalizedQuery = input.query.toLocaleLowerCase();
  const worlds = context.state.worlds
    .filter((world) => world.campaignId === context.campaignId)
    .filter((world) => !input.worldId || world.id === input.worldId)
    .filter((world) => !normalizedQuery || world.name.toLocaleLowerCase().includes(normalizedQuery) || world.description.toLocaleLowerCase().includes(normalizedQuery))
    .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
    .slice(0, input.limit)
    .map((world) => ({ ...world }));
  if (input.worldId && worlds.length === 0) return toolError("not_found", { entity: "world", id: input.worldId });
  return { worldId: input.worldId, query: input.query, count: worlds.length, worlds };
}

export function readHandoutToolOutput(context: AiToolContext, input: { handoutId?: string; query: string; limit: number }): unknown {
  const store = readOnlyToolStore(context);
  const normalizedQuery = input.query.toLocaleLowerCase();
  const handouts = context.state.handouts
    .map((handout) => normalizeHandout(handout))
    .filter((handout) => handout.campaignId === context.campaignId && canReadHandout(store, context.userId, handout))
    .filter((handout) => !input.handoutId || handout.id === input.handoutId)
    .filter((handout) => !normalizedQuery || handout.title.toLocaleLowerCase().includes(normalizedQuery) || handout.body.toLocaleLowerCase().includes(normalizedQuery) || handout.tags.some((tag) => tag.toLocaleLowerCase().includes(normalizedQuery)))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.title.localeCompare(right.title))
    .slice(0, input.limit)
    .map((handout) => ({ ...handout, visibleToUserIds: [...handout.visibleToUserIds], visibleToActorIds: [...handout.visibleToActorIds], assetIds: [...handout.assetIds], tags: [...handout.tags], readByUserIds: [...handout.readByUserIds] }));
  if (input.handoutId && handouts.length === 0) return toolError("not_found", { entity: "handout", id: input.handoutId });
  return { handoutId: input.handoutId, query: input.query, count: handouts.length, handouts };
}

export function searchCampaignToolOutput(context: AiToolContext, input: { query: string; types: string[]; worldId?: string; limit: number }): unknown {
  const query = input.query.trim();
  if (!query || query.length > 200) return toolError("invalid_tool_input", { message: "query must be 1-200 characters" });
  const normalizedTypes = normalizeCampaignSearchTypes(input.types.length > 0 ? input.types.join(",") : undefined);
  if (!normalizedTypes.ok) return toolError("invalid_tool_input", { message: normalizedTypes.error });
  if (input.worldId && (!context.permissions.includes("world.read") || !context.state.worlds.some((world) => world.id === input.worldId && world.campaignId === context.campaignId))) {
    return toolError("not_found", { entity: "world", id: input.worldId });
  }
  const results = campaignSearchResults(readOnlyToolStore(context), context.userId, context.campaignId, query, normalizedTypes.value, input.worldId).slice(0, input.limit);
  return { query, types: [...normalizedTypes.value], worldId: input.worldId, count: results.length, results };
}

export function readCampaignSessionToolOutput(context: Pick<AiToolContext, "state" | "campaignId">, input: { sessionId?: string; status?: string; limit: number }): unknown {
  const sessions = context.state.campaignSessions
    .filter((session) => session.campaignId === context.campaignId)
    .filter((session) => !input.sessionId || session.id === input.sessionId)
    .filter((session) => !input.status || session.status === input.status)
    .sort((left, right) => left.number - right.number || left.createdAt.localeCompare(right.createdAt))
    .slice(0, input.limit)
    .map((session) => ({ ...withoutRunSteps(session), sceneIds: [...session.sceneIds], encounterIds: [...session.encounterIds] }));
  if (input.sessionId && sessions.length === 0) return toolError("not_found", { entity: "campaignSession", id: input.sessionId });
  return { sessionId: input.sessionId, status: input.status, count: sessions.length, sessions };
}

export function readAiActivityToolOutput(context: AiToolContext, limit: number): unknown {
  const canReadGm = context.permissions.includes("ai.readGmMemory");
  const canReadToolCalls = context.permissions.includes("ai.proposeChanges");
  const threads = context.state.aiThreads
    .filter((thread) => thread.campaignId === context.campaignId)
    .filter((thread) => canReadGm || (thread.userId === context.userId && !aiThreadUsesGmPrivateContext(thread)))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const threadIds = new Set(threads.map((thread) => thread.id));
  const visibleProposals = visibleProposalsForUser(context.state, context.userId, context.campaignId, context.permissions);
  return {
    threads: threads.slice(0, limit).map((thread) => ({ id: thread.id, userId: thread.userId, provider: thread.provider, title: thread.title, status: thread.status, toolCallCount: thread.toolCallCount, advertisedToolNames: thread.advertisedToolNames, providerError: thread.providerError, createdAt: thread.createdAt, updatedAt: thread.updatedAt })),
    proposals: visibleProposals
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .slice(0, limit)
      .map(proposalToolSummary),
    memory: context.state.aiMemory
      .filter((memory) => memory.campaignId === context.campaignId)
      .filter((memory) => canReadGm || (memory.visibility === "public" && aiMemoryFactStatus(memory) === "approved"))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .slice(0, limit)
      .map((memory) => ({ id: memory.id, text: memory.text, visibility: memory.visibility, sourceIds: memory.sourceIds, status: aiMemoryFactStatus(memory), approved: aiMemoryFactStatus(memory) === "approved", createdAt: memory.createdAt, updatedAt: memory.updatedAt })),
    evaluations: context.state.aiEvaluations
      .filter((evaluation) => evaluation.campaignId === context.campaignId && threadIds.has(evaluation.threadId))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .slice(0, limit)
      .map((evaluation) => ({ id: evaluation.id, threadId: evaluation.threadId, status: evaluation.status, checkCount: evaluation.checks.length, failedCheckCount: evaluation.checks.filter((check) => check.status === "failed").length, createdAt: evaluation.createdAt, updatedAt: evaluation.updatedAt })),
    toolCalls: canReadToolCalls
      ? context.state.aiToolCalls
          .filter((call) => threadIds.has(call.threadId))
          .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
          .slice(0, limit)
          .map((call) => ({ id: call.id, threadId: call.threadId, toolName: call.toolName, status: call.status, error: aiToolErrorCode(call.output), createdAt: call.createdAt, updatedAt: call.updatedAt }))
      : undefined,
  };
}

export function readDiceMacroToolOutput(context: AiToolContext, input: { macroId?: string; query: string; limit: number }): unknown {
  const canManage = context.permissions.includes("campaign.update");
  const normalizedQuery = input.query.toLocaleLowerCase();
  const macros = context.state.diceMacros
    .filter((macro) => macro.campaignId === context.campaignId && (macro.visibility === "public" || canManage))
    .filter((macro) => !input.macroId || macro.id === input.macroId)
    .filter((macro) => !normalizedQuery || macro.name.toLocaleLowerCase().includes(normalizedQuery) || macro.formula.toLocaleLowerCase().includes(normalizedQuery))
    .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
    .slice(0, input.limit)
    .map((macro) => ({ id: macro.id, name: macro.name, formula: macro.formula, visibility: macro.visibility, createdBy: macro.createdBy, createdAt: macro.createdAt, updatedAt: macro.updatedAt }));
  if (input.macroId && macros.length === 0) return toolError("not_found", { entity: "diceMacro", id: input.macroId });
  return { macroId: input.macroId, query: input.query, count: macros.length, macros };
}

export async function draftDiceMacroToolOutput(context: AiToolContext, request: Record<string, unknown>): Promise<ProposalToolOutput | ToolErrorOutput> {
  const action = enumStringFromRecord(request, "action", ["create", "update", "delete"] as const);
  if (!action) return toolError("invalid_tool_input", { message: "action must be create, update, or delete." });
  const macroId = stringFromRecord(request, "macroId");
  const existing = macroId ? context.state.diceMacros.find((macro) => macro.id === macroId && macro.campaignId === context.campaignId) : undefined;
  if ((action === "update" || action === "delete") && (!macroId || !existing)) return toolError("not_found", { entity: "diceMacro", id: macroId ?? "" });
  const name = stringFromRecord(request, "name");
  const formula = stringFromRecord(request, "formula");
  if ((action === "create" || (action === "update" && formula !== undefined)) && !formula) return toolError("invalid_tool_input", { message: "formula is required." });
  if ((action === "create" || (action === "update" && formula !== undefined)) && formula) {
    try {
      rollFormula(formula);
    } catch (error) {
      return toolError("invalid_tool_input", { message: error instanceof Error ? error.message : "Invalid dice macro formula." });
    }
  }
  const visibility = enumStringFromRecord(request, "visibility", ["public", "gm_only"] as const);
  let change: ProposalChange;
  if (action === "create") {
    if (!name) return toolError("invalid_tool_input", { message: "name is required." });
    const macro = createTimestamped("mac", { campaignId: context.campaignId, createdBy: context.userId, name, formula: formula ?? "1d20", visibility: visibility ?? "public" }) satisfies DiceMacro;
    change = { entity: "diceMacro", action: "create", data: { ...macro } };
  } else if (action === "delete") {
    change = { entity: "diceMacro", action: "delete", id: existing!.id, data: {} };
  } else {
    const data: Record<string, unknown> = {};
    if (name) data.name = name;
    if (formula) data.formula = formula;
    if (visibility) data.visibility = visibility;
    if (Object.keys(data).length === 0) return toolError("empty_change", { entity: "diceMacro", id: existing!.id });
    change = { entity: "diceMacro", action: "update", id: existing!.id, data };
  }
  const title = `${titleCase(action)} dice macro${name ? `: ${name}` : existing ? `: ${existing.name}` : ""}`;
  const proposalId = await context.createProposal({ title, summary: title, changes: [change] });
  return { proposalId, title, changeCount: 1 };
}

export function readFogPresetToolOutput(context: AiToolContext, input: { presetId?: string; sceneId?: string; limit: number }): unknown {
  const presets = context.state.fogPresets
    .filter((preset) => preset.campaignId === context.campaignId)
    .filter((preset) => !input.presetId || preset.id === input.presetId)
    .filter((preset) => !input.sceneId || preset.sourceSceneId === input.sceneId)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, input.limit)
    .map((preset) => ({ id: preset.id, name: preset.name, description: preset.description, sourceSceneId: preset.sourceSceneId, regionCount: preset.regions.length, regions: preset.regions.slice(0, 10).map((region) => ({ x: region.x, y: region.y, radius: region.radius, hidden: region.hidden, shape: region.shape ?? "circle", mode: region.mode ?? "reveal", pointCount: region.points?.length ?? 0 })), createdAt: preset.createdAt, updatedAt: preset.updatedAt }));
  if (input.presetId && presets.length === 0) return toolError("not_found", { entity: "fogPreset", id: input.presetId });
  return { presetId: input.presetId, sceneId: input.sceneId, count: presets.length, presets };
}

export async function draftFogPresetToolOutput(context: AiToolContext, request: Record<string, unknown>): Promise<ProposalToolOutput | ToolErrorOutput> {
  const action = enumStringFromRecord(request, "action", ["create", "update", "delete"] as const);
  if (!action) return toolError("invalid_tool_input", { message: "action must be create, update, or delete." });
  const presetId = stringFromRecord(request, "presetId");
  const existing = presetId ? context.state.fogPresets.find((preset) => preset.id === presetId && preset.campaignId === context.campaignId) : undefined;
  if ((action === "update" || action === "delete") && (!presetId || !existing)) return toolError("not_found", { entity: "fogPreset", id: presetId ?? "" });
  const sceneId = stringFromRecord(request, "sceneId");
  const sourceScene = sceneId ? context.state.scenes.find((scene) => scene.id === sceneId && scene.campaignId === context.campaignId) : undefined;
  if (sceneId && !sourceScene) return toolError("not_found", { entity: "scene", id: sceneId });
  const regionsInput = Array.isArray(request.regions) ? request.regions : undefined;
  const inputRegions = regionsInput ? fogPresetRegionsFromInput(regionsInput) : undefined;
  if (regionsInput && !inputRegions) return toolError("invalid_tool_input", { message: "regions must be valid fog preset regions." });
  const name = stringFromRecord(request, "name");
  let change: ProposalChange;
  if (action === "create") {
    if (!name) return toolError("invalid_tool_input", { message: "name is required." });
    const preset = createTimestamped("fogp", { campaignId: context.campaignId, name, description: stringFromRecord(request, "description"), sourceSceneId: sourceScene?.id, regions: inputRegions ?? sourceScene?.fog.map(cloneFogPresetRegion) ?? [], metadata: { source: "ai_tool" } }) satisfies FogPreset;
    change = { entity: "fogPreset", action: "create", data: { ...preset } };
  } else if (action === "delete") {
    change = { entity: "fogPreset", action: "delete", id: existing!.id, data: {} };
  } else {
    const data: Record<string, unknown> = {};
    if (name) data.name = name;
    const description = stringFromRecord(request, "description");
    if (description !== undefined) data.description = description;
    if (sourceScene) data.sourceSceneId = sourceScene.id;
    if (inputRegions) data.regions = inputRegions;
    if (Object.keys(data).length === 0) return toolError("empty_change", { entity: "fogPreset", id: existing!.id });
    change = { entity: "fogPreset", action: "update", id: existing!.id, data };
  }
  const title = `${titleCase(action)} fog preset${name ? `: ${name}` : existing ? `: ${existing.name}` : ""}`;
  const proposalId = await context.createProposal({ title, summary: title, changes: [change] });
  return { proposalId, title, changeCount: 1 };
}

export function readSystemsToolOutput(context: AiToolContext, input: { systemId?: string; actorId?: string; includeDetails: boolean; limit: number }): unknown {
  const campaign = context.state.campaigns.find((item) => item.id === context.campaignId);
  const systems = registeredSystems(context.state)
    .filter((system) => !input.systemId || system.id === input.systemId)
    .map((system) => ({
      ...systemRuntimeInfo({ state: context.state }, system),
      active: campaign?.defaultSystemId === system.id,
      templates:
        input.includeDetails && hasSystemRuntimeCapability(system.id, "character-templates")
          ? characterTemplatesForSystem(system.id)
              .slice(0, input.limit)
              .map((template) => ({ id: template.id, name: template.name, actorType: template.actorType, systemId: template.systemId }))
          : undefined,
      origins: input.includeDetails && system.id === DND_5E_SRD_SYSTEM_ID ? dnd5eSrdCharacterOrigins() : undefined,
      encounterThreats:
        input.includeDetails && hasSystemRuntimeCapability(system.id, "encounter-builder")
          ? encounterThreatsForSystem(system.id)
              .slice(0, input.limit)
              .map((threat) => ({ id: threat.id, name: threat.name, challenge: "challenge" in threat ? threat.challenge : undefined, xp: "xp" in threat ? threat.xp : undefined }))
          : undefined,
      compendium:
        input.includeDetails && hasSystemRuntimeCapability(system.id, "compendium")
          ? compendiumEntriesForSystem(system.id)
              .slice(0, input.limit)
              .map((entry) => ({ id: entry.id, type: entry.type, name: entry.name, summary: entry.summary }))
          : undefined,
    }));
  if (input.systemId && systems.length === 0) return toolError("not_found", { entity: "system", id: input.systemId });
  const actor = input.actorId ? context.state.actors.find((item) => item.id === input.actorId && item.campaignId === context.campaignId) : undefined;
  if (input.actorId && !actor) return toolError("not_found", { entity: "actor", id: input.actorId });
  const actorStore = { state: context.state, save: () => undefined, replace: () => undefined } satisfies StateStore;
  const actorPrivateDataVisible = actor ? canReadActorPrivateData(actorStore, context.userId, context.campaignId, actor) : false;
  return { defaultSystemId: campaign?.defaultSystemId, systems, actor: actor ? { id: actor.id, name: actor.name, systemId: actor.systemId, privateDataVisible: actorPrivateDataVisible, ...(actorPrivateDataVisible ? { sheet: systemSheetForStore(actorStore, actor, actorItems(actorStore, actor)), advancementOptions: advancementOptionsForActor(actor) } : {}) } : undefined };
}

export function readPluginsToolOutput(context: AiToolContext, input: { pluginId?: string; includeStorage: boolean; limit: number }): unknown {
  const campaignPluginGrants = context.state.permissionGrants.filter((grant) => grant.campaignId === context.campaignId && grant.subjectType === "plugin");
  const pluginIds = new Set(campaignPluginGrants.map((grant) => grant.subjectId));
  if (input.pluginId && !pluginIds.has(input.pluginId)) return toolError("not_found", { entity: "plugin", id: input.pluginId });
  const pluginGrants = campaignPluginGrants.filter((grant) => !input.pluginId || grant.subjectId === input.pluginId);
  const storage = input.includeStorage
    ? context.state.pluginStorage
        .filter((entry) => entry.campaignId === context.campaignId && pluginIds.has(entry.pluginId) && (!input.pluginId || entry.pluginId === input.pluginId))
        .sort((left, right) => left.pluginId.localeCompare(right.pluginId) || left.key.localeCompare(right.key))
        .slice(0, input.limit)
        .map((entry) => ({ id: entry.id, pluginId: entry.pluginId, key: entry.key, valueSize: JSON.stringify(entry.value).length, updatedByType: entry.updatedByType, updatedById: entry.updatedById, createdAt: entry.createdAt, updatedAt: entry.updatedAt }))
    : undefined;
  return {
    installed: pluginGrants.slice(0, input.limit).map((grant) => ({ pluginId: grant.subjectId, permissions: grant.permissions, metadata: grant.metadata, createdAt: grant.createdAt, updatedAt: grant.updatedAt })),
    reviews: context.state.pluginReviews
      .filter((review) => pluginIds.has(review.pluginId) && (!input.pluginId || review.pluginId === input.pluginId))
      .slice(0, input.limit)
      .map((review) => ({ pluginId: review.pluginId, version: review.version, status: review.status, reviewedAt: review.reviewedAt })),
    storage,
    registryNote: "Plugin install, configure, registry sync, storage writes, and chat-command execution are intentionally excluded from the agent MCP surface.",
  };
}

export function readContentImportsToolOutput(context: AiToolContext, input: { importId?: string; status?: string; limit: number }): unknown {
  const imports = context.state.contentImports
    .filter((batch) => batch.campaignId === context.campaignId)
    .filter((batch) => batch.status !== "deleted")
    .filter((batch) => !input.importId || batch.id === input.importId)
    .filter((batch) => !input.status || batch.status === input.status)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, input.limit)
    .map((batch) => ({ id: batch.id, status: batch.status, source: { sourceName: batch.source.sourceName, adapterId: batch.source.adapterId, adapterName: batch.source.sourceType, license: batch.source.license }, entityCount: batch.entities.length, selectedEntityIds: batch.selectedEntityIds, appliedRecordCount: batch.appliedRecords.length, appliedAt: batch.appliedAt, rolledBackAt: batch.rolledBackAt, deletedAt: batch.deletedAt, entities: batch.entities.slice(0, 20).map((entity) => ({ id: entity.id, kind: entity.kind, name: entity.name, warnings: entity.warnings, dataKeys: Object.keys(entity.data ?? {}) })), createdAt: batch.createdAt, updatedAt: batch.updatedAt }));
  if (input.importId && imports.length === 0) return toolError("not_found", { entity: "contentImport", id: input.importId });
  return { importId: input.importId, status: input.status, count: imports.length, imports, mutationNote: "Content import apply, rollback, delete, and raw import are intentionally not exposed as direct agent MCP tools." };
}

export async function draftAiEditLayerApplyToolOutput(context: AiToolContext, request: Record<string, unknown>): Promise<ProposalToolOutput | ToolErrorOutput> {
  const requestedEditSceneId = stringFromRecord(request, "aiEditSceneId");
  const targetSceneId = stringFromRecord(request, "targetSceneId");
  const targetScene = targetSceneId ? context.state.scenes.find((scene) => scene.id === targetSceneId && scene.campaignId === context.campaignId) : (context.state.scenes.find((scene) => scene.campaignId === context.campaignId && scene.active) ?? context.state.scenes.find((scene) => scene.campaignId === context.campaignId));
  if (targetSceneId && !targetScene) return toolError("not_found", { entity: "scene", id: targetSceneId });
  const aiEditScene = requestedEditSceneId ? context.state.scenes.find((scene) => scene.id === requestedEditSceneId && scene.campaignId === context.campaignId) : targetScene ? findAiEditSceneForTarget(context.state, context.campaignId, targetScene.id) : undefined;
  if (!aiEditScene) return toolError("not_found", { entity: "ai_edit_scene", id: requestedEditSceneId ?? targetSceneId ?? "active" });
  if (aiEditScene.folder !== AI_EDIT_SCENE_FOLDER) return toolError("invalid_tool_input", { message: "Scene is not an AI edit layer.", sceneId: aiEditScene.id });
  const resolvedTargetSceneId = stringFromRecord(aiEditScene.metadata, "targetSceneId") ?? targetScene?.id;
  const resolvedTargetScene = resolvedTargetSceneId ? context.state.scenes.find((scene) => scene.id === resolvedTargetSceneId && scene.campaignId === context.campaignId) : undefined;
  if (!resolvedTargetScene) return toolError("not_found", { entity: "target_scene", id: resolvedTargetSceneId ?? "" });
  const draft = draftAiEditLayerApplyChanges(context.state, aiEditScene, resolvedTargetScene);
  if (draft.changes.length === 0) return toolError("empty_change", { entity: "scene", id: aiEditScene.id });
  const title = stringFromRecord(request, "title") ?? `Apply AI edits: ${aiEditScene.name}`;
  const summary = stringFromRecord(request, "summary") ?? `Apply AI edit layer ${aiEditScene.name} onto ${resolvedTargetScene.name}.`;
  const proposalId = await context.createProposal({ title, summary, changes: draft.changes });
  return { proposalId, title, changeCount: draft.changes.length, aiEditSceneId: aiEditScene.id, targetSceneId: resolvedTargetScene.id, copiedTokenCount: draft.copiedTokenCount, replacedTokenCount: draft.replacedTokenCount };
}

function draftAiEditLayerApplyChanges(state: EngineState, aiEditScene: Scene, targetScene: Scene): { changes: ProposalChange[]; copiedTokenCount: number; replacedTokenCount: number } {
  const appliedAt = nowIso();
  const sceneData: Record<string, unknown> = { metadata: { ...targetScene.metadata, aiEditAppliedSceneId: aiEditScene.id, aiEditAppliedAt: appliedAt } };
  if (aiEditScene.backgroundAssetId) sceneData.backgroundAssetId = aiEditScene.backgroundAssetId;
  if (aiEditScene.fog.length > 0) sceneData.fog = cloneJsonValue(aiEditScene.fog);
  if (aiEditScene.walls.length > 0) sceneData.walls = cloneJsonValue(aiEditScene.walls);
  if (aiEditScene.lights.length > 0) sceneData.lights = cloneJsonValue(aiEditScene.lights);
  if ((aiEditScene.annotations?.length ?? 0) > 0) sceneData.annotations = cloneJsonValue(aiEditScene.annotations ?? []);
  const changes: ProposalChange[] = [{ entity: "scene", action: "update", id: targetScene.id, data: sceneData }];
  const replacementTokens = state.tokens.filter((token) => token.sceneId === targetScene.id && token.metadata.aiEditSourceSceneId === aiEditScene.id);
  for (const token of replacementTokens) changes.push({ entity: "token", action: "delete", id: token.id, data: {} });
  const sourceTokens = state.tokens.filter((token) => token.sceneId === aiEditScene.id);
  for (const source of sourceTokens) {
    const token = createTimestamped("tok", { sceneId: targetScene.id, actorId: source.actorId, name: source.name, x: source.x, y: source.y, width: source.width, height: source.height, rotation: source.rotation, elevation: source.elevation, layer: source.layer, hidden: source.hidden, locked: source.locked, visionEnabled: source.visionEnabled, visionRadius: source.visionRadius, brightVisionRadius: source.brightVisionRadius, dimVisionRadius: source.dimVisionRadius, senses: cloneJsonValue(source.senses ?? []) as Token["senses"], ...(source.lamp ? { lamp: { ...source.lamp } } : {}), disposition: source.disposition, imageAssetId: source.imageAssetId, ownerUserIds: source.ownerUserIds, notes: source.notes, conditions: cloneJsonValue(source.conditions ?? []) as Token["conditions"], auras: cloneJsonValue(source.auras ?? []) as Token["auras"], targetedByUserIds: [], metadata: { ...source.metadata, aiEditSourceSceneId: aiEditScene.id, aiEditSourceTokenId: source.id } }) satisfies Token;
    changes.push({ entity: "token", action: "create", data: { ...token } });
  }
  return { changes, copiedTokenCount: sourceTokens.length, replacedTokenCount: replacementTokens.length };
}

function redactedUserToolSummary(user: User | undefined): Record<string, unknown> | undefined {
  if (!user) return undefined;
  return { id: user.id, displayName: user.displayName, email: user.email, serverAdmin: user.serverAdmin, disabledAt: user.disabledAt, disabledReason: user.disabledReason, passwordResetRequired: user.passwordResetRequired, createdAt: user.createdAt, updatedAt: user.updatedAt };
}

function rosterUserToolSummary(user: User | undefined): Pick<User, "id" | "displayName"> | undefined {
  if (!user) return undefined;
  return { id: user.id, displayName: user.displayName };
}

export function readBoardStateToolOutput(context: AiToolContext, scene: Scene, selectedTokenIds: string[]): BoardStateToolOutput {
  const store = { state: context.state, save: () => undefined, replace: () => undefined } satisfies StateStore;
  scene = scenePayloadForUser(store, context.userId, scene);
  const sceneTokens = context.state.tokens.filter((token) => token.sceneId === scene.id);
  const visibleTokens = visibleTokensForUser(store, context.userId, context.campaignId, sceneTokens);
  const visibleTokenIds = new Set(visibleTokens.map((token) => token.id));
  const mapAsset = scene.backgroundAssetId ? context.state.assets.find((asset) => asset.id === scene.backgroundAssetId && asset.campaignId === context.campaignId) : undefined;
  const activeCombat = context.state.combats.find((combat) => combat.campaignId === context.campaignId && combat.active);
  const visibleActiveCombat = activeCombat ? combatPayloadForUser(store, context.userId, activeCombat) : undefined;
  const annotationLayerCounts = { measurement: 0, effects: 0, drawings: 0, notes: 0 } satisfies Record<SceneAnnotationLayer, number>;
  for (const annotation of scene.annotations ?? []) {
    annotationLayerCounts[annotation.layer ?? boardAnnotationDefaultLayer(annotation.kind)] += 1;
  }
  const tokenLayerCounts = { map: 0, player: 0, gm: 0 } satisfies Record<TokenLayer, number>;
  for (const token of visibleTokens) tokenLayerCounts[tokenLayer(token)] += 1;
  return {
    scene: { id: scene.id, name: scene.name, active: scene.active, width: scene.width, height: scene.height, gridType: scene.gridType, gridSize: scene.gridSize, backgroundAssetId: scene.backgroundAssetId },
    mapAsset: mapAsset ? { id: mapAsset.id, name: mapAsset.name, mimeType: mapAsset.mimeType, sizeBytes: mapAsset.sizeBytes, lifecycleStatus: mapAsset.lifecycle?.status ?? "active" } : undefined,
    tokens: visibleTokens
      .sort((left, right) => tokenLayer(left).localeCompare(tokenLayer(right)) || left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
      .slice(0, 100)
      .map((token) => ({ id: token.id, name: token.name, actorId: token.actorId, x: token.x, y: token.y, width: token.width, height: token.height, layer: tokenLayer(token), hidden: token.hidden, disposition: token.disposition, imageAssetId: token.imageAssetId })),
    tokenLayerCounts,
    selectedTokens: selectedTokenIds.filter((id) => visibleTokenIds.has(id)).slice(0, 50),
    fog: { active: scene.fog.some((fog) => !fog.hidden), regionCount: scene.fog.length, historyCount: scene.fogHistory?.length ?? 0, sample: scene.fog.slice(0, 12).map((fog) => ({ id: fog.id, mode: fog.mode ?? "reveal", shape: fog.shape ?? "circle", hidden: fog.hidden, x: fog.x, y: fog.y, radius: fog.radius, pointCount: fog.points?.length ?? 0 })) },
    walls: { count: scene.walls.length, terrainCount: scene.walls.filter((wall) => wall.kind === "terrain").length, sample: scene.walls.slice(0, 12).map((wall) => ({ id: wall.id, kind: wall.kind ?? "wall", x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2, blocksVision: wall.blocksVision, blocksMovement: wall.blocksMovement ?? wall.kind !== "terrain" })) },
    lights: { count: scene.lights.length, sample: scene.lights.slice(0, 12).map((light) => ({ id: light.id, x: light.x, y: light.y, radius: light.radius, brightRadius: light.brightRadius, dimRadius: light.dimRadius, color: light.color, intensity: light.intensity })) },
    annotations: { count: scene.annotations?.length ?? 0, layerCounts: annotationLayerCounts, sample: (scene.annotations ?? []).slice(0, 12).map((annotation) => ({ id: annotation.id, kind: annotation.kind, layer: annotation.layer ?? boardAnnotationDefaultLayer(annotation.kind), pointCount: annotation.points.length, color: annotation.color, label: annotation.label })) },
    activeCombat: visibleActiveCombat
      ? {
          id: visibleActiveCombat.id,
          round: visibleActiveCombat.round,
          turnIndex: visibleActiveCombat.turnIndex,
          combatantCount: visibleActiveCombat.combatants.length,
          currentCombatantId: visibleActiveCombat.turnPresentation?.currentCombatantId,
          combatants: visibleActiveCombat.combatants
            .filter((combatant) => !combatant.tokenId || visibleTokenIds.has(combatant.tokenId))
            .slice(0, 20)
            .map((combatant) => ({ id: combatant.id, tokenId: combatant.tokenId, actorId: combatant.actorId, name: combatant.name, initiative: combatant.initiative, defeated: combatant.defeated })),
        }
      : undefined,
  };
}

function boardAnnotationDefaultLayer(kind: SceneAnnotationKind): SceneAnnotationLayer {
  if (kind === "ruler") return "measurement";
  if (kind === "template") return "effects";
  if (kind === "drawing") return "drawings";
  return "notes";
}

export function actorReadToolSummary(context: AiToolContext, actor: Actor): ActorReadToolOutput["actors"][number] {
  const store = { state: context.state, save: () => undefined, replace: () => undefined } satisfies StateStore;
  const privateDataVisible = canReadActorPrivateData(store, context.userId, context.campaignId, actor);
  if (!privateDataVisible) {
    return { id: actor.id, name: actor.name, type: actor.type, systemId: actor.systemId, privateDataVisible, ownerUserId: actor.ownerUserId, imageAssetId: actor.imageAssetId, pools: {}, conditions: [], itemCount: 0, items: [], actions: [], createdAt: actor.createdAt, updatedAt: actor.updatedAt };
  }
  const items = context.state.items.filter((item) => item.actorId === actor.id && item.campaignId === actor.campaignId);
  const calculationContext = calculationOverrideContextForActor(store, actor, items);
  return {
    id: actor.id,
    name: actor.name,
    type: actor.type,
    systemId: actor.systemId,
    privateDataVisible,
    ownerUserId: actor.ownerUserId,
    imageAssetId: actor.imageAssetId,
    pools: actorReadToolPools(actor),
    conditions: actorReadToolConditions(actor),
    itemCount: items.length,
    items: items.slice(0, 12).map(actorReadToolItemSummary),
    actions: systemQuickRollsForStore(store, actor, items, calculationContext)
      .slice(0, 20)
      .map((action) => ({ rollId: action.id, label: action.label, formula: action.formula })),
    createdAt: actor.createdAt,
    updatedAt: actor.updatedAt,
  };
}

function actorReadToolPools(actor: Actor): Record<string, { current?: number; max?: number }> {
  const pools: Record<string, { current?: number; max?: number }> = {};
  for (const key of ["hp", "stamina", "composure", "focus"]) {
    const value = actor.data[key];
    if (!isRecord(value)) continue;
    const current = typeof value.current === "number" ? value.current : undefined;
    const max = typeof value.max === "number" ? value.max : undefined;
    if (current !== undefined || max !== undefined) pools[key] = { current, max };
  }
  return pools;
}

function actorReadToolConditions(actor: Actor): string[] {
  const conditions = actor.data.conditions;
  if (!Array.isArray(conditions)) return [];
  return conditions.filter((condition): condition is string => typeof condition === "string").slice(0, 20);
}

function actorReadToolItemSummary(item: Item): ActorReadToolOutput["actors"][number]["items"][number] {
  const data = isRecord(item.data) ? item.data : {};
  return { id: item.id, name: item.name, type: item.type, quantity: typeof data.quantity === "number" ? data.quantity : undefined, equipped: typeof data.equipped === "boolean" ? data.equipped : undefined };
}

export function resolveSystemActionRoll(quickRolls: Array<{ id: string; label: string; formula: string; metadata?: Record<string, unknown> }>, actionRollId: string | undefined, actionName: string | undefined): { id: string; label: string; formula: string; metadata?: Record<string, unknown> } | undefined {
  if (actionRollId) return quickRolls.find((action) => action.id === actionRollId);
  if (!actionName) return undefined;
  const normalized = normalizeActionLookup(actionName);
  return quickRolls.find((action) => normalizeActionLookup(action.label) === normalized || normalizeActionLookup(action.id) === normalized);
}

export function normalizeActionLookup(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function readOnlyToolStore(context: AiToolContext): StateStore {
  return { state: context.state, save: () => undefined, replace: () => undefined };
}

export function tokenForCampaign(context: AiToolContext, tokenId: string): Token | undefined {
  return context.state.tokens.find((token) => token.id === tokenId && context.state.scenes.some((scene) => scene.id === token.sceneId && scene.campaignId === context.campaignId));
}
