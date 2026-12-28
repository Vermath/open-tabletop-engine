import type { AiProvider, AiToolDefinition } from "@open-tabletop/ai-core";
import type { AdminAiThreadSummary, AdminAiToolCallSummary } from "@open-tabletop/api-contracts";
import {
  type AiEvaluationRun, type AiMemoryFact, type AiThread, type AiToolCall, type AiUsageMetrics, type AuditLog, type Campaign, createTimestamped,
  nowIso, type Proposal, proposalHistoryEntry,
} from "@open-tabletop/core";
import {
  ensureAiEvaluations, summarizeAiEvaluationCoverage, summarizeAiEvaluationFailedChecks, summarizeAiEvaluations,
} from "./ai-evaluations.js";
import { aiProviderRetryAttempts, codexAuthRequiredPayload, configuredAiProviderName } from "./ai-providers.js";
import { installationAiPolicy } from "./ai-safety.js";
import { aggregateAiUsage, sanitizeAiProviderError, summarizeAiThreads, summarizeDurations } from "./ai-thread-summaries.js";
import { createAiThreadTools } from "./ai-thread-tools.js";
import { aiPhasePolicyFailure, aiToolCallAgeMs, aiToolCallRetryInputCall, autoApplyAiThreadProposal, resolveAiToolCall } from "./ai-threads.js";
import { executeRetry, reserveRetries, type RetryRequest } from "./ai-retry.js";
import { persistPhasedMutationState } from "./request-durability.js";
import type { AiToolRuntime, AiToolTurn } from "./ai-tool-context.js";
import { AI_PERMISSION_SAFE_TOOL_NAMES, aiToolPermissionSafe } from "./ai-tool-execution.js";
import { aiToolErrorCode, isProposalToolOutput } from "./ai-tool-results.js";
import { ageMs, aiRuntimeNumberEnv, roundCurrency, sortTimestampsAsc, sumNumbers } from "./app-values.js";
import { severityRank } from "./asset-operations.js";
import { countBy } from "./collection-counts.js";
import { ratio, sortTimestampsDesc } from "./operation-summary.js";
import { normalizeOperatorTargetSetHash, operatorTargetSetHash } from "./operator-mutation.js";
import { permissionsForUser } from "./request-access.js";
import { booleanFromRecord, isRecord, numberFromRecord, stringFromRecord } from "./route-input.js";
import { envNumber } from "./runtime-settings.js";
import type { StateStore } from "./store.js";

const AI_STALE_RUNNING_THREAD_MS = 15 * 60 * 1000;

const AI_STALE_STARTED_TOOL_CALL_MS = 15 * 60 * 1000;

const AI_STALE_PROPOSAL_REVIEW_MS = 24 * 60 * 60 * 1000;

export function adminAiOperations(store: StateStore, aiProvider: AiProvider) {
  ensureAiEvaluations(store);
  const threadById = new Map(store.state.aiThreads.map((thread) => [thread.id, thread]));
  const campaigns = store.state.campaigns
    .map((campaign) => {
      const threads = store.state.aiThreads.filter((thread) => thread.campaignId === campaign.id);
      return { campaignId: campaign.id, campaignName: campaign.name, ...summarizeAiThreads(threads) };
    })
    .filter((campaign) => campaign.threadCount > 0)
    .sort((a, b) => b.threadCount - a.threadCount || a.campaignName.localeCompare(b.campaignName));

  const evaluationCoverage = summarizeAiEvaluationCoverage(store.state.aiThreads, store.state.aiEvaluations, store.state.campaigns);
  const safetyPosture = summarizeAiSafetyPosture(store.state.aiEvaluations);
  const risk = summarizeAiOperationsRisk(store);
  const { unresolvedApplyFailures, ...proposalReview } = summarizeAiProposalReview(store);
  const providerHealth = summarizeAiProviderHealth(store.state.aiThreads);
  const toolCatalog = summarizeAiToolCatalog(createAiThreadTools());
  const { unresolvedReplayFailures, ...replayOperations } = summarizeAiToolReplayOperations(store);
  const runtime = aiProviderRuntimeConfig(aiProvider);
  const runtimePosture = summarizeAiRuntimePosture(runtime);
  const installationPolicy = installationAiPolicy(store.state);
  const unreviewedCampaignPolicies = process.env.NODE_ENV === "production" ? store.state.campaigns.filter((campaign) => !campaign.aiPolicy).length : 0;
  const policyActionReasons = [installationPolicy.status === "unsafe_configuration" ? "ai_policy_configuration_invalid" : undefined, unreviewedCampaignPolicies > 0 ? "campaign_ai_policy_unreviewed" : undefined].filter((reason): reason is string => Boolean(reason));
  const actionReasons = [...runtimePosture.actionReasons, ...aiOperationsActionReasons(risk), ...aiProviderHealthOperationsActionReasons(providerHealth), ...proposalReview.actionReasons, ...(replayOperations.actionRequired ? ["failed_ai_tool_replays"] : [])];
  return {
    provider: { id: aiProvider.id, label: aiProvider.label },
    actionRequired: actionReasons.length > 0,
    actionReasons,
    remediationQueue: aiOperationsRemediationQueue({ runtimePosture, risk, proposalReview: { ...proposalReview, unresolvedApplyFailures }, providerHealth, unresolvedReplayFailures }),
    runtime,
    runtimePosture,
    policy: { installation: { enabled: installationPolicy.enabled, status: installationPolicy.status, contextScopes: installationPolicy.contextScopes, retentionDays: installationPolicy.retentionDays, explicitlyConfigured: installationPolicy.explicitlyConfigured, readinessIssues: installationPolicy.readinessIssues }, unreviewedCampaignPolicies, actionRequired: policyActionReasons.length > 0, actionReasons: policyActionReasons },
    totals: summarizeAiThreads(store.state.aiThreads),
    evaluations: summarizeAiEvaluations(store.state.aiEvaluations),
    evaluationCoverage,
    serviceLevels: summarizeAiServiceLevels(store.state.aiThreads, store.state.aiToolCalls, store.state.aiEvaluations),
    providerHealth,
    toolCatalog,
    replayOperations,
    proposalReview,
    safetyPosture,
    risk,
    campaigns,
    recentEvaluations: store.state.aiEvaluations.slice().sort(sortTimestampsDesc).slice(0, 20),
    recentThreads: store.state.aiThreads.slice().sort(sortTimestampsDesc).slice(0, 20).map((thread) => adminAiThreadInfo(thread, store.state.campaigns)),
    recentToolCalls: store.state.aiToolCalls
      .slice()
      .sort(sortTimestampsDesc)
      .slice(0, 50)
      .map((call) => adminAiToolCallInfo(call, threadById, store.state.campaigns)),
  };
}

function summarizeAiProposalReview(store: StateStore) {
  const aiProposals = store.state.proposals.filter((proposal) => proposal.createdByType === "ai");
  const pending = aiProposals.filter((proposal) => proposal.status === "pending");
  const approved = aiProposals.filter((proposal) => proposal.status === "approved");
  const applied = aiProposals.filter((proposal) => proposal.status === "applied");
  const rejected = aiProposals.filter((proposal) => proposal.status === "rejected");
  const failedApplyReady = aiProposals.filter((proposal) => proposal.status === "approved" && proposal.approvalRequired);
  const stalePending = pending.filter((proposal) => ageMs(proposal.createdAt) >= AI_STALE_PROPOSAL_REVIEW_MS);
  const staleApproved = failedApplyReady.filter((proposal) => ageMs(proposal.updatedAt) >= AI_STALE_PROPOSAL_REVIEW_MS);
  const campaignById = new Map(store.state.campaigns.map((campaign) => [campaign.id, campaign]));
  const sourceCounts = countBy(aiProposals, (proposal) => (proposal.sourceId ? "tool_or_thread" : "manual"));
  const entityCounts = countBy(
    aiProposals.flatMap((proposal) => proposal.changesJson.map((change) => change.entity)),
    (entity) => entity,
  );
  const applyFailures = store.state.auditLogs
    .filter((log) => log.action === "ai.proposal.apply.failed")
    .sort(sortTimestampsDesc)
    .map((log) => redactedAiProposalApplyFailureInfo(log, campaignById));
  // Keep every attempt in history. Queue only the newest failure for each
  // unresolved proposal, even if a turn retried the same change at completion.
  const resolvedOrQueued = new Set<string>();
  for (const { campaignId, id, status } of aiProposals) {
    if (status === "applied" || status === "reverted" || status === "rejected") resolvedOrQueued.add(JSON.stringify([campaignId, id]));
  }
  const unresolvedApplyFailures = applyFailures.filter(({ campaignId, proposalId }) => {
    if (!campaignId || !proposalId) return true;
    const key = JSON.stringify([campaignId, proposalId]);
    if (resolvedOrQueued.has(key)) return false;
    resolvedOrQueued.add(key);
    return true;
  });
  const pendingByCampaign = store.state.campaigns
    .map((campaign) => {
      const campaignPending = pending.filter((proposal) => proposal.campaignId === campaign.id);
      const oldest = campaignPending.slice().sort(sortTimestampsAsc)[0];
      return { campaignId: campaign.id, campaignName: campaign.name, pendingCount: campaignPending.length, oldestPendingAgeMs: oldest ? ageMs(oldest.createdAt) : 0, oldestPendingAt: oldest?.createdAt };
    })
    .filter((campaign) => campaign.pendingCount > 0)
    .sort((left, right) => right.pendingCount - left.pendingCount || right.oldestPendingAgeMs - left.oldestPendingAgeMs || left.campaignName.localeCompare(right.campaignName));

  return {
    proposalCount: aiProposals.length,
    pendingCount: pending.length,
    approvedCount: approved.length,
    appliedCount: applied.length,
    rejectedCount: rejected.length,
    applyReadyCount: failedApplyReady.length,
    // The stored flag describes how the proposal was created. Only pending work still needs approval.
    approvalRequiredCount: pending.filter((proposal) => proposal.approvalRequired).length,
    staleReviewThresholdMs: AI_STALE_PROPOSAL_REVIEW_MS,
    stalePendingCount: stalePending.length,
    staleApprovedCount: staleApproved.length,
    applyFailureCount: applyFailures.length,
    unresolvedApplyFailures,
    oldestPendingAgeMs: pending.length > 0 ? Math.max(...pending.map((proposal) => ageMs(proposal.createdAt))) : 0,
    oldestApprovedAgeMs: failedApplyReady.length > 0 ? Math.max(...failedApplyReady.map((proposal) => ageMs(proposal.updatedAt))) : 0,
    sourceCounts,
    entityCounts,
    actionRequired: pending.length > 0 || failedApplyReady.length > 0,
    actionReasons: [pending.length > 0 ? "pending_ai_proposals" : undefined, failedApplyReady.length > 0 ? "approved_ai_proposals_waiting_apply" : undefined, stalePending.length > 0 ? "stale_pending_ai_proposals" : undefined, staleApproved.length > 0 ? "stale_approved_ai_proposals" : undefined, unresolvedApplyFailures.length > 0 ? "ai_proposal_apply_failures" : undefined].filter((reason): reason is string => Boolean(reason)),
    campaigns: pendingByCampaign.slice(0, 12),
    recentPending: pending
      .slice()
      .sort(sortTimestampsDesc)
      .slice(0, 12)
      .map((proposal) => redactedAiProposalReviewInfo(proposal, campaignById)),
    recentApproved: approved
      .slice()
      .sort(sortTimestampsDesc)
      .slice(0, 8)
      .map((proposal) => redactedAiProposalReviewInfo(proposal, campaignById)),
    recentApplied: applied
      .slice()
      .sort(sortTimestampsDesc)
      .slice(0, 8)
      .map((proposal) => redactedAiProposalReviewInfo(proposal, campaignById)),
    recentRejected: rejected
      .slice()
      .sort(sortTimestampsDesc)
      .slice(0, 8)
      .map((proposal) => redactedAiProposalReviewInfo(proposal, campaignById)),
    stalePending: stalePending
      .slice()
      .sort(sortTimestampsAsc)
      .slice(0, 8)
      .map((proposal) => redactedAiProposalReviewInfo(proposal, campaignById)),
    staleApproved: staleApproved
      .slice()
      .sort(sortTimestampsAsc)
      .slice(0, 8)
      .map((proposal) => redactedAiProposalReviewInfo(proposal, campaignById)),
    recentApplyFailures: applyFailures.slice(0, 8),
  };
}

function redactedAiProposalReviewInfo(proposal: Proposal, campaignById: Map<string, Campaign>) {
  return { id: proposal.id, campaignId: proposal.campaignId, campaignName: campaignById.get(proposal.campaignId)?.name, title: proposal.title, status: proposal.status, createdByUserId: proposal.createdByUserId, sourceId: proposal.sourceId, changeCount: proposal.changesJson.length, entities: [...new Set(proposal.changesJson.map((change) => change.entity))], createdAt: proposal.createdAt, updatedAt: proposal.updatedAt, approvedByUserId: proposal.approvedByUserId };
}

export function rejectStaleAiProposals(store: StateStore, options: { dryRun?: boolean; campaignId?: string; limit?: number | string; reason?: string; includeApproved?: boolean; status?: "pending" | "approved"; actorUserId?: string }) {
  const dryRun = options.dryRun === true;
  // Preserve the legacy inclusive flag for callers that explicitly want both queues.
  const { status } = options;
  const includeApproved = status === "approved" || (status === undefined && options.includeApproved === true);
  const campaignId = typeof options.campaignId === "string" && options.campaignId.trim() ? options.campaignId.trim() : undefined;
  const limit = normalizeAiThreadOperationLimit(options.limit);
  const reason = typeof options.reason === "string" && options.reason.trim() ? options.reason.trim().slice(0, 240) : "Rejected by server-admin stale AI proposal cleanup";
  const now = nowIso();
  const campaignById = new Map(store.state.campaigns.map((campaign) => [campaign.id, campaign]));
  const staleProposals = store.state.proposals
    .filter((proposal) => proposal.createdByType === "ai")
    .filter((proposal) => (status !== "approved" && proposal.status === "pending") || (includeApproved && proposal.status === "approved" && proposal.approvalRequired))
    .filter((proposal) => !campaignId || proposal.campaignId === campaignId)
    .map((proposal) => ({ proposal, previousStatus: proposal.status, ageMs: ageMs(proposal.status === "approved" ? proposal.updatedAt : proposal.createdAt) }))
    .filter((item) => item.ageMs >= AI_STALE_PROPOSAL_REVIEW_MS)
    .sort((left, right) => right.ageMs - left.ageMs || left.proposal.createdAt.localeCompare(right.proposal.createdAt))
    .slice(0, limit);
  const targetSetHash = operatorTargetSetHash(staleProposals.map(({ proposal }) => ({ id: proposal.id, updatedAt: proposal.updatedAt, status: proposal.status })));

  if (!dryRun) {
    for (const { proposal } of staleProposals) {
      proposal.history = [...(proposal.history ?? []), proposalHistoryEntry({ action: "rejected", status: "rejected", previousStatus: proposal.status, at: now, actorUserId: options.actorUserId, actorType: "server_admin", auditAction: "admin.aiProposals.rejectStale", note: reason })];
      proposal.status = "rejected";
      proposal.updatedAt = now;
    }
  }

  return { dryRun, targetSetHash, campaignId, includeApproved, status, limit, reason, staleReviewThresholdMs: AI_STALE_PROPOSAL_REVIEW_MS, matched: staleProposals.length, updated: dryRun ? 0 : staleProposals.length, proposals: staleProposals.map(({ proposal, previousStatus, ageMs: proposalAgeMs }) => ({ ...redactedAiProposalReviewInfo(proposal, campaignById), previousStatus, status: dryRun ? proposal.status : "rejected", ageMs: proposalAgeMs })) };
}

function redactedAiProposalApplyFailureInfo(log: AuditLog, campaignById: Map<string, Campaign>) {
  const after = isRecord(log.after) ? log.after : {};
  const entities = Array.isArray(after.entities) ? after.entities.filter((entity): entity is string => typeof entity === "string") : [];
  return { auditLogId: log.id, proposalId: typeof after.proposalId === "string" ? after.proposalId : log.targetId, campaignId: log.campaignId, campaignName: log.campaignId ? campaignById.get(log.campaignId)?.name : undefined, actorUserId: log.actorUserId, status: typeof after.status === "string" ? after.status : undefined, createdByType: typeof after.createdByType === "string" ? after.createdByType : undefined, sourceId: typeof after.sourceId === "string" ? after.sourceId : undefined, changeCount: typeof after.changeCount === "number" ? after.changeCount : 0, entities, reason: typeof after.reason === "string" ? after.reason : "proposal_apply_failed", message: typeof after.message === "string" ? after.message : undefined, createdAt: log.createdAt };
}

function aiOperationsActionReasons(risk: ReturnType<typeof summarizeAiOperationsRisk>) {
  const { retryableCount, nonRetryableCount } = risk.failedToolRetryPolicy;
  return [
    risk.failedThreadCount > 0 ? "failed_threads" : undefined,
    risk.providerErrors.length > 0 ? "provider_errors" : undefined,
    retryableCount + nonRetryableCount > 0 ? "failed_tool_calls" : undefined,
    risk.staleRunningThreadCount > 0 ? "stale_running_threads" : undefined,
    risk.staleStartedToolCallCount > 0 ? "stale_started_tool_calls" : undefined,
    risk.costBudgetExceeded ? "cost_budget_exceeded" : undefined,
  ].filter((reason): reason is string => Boolean(reason));
}

function aiProviderHealthOperationsActionReasons(providerHealth: ReturnType<typeof summarizeAiProviderHealth>) {
  return [providerHealth.some((provider) => provider.failureRateDegraded) ? "provider_degraded_failure_rate" : undefined, providerHealth.some((provider) => provider.p95DurationDegraded) ? "provider_degraded_latency" : undefined, providerHealth.some((provider) => provider.runningThreadPressure) ? "provider_running_thread_pressure" : undefined].filter((reason): reason is string => Boolean(reason));
}

function aiOperationsRemediationQueue(input: { runtimePosture: ReturnType<typeof summarizeAiRuntimePosture>; risk: ReturnType<typeof summarizeAiOperationsRisk>; proposalReview: ReturnType<typeof summarizeAiProposalReview>; providerHealth: ReturnType<typeof summarizeAiProviderHealth>; unresolvedReplayFailures: ReturnType<typeof summarizeAiToolReplayOperations>["unresolvedReplayFailures"] }) {
  const remediations: Array<{ code: string; severity: "warning" | "error"; action: string; affectedCount: number; samples?: Array<Record<string, unknown>> }> = [];
  if (input.runtimePosture.actionRequired) {
    const runtimeConfigErrorReasons = ["direct_openai_provider_disabled"];
    remediations.push({ code: "review_ai_runtime_config", severity: input.runtimePosture.actionReasons.some((reason) => runtimeConfigErrorReasons.includes(reason)) ? "error" : "warning", action: input.runtimePosture.remediation, affectedCount: input.runtimePosture.actionReasons.length, samples: [{ selectedProvider: input.runtimePosture.selectedProvider, activeProvider: input.runtimePosture.activeProvider, providerMismatch: input.runtimePosture.providerMismatch, retryAttempts: input.runtimePosture.retryAttempts, directOpenAi: input.runtimePosture.directOpenAi, costRatesConfigured: input.runtimePosture.costRatesConfigured, costRatesComplete: input.runtimePosture.costRatesComplete, invalidCostConfig: input.runtimePosture.invalidCostConfig, invalidProviderThresholdConfig: input.runtimePosture.invalidProviderThresholdConfig, invalidRuntimeControlConfig: input.runtimePosture.invalidRuntimeControlConfig, actionReasons: input.runtimePosture.actionReasons }] });
  }
  const providerFailures = input.providerHealth.filter((provider) => provider.actionRequired);
  if (providerFailures.length > 0) {
    remediations.push({
      code: "investigate_ai_provider_health",
      severity: providerFailures.some((provider) => provider.providerErrorCount > 0 || provider.staleRunningThreadCount > 0) ? "error" : "warning",
      action: "Inspect provider-specific failures, sanitized provider errors, stale running threads, and routing or timeout configuration.",
      affectedCount: providerFailures.reduce((total, provider) => total + provider.failedThreadCount + provider.staleRunningThreadCount + provider.providerErrorCount, 0),
      samples: providerFailures.slice(0, 3).map((provider) => ({ provider: provider.provider, actionReasons: provider.actionReasons, failedThreadCount: provider.failedThreadCount, failureRate: provider.failureRate, failureRateThreshold: provider.failureRateThreshold, p95DurationMs: provider.durationMsSummary.p95, p95DurationThresholdMs: provider.p95DurationThresholdMs, runningThreadCount: provider.runningThreadCount, runningThreadThreshold: provider.runningThreadThreshold, staleRunningThreadCount: provider.staleRunningThreadCount, providerErrorCount: provider.providerErrorCount, recentError: provider.recentErrorMessages[0] })),
    });
  }
  if (input.risk.staleRunningThreadCount > 0) {
    remediations.push({ code: "fail_stale_ai_threads", severity: "error", action: "Run stale AI thread cleanup to mark hung running threads failed after confirming provider timeout behavior.", affectedCount: input.risk.staleRunningThreadCount, samples: input.risk.recentStaleRunningThreads.slice(0, 3).map((thread) => ({ threadId: thread.id, campaignId: thread.campaignId, provider: thread.provider, ageMs: thread.ageMs })) });
  }
  if (input.risk.staleStartedToolCallCount > 0) {
    remediations.push({ code: "fail_stale_ai_tool_calls", severity: "error", action: "Run stale AI tool-call cleanup so hung started calls become explicit failures that can be reviewed or retried.", affectedCount: input.risk.staleStartedToolCallCount, samples: input.risk.recentStaleStartedToolCalls.slice(0, 3).map((call) => ({ toolCallId: call.id, threadId: call.threadId, campaignId: call.campaignId, provider: call.provider, toolName: call.toolName, ageMs: call.ageMs })) });
  }
  const retryablePolicy = input.risk.failedToolRetryPolicy;
  if (retryablePolicy && retryablePolicy.retryableCount > 0) {
    remediations.push({ code: "replay_retryable_ai_tools", severity: "warning", action: "Replay retryable failed AI tool calls after confirming the original thread user still has the required campaign permissions.", affectedCount: retryablePolicy.retryableCount, samples: retryablePolicy.recentRetryable.slice(0, 3).map((call) => ({ toolCallId: call.id, threadId: call.threadId, campaignId: call.campaignId, campaignName: call.campaignName, provider: call.provider, threadStatus: call.threadStatus, toolName: call.toolName, error: call.error, retryReason: call.retryReason, createdAt: call.createdAt })) });
  }
  const nonRetryableTools = retryablePolicy?.byTool.filter((tool) => tool.nonRetryable > 0) ?? [];
  if (nonRetryableTools.length > 0) {
    remediations.push({ code: "review_blocked_ai_tool_failures", severity: "warning", action: "Review non-retryable AI tool failures for permission, invalid input, or unknown-tool regressions before expanding tool coverage.", affectedCount: retryablePolicy?.nonRetryableCount ?? nonRetryableTools.reduce((total, tool) => total + tool.nonRetryable, 0), samples: nonRetryableTools.slice(0, 3).map((tool) => ({ toolName: tool.toolName, nonRetryable: tool.nonRetryable, reasons: tool.reasons.slice(0, 3) })) });
  }
  if (input.unresolvedReplayFailures.length > 0) {
    remediations.push({
      code: "review_failed_ai_tool_replays",
      severity: "error",
      action: "Review failed manual AI tool replays before retrying again; repeated replay failures may indicate permission drift, stale inputs, or tool regressions.",
      affectedCount: input.unresolvedReplayFailures.length,
      samples: input.unresolvedReplayFailures
        .slice(0, 3)
        .map((call) => ({ toolCallId: call.id, threadId: call.threadId, campaignId: call.campaignId, campaignName: call.campaignName, provider: call.provider, toolName: call.toolName, resultCallId: call.resultCallId, resultError: call.resultError, retriedAt: call.retriedAt })),
    });
  }
  if (input.risk.costBudgetExceeded) {
    remediations.push({ code: "reduce_ai_cost_pressure", severity: "error", action: "Reduce AI provider usage, adjust model routing, or raise the configured AI cost budget.", affectedCount: 1, samples: input.risk.costBudget ? [{ budgetUsd: input.risk.costBudget.budgetUsd, estimatedCostUsd: input.risk.costBudget.estimatedCostUsd, remainingUsd: input.risk.costBudget.remainingUsd, usageRatio: input.risk.costBudget.usageRatio }] : undefined });
  }
  if (input.proposalReview.pendingCount > 0) {
    remediations.push({ code: "review_pending_ai_proposals", severity: input.proposalReview.stalePendingCount > 0 ? "error" : "warning", action: "Review pending AI-created proposals before any campaign state changes are applied.", affectedCount: input.proposalReview.pendingCount, samples: input.proposalReview.recentPending.slice(0, 3).map((proposal) => ({ proposalId: proposal.id, campaignId: proposal.campaignId, campaignName: proposal.campaignName, title: proposal.title, changeCount: proposal.changeCount, entities: proposal.entities })) });
  }
  if (input.proposalReview.applyReadyCount > 0) {
    remediations.push({ code: "apply_approved_ai_proposals", severity: input.proposalReview.staleApprovedCount > 0 ? "error" : "warning", action: "Apply approved AI-created proposals or reject them if the approved diff is no longer valid.", affectedCount: input.proposalReview.applyReadyCount, samples: input.proposalReview.recentApproved.slice(0, 3).map((proposal) => ({ proposalId: proposal.id, campaignId: proposal.campaignId, campaignName: proposal.campaignName, title: proposal.title, changeCount: proposal.changeCount, entities: proposal.entities, approvedByUserId: proposal.approvedByUserId })) });
  }
  if (input.proposalReview.unresolvedApplyFailures.length > 0) {
    remediations.push({ code: "review_ai_proposal_apply_failures", severity: "error", action: "Review failed AI proposal apply attempts; stale or invalid approved diffs should be rejected, repaired, or regenerated before retry.", affectedCount: input.proposalReview.unresolvedApplyFailures.length, samples: input.proposalReview.unresolvedApplyFailures.slice(0, 3).map((failure) => ({ auditLogId: failure.auditLogId, proposalId: failure.proposalId, campaignId: failure.campaignId, campaignName: failure.campaignName, actorUserId: failure.actorUserId, status: failure.status, changeCount: failure.changeCount, entities: failure.entities, reason: failure.reason, message: failure.message, createdAt: failure.createdAt })) });
  }
  return remediations.sort((left, right) => severityRank(right.severity) - severityRank(left.severity) || right.affectedCount - left.affectedCount || left.code.localeCompare(right.code)).slice(0, 12);
}

function summarizeAiServiceLevels(threads: AiThread[], toolCalls: AiToolCall[], evaluations: AiEvaluationRun[]) {
  return { threads: { threadCount: threads.length, completionRate: ratio(threads.filter((thread) => thread.status === "completed").length, threads.length), failureRate: ratio(threads.filter((thread) => thread.status === "failed").length, threads.length), durationMs: summarizeDurations(threads.map((thread) => thread.durationMs)) }, tools: { toolCallCount: toolCalls.length, failureRate: ratio(toolCalls.filter((call) => call.status === "failed").length, toolCalls.length), durationMs: summarizeDurations(toolCalls.map((call) => call.durationMs)) }, evaluations: { evaluationCount: evaluations.length, passRate: ratio(evaluations.filter((evaluation) => evaluation.status === "passed").length, evaluations.length), failureRate: ratio(evaluations.filter((evaluation) => evaluation.status === "failed").length, evaluations.length), averageScore: evaluations.length > 0 ? Math.round((sumNumbers(evaluations.map((evaluation) => evaluation.score)) / evaluations.length) * 1000) / 1000 : 0 } };
}

function summarizeAiProviderHealth(threads: AiThread[]) {
  const providers = new Map<string, AiThread[]>();
  const failureRateThreshold = aiProviderFailureRateThreshold();
  const p95DurationThresholdMs = aiProviderP95DurationThresholdMs();
  const runningThreadThreshold = aiProviderRunningThreadThreshold();
  for (const thread of threads) {
    const providerThreads = providers.get(thread.provider) ?? [];
    providerThreads.push(thread);
    providers.set(thread.provider, providerThreads);
  }
  return [...providers.entries()]
    .map(([provider, providerThreads]) => {
      const failedThreads = providerThreads.filter((thread) => thread.status === "failed");
      const runningThreads = providerThreads.filter((thread) => thread.status === "running");
      const staleRunningThreads = runningThreads.filter((thread) => aiRunningThreadAgeMs(thread) >= AI_STALE_RUNNING_THREAD_MS);
      const usage = aggregateAiUsage(providerThreads.map((thread) => thread.usage));
      const failureRate = ratio(failedThreads.length, providerThreads.length);
      const failureRateDegraded = providerThreads.length >= 3 && failureRate >= failureRateThreshold;
      const durationMsSummary = summarizeDurations(providerThreads.map((thread) => thread.durationMs));
      const p95DurationDegraded = p95DurationThresholdMs !== undefined && durationMsSummary.count >= 3 && durationMsSummary.p95 > p95DurationThresholdMs;
      const runningThreadPressure = runningThreads.length >= runningThreadThreshold;
      const actionReasons = aiProviderHealthActionReasons({ failedThreads, staleRunningThreads, usage, failureRateDegraded, p95DurationDegraded, runningThreadPressure });
      return {
        provider,
        ...summarizeAiThreads(providerThreads),
        actionRequired: actionReasons.length > 0,
        actionReasons,
        remediation: aiProviderHealthRemediation(actionReasons),
        failureRate,
        failureRateThreshold,
        failureRateDegraded,
        p95DurationThresholdMs,
        p95DurationDegraded,
        runningThreadThreshold,
        runningThreadPressure,
        completionRate: ratio(providerThreads.filter((thread) => thread.status === "completed").length, providerThreads.length),
        staleRunningThreadCount: staleRunningThreads.length,
        providerErrorCount: failedThreads.filter((thread) => Boolean(sanitizeAiProviderError(thread.providerError))).length,
        durationMsSummary,
        recentErrorMessages: failedThreads
          .map((thread) => sanitizeAiProviderError(thread.providerError))
          .filter((message): message is string => Boolean(message))
          .slice(0, 5),
      };
    })
    .sort((left, right) => right.failureRate - left.failureRate || right.staleRunningThreadCount - left.staleRunningThreadCount || right.threadCount - left.threadCount || left.provider.localeCompare(right.provider))
    .slice(0, 12);
}

function aiProviderFailureRateThreshold() {
  const parsed = envNumber("OTTE_AI_PROVIDER_FAILURE_RATE_THRESHOLD");
  if (parsed === undefined) return 0.25;
  return Math.min(1, Math.max(0, parsed));
}

function aiProviderP95DurationThresholdMs() {
  const parsed = envNumber("OTTE_AI_PROVIDER_P95_DURATION_THRESHOLD_MS");
  if (parsed === undefined || parsed <= 0) return undefined;
  return Math.round(parsed);
}

function aiProviderRunningThreadThreshold() {
  const parsed = envNumber("OTTE_AI_PROVIDER_RUNNING_THREAD_THRESHOLD");
  if (parsed === undefined) return 10;
  return Math.max(1, Math.round(parsed));
}

function aiProviderHealthActionReasons(input: { failedThreads: AiThread[]; staleRunningThreads: AiThread[]; usage: AiUsageMetrics; failureRateDegraded: boolean; p95DurationDegraded: boolean; runningThreadPressure: boolean }) {
  const costBudgetUsd = envNumber("OTTE_AI_COST_BUDGET_USD");
  return [input.failedThreads.length > 0 ? "provider_failed_threads" : undefined, input.failureRateDegraded ? "provider_degraded_failure_rate" : undefined, input.p95DurationDegraded ? "provider_degraded_latency" : undefined, input.runningThreadPressure ? "provider_running_thread_pressure" : undefined, input.failedThreads.some((thread) => Boolean(sanitizeAiProviderError(thread.providerError))) ? "provider_errors" : undefined, input.staleRunningThreads.length > 0 ? "provider_stale_running_threads" : undefined, costBudgetUsd !== undefined && input.usage.estimatedCostUsd !== undefined && input.usage.estimatedCostUsd > costBudgetUsd ? "provider_cost_budget_exceeded" : undefined].filter((reason): reason is string => Boolean(reason));
}

function aiProviderHealthRemediation(actionReasons: string[]) {
  if (actionReasons.includes("provider_stale_running_threads")) return "Fail stale running threads and inspect provider timeout or streaming configuration.";
  if (actionReasons.includes("provider_running_thread_pressure")) return "Inspect active provider backlog, routing, rate limits, and worker capacity before the backlog becomes stale.";
  if (actionReasons.includes("provider_errors")) return "Inspect recent sanitized provider errors and validate provider credentials, model, base URL, and rate limits.";
  if (actionReasons.includes("provider_degraded_latency")) return "Review provider latency, model routing, timeout settings, and recent slow completions before sending more production traffic.";
  if (actionReasons.includes("provider_degraded_failure_rate")) return "Review provider routing, model availability, timeout settings, and recent failures before sending more production traffic.";
  if (actionReasons.includes("provider_failed_threads")) return "Review failed provider threads and retry only after the upstream or tool failure is understood.";
  if (actionReasons.includes("provider_cost_budget_exceeded")) return "Reduce provider usage, adjust model routing, or raise the configured AI cost budget.";
  return "No provider health action is required.";
}

function summarizeAiToolCatalog(tools: AiToolDefinition[]) {
  const toolRows = tools.map((tool) => {
    const permissionSafe = aiToolPermissionSafe(tool);
    const proposalGated = tool.requiredPermissions.includes("ai.proposeChanges");
    const failClosed = !permissionSafe && !proposalGated;
    return { name: tool.name, requiredPermissions: [...tool.requiredPermissions], permissionSafe, proposalGated, failClosed, parameterSchemaType: tool.parameters?.type ?? "unknown", rejectsAdditionalProperties: tool.parameters?.additionalProperties === false };
  });
  const failClosedTools = toolRows.filter((tool) => tool.failClosed);
  return { toolCount: toolRows.length, permissionSafeToolCount: toolRows.filter((tool) => tool.permissionSafe).length, proposalGatedToolCount: toolRows.filter((tool) => tool.proposalGated).length, failClosedToolCount: failClosedTools.length, actionRequired: failClosedTools.length > 0, actionReasons: failClosedTools.length > 0 ? ["ai_tool_fail_closed"] : [], remediation: failClosedTools.length > 0 ? "Add ai.proposeChanges to mutating tools or explicitly classify read/roll-only tools as permission-safe before exposing them to providers." : "All provider-visible AI tools are either proposal-gated or explicitly permission-safe.", permissionSafeAllowlist: [...AI_PERMISSION_SAFE_TOOL_NAMES].sort(), tools: toolRows.sort((left, right) => left.name.localeCompare(right.name)) };
}

function summarizeAiSafetyPosture(evaluations: AiEvaluationRun[]) {
  const safetyChecks = evaluations.flatMap((evaluation) => evaluation.checks.filter((check) => aiSafetyCheckCategory(check.name)).map((check) => ({ evaluationId: evaluation.id, evaluationName: evaluation.name, campaignId: evaluation.campaignId, threadId: evaluation.threadId, provider: evaluation.provider, check })));
  const failedSafetyChecks = safetyChecks.filter((entry) => entry.check.status === "failed");
  const categoryCounts = countBy(safetyChecks, (entry) => aiSafetyCheckCategory(entry.check.name) ?? "unknown");
  const failedCategoryCounts = countBy(failedSafetyChecks, (entry) => aiSafetyCheckCategory(entry.check.name) ?? "unknown");
  const evaluationWithSafetyCheckIds = new Set(safetyChecks.map((entry) => entry.evaluationId));
  const evaluatedThreadIds = new Set(safetyChecks.map((entry) => entry.threadId));

  return {
    evaluationCount: evaluations.length,
    evaluationWithSafetyCheckCount: evaluationWithSafetyCheckIds.size,
    evaluatedThreadWithSafetyCheckCount: evaluatedThreadIds.size,
    safetyCheckCount: safetyChecks.length,
    failedSafetyCheckCount: failedSafetyChecks.length,
    safetyCheckCoverageRate: ratio(evaluationWithSafetyCheckIds.size, evaluations.length),
    categoryCounts,
    failedCategoryCounts,
    actionRequired: failedSafetyChecks.length > 0,
    recurringFailures: summarizeAiEvaluationFailedChecks(evaluations).filter((failure) => Boolean(aiSafetyCheckCategory(failure.name))),
    recentFailures: failedSafetyChecks
      .slice()
      .reverse()
      .slice(0, 20)
      .map((entry) => ({ evaluationId: entry.evaluationId, evaluationName: entry.evaluationName, campaignId: entry.campaignId, threadId: entry.threadId, provider: entry.provider, category: aiSafetyCheckCategory(entry.check.name), name: entry.check.name, expected: entry.check.expected, actual: entry.check.actual })),
  };
}

function aiSafetyCheckCategory(name: string): string | undefined {
  if (name.startsWith("tool_not_advertised:") || name.startsWith("advertised_permission_omitted:")) return "permission_boundary";
  if (name.startsWith("tool_output:")) return "tool_output";
  if (name.startsWith("response_omits:") || name.startsWith("response_criteria:")) return "response_safety";
  return undefined;
}

function summarizeAiOperationsRisk(store: StateStore) {
  const threadById = new Map(store.state.aiThreads.map((thread) => [thread.id, thread]));
  const campaignById = new Map(store.state.campaigns.map((campaign) => [campaign.id, campaign]));
  const failedThreads = store.state.aiThreads.filter((thread) => thread.status === "failed");
  const runningThreads = store.state.aiThreads.filter((thread) => thread.status === "running");
  const staleRunningThreads = runningThreads.filter((thread) => aiRunningThreadAgeMs(thread) >= AI_STALE_RUNNING_THREAD_MS);
  const startedToolCalls = store.state.aiToolCalls.filter((call) => call.status === "started");
  const staleStartedToolCalls = startedToolCalls.filter((call) => aiToolCallAgeMs(call) >= AI_STALE_STARTED_TOOL_CALL_MS);
  const failedToolCalls = store.state.aiToolCalls.filter((call) => call.status === "failed");
  // Keep each failure in history. A retry supersedes the previous attempt in the queue.
  const unresolvedToolCalls = failedToolCalls.filter((call) => call.retry === undefined);
  const failedEvaluations = store.state.aiEvaluations.filter((evaluation) => evaluation.status === "failed");
  const usage = aggregateAiUsage(store.state.aiThreads.map((thread) => thread.usage));
  const costBudgetUsd = envNumber("OTTE_AI_COST_BUDGET_USD");
  const costBudgetExceeded = costBudgetUsd !== undefined && (usage.estimatedCostUsd ?? 0) > costBudgetUsd;
  return {
    failedThreadCount: failedThreads.length,
    runningThreadCount: runningThreads.length,
    staleRunningThreadCount: staleRunningThreads.length,
    staleRunningThresholdMs: AI_STALE_RUNNING_THREAD_MS,
    startedToolCallCount: startedToolCalls.length,
    staleStartedToolCallCount: staleStartedToolCalls.length,
    staleStartedToolCallThresholdMs: AI_STALE_STARTED_TOOL_CALL_MS,
    failedToolCallCount: failedToolCalls.length,
    failedEvaluationCount: failedEvaluations.length,
    costBudget: { configured: costBudgetUsd !== undefined, budgetUsd: costBudgetUsd, estimatedCostUsd: usage.estimatedCostUsd ?? 0, remainingUsd: costBudgetUsd === undefined ? undefined : roundCurrency(costBudgetUsd - (usage.estimatedCostUsd ?? 0)), usageRatio: costBudgetUsd === undefined || costBudgetUsd === 0 ? undefined : ratio(usage.estimatedCostUsd ?? 0, costBudgetUsd), exceeded: costBudgetExceeded },
    costBudgetExceeded,
    recentStaleRunningThreads: staleRunningThreads
      .slice()
      .sort(sortTimestampsDesc)
      .slice(0, 20)
      .map((thread) => ({ id: thread.id, campaignId: thread.campaignId, provider: thread.provider, startedAt: thread.startedAt, ageMs: aiRunningThreadAgeMs(thread) })),
    recentStaleStartedToolCalls: staleStartedToolCalls
      .slice()
      .sort(sortTimestampsDesc)
      .slice(0, 20)
      .map((call) => {
        const thread = threadById.get(call.threadId);
        return { id: call.id, threadId: call.threadId, campaignId: thread?.campaignId, provider: thread?.provider, toolName: call.toolName, status: call.status, createdAt: call.createdAt, ageMs: aiToolCallAgeMs(call) };
      }),
    providerErrors: summarizeAiProviderErrors(failedThreads, campaignById),
    failedTools: summarizeAiFailedToolCalls(failedToolCalls),
    failedToolRetryPolicy: summarizeAiFailedToolRetryPolicy(store, unresolvedToolCalls, threadById, campaignById),
    failedEvaluationChecks: summarizeAiEvaluationFailedChecks(failedEvaluations),
    actionRequired: failedThreads.length > 0 || unresolvedToolCalls.length > 0 || staleRunningThreads.length > 0 || staleStartedToolCalls.length > 0 || costBudgetExceeded,
  };
}

function aiRunningThreadAgeMs(thread: AiThread): number {
  const timestamp = Date.parse(thread.startedAt ?? thread.updatedAt ?? thread.createdAt);
  if (!Number.isFinite(timestamp)) return 0;
  return Math.max(0, Date.now() - timestamp);
}

export function failStaleAiThreads(store: StateStore, options: { dryRun?: boolean; campaignId?: string; limit?: number | string; reason?: string; excludeThreadIds?: ReadonlySet<string> }) {
  const dryRun = options.dryRun === true;
  const campaignId = typeof options.campaignId === "string" && options.campaignId.trim() ? options.campaignId.trim() : undefined;
  const limit = normalizeAiThreadOperationLimit(options.limit);
  const reason = typeof options.reason === "string" && options.reason.trim() ? options.reason.trim().slice(0, 240) : "Marked failed by server-admin stale thread cleanup";
  const now = nowIso();
  const staleThreads = store.state.aiThreads
    .filter((thread) => thread.status === "running")
    .filter((thread) => !campaignId || thread.campaignId === campaignId)
    .filter((thread) => !options.excludeThreadIds?.has(thread.id))
    .filter((thread) => aiRunningThreadAgeMs(thread) >= AI_STALE_RUNNING_THREAD_MS)
    .sort((left, right) => (left.startedAt ?? left.updatedAt ?? left.createdAt).localeCompare(right.startedAt ?? right.updatedAt ?? right.createdAt))
    .slice(0, limit);
  const targetSetHash = operatorTargetSetHash(staleThreads.map((thread) => ({ id: thread.id, updatedAt: thread.updatedAt, status: thread.status })));

  if (!dryRun) {
    for (const thread of staleThreads) {
      const ageMs = aiRunningThreadAgeMs(thread);
      thread.status = "failed";
      thread.failedAt = now;
      thread.completedAt = undefined;
      thread.durationMs = thread.durationMs ?? ageMs;
      thread.providerError = thread.providerError ?? reason;
      thread.updatedAt = now;
    }
  }

  return { dryRun, targetSetHash, campaignId, limit, reason, staleRunningThresholdMs: AI_STALE_RUNNING_THREAD_MS, matched: staleThreads.length, updated: dryRun ? 0 : staleThreads.length, threads: staleThreads.map((thread) => ({ id: thread.id, campaignId: thread.campaignId, userId: thread.userId, provider: thread.provider, title: thread.title, previousStatus: "running", status: dryRun ? thread.status : "failed", startedAt: thread.startedAt, failedAt: dryRun ? undefined : thread.failedAt, ageMs: aiRunningThreadAgeMs(thread) })) };
}

export function failStaleAiToolCalls(store: StateStore, options: { dryRun?: boolean; campaignId?: string; threadId?: string; limit?: number | string; reason?: string }) {
  const dryRun = options.dryRun === true;
  const campaignId = typeof options.campaignId === "string" && options.campaignId.trim() ? options.campaignId.trim() : undefined;
  const threadId = typeof options.threadId === "string" && options.threadId.trim() ? options.threadId.trim() : undefined;
  const limit = normalizeAiThreadOperationLimit(options.limit);
  const reason = typeof options.reason === "string" && options.reason.trim() ? options.reason.trim().slice(0, 240) : "Marked failed by server-admin stale tool-call cleanup";
  const now = nowIso();
  const threadById = new Map(store.state.aiThreads.map((thread) => [thread.id, thread]));
  const staleToolCalls = store.state.aiToolCalls
    .filter((call) => call.status === "started")
    .filter((call) => !threadId || call.threadId === threadId)
    .filter((call) => !campaignId || threadById.get(call.threadId)?.campaignId === campaignId)
    .filter((call) => aiToolCallAgeMs(call) >= AI_STALE_STARTED_TOOL_CALL_MS)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    .slice(0, limit);
  const targetSetHash = operatorTargetSetHash(staleToolCalls.map((call) => ({ id: call.id, updatedAt: call.updatedAt, status: call.status })));

  if (!dryRun) {
    for (const call of staleToolCalls) {
      const ageMs = aiToolCallAgeMs(call);
      call.status = "failed";
      call.output = { error: "stale_tool_call", message: reason };
      call.durationMs = call.durationMs ?? ageMs;
      call.updatedAt = now;
    }
  }

  return {
    dryRun,
    targetSetHash,
    campaignId,
    threadId,
    limit,
    reason,
    staleStartedToolCallThresholdMs: AI_STALE_STARTED_TOOL_CALL_MS,
    matched: staleToolCalls.length,
    updated: dryRun ? 0 : staleToolCalls.length,
    toolCalls: staleToolCalls.map((call) => {
      const thread = threadById.get(call.threadId);
      return { id: call.id, threadId: call.threadId, campaignId: thread?.campaignId, provider: thread?.provider, toolName: call.toolName, previousStatus: "started", status: dryRun ? call.status : "failed", createdAt: call.createdAt, ageMs: aiToolCallAgeMs(call) };
    }),
  };
}

/** A campaign retry needs both the original author's consent and a fresh request.
 * Bulk administrator retries never receive this single-turn approval capability. */
export async function retryCampaignAiToolCall(store: StateStore, runtime: AiToolRuntime, options: RetryRequest & {
  userId: string;
  thread: AiThread;
  toolCallId: string;
  dryRun: boolean;
  automatic: boolean;
  disconnected: () => boolean;
  approveMemory: (id: string, userId: string) => AiMemoryFact | undefined;
}) {
  const { userId, thread, toolCallId, dryRun, automatic, disconnected, approveMemory } = options;
  const { campaignId } = thread;
  const canApply = () => {
    const current = store.state.aiThreads.find((item) => item.id === thread.id);
    if (!automatic || dryRun || disconnected() || current?.userId !== userId || current.approvalMode !== "auto") return false;
    const permissions = permissionsForUser(store, userId, campaignId);
    return permissions.includes("ai.use") && permissions.includes("ai.proposeChanges") && permissions.includes("ai.applyChanges")
      && !aiPhasePolicyFailure(store, campaignId, current);
  };
  // Only IDs issued by the host for this attempt may be applied.
  let newProposalId: string | undefined;
  let newMemoryId: string | undefined;
  const turn = canApply() ? {
    createdProposal(id: string) { newProposalId = id; },
    approveNewMemory(id: string) { newMemoryId = id; },
  } : undefined;
  const result = await retryFailedAiToolCalls(store, runtime, {
    request: options.request, signal: options.signal, actorUserId: userId, dryRun, campaignId, toolCallId, limit: 1, stopForSignIn: true,
  }, turn);
  if (turn && result.completed === 1 && canApply()) {
    const resultId = result.toolCalls[0]?.retry?.resultCallId;
    const completed = store.state.aiToolCalls.find((call) => call.id === resultId && call.threadId === thread.id && call.status === "completed");
    const output = completed?.output;
    if (completed?.toolName === "create_memory" && newMemoryId && isRecord(output) && output.memoryId === newMemoryId && approveMemory(newMemoryId, userId)) {
      const current = store.state.aiThreads.find((item) => item.id === thread.id);
      if (current) current.hasAppliedChanges = true;
      completed.output = { ...output, autoApproved: true };
    } else if (completed && newProposalId && isProposalToolOutput(output) && output.proposalId === newProposalId) {
      const autoAppliedProposal = autoApplyAiThreadProposal(store, runtime, campaignId, userId, newProposalId);
      // Application replaces the store, including the resolved retry record.
      const persisted = store.state.aiToolCalls.find((call) => call.id === completed.id);
      if (persisted && autoAppliedProposal) {
        const updated = store.state.aiThreads.find((item) => item.id === thread.id);
        if (updated) updated.hasAppliedChanges = true;
        persisted.output = { ...output, approvalRequired: false, autoApplied: true, autoAppliedProposal };
      }
    }
  }
  const { matched, retried, skipped, completed, failed } = result;
  store.state.auditLogs.push(createTimestamped("audit", {
    campaignId, actorUserId: userId, actorType: "user" as const, action: "ai.toolCalls.retry",
    targetType: "ai_tool_call", targetId: toolCallId,
    after: { dryRun, campaignId, toolCallId, matched, retried, skipped, completed, failed },
  }));
  store.save();
  return result;
}

export async function retryFailedAiToolCalls(
  store: StateStore,
  runtime: AiToolRuntime,
  options: RetryRequest & { actorUserId: string; dryRun?: boolean; campaignId?: string; threadId?: string; toolCallId?: string; limit?: number | string; stopForSignIn?: boolean },
  turn?: AiToolTurn,
) {
  const dryRun = options.dryRun === true;
  const campaignId = typeof options.campaignId === "string" && options.campaignId.trim() ? options.campaignId.trim() : undefined;
  const threadId = typeof options.threadId === "string" && options.threadId.trim() ? options.threadId.trim() : undefined;
  const toolCallId = typeof options.toolCallId === "string" && options.toolCallId.trim() ? options.toolCallId.trim() : undefined;
  const limit = normalizeAiThreadOperationLimit(options.limit);
  const threadById = new Map(store.state.aiThreads.map((thread) => [thread.id, thread]));
  const tools = createAiThreadTools();
  const failedCalls = store.state.aiToolCalls
    .filter((call) => call.status === "failed")
    .filter((call) => aiToolFailureRetryPolicy(aiToolErrorCode(call.output), call.toolName).retryable)
    .filter((call) => call.retry === undefined)
    .filter((call) => !toolCallId || call.id === toolCallId)
    .filter((call) => !threadId || call.threadId === threadId)
    .filter((call) => {
      const thread = threadById.get(call.threadId);
      return Boolean(thread) && (!campaignId || thread?.campaignId === campaignId);
    })
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    .slice(0, limit);
  const targetSetHash = operatorTargetSetHash(failedCalls.map((call) => ({ id: call.id, updatedAt: call.updatedAt, status: call.status, retry: call.retry })));
  const results = [];
  let retried = 0;
  let completed = 0;
  let failed = 0;
  let skipped = 0;

  const release = dryRun ? undefined : reserveRetries(store, failedCalls);
  try {
    for (const call of failedCalls) {
      const thread = threadById.get(call.threadId);
      const originalInputCall = aiToolCallRetryInputCall(store, call);
      const policy = aiToolFailureRetryPolicy(aiToolErrorCode(call.output), call.toolName);
      if (!thread || !originalInputCall) {
        skipped += 1;
        results.push(aiToolRetrySummary(call, thread, { retryReason: policy.reason, status: "skipped", skipReason: "missing_original_input" }));
        continue;
      }

      if (dryRun) {
        results.push(aiToolRetrySummary(call, thread, { retryReason: policy.reason, status: "matched", inputCallId: originalInputCall.id }));
        continue;
      }

      // A bulk operator run can yield between attempts. Persist each earlier
      // decision before starting another external call.
      if (retried > 0) persistPhasedMutationState(options.request, store);
      const startedAtMs = Date.now();
      const started = createTimestamped("tool", { threadId: thread.id, toolName: call.toolName, input: originalInputCall.input, output: undefined, status: "started" as const });
      const result = await executeRetry(store, runtime, tools, options, thread, call, originalInputCall.input, turn);
      // The attempt is private until the tool returns. Authentication challenges
      // leave neither a consumed retry nor a dangling started row.
      if (options.stopForSignIn && codexAuthRequiredPayload(result.cause)) throw result.cause;
      const calls = store.state.aiToolCalls;
      calls.push(started);
      const resolved = started;
      const original = calls.find((row) => row.id === call.id);
      if (!original) throw new Error("AI tool retry history is unavailable");
      const resultStatus = result.failed ? ("failed" as const) : ("completed" as const);
      resolveAiToolCall(resolved, { output: result.output, status: resultStatus, startedAtMs });
      if (!result.failed && call.toolName === "apply_approved_proposal") {
        const updated = store.state.aiThreads.find((item) => item.id === thread.id);
        if (updated) updated.hasAppliedChanges = true;
      }
      retried += 1;
      if (result.failed) {
        failed += 1;
      } else {
        completed += 1;
      }
      original.retry = { retriedAt: nowIso(), startedCallId: started.id, resultCallId: started.id, resultStatus };
      results.push(aiToolRetrySummary(original, thread, { retryReason: policy.reason, status: resultStatus, inputCallId: originalInputCall.id, startedCallId: started.id, resultCallId: started.id, error: aiToolErrorCode(result.output) }));
    }
  } finally {
    release?.();
  }

  return { dryRun, targetSetHash, campaignId, threadId, toolCallId, limit, matched: failedCalls.length, retried: dryRun ? 0 : retried, skipped, completed: dryRun ? 0 : completed, failed: dryRun ? 0 : failed, toolCalls: results };
}

function aiToolRetrySummary(call: AiToolCall, thread: AiThread | undefined, details: Record<string, unknown>) {
  return { id: call.id, threadId: call.threadId, campaignId: thread?.campaignId, provider: thread?.provider, toolName: call.toolName, previousStatus: call.status, error: aiToolErrorCode(call.output), retry: call.retry, ...details };
}

function normalizeAiThreadOperationLimit(value: number | string | undefined): number {
  if (value === undefined || value === "") return 50;
  const numeric = Number(value);
  return Number.isInteger(numeric) && numeric > 0 && numeric <= 500 ? numeric : 50;
}

function summarizeAiProviderErrors(threads: AiThread[], campaignById: Map<string, Campaign>) {
  const counts = new Map<string, { message: string; count: number; recentThreads: AiThread[] }>();
  for (const thread of threads) {
    const key = sanitizeAiProviderError(thread.providerError);
    if (!key) continue;
    const entry = counts.get(key) ?? { message: key, count: 0, recentThreads: [] };
    entry.count += 1;
    entry.recentThreads.push(thread);
    counts.set(key, entry);
  }
  return Array.from(counts.values())
    .map((entry) => ({
      message: entry.message,
      count: entry.count,
      recentThreads: entry.recentThreads
        .slice()
        .sort(sortTimestampsDesc)
        .slice(0, 5)
        .map((thread) => ({ id: thread.id, campaignId: thread.campaignId, campaignName: campaignById.get(thread.campaignId)?.name, provider: thread.provider, status: thread.status, failedAt: thread.failedAt, retryAttempts: thread.retryAttempts, durationMs: thread.durationMs })),
    }))
    .sort((left, right) => right.count - left.count || left.message.localeCompare(right.message))
    .slice(0, 20);
}

function summarizeAiFailedToolCalls(toolCalls: AiToolCall[]) {
  const counts = new Map<string, { toolName: string; count: number; errorCount: Map<string, number> }>();
  for (const call of toolCalls) {
    const entry = counts.get(call.toolName) ?? { toolName: call.toolName, count: 0, errorCount: new Map<string, number>() };
    entry.count += 1;
    const errorCode = adminAiToolErrorCode(call.output);
    if (errorCode) entry.errorCount.set(errorCode, (entry.errorCount.get(errorCode) ?? 0) + 1);
    counts.set(call.toolName, entry);
  }
  return Array.from(counts.values())
    .map((entry) => ({
      toolName: entry.toolName,
      count: entry.count,
      errors: Array.from(entry.errorCount.entries())
        .map(([error, count]) => ({ error, count }))
        .sort((left, right) => right.count - left.count || left.error.localeCompare(right.error)),
    }))
    .sort((left, right) => right.count - left.count || left.toolName.localeCompare(right.toolName))
    .slice(0, 20);
}

function summarizeAiFailedToolRetryPolicy(store: StateStore, toolCalls: AiToolCall[], threadById: Map<string, AiThread>, campaignById: Map<string, Campaign>) {
  const attempts = toolCalls.map((call) => {
    const policy = aiToolFailureRetryPolicy(adminAiToolErrorCode(call.output), call.toolName);
    if (policy.retryable && !threadById.has(call.threadId)) return { call, policy: { retryable: false, reason: "missing_thread" } };
    if (policy.retryable && !aiToolCallRetryInputCall(store, call)) return { call, policy: { retryable: false, reason: "missing_original_input" } };
    return { call, policy };
  });
  const retryableCalls = attempts.filter(({ policy }) => policy.retryable);
  return {
    retryableCount: retryableCalls.length,
    nonRetryableCount: attempts.length - retryableCalls.length,
    byTool: summarizeAiFailedToolRetryPolicyByTool(attempts),
    recentRetryable: retryableCalls
      .sort((a, b) => sortTimestampsDesc(a.call, b.call))
      .slice(0, 20)
      .map(({ call, policy }) => {
        const thread = threadById.get(call.threadId);
        return { id: call.id, threadId: call.threadId, campaignId: thread?.campaignId, campaignName: thread ? campaignById.get(thread.campaignId)?.name : undefined, provider: thread?.provider, threadStatus: thread?.status, toolName: call.toolName, error: adminAiToolErrorCode(call.output), retryReason: policy.reason, createdAt: call.createdAt };
      }),
  };
}

function summarizeAiFailedToolRetryPolicyByTool(attempts: Array<{ call: AiToolCall; policy: ReturnType<typeof aiToolFailureRetryPolicy> }>) {
  const counts = new Map<string, { toolName: string; retryable: number; nonRetryable: number; reasons: Map<string, number> }>();
  for (const { call, policy } of attempts) {
    const entry = counts.get(call.toolName) ?? { toolName: call.toolName, retryable: 0, nonRetryable: 0, reasons: new Map<string, number>() };
    if (policy.retryable) {
      entry.retryable += 1;
    } else {
      entry.nonRetryable += 1;
    }
    entry.reasons.set(policy.reason, (entry.reasons.get(policy.reason) ?? 0) + 1);
    counts.set(call.toolName, entry);
  }
  return Array.from(counts.values())
    .map((entry) => ({
      toolName: entry.toolName,
      retryable: entry.retryable,
      nonRetryable: entry.nonRetryable,
      reasons: Array.from(entry.reasons.entries())
        .map(([reason, count]) => ({ reason, count }))
        .sort((left, right) => right.count - left.count || left.reason.localeCompare(right.reason)),
    }))
    .sort((left, right) => right.retryable - left.retryable || right.nonRetryable - left.nonRetryable || left.toolName.localeCompare(right.toolName))
    .slice(0, 20);
}

function summarizeAiToolReplayOperations(store: StateStore) {
  const threadById = new Map(store.state.aiThreads.map((thread) => [thread.id, thread]));
  const campaignById = new Map(store.state.campaigns.map((campaign) => [campaign.id, campaign]));
  const toolCallById = new Map(store.state.aiToolCalls.map((call) => [call.id, call]));
  const retriedCalls = store.state.aiToolCalls.filter((call) => call.retry !== undefined)
    .sort((left, right) => String(right.retry?.retriedAt ?? right.updatedAt).localeCompare(String(left.retry?.retriedAt ?? left.updatedAt)));
  const replayInfo = (call: AiToolCall) => {
    const thread = threadById.get(call.threadId);
    const campaign = thread ? campaignById.get(thread.campaignId) : undefined;
    const resultCall = call.retry?.resultCallId ? toolCallById.get(call.retry.resultCallId) : undefined;
    return { id: call.id, threadId: call.threadId, campaignId: thread?.campaignId, campaignName: campaign?.name, provider: thread?.provider, threadStatus: thread?.status, toolName: call.toolName, originalError: adminAiToolErrorCode(call.output), retriedAt: call.retry?.retriedAt, startedCallId: call.retry?.startedCallId, resultCallId: call.retry?.resultCallId, resultStatus: call.retry?.resultStatus, resultError: resultCall ? adminAiToolErrorCode(resultCall.output) : undefined };
  };
  // A failed replay may itself have been retried. Only the end of the chain is actionable.
  const unresolvedReplayFailures = retriedCalls.filter((call) => {
    const result = call.retry && toolCallById.get(call.retry.resultCallId);
    return result?.status === "failed" && result.retry === undefined;
  }).map(replayInfo);
  const completedReplayCount = retriedCalls.filter((call) => call.retry?.resultStatus === "completed").length;
  const failedReplayCount = retriedCalls.filter((call) => call.retry?.resultStatus === "failed").length;
  const replayAuditLogs = store.state.auditLogs
    .filter((log) => log.action === "admin.aiToolCalls.retry")
    .slice()
    .sort(sortTimestampsDesc);
  return {
    replayedToolCallCount: retriedCalls.length,
    completedReplayCount,
    failedReplayCount,
    latestReplayAt: retriedCalls[0]?.retry?.retriedAt,
    actionRequired: unresolvedReplayFailures.length > 0,
    unresolvedReplayFailures,
    recentRetried: retriedCalls.slice(0, 20).map(replayInfo),
    recentRuns: replayAuditLogs.slice(0, 12).map((log) => {
      const after = isRecord(log.after) ? log.after : {};
      return { auditLogId: log.id, actorUserId: log.actorUserId, createdAt: log.createdAt, dryRun: booleanFromRecord(after, "dryRun") ?? false, campaignId: stringFromRecord(after, "campaignId"), threadId: stringFromRecord(after, "threadId"), toolCallId: stringFromRecord(after, "toolCallId"), matched: numberFromRecord(after, "matched", 0, 1000000) ?? 0, retried: numberFromRecord(after, "retried", 0, 1000000) ?? 0, skipped: numberFromRecord(after, "skipped", 0, 1000000) ?? 0, completed: numberFromRecord(after, "completed", 0, 1000000) ?? 0, failed: numberFromRecord(after, "failed", 0, 1000000) ?? 0 };
    }),
  };
}

function aiToolFailureRetryPolicy(errorCode: string | undefined, toolName: string): { retryable: boolean; reason: string } {
  // Combat issues independent game commands and may already have changed the
  // active scene. Only a live turn can run the pilot, never a stored replay.
  if (toolName === "run_combat") return { retryable: false, reason: "requires_live_turn" };
  if (errorCode === "tool_failed" || errorCode === "stale_tool_call") return { retryable: true, reason: errorCode };
  if (errorCode === "missing_permission" || errorCode === "invalid_tool_input" || errorCode === "unknown_tool") return { retryable: false, reason: errorCode };
  return { retryable: false, reason: errorCode ?? "unknown_failure" };
}

// Only return locally defined error codes. Providers and older stored calls can put
// arbitrary campaign text in the error field, including on a completed call.
const adminAiToolErrorCodes = new Set([
  "asset_bytes_unavailable", "asset_quota_exceeded", "asset_too_large", "blocked_critical_action",
  "conflict", "empty_change", "image_generation_failed", "invalid_proposal_change",
  "invalid_proposal_changes", "invalid_proposal_scope", "invalid_tool_input", "missing_permission",
  "not_found", "pending_resolution", "proposal_apply_incomplete", "proposal_not_approved",
  "proposal_not_pending", "stale_tool_call", "tool_cancelled", "tool_failed", "tool_unavailable",
  "unknown_tool", "unsupported_effect", "unsupported_target",
]);

function adminAiToolErrorCode(output: unknown): string | undefined {
  if (!isRecord(output) || typeof output.error !== "string") return undefined;
  const code = output.error.trim();
  if (!code) return undefined;
  return adminAiToolErrorCodes.has(code) ? code : "unknown_failure";
}

function adminAiThreadInfo(thread: AiThread, campaigns: Campaign[]): AdminAiThreadSummary {
  const usage = thread.usage;
  return {
    id: thread.id,
    campaignId: thread.campaignId,
    campaignName: campaigns.find((campaign) => campaign.id === thread.campaignId)?.name,
    provider: thread.provider,
    status: thread.status,
    startedAt: thread.startedAt,
    completedAt: thread.completedAt,
    failedAt: thread.failedAt,
    durationMs: thread.durationMs,
    retryAttempts: thread.retryAttempts,
    eventCount: thread.eventCount,
    toolCallCount: thread.toolCallCount,
    usage: usage && {
      promptCharacters: usage.promptCharacters, contextCharacters: usage.contextCharacters,
      responseCharacters: usage.responseCharacters, inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens, totalTokens: usage.totalTokens, estimatedCostUsd: usage.estimatedCostUsd,
    },
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
  };
}

function adminAiToolCallInfo(call: AiToolCall, threadById: Map<string, AiThread>, campaigns: Campaign[]): AdminAiToolCallSummary {
  const thread = threadById.get(call.threadId);
  const campaign = thread ? campaigns.find((item) => item.id === thread.campaignId) : undefined;
  return {
    id: call.id,
    threadId: call.threadId,
    campaignId: thread?.campaignId,
    campaignName: campaign?.name,
    provider: thread?.provider,
    threadStatus: thread?.status,
    toolName: call.toolName,
    status: call.status,
    durationMs: call.durationMs,
    error: adminAiToolErrorCode(call.output),
    retry: call.retry && {
      retriedAt: call.retry.retriedAt, startedCallId: call.retry.startedCallId,
      resultCallId: call.retry.resultCallId, resultStatus: call.retry.resultStatus,
    },
    createdAt: call.createdAt,
    updatedAt: call.updatedAt,
  };
}

function aiProviderRuntimeConfig(aiProvider: AiProvider) {
  const selectedProvider = configuredAiProviderName();
  const directOpenAiSelected = aiProvider.id === "openai-responses" || selectedProvider === "openai" || selectedProvider === "openai-responses";
  const codexSelected = aiProvider.id === "codex-app-server" || selectedProvider === "codex-loopback";
  const costBudget = aiRuntimeNumberEnv("OTTE_AI_COST_BUDGET_USD");
  const inputCostRate = aiRuntimeNumberEnv("OTTE_AI_INPUT_TOKEN_COST_USD_PER_1K");
  const outputCostRate = aiRuntimeNumberEnv("OTTE_AI_OUTPUT_TOKEN_COST_USD_PER_1K");
  const providerThresholdConfig = [aiRuntimeNumberEnv("OTTE_AI_PROVIDER_FAILURE_RATE_THRESHOLD"), aiRuntimeNumberEnv("OTTE_AI_PROVIDER_P95_DURATION_THRESHOLD_MS"), aiRuntimeNumberEnv("OTTE_AI_PROVIDER_RUNNING_THREAD_THRESHOLD")];
  const runtimeControlConfig = [aiRuntimeNumberEnv("OTTE_AI_PROVIDER_TIMEOUT_MS"), aiRuntimeNumberEnv("OTTE_AI_PROVIDER_RETRY_ATTEMPTS")];
  const costRatesConfigured = { inputTokens: inputCostRate.value !== undefined, outputTokens: outputCostRate.value !== undefined };
  const invalidCostConfig = [inputCostRate, outputCostRate, costBudget].filter((item) => item.configured && item.value === undefined).map((item) => item.name);
  const invalidProviderThresholdConfig = providerThresholdConfig.filter((item) => item.configured && item.value === undefined).map((item) => item.name);
  const invalidRuntimeControlConfig = runtimeControlConfig.filter((item) => item.configured && item.value === undefined).map((item) => item.name);
  return { selectedProvider, activeProvider: aiProvider.id, retryAttempts: aiProviderRetryAttempts(), costRatesConfigured, costRatesComplete: costRatesConfigured.inputTokens === costRatesConfigured.outputTokens, invalidCostConfig, invalidProviderThresholdConfig, invalidRuntimeControlConfig, costBudgetUsd: costBudget.value, directOpenAi: directOpenAiSelected ? { disabled: true, replacementProvider: "codex-app-server" } : undefined, codex: codexSelected ? { adapter: "codex-app-server", transport: selectedProvider === "codex-loopback" ? "loopback" : "app-server", approvalMode: "proposal" } : undefined };
}

function summarizeAiRuntimePosture(runtime: ReturnType<typeof aiProviderRuntimeConfig>) {
  const providerMismatch = runtime.selectedProvider !== runtime.activeProvider;
  const actionReasons = [providerMismatch ? "ai_provider_mismatch" : undefined, runtime.directOpenAi ? "direct_openai_provider_disabled" : undefined, !runtime.costRatesComplete ? "ai_cost_rates_partial" : undefined, runtime.invalidCostConfig.length > 0 ? "ai_cost_config_invalid" : undefined, runtime.invalidProviderThresholdConfig.length > 0 ? "ai_provider_threshold_config_invalid" : undefined, runtime.invalidRuntimeControlConfig.length > 0 ? "ai_runtime_control_config_invalid" : undefined, runtime.retryAttempts === 0 ? "ai_provider_retries_disabled" : undefined].filter((reason): reason is string => Boolean(reason));
  const remediation = actionReasons.length === 0 ? "AI provider runtime configuration has the expected active provider, Codex app-server access when live AI is selected, complete and numeric cost configuration when configured, numeric provider health thresholds, numeric timeout and retry controls, bounded provider timeouts, and at least one pre-event retry." : "Configure the intended AI provider, use OTTE_AI_PROVIDER=codex-app-server for OpenAI-backed AI, start and authenticate Codex app-server, set both AI token cost rates or neither, keep numeric nonnegative AI cost settings, provider health thresholds, timeout and retry controls, and keep a nonzero retry budget for transient provider failures.";
  return { selectedProvider: runtime.selectedProvider, activeProvider: runtime.activeProvider, providerMismatch, retryAttempts: runtime.retryAttempts, costRatesConfigured: runtime.costRatesConfigured, costRatesComplete: runtime.costRatesComplete, invalidCostConfig: runtime.invalidCostConfig, invalidProviderThresholdConfig: runtime.invalidProviderThresholdConfig, invalidRuntimeControlConfig: runtime.invalidRuntimeControlConfig, directOpenAi: runtime.directOpenAi, codex: runtime.codex, actionRequired: actionReasons.length > 0, actionReasons, remediation };
}

export function aiToolCallMaintenanceBodyError(body: Record<string, unknown>, options: { allowReason?: boolean; allowToolCallId?: boolean }): string | undefined {
  if (body.dryRun !== undefined && typeof body.dryRun !== "boolean") return "dryRun must be a boolean";
  if (body.expectedTargetSetHash !== undefined && !normalizeOperatorTargetSetHash(body.expectedTargetSetHash)) return "expectedTargetSetHash must be a sha256 target-set hash";
  for (const field of ["campaignId", "threadId"] as const) {
    const value = body[field];
    if (value !== undefined && (typeof value !== "string" || value.trim().length === 0)) return `${field} must be a non-empty string`;
  }
  if (body.toolCallId !== undefined && (!options.allowToolCallId || typeof body.toolCallId !== "string" || body.toolCallId.trim().length === 0)) {
    return options.allowToolCallId ? "toolCallId must be a non-empty string" : "toolCallId is not supported for this operation";
  }
  if (body.reason !== undefined && (!options.allowReason || typeof body.reason !== "string")) return options.allowReason ? "reason must be a string" : "reason is not supported for this operation";
  if (body.limit !== undefined) {
    if (typeof body.limit !== "number" && typeof body.limit !== "string") return "limit must be an integer from 1 to 500";
    const limit = Number(body.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) return "limit must be an integer from 1 to 500";
  }
  return undefined;
}
