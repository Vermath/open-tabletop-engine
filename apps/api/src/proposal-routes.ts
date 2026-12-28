/** Proposal review and application. */
import {
  applyProposal, approveProposal, createEvent, createTimestamped, type EngineEvent, type Proposal, type ProposalChange,
  proposalHistoryEntry, rejectProposal, revertProposal,
} from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { cleanupRejectedProposalAssets } from "./asset-records.js";
import type { AssetStorage } from "./asset-storage.js";
import { assertDeclarativeSystemStateCandidate } from "./declarative-system-state.js";
import { pluginProposalProblem } from "./plugin-installation-guards.js";
import type { PluginRuntimeRegistry } from "./plugin-runtime.js";
import {
  broadcastProposalEntityChanges, linkAppliedRecapToSessionState, missingProposalChangePermission, prepareProposalChanges,
  type ProposalCreateBody, unlinkRecapFromSession, unlinkRecapFromSessionState, visibleProposalsForUser,
} from "./proposal-changes.js";
import { currentUserId, permissionsForUser, requireCampaignPermission, requireUser } from "./request-access.js";
import type { EngineEventDispatchOptions } from "./request-durability.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

export interface ProposalRouteDependencies {
  store: StateStore;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
  pluginRegistry: PluginRuntimeRegistry;
  assetStorage: AssetStorage;
  uploadDir: string;
}

export function registerProposalRoutes(
  app: FastifyInstance,
  { store, broadcast, pluginRegistry, assetStorage, uploadDir }: ProposalRouteDependencies,
): void {
  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/proposals", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    return visibleProposalsForUser(store.state, userId, request.params.campaignId, permissionsForUser(store, userId, request.params.campaignId));
  });

  app.post<{ Params: { campaignId: string }; Body: ProposalCreateBody }>("/api/v1/campaigns/:campaignId/proposals", async (request, reply) => {
    if (request.body.createdByType !== undefined && request.body.createdByType !== "user") return badRequest(reply, "REST proposals must use user provenance");
    if (request.body.sourceId !== undefined) return badRequest(reply, "REST proposals cannot set a trusted provenance sourceId");
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const preparedChanges = prepareProposalChanges(store, request.params.campaignId, userId, request.body.changesJson ?? []);
    if ("error" in preparedChanges) return badRequest(reply, preparedChanges.message);
    const missingPermission = missingProposalChangePermission(preparedChanges.changes, permissionsForUser(store, userId, request.params.campaignId), store.state, request.params.campaignId);
    if (missingPermission) return forbidden(reply, `Missing permission: ${missingPermission}`);
    const proposal: Proposal = createTimestamped("prop", { campaignId: request.params.campaignId, createdByUserId: userId, createdByType: "user" as const, title: request.body.title ?? "Untitled Proposal", summary: request.body.summary ?? "", status: "pending" as const, changesJson: preparedChanges.changes, diffJson: request.body.diffJson ?? {}, approvalRequired: true });
    proposal.history = [proposalHistoryEntry({ action: "created", status: "pending", at: proposal.createdAt, actorUserId: userId, actorType: proposal.createdByType, auditAction: "proposal.created" })];
    store.state.proposals.push(proposal);
    store.save();
    broadcast(createEvent({ campaignId: proposal.campaignId, type: "proposal.created", targetId: proposal.id, payload: proposal }));
    return proposal;
  });

  app.post<{ Params: { proposalId: string }; Body: { expectedUpdatedAt?: string } }>("/api/v1/proposals/:proposalId/approve", async (request, reply) => {
    const proposal = store.state.proposals.find((item) => item.id === request.params.proposalId);
    if (!proposal) return notFound(reply, "Proposal not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, proposal.campaignId, "ai.applyChanges");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    try {
      const blocked = pluginProposalProblem(store, pluginRegistry, proposal);
      if (blocked) return conflict(reply, blocked);
      const approved = approveProposal(proposal, userId);
      Object.assign(proposal, approved);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Proposal could not be approved";
      return reply.code(409).send({ error: "proposal_not_ready", message });
    }
    store.save();
    broadcast(createEvent({ campaignId: proposal.campaignId, type: "proposal.approved", targetId: proposal.id, payload: proposal }));
    return proposal;
  });

  app.post<{ Params: { proposalId: string }; Body: { expectedUpdatedAt?: string } }>("/api/v1/proposals/:proposalId/reject", async (request, reply) => {
    const proposal = store.state.proposals.find((item) => item.id === request.params.proposalId);
    if (!proposal) return notFound(reply, "Proposal not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, proposal.campaignId, "ai.applyChanges");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const previousStatus = proposal.status;
    let assetCleanup: Awaited<ReturnType<typeof cleanupRejectedProposalAssets>> | undefined;
    try {
      const rejected = rejectProposal(proposal, userId);
      Object.assign(proposal, rejected);
      assetCleanup = await cleanupRejectedProposalAssets(store, assetStorage, uploadDir, [proposal], userId, "Rejected proposal");
      unlinkRecapFromSession(store, proposal, userId);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Proposal could not be rejected";
      return reply.code(409).send({ error: "proposal_not_ready", message });
    }
    store.state.auditLogs.push(createTimestamped("audit", { campaignId: proposal.campaignId, actorUserId: userId, actorType: "user" as const, action: "ai.proposal.rejected", targetType: "proposal", targetId: proposal.id, before: { status: previousStatus }, after: { proposalId: proposal.id, status: proposal.status, previousStatus, createdByType: proposal.createdByType, sourceId: proposal.sourceId, changeCount: proposal.changesJson.length, entities: [...new Set(proposal.changesJson.map((change) => change.entity))], assetCleanup } }));
    store.save();
    broadcast(createEvent({ campaignId: proposal.campaignId, type: "proposal.rejected", targetId: proposal.id, payload: proposal }));
    return proposal;
  });

  app.post<{ Params: { proposalId: string }; Body: { expectedUpdatedAt?: string } }>("/api/v1/proposals/:proposalId/apply", async (request, reply) => {
    const proposal = store.state.proposals.find((item) => item.id === request.params.proposalId);
    if (!proposal) return notFound(reply, "Proposal not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, proposal.campaignId, "ai.applyChanges");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const beforeState = store.state;
    let appliedChanges: ProposalChange[] = [];
    try {
      const blocked = pluginProposalProblem(store, pluginRegistry, proposal);
      if (blocked) return conflict(reply, blocked);
      const preparedChanges = prepareProposalChanges(store, proposal.campaignId, proposal.createdByUserId ?? userId, proposal.changesJson, { currentProposalId: proposal.id });
      if ("error" in preparedChanges) throw new Error(preparedChanges.message);
      const missingPermission = missingProposalChangePermission(preparedChanges.changes, permissionsForUser(store, userId, proposal.campaignId), store.state, proposal.campaignId);
      if (missingPermission) return forbidden(reply, `Missing permission: ${missingPermission}`);
      appliedChanges = structuredClone(preparedChanges.changes);
      const applyState = structuredClone(store.state);
      const applyStateProposal = applyState.proposals.find((item) => item.id === proposal.id);
      if (!applyStateProposal) throw new Error("Proposal could not be prepared for apply");
      applyStateProposal.changesJson = structuredClone(preparedChanges.changes);
      const nextState = applyProposal(applyState, applyStateProposal, userId);
      const nextProposal = nextState.proposals.find((item) => item.id === proposal.id);
      if (!nextProposal) throw new Error("Applied proposal record was not prepared");
      linkAppliedRecapToSessionState(nextState, nextProposal, userId);
      assertDeclarativeSystemStateCandidate(store.state, nextState);
      store.replace(nextState);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Proposal could not be applied";
      store.state.auditLogs.push(createTimestamped("audit", { campaignId: proposal.campaignId, actorUserId: userId, actorType: "user" as const, action: "ai.proposal.apply.failed", targetType: "proposal", targetId: proposal.id, after: { proposalId: proposal.id, status: proposal.status, createdByType: proposal.createdByType, sourceId: proposal.sourceId, changeCount: proposal.changesJson.length, entities: [...new Set(proposal.changesJson.map((change) => change.entity))], reason: "proposal_not_ready", message } }));
      store.save();
      return reply.code(409).send({ error: "proposal_not_ready", message });
    }
    const applied = store.state.proposals.find((item) => item.id === request.params.proposalId);
    if (!applied) return reply.code(500).send({ error: "proposal_apply_incomplete", message: "Applied proposal record was not persisted" });
    appendServerAuditLog(store, userId, { campaignId: applied.campaignId, action: "proposal.apply", targetType: "proposal", targetId: applied.id, before: { status: "approved", changeCount: appliedChanges.length }, after: { status: applied.status, entities: [...new Set(appliedChanges.map((change) => change.entity))], reversible: Boolean(applied.inverseChangesJson) } });
    broadcastProposalEntityChanges(store, beforeState, applied.campaignId, appliedChanges, userId, broadcast);
    store.save();
    broadcast(createEvent({ campaignId: proposal.campaignId, type: "proposal.applied", targetId: proposal.id, payload: applied }));
    return applied;
  });

  app.post<{ Params: { proposalId: string }; Body: { expectedUpdatedAt?: string } }>("/api/v1/proposals/:proposalId/revert", async (request, reply) => {
    const proposal = store.state.proposals.find((item) => item.id === request.params.proposalId);
    if (!proposal) return notFound(reply, "Proposal not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, proposal.campaignId, "ai.applyChanges");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const blocked = pluginProposalProblem(store, pluginRegistry, proposal, true);
    if (blocked) return conflict(reply, blocked);
    const inverseChanges = structuredClone(proposal.inverseChangesJson ?? []);
    const missingPermission = missingProposalChangePermission(inverseChanges, permissionsForUser(store, userId, proposal.campaignId), store.state, proposal.campaignId);
    if (missingPermission) return forbidden(reply, `Missing permission: ${missingPermission}`);
    const beforeState = store.state;
    try {
      const revertState = structuredClone(store.state);
      const revertStateProposal = revertState.proposals.find((item) => item.id === proposal.id);
      if (!revertStateProposal) throw new Error("Proposal could not be prepared for revert");
      unlinkRecapFromSessionState(revertState, revertStateProposal, userId);
      const nextState = revertProposal(revertState, revertStateProposal, userId);
      assertDeclarativeSystemStateCandidate(store.state, nextState);
      store.replace(nextState);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Proposal could not be reverted";
      appendServerAuditLog(store, userId, { campaignId: proposal.campaignId, action: "proposal.revert.failed", targetType: "proposal", targetId: proposal.id, after: { status: proposal.status, message } });
      store.save();
      return reply.code(409).send({ error: "proposal_not_revertible", message });
    }
    const reverted = store.state.proposals.find((item) => item.id === proposal.id);
    if (!reverted) return reply.code(500).send({ error: "proposal_revert_incomplete", message: "Reverted proposal record was not persisted" });
    appendServerAuditLog(store, userId, { campaignId: reverted.campaignId, action: "proposal.revert", targetType: "proposal", targetId: reverted.id, before: { status: "applied", changeCount: proposal.changesJson.length }, after: { status: reverted.status, revertedChangeCount: inverseChanges.length } });
    broadcastProposalEntityChanges(store, beforeState, reverted.campaignId, inverseChanges, userId, broadcast);
    store.save();
    broadcast(createEvent({ campaignId: reverted.campaignId, type: "proposal.reverted", actorUserId: userId, targetId: reverted.id, payload: reverted }));
    return reverted;
  });
}
