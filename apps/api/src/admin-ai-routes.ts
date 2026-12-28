/** Operator views and maintenance for AI threads, tools and proposals. */
import type { AiProvider } from "@open-tabletop/ai-core";
import { type AiThread, createEvent, type EngineEvent, nowIso } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { adminAiEvaluationExport } from "./ai-evaluations.js";
import {
  adminAiOperations, aiToolCallMaintenanceBodyError, failStaleAiThreads, failStaleAiToolCalls, rejectStaleAiProposals,
  retryFailedAiToolCalls,
} from "./ai-operations.js";
import { installationAiPolicy, normalizeAiCampaignPolicyInput } from "./ai-safety.js";
import { aiProviderAbortSignal, preparedAiTargetSetFailure } from "./ai-threads.js";
import type { AiToolRuntime } from "./ai-tool-context.js";
import { cleanupRejectedProposalAssets } from "./asset-records.js";
import type { AssetStorage } from "./asset-storage.js";
import { normalizeOperatorTargetSetHash } from "./operator-mutation.js";
import { requireServerAdmin } from "./request-access.js";
import { type DurableMutationCoordinator, type EngineEventDispatchOptions, runPhasedAiMutation } from "./request-durability.js";
import { badRequest, conflict } from "./route-errors.js";
import { opaqueHeaderText, optionalJsonObjectBody } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

export interface AdminAiRouteDependencies {
  store: StateStore;
  aiProvider: AiProvider;
  assetStorage: AssetStorage;
  uploadDir: string;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
  broadcastAiThreadState: (thread: AiThread, type: "ai.thread.started" | "ai.thread.updated") => void;
  aiToolRuntime: AiToolRuntime;
  durableMutations: DurableMutationCoordinator;
}

export function registerAdminAiRoutes(
  app: FastifyInstance,
  { store, aiProvider, assetStorage, uploadDir, broadcast, broadcastAiThreadState, aiToolRuntime, durableMutations }: AdminAiRouteDependencies,
): void {
  app.get("/api/v1/admin/ai/operations", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const operations = adminAiOperations(store, aiProvider);
    appendServerAuditLog(store, adminUserId, { action: "admin.aiOperations.inspect", targetType: "ai_operations", after: { provider: operations.provider.id, threadCount: operations.totals.threadCount, failedThreadCount: operations.totals.failedThreadCount, toolCallCount: operations.totals.toolCallCount, actionRequired: operations.actionRequired, actionReasons: operations.actionReasons } });
    store.save();
    return operations;
  });

  app.get("/api/v1/admin/ai/policy", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const policy = installationAiPolicy(store.state);
    appendServerAuditLog(store, adminUserId, { action: "admin.aiPolicy.inspect", targetType: "ai_policy", after: { enabled: policy.enabled, status: policy.status, contextScopes: policy.contextScopes, retentionDays: policy.retentionDays, explicitlyConfigured: policy.explicitlyConfigured, readinessIssueCount: policy.readinessIssues.length } });
    store.save();
    return policy;
  });

  // The app's own switch for people who can't or would rather not set OTTE_AI_* on the server. Production stays
  // closed until one of the two is reviewed, and each campaign still needs its own policy.
  app.patch<{ Body: unknown }>("/api/v1/admin/ai/policy", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "AI policy updates require an Idempotency-Key header");
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "AI policy body must be a JSON object");
    const saved = store.state.aiInstallationPolicies[0];
    const current = installationAiPolicy(store.state);
    if (body.expectedRevision !== current.revision) return conflict(reply, `AI policy revision conflict; expected ${current.revision}.`);
    const now = nowIso();
    const normalized = normalizeAiCampaignPolicyInput(body, { ...current, status: current.enabled ? "enabled" : "disabled" }, adminUserId, now);
    if (!normalized.ok) return badRequest(reply, normalized.message);
    if (current.environmentEnabled !== null && current.environmentEnabled !== normalized.policy.enabled) {
      return conflict(reply, "OTTE_AI_ENABLED is set on this server and decides whether AI is on. Remove it to choose here.");
    }
    const describe = (policy: { enabled: boolean; contextScopes: readonly string[]; retentionDays: number; revision: number }) =>
      ({ enabled: policy.enabled, contextScopes: policy.contextScopes, retentionDays: policy.retentionDays, revision: policy.revision });
    store.state.aiInstallationPolicies = [{ ...normalized.policy, id: "ai-installation", createdAt: saved?.createdAt ?? now, updatedAt: now }];
    appendServerAuditLog(store, adminUserId, { action: "admin.aiPolicy.update", targetType: "ai_policy", ...(saved ? { before: describe(saved) } : {}), after: describe(normalized.policy) });
    store.save();
    return installationAiPolicy(store.state);
  });

  // Signing in binds the server's one provider account. Codex may take a while to start, so nothing else waits for it.
  app.post("/api/v1/admin/ai/sign-in", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    reply.header("Cache-Control", "no-store");
    try {
      const codexAuth = await aiProvider.startSignIn?.(aiProviderAbortSignal(request, reply));
      await runPhasedAiMutation(request, store, durableMutations, () => {
        appendServerAuditLog(store, adminUserId, { action: "admin.aiSignIn.start", targetType: "ai_provider", after: { provider: aiProvider.id, signedIn: !codexAuth } });
        store.save();
      });
      return codexAuth ? { signedIn: false, codexAuth } : { signedIn: true };
    } catch (error) {
      request.log.warn({ err: error }, "AI provider sign-in could not start");
      return reply.code(502).send({ error: "ai_provider_failed", message: "The AI provider could not be reached." });
    }
  });

  app.post<{ Body: { dryRun?: boolean; campaignId?: string; limit?: number | string; reason?: string; includeApproved?: boolean; status?: "approved" | "pending"; expectedTargetSetHash?: unknown } }>("/api/v1/admin/ai/proposals/stale/reject", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "AI proposal maintenance body must be a JSON object");
    if (body.expectedTargetSetHash !== undefined && !normalizeOperatorTargetSetHash(body.expectedTargetSetHash)) return badRequest(reply, "expectedTargetSetHash must be a sha256 target-set hash");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "AI proposal maintenance requires an Idempotency-Key header");
    if (body.status !== undefined && body.status !== "approved" && body.status !== "pending") return badRequest(reply, "Choose pending or approved proposals");
    if (body.status !== undefined && body.includeApproved !== undefined) return badRequest(reply, "Use either status or includeApproved");
    if (body.includeApproved !== undefined && typeof body.includeApproved !== "boolean") return badRequest(reply, "includeApproved must be a boolean");
    const preview = rejectStaleAiProposals(store, { ...(request.body ?? {}), dryRun: true, actorUserId: adminUserId });
    const targetSetFailure = preparedAiTargetSetFailure(reply, body, preview.targetSetHash, "AI proposal maintenance");
    if (targetSetFailure) return targetSetFailure;
    const result = body.dryRun === true ? preview : rejectStaleAiProposals(store, { ...(request.body ?? {}), dryRun: false, actorUserId: adminUserId });
    const rejectedProposalIds = new Set(result.proposals.map((proposal) => proposal.id));
    const assetCleanup = result.dryRun
      ? undefined
      : await cleanupRejectedProposalAssets(
          store,
          assetStorage,
          uploadDir,
          store.state.proposals.filter((proposal) => rejectedProposalIds.has(proposal.id)),
          adminUserId,
          result.reason,
        );
    appendServerAuditLog(store, adminUserId, { action: "admin.aiProposals.rejectStale", targetType: "proposal", after: { dryRun: result.dryRun, campaignId: result.campaignId, includeApproved: result.includeApproved, status: result.status, matched: result.matched, updated: result.updated, reason: result.reason, assetCleanup } });
    store.save();
    if (!result.dryRun) {
      for (const summary of result.proposals) {
        const proposal = store.state.proposals.find((candidate) => candidate.id === summary.id);
        if (proposal) broadcast(createEvent({ campaignId: proposal.campaignId, type: "proposal.rejected", actorUserId: adminUserId, targetId: proposal.id, payload: proposal }));
      }
    }
    return assetCleanup ? { ...result, assetCleanup } : result;
  });

  app.post<{ Body: { dryRun?: boolean; campaignId?: string; limit?: number | string; reason?: string; expectedTargetSetHash?: unknown } }>("/api/v1/admin/ai/threads/stale/fail", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "AI thread maintenance body must be a JSON object");
    const bodyError = aiToolCallMaintenanceBodyError(body, { allowReason: true });
    if (bodyError) return badRequest(reply, bodyError);
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "AI thread maintenance requires an Idempotency-Key header");
    const preview = failStaleAiThreads(store, { ...(request.body ?? {}), dryRun: true });
    const targetSetFailure = preparedAiTargetSetFailure(reply, body, preview.targetSetHash, "AI thread maintenance");
    if (targetSetFailure) return targetSetFailure;
    const result = body.dryRun === true ? preview : failStaleAiThreads(store, { ...(request.body ?? {}), dryRun: false });
    appendServerAuditLog(store, adminUserId, { action: "admin.aiThreads.failStale", targetType: "ai_thread", after: { dryRun: result.dryRun, campaignId: result.campaignId, matched: result.matched, updated: result.updated, reason: result.reason } });
    store.save();
    if (!result.dryRun) {
      for (const summary of result.threads) {
        const thread = store.state.aiThreads.find((candidate) => candidate.id === summary.id);
        if (thread) broadcastAiThreadState(thread, "ai.thread.updated");
      }
    }
    return result;
  });

  app.post<{ Body: { dryRun?: boolean; campaignId?: string; threadId?: string; limit?: number | string; reason?: string; expectedTargetSetHash?: unknown } }>("/api/v1/admin/ai/tool-calls/stale/fail", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "AI tool-call maintenance body must be a JSON object");
    const bodyError = aiToolCallMaintenanceBodyError(body, { allowReason: true });
    if (bodyError) return badRequest(reply, bodyError);
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "AI tool-call maintenance requires an Idempotency-Key header");
    const preview = failStaleAiToolCalls(store, { ...(body as { campaignId?: string; threadId?: string; limit?: number | string; reason?: string }), dryRun: true });
    const targetSetFailure = preparedAiTargetSetFailure(reply, body, preview.targetSetHash, "AI tool-call maintenance");
    if (targetSetFailure) return targetSetFailure;
    const result = body.dryRun === true ? preview : failStaleAiToolCalls(store, { ...(body as { campaignId?: string; threadId?: string; limit?: number | string; reason?: string }), dryRun: false });
    appendServerAuditLog(store, adminUserId, { action: "admin.aiToolCalls.failStale", targetType: "ai_tool_call", after: { dryRun: result.dryRun, campaignId: result.campaignId, threadId: result.threadId, matched: result.matched, updated: result.updated, reason: result.reason } });
    store.save();
    if (!result.dryRun) {
      for (const summary of result.toolCalls) {
        const thread = store.state.aiThreads.find((candidate) => candidate.id === summary.threadId);
        const call = store.state.aiToolCalls.find((candidate) => candidate.id === summary.id);
        if (thread && call) broadcast(createEvent({ campaignId: thread.campaignId, type: "ai.tool.updated", actorUserId: adminUserId, targetId: call.id, payload: { ...call, visibility: "gm_only" } }));
      }
    }
    return result;
  });

  app.post<{ Body: { dryRun?: boolean; campaignId?: string; threadId?: string; toolCallId?: string; limit?: number | string; expectedTargetSetHash?: unknown } }>("/api/v1/admin/ai/tool-calls/retry", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "AI tool-call maintenance body must be a JSON object");
    const bodyError = aiToolCallMaintenanceBodyError(body, { allowToolCallId: true });
    if (bodyError) return badRequest(reply, bodyError);
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "AI tool-call retries require an Idempotency-Key header");
    const preview = await retryFailedAiToolCalls(store, aiToolRuntime, { ...(body as { campaignId?: string; threadId?: string; toolCallId?: string; limit?: number | string }), request, actorUserId: adminUserId, dryRun: true });
    const targetSetFailure = preparedAiTargetSetFailure(reply, body, preview.targetSetHash, "AI tool-call retry");
    if (targetSetFailure) return targetSetFailure;
    const result = body.dryRun === true ? preview : await retryFailedAiToolCalls(store, aiToolRuntime, { ...(body as { campaignId?: string; threadId?: string; toolCallId?: string; limit?: number | string }), request, signal: aiProviderAbortSignal(request, reply), actorUserId: adminUserId, dryRun: false });
    appendServerAuditLog(store, adminUserId, { action: "admin.aiToolCalls.retry", targetType: "ai_tool_call", after: { dryRun: result.dryRun, campaignId: result.campaignId, threadId: result.threadId, toolCallId: result.toolCallId, matched: result.matched, retried: result.retried, skipped: result.skipped, completed: result.completed, failed: result.failed } });
    store.save();
    if (!result.dryRun) {
      for (const summary of result.toolCalls) {
        const thread = store.state.aiThreads.find((candidate) => candidate.id === summary.threadId);
        const original = store.state.aiToolCalls.find((candidate) => candidate.id === summary.id);
        if (thread && original) broadcast(createEvent({ campaignId: thread.campaignId, type: "ai.tool.updated", actorUserId: adminUserId, targetId: original.id, payload: { ...original, visibility: "gm_only" } }));
        const resultCallId = typeof summary.retry?.resultCallId === "string" ? summary.retry.resultCallId : undefined;
        const resultCall = resultCallId ? store.state.aiToolCalls.find((candidate) => candidate.id === resultCallId) : undefined;
        if (thread && resultCall) broadcast(createEvent({ campaignId: thread.campaignId, type: "ai.tool.completed", actorUserId: adminUserId, targetId: resultCall.id, payload: { ...resultCall, visibility: "gm_only" } }));
      }
    }
    return result;
  });

  app.get<{ Querystring: { campaignId?: string; status?: string; limit?: string | number; format?: string } }>("/api/v1/admin/ai/evaluations", async (request, reply) => {
    const adminUserId = requireServerAdmin(store, reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const snapshot = adminAiEvaluationExport(store, request.query);
    appendServerAuditLog(store, adminUserId, { action: "admin.aiEvaluations.export", targetType: "ai_evaluation", after: { count: snapshot.evaluations.length, filters: snapshot.filters, format: snapshot.format } });
    store.save();
    if (snapshot.format === "ndjson") {
      reply.header("content-type", "application/x-ndjson");
      reply.header("content-disposition", `attachment; filename=\"opentabletop-ai-evaluations-${snapshot.exportedAt.replace(/[:.]/g, "-")}.ndjson\"`);
      return snapshot.evaluations.map((entry) => JSON.stringify(entry)).join("\n") + (snapshot.evaluations.length > 0 ? "\n" : "");
    }
    return snapshot;
  });
}
