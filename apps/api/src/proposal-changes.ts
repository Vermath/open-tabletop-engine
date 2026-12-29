import type { AiProviderEvent } from "@open-tabletop/ai-core";
import {
  createEvent, createId, type EngineEvent, type EngineState, type JournalEntry, normalizeJournalEntry, nowIso,
  type PermissionName, type Proposal, type ProposalChange, sceneGridSize, type Visibility,
} from "@open-tabletop/core";
import { tokenCoordinatesFromGridCenter } from "./ai-scene-drafts.js";
import type { AutoAppliedProposalToolOutput } from "./ai-tool-results.js";
import { stringArrayFromRecord, visibilityFromRecord } from "./app-values.js";
import { checkAssetDestinations } from "./asset-reservations.js";
import { pendingProposalAssetForDelivery } from "./asset-records.js";
import { campaignIdForScene } from "./campaign-record-access.js";
import { hasDoorAccess } from "./door-offers.js";
import { pluginProposalDataProblem } from "./plugin-installation-guards.js";
import { isRecord, stringFromRecord } from "./route-input.js";
import { containsForegroundData } from "./scene-foreground.js";
import { seatFloors } from "./scene-levels.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

export interface ProposalCreateBody extends Partial<Pick<Proposal, "title" | "summary" | "changesJson" | "diffJson">> {
  createdByType?: unknown;
  sourceId?: unknown;
  expectedUpdatedAt?: unknown;
}

const proposalChangeEntities = new Set<ProposalChange["entity"]>(["campaign", "world", "scene", "token", "actor", "item", "journal", "handout", "chat", "roll", "diceMacro", "encounter", "combat", "asset", "fogPreset", "pluginStorage"]);

const proposalChangeActions = new Set<ProposalChange["action"]>(["create", "update", "delete"]);

const campaignProposalMutableFields = new Set(["name", "description", "defaultSystemId", "visibility"]);

export function prepareProposalChanges(store: StateStore, campaignId: string, userId: string, value: unknown, options: { currentProposalId?: string } = {}): { changes: ProposalChange[] } | { error: string; message: string } {
  if (!Array.isArray(value)) return { error: "invalid_proposal_changes", message: "Proposal changesJson must be an array" };
  const changes: ProposalChange[] = [];
  for (const [index, rawChange] of value.entries()) {
    const change = proposalChangeFromInput(rawChange);
    if (!change) return { error: "invalid_proposal_change", message: `Proposal change ${index + 1} is invalid` };
    if (change.entity === "scene" && containsForegroundData(change.data)) return { error: "invalid_proposal_change", message: "Edit the foreground through the scene foreground command" };
    if (change.entity === "scene" && hasDoorAccess(change.data)) return { error: "invalid_proposal_change", message: "Set player access directly on a door or window." };
    if (change.entity === "scene" && ("soundZones" in change.data || "sceneMix" in change.data || "scenePhases" in change.data)) return { error: "invalid_proposal_change", message: "Set private map sounds directly on the scene." };
    if (change.entity === "scene" && ("levels" in change.data || "occupiedLevel" in change.data)) return { error: "invalid_proposal_change", message: "Edit passages through the levels command" };
    if (change.entity === "scene" && "mapPins" in change.data) return { error: "invalid_proposal_change", message: "Edit map pins through the scene map pin command" };
    changes.push(change);
  }
  const normalizedChanges = normalizeProposalChanges(changes, campaignId, userId, store.state);
  checkProposalAssets(store, normalizedChanges);
  if (options.currentProposalId) {
    const current = store.state.proposals.find((row) => row.id === options.currentProposalId && row.campaignId === campaignId);
    const problem = current && pluginProposalDataProblem(store, current, normalizedChanges);
    if (problem) return { error: "invalid_proposal_scope", message: problem };
  }
  const createdSceneIds = new Set(
    normalizedChanges
      .filter((change) => change.entity === "scene" && change.action === "create")
      .map((change) => stringFromRecord(change.data, "id"))
      .filter((id): id is string => Boolean(id)),
  );
  const createdActorIds = new Set(
    normalizedChanges
      .filter((change) => change.entity === "actor" && change.action === "create")
      .map((change) => stringFromRecord(change.data, "id"))
      .filter((id): id is string => Boolean(id)),
  );
  const createdWorldIds = new Set(
    normalizedChanges
      .filter((change) => change.entity === "world" && change.action === "create")
      .map((change) => stringFromRecord(change.data, "id"))
      .filter((id): id is string => Boolean(id)),
  );
  for (const [index, change] of normalizedChanges.entries()) {
    const scopeError = proposalChangeScopeError(store, campaignId, change, createdSceneIds, createdActorIds, createdWorldIds, options);
    if (scopeError) return { error: "invalid_proposal_scope", message: `Proposal change ${index + 1} ${scopeError}` };
  }
  return { changes: normalizedChanges };
}

function proposalChangeFromInput(value: unknown): ProposalChange | undefined {
  if (!isRecord(value)) return undefined;
  if (!proposalChangeEntities.has(value.entity as ProposalChange["entity"])) return undefined;
  if (!proposalChangeActions.has(value.action as ProposalChange["action"])) return undefined;
  const entity = value.entity as ProposalChange["entity"];
  const action = value.action as ProposalChange["action"];
  const id = typeof value.id === "string" && value.id.trim() ? value.id.trim() : undefined;
  if (action !== "create" && !id) return undefined;
  const data = isRecord(value.data) ? { ...value.data } : {};
  return id ? { entity, action, id, data } : { entity, action, data };
}

function proposalChangeScopeError(store: StateStore, campaignId: string, change: ProposalChange, createdSceneIds: Set<string>, createdActorIds: Set<string>, createdWorldIds: Set<string>, options: { currentProposalId?: string }): string | undefined {
  if (change.entity === "campaign") {
    if (change.action === "create") return "cannot create campaigns from a campaign proposal";
    if (change.action === "delete") return "cannot delete campaigns from a campaign proposal";
    const targetId = change.id ?? stringFromRecord(change.data, "id");
    if (targetId !== campaignId) return "targets a different campaign";
    const immutableField = Object.keys(change.data).find((field) => !campaignProposalMutableFields.has(field));
    return immutableField ? `cannot edit immutable or lifecycle campaign field ${immutableField}` : undefined;
  }
  if (change.action === "create") return proposalCreateScopeError(store, campaignId, change, createdSceneIds, createdActorIds, createdWorldIds, options);
  const existingCampaignId = campaignIdForProposalEntity(store, change.entity, change.id);
  if (!existingCampaignId) return `targets a missing ${change.entity}`;
  if (existingCampaignId !== campaignId) return `targets a ${change.entity} outside this campaign`;
  const dataCampaignId = stringFromRecord(change.data, "campaignId");
  if (dataCampaignId && dataCampaignId !== campaignId) return `moves a ${change.entity} outside this campaign`;
  const sceneScopeError = proposalSceneReferenceScopeError(store, campaignId, change.data, createdSceneIds);
  if (sceneScopeError) return sceneScopeError;
  const actorScopeError = proposalActorReferenceScopeError(store, campaignId, change.data, createdActorIds);
  if (actorScopeError) return actorScopeError;
  const worldScopeError = proposalWorldReferenceScopeError(store, campaignId, change.data, createdWorldIds);
  if (worldScopeError) return worldScopeError;
  return undefined;
}

function proposalCreateScopeError(store: StateStore, campaignId: string, change: ProposalChange, createdSceneIds: Set<string>, createdActorIds: Set<string>, createdWorldIds: Set<string>, options: { currentProposalId?: string }): string | undefined {
  const createdId = stringFromRecord(change.data, "id");
  if (createdId && proposalEntityExists(store, change.entity, createdId, options)) return `creates a ${change.entity} id that already exists`;
  if (change.entity === "token") {
    const sceneId = stringFromRecord(change.data, "sceneId");
    if (!sceneId) return "must include a sceneId for token creation";
    if (!createdSceneIds.has(sceneId) && !store.state.scenes.some((scene) => scene.id === sceneId && scene.campaignId === campaignId)) return "creates a token outside this campaign";
    return proposalActorReferenceScopeError(store, campaignId, change.data, createdActorIds);
  }
  const dataCampaignId = stringFromRecord(change.data, "campaignId");
  if (dataCampaignId !== campaignId) return `creates a ${change.entity} outside this campaign`;
  const sceneScopeError = proposalSceneReferenceScopeError(store, campaignId, change.data, createdSceneIds);
  if (sceneScopeError) return sceneScopeError;
  const actorScopeError = proposalActorReferenceScopeError(store, campaignId, change.data, createdActorIds);
  if (actorScopeError) return actorScopeError;
  const worldScopeError = proposalWorldReferenceScopeError(store, campaignId, change.data, createdWorldIds);
  if (worldScopeError) return worldScopeError;
  return undefined;
}

function proposalEntityExists(store: StateStore, entity: ProposalChange["entity"], id: string, options: { currentProposalId?: string } = {}): boolean {
  switch (entity) {
    case "campaign":
      return store.state.campaigns.some((item) => item.id === id);
    case "world":
      return store.state.worlds.some((item) => item.id === id);
    case "scene":
      return store.state.scenes.some((item) => item.id === id);
    case "token":
      return store.state.tokens.some((item) => item.id === id);
    case "actor":
      return store.state.actors.some((item) => item.id === id);
    case "item":
      return store.state.items.some((item) => item.id === id);
    case "journal":
      return store.state.journals.some((item) => item.id === id);
    case "handout":
      return store.state.handouts.some((item) => item.id === id);
    case "chat":
      return store.state.chat.some((item) => item.id === id);
    case "roll":
      return store.state.rolls.some((item) => item.id === id);
    case "diceMacro":
      return store.state.diceMacros.some((item) => item.id === id);
    case "encounter":
      return store.state.encounters.some((item) => item.id === id);
    case "campaignSession":
      return store.state.campaignSessions.some((item) => item.id === id);
    case "combat":
      return store.state.combats.some((item) => item.id === id);
    case "asset":
      return store.state.assets.some((item) => item.id === id) || Boolean(pendingProposalAssetForDelivery(store, id, options.currentProposalId));
    case "fogPreset":
      return store.state.fogPresets.some((item) => item.id === id);
    case "pluginStorage":
      return store.state.pluginStorage.some((item) => item.id === id);
    case "aiMemory":
      return store.state.aiMemory.some((item) => item.id === id);
  }
}

function proposalSceneReferenceScopeError(store: StateStore, campaignId: string, data: Record<string, unknown>, createdSceneIds: Set<string>): string | undefined {
  const sceneId = stringFromRecord(data, "sceneId");
  if (!sceneId) return undefined;
  if (createdSceneIds.has(sceneId) || store.state.scenes.some((scene) => scene.id === sceneId && scene.campaignId === campaignId)) return undefined;
  return "references a scene outside this campaign";
}

function proposalActorReferenceScopeError(store: StateStore, campaignId: string, data: Record<string, unknown>, createdActorIds: Set<string> = new Set()): string | undefined {
  const actorId = stringFromRecord(data, "actorId");
  if (!actorId) return undefined;
  if (createdActorIds.has(actorId)) return undefined;
  return store.state.actors.some((actor) => actor.id === actorId && actor.campaignId === campaignId) ? undefined : "references an actor outside this campaign";
}

function proposalWorldReferenceScopeError(store: StateStore, campaignId: string, data: Record<string, unknown>, createdWorldIds: Set<string> = new Set()): string | undefined {
  const worldId = stringFromRecord(data, "worldId");
  if (!worldId) return undefined;
  if (createdWorldIds.has(worldId)) return undefined;
  return store.state.worlds.some((world) => world.id === worldId && world.campaignId === campaignId) ? undefined : "references a world outside this campaign";
}

function campaignIdForProposalEntity(store: StateStore, entity: ProposalChange["entity"], id: string | undefined): string | undefined {
  if (!id) return undefined;
  switch (entity) {
    case "world":
      return store.state.worlds.find((item) => item.id === id)?.campaignId;
    case "scene":
      return store.state.scenes.find((item) => item.id === id)?.campaignId;
    case "token": {
      const token = store.state.tokens.find((item) => item.id === id);
      return token ? campaignIdForScene(store, token.sceneId) : undefined;
    }
    case "actor":
      return store.state.actors.find((item) => item.id === id)?.campaignId;
    case "item":
      return store.state.items.find((item) => item.id === id)?.campaignId;
    case "journal":
      return store.state.journals.find((item) => item.id === id)?.campaignId;
    case "handout":
      return store.state.handouts.find((item) => item.id === id)?.campaignId;
    case "chat":
      return store.state.chat.find((item) => item.id === id)?.campaignId;
    case "roll":
      return store.state.rolls.find((item) => item.id === id)?.campaignId;
    case "diceMacro":
      return store.state.diceMacros.find((item) => item.id === id)?.campaignId;
    case "encounter":
      return store.state.encounters.find((item) => item.id === id)?.campaignId;
    case "campaignSession":
      return store.state.campaignSessions.find((item) => item.id === id)?.campaignId;
    case "combat":
      return store.state.combats.find((item) => item.id === id)?.campaignId;
    case "asset":
      return store.state.assets.find((item) => item.id === id)?.campaignId ?? pendingProposalAssetForDelivery(store, id)?.campaignId;
    case "fogPreset":
      return store.state.fogPresets.find((item) => item.id === id)?.campaignId;
    case "pluginStorage":
      return store.state.pluginStorage.find((item) => item.id === id)?.campaignId;
    case "aiMemory":
      return store.state.aiMemory.find((item) => item.id === id)?.campaignId;
    case "campaign":
      return store.state.campaigns.find((item) => item.id === id)?.id;
  }
}

export function normalizeProposalChanges(changes: ProposalChange[], campaignId: string, userId: string, state?: EngineState): ProposalChange[] {
  return changes.map((change) => {
    const data = { ...change.data };
    if (change.entity === "token" && change.action === "create") normalizeProposalTokenCreateData(data, state);
    if (change.action !== "create") return { ...change, data };
    if (typeof data.id !== "string") data.id = createId(prefixForProposalEntity(change.entity));
    if (change.entity !== "token" && typeof data.campaignId !== "string") data.campaignId = campaignId;
    if (typeof data.createdAt !== "string") data.createdAt = nowIso();
    if (typeof data.updatedAt !== "string") data.updatedAt = data.createdAt;

    if (change.entity === "scene") {
      // Storage adds these lists. Without them here, undo would see the stored scene as edited.
      if (!Array.isArray(data.difficultTerrain)) data.difficultTerrain = [];
      if (!Array.isArray(data.coverOverrides)) data.coverOverrides = [];
    }

    if (change.entity === "journal") {
      if (typeof data.visibility !== "string") data.visibility = "gm_only";
      if (!Array.isArray(data.visibleToUserIds)) data.visibleToUserIds = [];
      if (!Array.isArray(data.visibleToActorIds)) data.visibleToActorIds = [];
      if (!Array.isArray(data.tags)) data.tags = ["ai"];
      if (typeof data.createdBy !== "string") data.createdBy = userId;
      if (typeof data.updatedBy !== "string") data.updatedBy = userId;
      // Proposal revert guards must snapshot the same additive shape that
      // persistence normalization will store. AI-created journal records stay
      // draft until a campaign editor performs an explicit canon review.
      Object.assign(data, normalizeJournalEntry(data as unknown as JournalEntry, userId));
    }

    if (change.entity === "handout") {
      if (typeof data.visibility !== "string") data.visibility = "gm_only";
      if (!Array.isArray(data.visibleToUserIds)) data.visibleToUserIds = [];
      if (!Array.isArray(data.visibleToActorIds)) data.visibleToActorIds = [];
      if (!Array.isArray(data.assetIds)) data.assetIds = [];
      if (!Array.isArray(data.tags)) data.tags = ["ai"];
      if (!Array.isArray(data.readByUserIds)) data.readByUserIds = [];
      if (typeof data.createdBy !== "string") data.createdBy = userId;
      if (typeof data.updatedBy !== "string") data.updatedBy = userId;
    }

    if (change.entity === "pluginStorage") {
      if (typeof data.updatedByType !== "string") data.updatedByType = "plugin";
      if (typeof data.updatedById !== "string") data.updatedById = userId;
    }

    if (change.entity === "diceMacro") {
      if (typeof data.createdBy !== "string") data.createdBy = userId;
      if (data.visibility !== "gm_only") data.visibility = "public";
    }

    if (change.entity === "fogPreset") {
      if (!Array.isArray(data.regions)) data.regions = [];
      if (!isRecord(data.metadata)) data.metadata = { source: "ai_tool" };
    }

    return { ...change, data };
  });
}

function normalizeProposalTokenCreateData(data: Record<string, unknown>, state: EngineState | undefined): void {
  const sceneId = stringFromRecord(data, "sceneId");
  const scene = sceneId && state ? state.scenes.find((item) => item.id === sceneId) : undefined;
  if (!scene) return;
  const width = normalizeProposalTokenDimension(data.width, scene.width, scene.gridSize);
  const height = normalizeProposalTokenDimension(data.height, scene.height, scene.gridSize);
  const centerX = typeof data.centerX === "number" && Number.isFinite(data.centerX) ? data.centerX : typeof data.x === "number" && Number.isFinite(data.x) ? data.x : scene.gridSize / 2;
  const centerY = typeof data.centerY === "number" && Number.isFinite(data.centerY) ? data.centerY : typeof data.y === "number" && Number.isFinite(data.y) ? data.y : scene.gridSize / 2;
  const position = tokenCoordinatesFromGridCenter(scene, width, height, centerX, centerY);
  data.x = position.x;
  data.y = position.y;
  data.width = width;
  data.height = height;
  delete data.centerX;
  delete data.centerY;
  if (typeof data.rotation !== "number" || !Number.isFinite(data.rotation)) data.rotation = 0;
  if (data.layer !== "map" && data.layer !== "player" && data.layer !== "gm") data.layer = "player";
  if (typeof data.hidden !== "boolean") data.hidden = false;
  if (typeof data.locked !== "boolean") data.locked = false;
  if (typeof data.visionEnabled !== "boolean") data.visionEnabled = true;
  if (typeof data.visionRadius !== "number" || !Number.isFinite(data.visionRadius)) data.visionRadius = 160;
  if (data.disposition !== "friendly" && data.disposition !== "neutral" && data.disposition !== "hostile") data.disposition = "neutral";
  if (!Array.isArray(data.conditions)) data.conditions = [];
  if (!Array.isArray(data.auras)) data.auras = [];
  if (!Array.isArray(data.targetedByUserIds)) data.targetedByUserIds = [];
  if (!isRecord(data.metadata)) data.metadata = { source: "ai_tool" };
}

function normalizeProposalTokenDimension(value: unknown, sceneAxisSize: number, gridSize: number): number {
  const safeGridSize = sceneGridSize({ gridSize });
  if (typeof value !== "number" || !Number.isFinite(value)) return Math.min(sceneAxisSize, safeGridSize);
  if (value > 0 && value <= 8) return Math.min(sceneAxisSize, Math.max(safeGridSize, value * safeGridSize));
  if (value > 0 && value < safeGridSize / 2) return Math.min(sceneAxisSize, safeGridSize);
  return Math.min(sceneAxisSize, Math.max(1, Math.round(value)));
}

export function proposalToolSummary(proposal: Proposal): Record<string, unknown> {
  return { id: proposal.id, campaignId: proposal.campaignId, createdByUserId: proposal.createdByUserId, createdByType: proposal.createdByType, sourceId: proposal.sourceId, title: proposal.title, summary: proposal.summary, status: proposal.status, changeCount: proposal.changesJson.length, entities: [...new Set(proposal.changesJson.map((change) => change.entity))], boardStateChanged: proposalTouchesBoardState(proposal), approvalRequired: proposal.status === "pending" && proposal.approvalRequired, approvedByUserId: proposal.approvedByUserId, createdAt: proposal.createdAt, updatedAt: proposal.updatedAt };
}

export function proposalAppliedEntityRefs(proposal: Proposal): Omit<AutoAppliedProposalToolOutput, "proposalId" | "boardStateChanged" | "proposal"> {
  const sceneIds = new Set<string>();
  const createdSceneIds = new Set<string>();
  const updatedSceneIds = new Set<string>();
  const tokenIds = new Set<string>();
  const createdTokenIds = new Set<string>();
  const assetIds = new Set<string>();
  const createdAssetIds = new Set<string>();
  const actorIds = new Set<string>();
  const createdActorIds = new Set<string>();

  for (const change of proposal.changesJson) {
    const id = proposalChangeEntityId(change);
    switch (change.entity) {
      case "scene":
        if (id) {
          sceneIds.add(id);
          if (change.action === "create") createdSceneIds.add(id);
          if (change.action === "update") updatedSceneIds.add(id);
        }
        break;
      case "token":
        if (id) {
          tokenIds.add(id);
          if (change.action === "create") createdTokenIds.add(id);
        }
        if (typeof change.data.sceneId === "string") sceneIds.add(change.data.sceneId);
        break;
      case "asset":
        if (id) {
          assetIds.add(id);
          if (change.action === "create") createdAssetIds.add(id);
        }
        break;
      case "actor":
        if (id) {
          actorIds.add(id);
          if (change.action === "create") createdActorIds.add(id);
        }
        break;
      default:
        break;
    }
  }

  return { sceneIds: [...sceneIds], createdSceneIds: [...createdSceneIds], updatedSceneIds: [...updatedSceneIds], tokenIds: [...tokenIds], createdTokenIds: [...createdTokenIds], assetIds: [...assetIds], createdAssetIds: [...createdAssetIds], actorIds: [...actorIds], createdActorIds: [...createdActorIds] };
}

function proposalChangeEntityId(change: ProposalChange): string | undefined {
  if (change.action === "create") return typeof change.data.id === "string" ? change.data.id : undefined;
  if (typeof change.id === "string") return change.id;
  return typeof change.data.id === "string" ? change.data.id : undefined;
}

export function visibleProposalsForUser(state: EngineState, userId: string, campaignId: string, permissions: PermissionName[]): Proposal[] {
  return state.proposals.filter((proposal) => proposalVisibleToUser(state, userId, campaignId, permissions, proposal));
}

export function proposalVisibleToUser(state: EngineState, userId: string, campaignId: string, permissions: PermissionName[], proposal: Proposal): boolean {
  if (proposal.campaignId !== campaignId) return false;
  if (permissions.includes("ai.applyChanges")) return true;
  if (proposal.createdByType === "ai" && proposal.status === "pending") return false;
  return proposal.changesJson.every((change) => proposalChangePayloadVisibleToUser(state, userId, campaignId, permissions, change));
}

function proposalChangePayloadVisibleToUser(state: EngineState, userId: string, campaignId: string, permissions: PermissionName[], change: ProposalChange): boolean {
  if (change.entity === "journal") return journalProposalChangePayloadVisibleToUser(state, userId, campaignId, permissions, change);
  const canViewPrep = proposalPermissionsIncludePrepAccess(permissions);
  const changeId = proposalChangeEntityId(change);

  if (change.entity === "campaign") return permissions.includes("campaign.update");
  if (change.entity === "world") return permissions.includes("world.read") && canViewPrep;
  if (change.entity === "scene") {
    const existing = changeId ? state.scenes.find((scene) => scene.id === changeId && scene.campaignId === campaignId) : undefined;
    if (existing?.levels && !canViewPrep) return seatFloors(state, campaignId, userId)?.has(existing.id) ?? existing.active;
    const active = typeof change.data.active === "boolean" ? change.data.active : (existing?.active ?? false);
    return canViewPrep || active;
  }
  if (change.entity === "token") {
    const existing = changeId ? state.tokens.find((token) => token.id === changeId) : undefined;
    const sceneId = typeof change.data.sceneId === "string" ? change.data.sceneId : existing?.sceneId;
    const scene = sceneId ? state.scenes.find((candidate) => candidate.id === sceneId && candidate.campaignId === campaignId) : undefined;
    if (!scene) return false;
    if (canViewPrep) return true;
    if (!(scene.levels ? seatFloors(state, campaignId, userId)?.has(scene.id) ?? scene.active : scene.active)) return false;
    const hidden = typeof change.data.hidden === "boolean" ? change.data.hidden : (existing?.hidden ?? false);
    const layer = change.data.layer === "map" || change.data.layer === "player" || change.data.layer === "gm" ? change.data.layer : (existing?.layer ?? "player");
    return !hidden && layer === "player";
  }
  if (change.entity === "actor") {
    const existing = changeId ? state.actors.find((actor) => actor.id === changeId && actor.campaignId === campaignId) : undefined;
    const ownerUserId = typeof change.data.ownerUserId === "string" ? change.data.ownerUserId : existing?.ownerUserId;
    const actorPermissions = isRecord(change.data.permissions) ? change.data.permissions : existing?.permissions;
    const userPermissions = actorPermissions && Array.isArray(actorPermissions[userId]) ? actorPermissions[userId] : [];
    return permissions.includes("actor.readPrivate") || ownerUserId === userId || userPermissions.includes("actor.readPrivate");
  }
  if (change.entity === "item") {
    const existing = changeId ? state.items.find((item) => item.id === changeId && item.campaignId === campaignId) : undefined;
    const actorId = typeof change.data.actorId === "string" ? change.data.actorId : existing?.actorId;
    if (!actorId) return permissions.includes("actor.readPrivate");
    const actor = state.actors.find((candidate) => candidate.id === actorId && candidate.campaignId === campaignId);
    return Boolean(actor && (permissions.includes("actor.readPrivate") || actor.ownerUserId === userId || actor.permissions[userId]?.includes("actor.readPrivate")));
  }
  if (change.entity === "handout") return handoutProposalChangePayloadVisibleToUser(state, userId, campaignId, permissions, change);
  if (change.entity === "chat") {
    const existing = changeId ? state.chat.find((message) => message.id === changeId && message.campaignId === campaignId) : undefined;
    const visibility = change.data.visibility === "public" || change.data.visibility === "gm_only" || change.data.visibility === "whisper" ? change.data.visibility : existing?.visibility;
    const senderUserId = typeof change.data.userId === "string" ? change.data.userId : existing?.userId;
    const recipients = Array.isArray(change.data.recipientUserIds) ? stringArrayFromRecord(change.data, "recipientUserIds") : (existing?.recipientUserIds ?? []);
    return visibility === "public" || (visibility === "gm_only" && permissions.includes("chat.moderate")) || (visibility === "whisper" && (senderUserId === userId || recipients.includes(userId)));
  }
  if (change.entity === "roll") {
    const existing = changeId ? state.rolls.find((roll) => roll.id === changeId && roll.campaignId === campaignId) : undefined;
    const visibility = change.data.visibility === "public" || change.data.visibility === "gm_only" || change.data.visibility === "whisper" ? change.data.visibility : existing?.visibility;
    const rollerUserId = typeof change.data.userId === "string" ? change.data.userId : existing?.userId;
    return visibility === "public" || rollerUserId === userId || (visibility === "gm_only" && permissions.includes("chat.moderate"));
  }
  if (change.entity === "diceMacro") {
    const existing = changeId ? state.diceMacros.find((macro) => macro.id === changeId && macro.campaignId === campaignId) : undefined;
    const visibility = change.data.visibility === "public" || change.data.visibility === "gm_only" ? change.data.visibility : existing?.visibility;
    return visibility === "public" || permissions.includes("campaign.update");
  }
  if (change.entity === "encounter") {
    if (canViewPrep) return true;
    return Boolean(changeId && state.combats.some((combat) => combat.campaignId === campaignId && combat.active && combat.encounterId === changeId));
  }
  if (change.entity === "combat") return permissions.includes("combat.manage");
  if (change.entity === "asset") return canViewPrep;
  if (change.entity === "fogPreset") return permissions.includes("token.reveal");
  if (change.entity === "pluginStorage") return permissions.includes("plugin.configure");
  // Newly introduced proposal entities must opt into an explicit visibility
  // rule. Failing closed prevents a future payload type from leaking by
  // default through terminal proposal history.
  return false;
}

function handoutProposalChangePayloadVisibleToUser(state: EngineState, userId: string, campaignId: string, permissions: PermissionName[], change: ProposalChange): boolean {
  const handoutId = proposalChangeEntityId(change);
  const existing = handoutId ? state.handouts.find((handout) => handout.id === handoutId && handout.campaignId === campaignId) : undefined;
  if (change.action !== "create" && !existing) return false;
  const visibility = visibilityFromRecord(change.data, "visibility", existing?.visibility ?? "gm_only");
  const visibleToUserIds = Array.isArray(change.data.visibleToUserIds) ? stringArrayFromRecord(change.data, "visibleToUserIds") : (existing?.visibleToUserIds ?? []);
  const visibleToActorIds = Array.isArray(change.data.visibleToActorIds) ? stringArrayFromRecord(change.data, "visibleToActorIds") : (existing?.visibleToActorIds ?? []);
  if (visibility === "public" || permissions.includes("handout.readSecret") || visibleToUserIds.includes(userId)) return true;
  return visibleToActorIds.some((actorId) => {
    const actor = state.actors.find((candidate) => candidate.id === actorId && candidate.campaignId === campaignId);
    return actor?.ownerUserId === userId || actor?.permissions[userId]?.includes("actor.readPrivate");
  });
}

export function proposalPermissionsIncludePrepAccess(permissions: PermissionName[]): boolean {
  return ["campaign.update", "scene.create", "scene.update", "scene.delete", "scene.activate", "token.reveal", "combat.manage"].some((permission) => permissions.includes(permission as PermissionName));
}

// Core proposal transitions are copy-on-write. Keep the caller's committed
// session intact until the entire candidate passes validation and is saved.
export function linkAppliedRecapToSessionState(state: EngineState, proposal: Proposal, userId: string): void {
  const sessionId = typeof proposal.diffJson.sessionId === "string" ? proposal.diffJson.sessionId : undefined;
  if (!sessionId) return;
  const session = state.campaignSessions.find((item) => item.id === sessionId && item.campaignId === proposal.campaignId);
  if (!session) return;
  const recapJournalId = proposal.changesJson
    .filter((change) => change.entity === "journal" && change.action === "create")
    .map((change) => (typeof change.data.id === "string" ? change.data.id : undefined))
    .find((id): id is string => Boolean(id));
  state.campaignSessions = state.campaignSessions.map((row) => row === session
    ? { ...row, recapProposalId: proposal.id, recapJournalId, updatedBy: userId, updatedAt: nowIso() }
    : row);
}

export function unlinkRecapFromSession(store: StateStore, proposal: Proposal, userId: string): void {
  unlinkRecapFromSessionState(store.state, proposal, userId);
}

export function unlinkRecapFromSessionState(state: EngineState, proposal: Proposal, userId: string): void {
  const sessionId = typeof proposal.diffJson.sessionId === "string" ? proposal.diffJson.sessionId : undefined;
  if (!sessionId) return;
  const session = state.campaignSessions.find((item) => item.id === sessionId && item.campaignId === proposal.campaignId);
  if (!session || session.recapProposalId !== proposal.id) return;
  state.campaignSessions = state.campaignSessions.map((row) => row === session
    ? { ...row, recapProposalId: undefined, recapJournalId: undefined, updatedBy: userId, updatedAt: nowIso() }
    : row);
}

export function broadcastProposalEntityChanges(store: StateStore, beforeState: EngineState, campaignId: string, changes: ProposalChange[], userId: string, broadcastEvent: (event: EngineEvent) => void): void {
  const explicitEntityKeys = new Set(changes.map((change) => `${change.entity}:${proposalChangeEntityId(change) ?? ""}`));
  for (const change of changes) {
    const id = proposalChangeEntityId(change);
    let payload = proposalChangeRecordFromState(change.action === "delete" ? beforeState : store.state, campaignId, change) ?? { id, campaignId, deleted: change.action === "delete" };
    if (change.entity === "diceMacro" && change.action === "update" && isRecord(payload)) {
      const previous = proposalChangeRecordFromState(beforeState, campaignId, change);
      payload = { ...payload, ...(isRecord(previous) && (previous.visibility === "public" || previous.visibility === "gm_only") ? { previousVisibility: previous.visibility } : {}) };
    }
    appendServerAuditLog(store, userId, {
      campaignId,
      action: `proposal.entity.${change.action}`,
      targetType: change.entity,
      targetId: id,
      after: {
        proposalEntity: change.entity,
        proposalAction: change.action,
        fieldNames: Object.keys(change.data)
          .filter((key) => !["body", "data", "changesJson", "input", "output", "value"].includes(key))
          .slice(0, 30),
      },
    });
    const eventType = proposalEntityEventType(change);
    if (eventType) {
      broadcastEvent(createEvent({ campaignId, type: eventType, actorUserId: userId, targetId: id, payload }));
    } else {
      const campaign = store.state.campaigns.find((item) => item.id === campaignId);
      if (campaign) broadcastEvent(createEvent({ campaignId, type: "campaign.updated", actorUserId: userId, targetId: campaignId, payload: campaign }));
    }
  }
  const deletedActorIds = new Set(
    changes
      .filter((change) => change.entity === "actor" && change.action === "delete")
      .map((change) => proposalChangeEntityId(change))
      .filter((id): id is string => Boolean(id)),
  );
  if (deletedActorIds.size === 0) return;
  for (const beforeEncounter of beforeState.encounters) {
    if (beforeEncounter.campaignId !== campaignId || !beforeEncounter.partyActorIds?.some((id) => deletedActorIds.has(id))) continue;
    if (explicitEntityKeys.has(`encounter:${beforeEncounter.id}`)) continue;
    const encounter = store.state.encounters.find((item) => item.id === beforeEncounter.id && item.campaignId === campaignId);
    if (!encounter) continue;
    appendServerAuditLog(store, userId, { campaignId, action: "proposal.entity.update", targetType: "encounter", targetId: encounter.id, after: { proposalEntity: "encounter", proposalAction: "update", fieldNames: ["partyActorIds"] } });
    broadcastEvent(createEvent({ campaignId, type: "encounter.updated", actorUserId: userId, targetId: encounter.id, payload: encounter }));
  }
}

function proposalEntityEventType(change: ProposalChange): EngineEvent["type"] | undefined {
  const suffix = change.action === "create" ? "created" : change.action === "delete" ? "deleted" : "updated";
  if (change.entity === "world") return `world.${suffix}` as EngineEvent["type"];
  if (change.entity === "scene") return `scene.${suffix}` as EngineEvent["type"];
  if (change.entity === "token") return `token.${suffix}` as EngineEvent["type"];
  if (change.entity === "actor") return `actor.${suffix}` as EngineEvent["type"];
  if (change.entity === "item") return `item.${suffix}` as EngineEvent["type"];
  if (change.entity === "journal") return `journal.${suffix}` as EngineEvent["type"];
  if (change.entity === "handout") return `handout.${suffix}` as EngineEvent["type"];
  if (change.entity === "asset") return `asset.${suffix}` as EngineEvent["type"];
  if (change.entity === "chat") return `chat.message.${suffix}` as EngineEvent["type"];
  if (change.entity === "encounter") return `encounter.${suffix}` as EngineEvent["type"];
  if (change.entity === "roll" && change.action === "create") return "dice.roll.created";
  if (change.entity === "diceMacro") return `dice.macro.${suffix}` as EngineEvent["type"];
  if (change.entity === "combat") return change.action === "create" ? "combat.started" : change.action === "delete" ? "combat.ended" : "combat.turnChanged";
  if (change.entity === "campaign") return "campaign.updated";
  return undefined;
}

function proposalChangeRecordFromState(state: EngineState, campaignId: string, change: ProposalChange): unknown {
  const id = proposalChangeEntityId(change);
  if (!id) return undefined;
  if (change.entity === "campaign") return state.campaigns.find((item) => item.id === id && item.id === campaignId);
  if (change.entity === "world") return state.worlds.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "scene") return state.scenes.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "token") return state.tokens.find((item) => item.id === id && state.scenes.some((scene) => scene.id === item.sceneId && scene.campaignId === campaignId));
  if (change.entity === "actor") return state.actors.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "item") return state.items.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "journal") return state.journals.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "handout") return state.handouts.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "chat") return state.chat.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "roll") return state.rolls.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "diceMacro") return state.diceMacros.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "encounter") return state.encounters.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "campaignSession") return state.campaignSessions.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "combat") return state.combats.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "asset") return state.assets.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "fogPreset") return state.fogPresets.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "pluginStorage") return state.pluginStorage.find((item) => item.id === id && item.campaignId === campaignId);
  if (change.entity === "aiMemory") return state.aiMemory.find((item) => item.id === id && item.campaignId === campaignId);
  return undefined;
}

function journalProposalChangePayloadVisibleToUser(state: EngineState, userId: string, campaignId: string, permissions: PermissionName[], change: ProposalChange): boolean {
  const existing = journalForProposalChange(state, campaignId, change);
  if (change.action !== "create" && !existing) return false;
  if (existing && !journalPayloadVisibleToUser(userId, permissions, existing.visibility, existing.visibleToUserIds)) return false;

  const proposedVisibility = visibilityFromRecord(change.data, "visibility", existing?.visibility ?? "gm_only");
  const proposedVisibleToUserIds = Array.isArray(change.data.visibleToUserIds) ? stringArrayFromRecord(change.data, "visibleToUserIds") : (existing?.visibleToUserIds ?? []);
  return journalPayloadVisibleToUser(userId, permissions, proposedVisibility, proposedVisibleToUserIds);
}

function journalForProposalChange(state: EngineState, campaignId: string, change: ProposalChange): JournalEntry | undefined {
  const journalId = change.id ?? (typeof change.data.id === "string" ? change.data.id : undefined);
  return journalId ? state.journals.find((journal) => journal.id === journalId && journal.campaignId === campaignId) : undefined;
}

function journalPayloadVisibleToUser(userId: string, permissions: PermissionName[], visibility: Visibility, visibleToUserIds: string[]): boolean {
  if (visibility === "public") return true;
  if (permissions.includes("journal.readSecret")) return true;
  return visibleToUserIds.includes(userId);
}

export function proposalTouchesBoardState(proposal: Proposal): boolean {
  return proposal.changesJson.some((change) => change.entity === "scene" || change.entity === "token" || (change.entity === "asset" && change.data.mimeType !== "audio/wav") || change.entity === "combat");
}

export function proposalIdsFromAiEvents(events: AiProviderEvent[]): string[] {
  const proposalIds = new Set<string>();
  for (const event of events) {
    if (event.type === "proposal.created") proposalIds.add(event.proposalId);
  }
  return [...proposalIds];
}

export function blockedAgentProposalChange(changes: ProposalChange[]): Record<string, unknown> | undefined {
  for (const change of changes) {
    if (change.entity === "campaign") return { entity: change.entity, action: change.action, reason: "Agents cannot propose campaign lifecycle or campaign-level changes." };
    if (change.entity === "combat" && (change.action === "create" || change.action === "delete")) return { entity: change.entity, action: change.action, reason: "Agents cannot directly start or end combat." };
    if (change.entity === "combat" && change.action === "update" && ("active" in change.data || "endedAt" in change.data)) {
      return { entity: change.entity, action: change.action, reason: "Agents cannot directly start or end combat." };
    }
  }
  return undefined;
}

function prefixForProposalEntity(entity: ProposalChange["entity"]): string {
  switch (entity) {
    case "campaign":
      return "camp";
    case "world":
      return "world";
    case "scene":
      return "scn";
    case "token":
      return "tok";
    case "actor":
      return "act";
    case "item":
      return "item";
    case "journal":
      return "jnl";
    case "handout":
      return "hnd";
    case "chat":
      return "msg";
    case "roll":
      return "roll";
    case "diceMacro":
      return "mac";
    case "encounter":
      return "enc";
    case "campaignSession":
      return "campsess";
    case "combat":
      return "cmb";
    case "asset":
      return "asset";
    case "fogPreset":
      return "fogp";
    case "pluginStorage":
      return "pstore";
    case "aiMemory":
      return "aimem";
  }
}

export function checkProposalAssets(store: StateStore, changes: ProposalChange[]) {
  checkAssetDestinations(store, changes.flatMap((change) => {
    if (change.entity !== "asset") return [];
    const id = change.action === "create" ? change.data.id : change.id;
    return typeof id === "string" ? [id] : [];
  }));
}

export function missingProposalChangePermission(
  changes: ProposalChange[], permissions: PermissionName[], state: Pick<EngineState, "scenes">, campaignId: string,
): PermissionName | undefined {
  // The first scene goes live automatically. Removing the live map can
  // also pick a replacement, including one just created by the same batch.
  let maps: Set<string> | undefined;
  let active: string | undefined;
  for (const change of changes) {
    const permission = permissionForProposalChange(change);
    if (permission && !permissions.includes(permission)) return permission;
    if (change.entity !== "scene" || permissions.includes("scene.activate")) continue;
    if (change.data.active === true) return "scene.activate";
    if (change.action === "update") continue;
    if (!maps) {
      const scenes = state.scenes.filter((scene) => scene.campaignId === campaignId);
      maps = new Set(scenes.map((scene) => scene.id));
      active = scenes.find((scene) => scene.active)?.id;
    }
    if (change.action === "create") {
      if (!active) return "scene.activate";
      if (typeof change.data.id === "string") maps.add(change.data.id);
    } else if (change.action === "delete" && change.id) {
      maps.delete(change.id);
      if (active === change.id) {
        if (maps.size) return "scene.activate";
        active = undefined;
      }
    }
  }
  return undefined;
}

function permissionForProposalChange(change: ProposalChange): PermissionName | undefined {
  if (change.entity === "campaign") return "campaign.update";
  if (change.entity === "world") {
    if (change.action === "create") return "world.create";
    if (change.action === "delete") return "world.delete";
    return "world.update";
  }
  if (change.entity === "scene") {
    if (change.action === "create") return "scene.create";
    if (change.action === "delete") return "scene.delete";
    return "scene.update";
  }
  if (change.entity === "token") {
    if (change.action === "create") return "token.create";
    if (change.action === "delete") return "token.delete";
    return "token.update";
  }
  if (change.entity === "actor") {
    if (change.action === "create") return "actor.create";
    if (change.action === "delete") return "actor.delete";
    return "actor.update";
  }
  if (change.entity === "journal") {
    if (change.action === "create") return "journal.create";
    if (change.action === "delete") return "journal.delete";
    return "journal.update";
  }
  if (change.entity === "handout") {
    if (change.action === "create") return "handout.create";
    if (change.action === "delete") return "handout.delete";
    return "handout.update";
  }
  if (change.entity === "chat") return change.action === "create" ? "chat.write" : "chat.moderate";
  if (change.entity === "roll") return "dice.roll";
  if (change.entity === "diceMacro") return "campaign.update";
  if (change.entity === "combat") return "combat.manage";
  if (change.entity === "encounter") return "combat.manage";
  if (change.entity === "item") return "actor.update";
  if (change.entity === "asset") {
    if (change.action === "create") return "scene.create";
    return "scene.update";
  }
  if (change.entity === "fogPreset") return "token.reveal";
  if (change.entity === "pluginStorage") return "plugin.configure";
  if (change.entity === "campaignSession" || change.entity === "aiMemory") return "campaign.update";
  return undefined;
}

export function isProposalChange(value: unknown): value is ProposalChange {
  if (!isRecord(value)) return false;
  return typeof value.entity === "string" && typeof value.action === "string" && isRecord(value.data) && ["campaign", "scene", "token", "actor", "item", "journal", "chat", "roll", "diceMacro", "encounter", "combat", "asset", "fogPreset"].includes(value.entity) && ["create", "update", "delete"].includes(value.action);
}

export function pluginCanAccessPreparedScenes(permissions: PermissionName[]): boolean {
  const preparedScenePermissions: PermissionName[] = ["campaign.update", "scene.create", "scene.update", "scene.delete", "scene.activate", "token.reveal", "combat.manage"];
  return preparedScenePermissions.some((permission) => permissions.includes(permission));
}

export function pluginCanReadHiddenTokens(permissions: PermissionName[]): boolean {
  return permissions.includes("token.update") || permissions.includes("scene.update") || permissions.includes("token.reveal");
}

export function proposalVisibleToPluginGrant(store: StateStore, proposal: Proposal, permissions: PermissionName[]): boolean {
  if (permissions.includes("ai.applyChanges")) return true;
  if (proposal.createdByType === "ai" && proposal.status === "pending") return false;
  return proposal.changesJson.every((change) => proposalChangeVisibleToPluginGrant(store, proposal.campaignId, change, permissions));
}

function proposalChangeVisibleToPluginGrant(store: StateStore, campaignId: string, change: ProposalChange, permissions: PermissionName[]): boolean {
  const has = (permission: PermissionName) => permissions.includes(permission);
  const changeId = proposalChangeEntityId(change);
  if (change.entity === "campaign" || change.entity === "campaignSession") return has("campaign.update");
  if (change.entity === "world") return has("world.read") && pluginCanAccessPreparedScenes(permissions);
  if (change.entity === "scene") {
    const existing = changeId ? store.state.scenes.find((scene) => scene.id === changeId && scene.campaignId === campaignId) : undefined;
    const active = typeof change.data.active === "boolean" ? change.data.active : (existing?.active ?? false);
    return active || pluginCanAccessPreparedScenes(permissions);
  }
  if (change.entity === "token") {
    const existing = changeId ? store.state.tokens.find((token) => token.id === changeId) : undefined;
    const sceneId = typeof change.data.sceneId === "string" ? change.data.sceneId : existing?.sceneId;
    const scene = sceneId ? store.state.scenes.find((candidate) => candidate.id === sceneId && candidate.campaignId === campaignId) : undefined;
    if (!scene || (!scene.active && !pluginCanAccessPreparedScenes(permissions))) return false;
    const hidden = typeof change.data.hidden === "boolean" ? change.data.hidden : (existing?.hidden ?? false);
    const layer = change.data.layer === "map" || change.data.layer === "player" || change.data.layer === "gm" ? change.data.layer : (existing?.layer ?? "player");
    return (!hidden && layer !== "gm") || pluginCanReadHiddenTokens(permissions);
  }
  if (change.entity === "actor" || change.entity === "item") return has("actor.readPrivate");
  if (change.entity === "journal") {
    const existing = changeId ? store.state.journals.find((journal) => journal.id === changeId && journal.campaignId === campaignId) : undefined;
    const visibility = visibilityFromRecord(change.data, "visibility", existing?.visibility ?? "gm_only");
    return visibility === "public" || has("journal.readSecret");
  }
  if (change.entity === "handout") {
    const existing = changeId ? store.state.handouts.find((handout) => handout.id === changeId && handout.campaignId === campaignId) : undefined;
    const visibility = visibilityFromRecord(change.data, "visibility", existing?.visibility ?? "gm_only");
    return visibility === "public" || has("handout.readSecret");
  }
  if (change.entity === "chat" || change.entity === "roll") {
    const existing = change.entity === "chat" ? (changeId ? store.state.chat.find((message) => message.id === changeId && message.campaignId === campaignId) : undefined) : changeId ? store.state.rolls.find((roll) => roll.id === changeId && roll.campaignId === campaignId) : undefined;
    const visibility = change.data.visibility === "public" || change.data.visibility === "gm_only" || change.data.visibility === "whisper" ? change.data.visibility : existing?.visibility;
    return visibility === "public" || ((visibility === "gm_only" || visibility === "whisper") && has("chat.moderate"));
  }
  if (change.entity === "diceMacro") {
    const existing = changeId ? store.state.diceMacros.find((macro) => macro.id === changeId && macro.campaignId === campaignId) : undefined;
    const visibility = change.data.visibility === "public" || change.data.visibility === "gm_only" ? change.data.visibility : existing?.visibility;
    return visibility === "public" || has("campaign.update");
  }
  if (change.entity === "encounter") {
    return pluginCanAccessPreparedScenes(permissions) || Boolean(changeId && store.state.combats.some((combat) => combat.campaignId === campaignId && combat.active && combat.encounterId === changeId));
  }
  if (change.entity === "combat") return has("combat.manage");
  if (change.entity === "asset") return pluginCanAccessPreparedScenes(permissions);
  if (change.entity === "fogPreset") return has("token.reveal");
  if (change.entity === "pluginStorage") return has("plugin.configure");
  if (change.entity === "aiMemory") {
    const existing = changeId ? store.state.aiMemory.find((memory) => memory.id === changeId && memory.campaignId === campaignId) : undefined;
    const visibility = visibilityFromRecord(change.data, "visibility", existing?.visibility ?? "gm_only");
    return visibility === "public" ? has("ai.readPublicMemory") : has("ai.readGmMemory");
  }
  return false;
}
