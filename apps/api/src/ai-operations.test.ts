import { createTimestamped, type AiToolCall, type Proposal } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { adminAiOperations } from "./ai-operations.js";
import { appendServerAuditLog } from "./server-audit.js";
import { MemoryStateStore } from "./store.js";

function proposalReviews() {
  const store = new MemoryStateStore();
  const timestamp = new Date().toISOString();
  function proposal(campaignId: string, id: string, status: Proposal["status"]) {
    const entry: Proposal = {
      id, campaignId, status, title: id, summary: id, createdByType: "ai", createdAt: timestamp, updatedAt: timestamp,
      approvalRequired: true, changesJson: [], diffJson: {},
    };
    store.state.proposals.push(entry);
    return entry;
  }
  function failure(second: number, campaignId: string, targetId?: string) {
    const log = appendServerAuditLog(store, "usr_demo_gm", {
      campaignId, targetId, targetType: "proposal", action: "ai.proposal.apply.failed",
    });
    log.createdAt = new Date(second * 1000).toISOString();
    return log.id;
  }
  function summary() {
    const { proposalReview, remediationQueue } = adminAiOperations(store, { id: "test", label: "Test", async *stream() {} });
    return { proposalReview, review: remediationQueue.find((row) => row.code === "review_ai_proposal_apply_failures") };
  }
  return { proposal, failure, summary };
}

it("shows the latest failed attempt per campaign and proposal while retaining the complete history", () => {
  const { proposal, failure, summary } = proposalReviews();
  proposal("alpha", "one", "pending");
  proposal("beta", "one", "pending");
  proposal("alpha", "two", "approved");
  const earlier = failure(3, "alpha", "one");
  const otherCampaign = failure(2, "beta", "one");
  const latest = failure(4, "alpha", "one");
  const otherProposal = failure(1, "alpha", "two");
  const { proposalReview, review } = summary();
  expect(proposalReview.applyFailureCount).toBe(4);
  expect(proposalReview.recentApplyFailures.map((entry) => entry.auditLogId)).toEqual([latest, earlier, otherCampaign, otherProposal]);
  expect(review?.affectedCount).toBe(3);
  expect(review?.samples?.map((entry) => entry.auditLogId)).toEqual([latest, otherCampaign, otherProposal]);
});

it("clears resolved reviews only in their own campaign and leaves unidentified failures independent", () => {
  const { proposal, failure, summary } = proposalReviews();
  for (const status of ["applied", "reverted", "rejected"] as const) {
    proposal("alpha", "proposal-" + status, status);
    failure(5, "alpha", "proposal-" + status);
  }
  const pending = proposal("beta", "proposal-applied", "pending");
  const active = failure(4, "beta", pending.id);
  const first = failure(3, "alpha");
  const second = failure(2, "alpha");
  expect(summary().review?.samples?.map((entry) => entry.auditLogId)).toEqual([active, first, second]);
  pending.status = "applied";
  const { proposalReview, review } = summary();
  expect(proposalReview.applyFailureCount).toBe(6);
  expect(review?.affectedCount).toBe(2);
  expect(review?.samples?.map((entry) => entry.auditLogId)).toEqual([first, second]);
});

function retryHistory() {
  const store = new MemoryStateStore();
  const thread = createTimestamped("thr", {
    userId: "usr_demo_gm", campaignId: "camp_demo", provider: "test", title: "Test", status: "completed" as const,
  });
  store.state.aiThreads.push(thread);
  function call(status: AiToolCall["status"], previous?: AiToolCall) {
    const item: AiToolCall = createTimestamped("tool", {
      threadId: thread.id, toolName: "send_chat_message", status, input: { body: "Hello" },
      output: status === "failed" ? { error: "tool_failed" } : undefined,
    });
    if (previous && status !== "started") {
      previous.retry = { resultStatus: status, startedCallId: item.id, resultCallId: item.id, retriedAt: item.createdAt };
    }
    store.state.aiToolCalls.push(item);
    return item;
  }
  const summary = () => adminAiOperations(store, { id: "test", label: "Test", async *stream() {} });
  return { call, summary };
}

it("offers only the latest failed attempt, then clears its actions without erasing any retry history", () => {
  const { call, summary } = retryHistory();
  const original = call("failed");
  const retry = call("failed", original);
  const pending = summary();
  expect(pending.risk.failedToolRetryPolicy).toMatchObject({
    retryableCount: 1, nonRetryableCount: 0, byTool: [{ retryable: 1 }], recentRetryable: [{ id: retry.id }],
  });
  expect(pending.remediationQueue.find((row) => row.code === "replay_retryable_ai_tools")).toMatchObject({
    affectedCount: 1, samples: [{ toolCallId: retry.id }],
  });
  expect(pending.replayOperations.actionRequired).toBe(true);
  call("completed", retry);
  const done = summary();
  expect(done.risk).toMatchObject({
    failedToolCallCount: 2, failedTools: [{ count: 2 }], actionRequired: false,
    failedToolRetryPolicy: { retryableCount: 0, nonRetryableCount: 0, byTool: [], recentRetryable: [] },
  });
  expect(done.replayOperations).toMatchObject({
    failedReplayCount: 1, completedReplayCount: 1, replayedToolCallCount: 2, actionRequired: false,
  });
  expect(done.replayOperations.recentRetried).toHaveLength(2);
  expect(done.recentToolCalls).toHaveLength(3);
  expect(done.actionReasons).not.toContain("failed_tool_calls");
  expect(done.actionReasons).not.toContain("failed_ai_tool_replays");
  expect(done.remediationQueue.filter((row) => row.code.includes("tool"))).toEqual([]);
});

it("only offers retry for a visible thread with recoverable input, including legacy split calls", () => {
  const { call, summary } = retryHistory();
  const orphan = call("failed");
  orphan.threadId = "deleted";
  const requiresLiveTurn = call("failed");
  requiresLiveTurn.toolName = "run_combat";
  const missing = call("failed");
  missing.input = undefined;
  missing.toolName = "read_actor";
  call("started");
  const legacy = call("failed");
  legacy.input = undefined;
  const active = call("failed");
  active.output = { error: "stale_tool_call" };
  const { risk } = summary();
  expect(risk.failedToolRetryPolicy.recentRetryable.map((item) => item.id).sort()).toEqual([legacy.id, active.id].sort());
  expect(risk.failedToolRetryPolicy).toMatchObject({ retryableCount: 2, nonRetryableCount: 3 });
  expect(risk.failedToolCallCount).toBe(5);
});
