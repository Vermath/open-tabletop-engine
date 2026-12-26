import type { Proposal } from "@open-tabletop/core";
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
