import { aiMemoryFactStatus, type AiThread, type AiToolCall } from "@open-tabletop/core";
import type { RefObject } from "react";
import { appliedAiToolResult } from "./ai-agent-event-utils.js";
import { apiPost, getSessionTransportEpoch, type Snapshot } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import { t } from "./i18n.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { activeTableSeat } from "./table-seat.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";

interface RetryContext {
  snapshotRef: RefObject<Snapshot>;
  approvalModeRef: RefObject<"auto" | "manual">;
}

/** Replaying the whole prompt can repeat changes made before the failure. */
export function hasAppliedAiWork(thread: AiThread, records: Pick<Snapshot, "proposals" | "memory" | "aiToolCalls">) {
  return thread.hasAppliedChanges === true
    || records.proposals.some((proposal) => proposal.sourceId === thread.id && (proposal.status === "applied" || proposal.status === "reverted"))
    || records.memory.some((fact) => fact.sourceIds?.includes(thread.id) && aiMemoryFactStatus(fact) === "approved")
    || records.aiToolCalls.some((call) => call.threadId === thread.id && call.status === "completed" && appliedAiToolResult(call.toolName, call.output));
}

/** Sign-in can resume a request later. Each attempt may reduce the original approval, never increase it. */
function retryApproval({ snapshotRef, approvalModeRef }: RetryContext, threadId: string, replay?: AiThread) {
  const original = replay ?? snapshotRef.current.aiThreads.find((item) => item.id === threadId);
  let automatic = approvalModeRef.current === "auto" && original?.approvalMode === "auto" && !replay?.hasAppliedChanges;
  return ({ campaignId, userId }: WorkspaceBoundRequest) => {
    const snapshot = snapshotRef.current;
    const thread = snapshot.aiThreads.find((item) => item.id === threadId && item.campaignId === campaignId);
    const seat = activeTableSeat(snapshot, campaignId, userId, getSessionTransportEpoch());
    // A prompt replay is a new request. The server cannot check the old thread's visibility for us.
    const needsPrivateAccess = thread?.userId !== userId || thread.contextScopes?.includes("gm_private") || thread.sources?.some((source) => source.visibility === "gm_private");
    if (!seat || !thread || original?.campaignId !== campaignId || (needsPrivateAccess && !seat.permissions.includes("ai.readGmMemory"))) {
      throw new Error(t("This request is no longer available at this table."));
    }
    automatic &&= approvalModeRef.current === "auto" && thread.approvalMode === "auto"
      && original.userId === userId && thread.userId === userId && seat.permissions.includes("ai.applyChanges")
      && (!replay || Boolean(replay.prompt?.trim()) && !hasAppliedAiWork(thread, snapshot));
    return automatic ? { approvalMode: "auto" as const } : {};
  };
}

export function prepareAiThreadReplay(thread: AiThread, context: RetryContext) {
  const prompt = (thread.prompt ?? thread.title).trim();
  if (!prompt) return;
  const approval = retryApproval(context, thread.id, thread);
  return (request: WorkspaceBoundRequest) => apiPost(`/api/v1/campaigns/${request.campaignId}/ai/threads`, {
    prompt, expectedUpdatedAt: request.campaignUpdatedAt,
    ...(thread.contextScopes && { contextScopes: thread.contextScopes }), ...approval(request),
  }, { signal: request.controller.signal, idempotencyKey: `ai-thread-replay:${browserUuid()}` });
}

interface RetryResult { matched: number; retried: number; skipped: number; completed: number; failed: number }

export function prepareAiToolRetry(toolCall: AiToolCall, context: RetryContext) {
  const approval = retryApproval(context, toolCall.threadId);
  return (request: WorkspaceBoundRequest) => {
    const payload = { expectedUpdatedAt: toolCall.updatedAt, ...approval(request) };
    return apiPost<RetryResult>(`/api/v1/campaigns/${request.campaignId}/ai/tool-calls/${toolCall.id}/retry`, payload, {
      signal: request.controller.signal,
      idempotencyKey: sharedMutationIdempotencyKey(`ai-tool-call:retry:${toolCall.id}`, toolCall.updatedAt, payload),
    });
  };
}
