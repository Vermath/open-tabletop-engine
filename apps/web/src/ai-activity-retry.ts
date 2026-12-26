import { aiMemoryFactStatus, type AiThread, type AiToolCall } from "@open-tabletop/core";
import type { RefObject } from "react";
import { ApiError, apiPost, getSessionTransportEpoch, type Snapshot } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import { t } from "./i18n.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { recordValue } from "./sheet-format.js";
import { activeTableSeat } from "./table-seat.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";

interface RetryContext {
  snapshotRef: RefObject<Snapshot>;
  approvalModeRef: RefObject<"auto" | "manual">;
}

function appliedToolResult(name: unknown, result: unknown) {
  const output = recordValue(result);
  return output.autoApplied === true || output.autoApproved === true ||
    (!output.error && (name === "apply_approved_proposal" || name === "run_combat"));
}

/** Replaying the whole prompt can repeat changes made before the failure. */
export function hasAppliedAiWork(thread: AiThread, records: Pick<Snapshot, "proposals" | "memory" | "aiToolCalls">) {
  return records.proposals.some((proposal) => proposal.sourceId === thread.id && (proposal.status === "applied" || proposal.status === "reverted"))
    || records.memory.some((fact) => fact.sourceIds?.includes(thread.id) && aiMemoryFactStatus(fact) === "approved")
    || records.aiToolCalls.some((call) => call.threadId === thread.id && call.status === "completed" && appliedToolResult(call.toolName, call.output));
}

/** Sign-in can resume a request later. Each attempt may reduce the original approval, never increase it. */
function retryApproval({ snapshotRef, approvalModeRef }: RetryContext, threadId: string, replay?: AiThread) {
  const original = replay ?? snapshotRef.current.aiThreads.find((item) => item.id === threadId);
  let automatic = approvalModeRef.current === "auto" && original?.approvalMode === "auto";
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
  let partial = false;
  return (request: WorkspaceBoundRequest) => {
    const mode = approval(request);
    return apiPost(`/api/v1/campaigns/${request.campaignId}/ai/threads`, {
      prompt, expectedUpdatedAt: request.campaignUpdatedAt,
      ...(thread.contextScopes && { contextScopes: thread.contextScopes }), ...(!partial && mode),
    }, { signal: request.controller.signal, idempotencyKey: `ai-thread-replay:${browserUuid()}` }).catch((error: unknown) => {
      // A sign-in interruption can arrive after this new turn has already made changes.
      const events = error instanceof ApiError && error.status === 428 && recordValue(error.body).events;
      partial ||= Array.isArray(events) && events.some((item) => {
        const event = recordValue(item);
        return event.type === "proposal.applied" || (event.type === "tool.completed" && appliedToolResult(event.toolName, event.output));
      });
      throw error;
    });
  };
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
