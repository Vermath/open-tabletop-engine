import { aiMemoryFactStatus, type AiMemoryFact, type Proposal, type ProposalChange } from "@open-tabletop/core";
import type { AiStudioRun } from "./use-ai-studio.js";
import type { Snapshot } from "./api.js";

export type ProposalReviewStep = "approve" | "apply";
export type AiAgentProposalMessageRef = { proposalIds?: string[] };

/** A new chat discards messages but does not cancel a decision made at the table. */
export class AiDecisions {
  private readonly pending = new Set<string>();
  private chat = 0;

  constructor(private readonly onPending: (ids: ReadonlySet<string>) => void) {}

  resetChat() {
    this.chat++;
  }

  begin(id: string, inWorkspace: () => boolean, origin: "agent" | "studio" = "agent") {
    if (!inWorkspace() || this.pending.has(id)) return;
    this.pending.add(id);
    this.onPending(new Set(this.pending));
    const chat = this.chat;
    const canReport = () => (origin === "studio" || this.chat === chat) && inWorkspace();
    return {
      origin,
      inWorkspace,
      canReport,
      inChat: () => origin === "agent" && canReport(),
      finish: () => {
        this.pending.delete(id);
        this.onPending(new Set(this.pending));
      },
    };
  }
}

export type AiDecision = NonNullable<ReturnType<AiDecisions["begin"]>>;

/** A delayed receipt must not restore a deleted memory or overwrite another GM's newer revision. */
export function recordMemoryDecision(memory: AiMemoryFact[], before: AiMemoryFact, approved: AiMemoryFact | null) {
  return memory.flatMap((fact) => {
    if (fact.id !== before.id || fact.campaignId !== before.campaignId || fact.updatedAt !== before.updatedAt) return [fact];
    return approved ? [approved] : [];
  });
}

export function proposalReviewSteps(proposal: Pick<Proposal, "status">): ProposalReviewStep[] {
  if (proposal.status === "pending") return ["approve", "apply"];
  if (proposal.status === "approved") return ["apply"];
  return [];
}

export function proposalReviewActionLabel(proposal: Pick<Proposal, "status">): string {
  if (proposal.status === "pending") return "Approve and apply";
  if (proposal.status === "approved") return "Apply";
  if (proposal.status === "applied") return "Applied";
  return "Rejected";
}

export function visibleAiAgentProposals(proposals: Proposal[], messages: AiAgentProposalMessageRef[], hiddenProposalIds: ReadonlySet<string> = new Set()): Proposal[] {
  const proposalIds = new Set(messages.flatMap((message) => message.proposalIds ?? []));
  return proposals
    .filter((proposal) => !hiddenProposalIds.has(proposal.id))
    .filter((proposal) => proposal.status === "pending" || proposal.status === "approved")
    .filter((proposal) => proposalIds.has(proposal.id) || proposal.createdByType === "ai" || proposal.createdByType === "plugin")
    .sort((left, right) => proposalStatusSort(left.status) - proposalStatusSort(right.status) || right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, 4);
}

export type ProposalQueueAction = "review" | "revert" | "readonly";

export function proposalQueueAction(proposal: Pick<Proposal, "status">): ProposalQueueAction {
  if (proposal.status === "applied") return "revert";
  if (proposal.status === "pending" || proposal.status === "approved") return "review";
  return "readonly";
}

/** A history shortcut may open an existing scene in this campaign. It never activates it. */
export function appliedProposalSceneId(proposal: Proposal, scenes: readonly { id: string; campaignId: string }[]) {
  if (proposal.status !== "applied") return;
  const ids = new Set<string>();
  for (const change of proposal.changesJson) {
    if (change.entity !== "scene" || change.action === "delete") continue;
    const id = change.action === "create" ? change.data.id ?? change.id : change.id;
    if (typeof id === "string") ids.add(id);
  }
  if (ids.size !== 1) return;
  return scenes.find((scene) => scene.campaignId === proposal.campaignId && ids.has(scene.id))?.id;
}

/** The draft and its art are one job. While auto-apply is running, don't offer
 * a competing manual decision. Stopped or failed jobs immediately fall back to
 * the saved status, and completed changes remain available in history. */
export function aiResultsForReview(
  snapshot: Pick<Snapshot, "proposals" | "memory">,
  runs: Pick<AiStudioRun, "status" | "autoApprove" | "proposalIds" | "memoryIds">[],
  activeAutoThreadId?: string,
  deciding?: ReadonlySet<string>,
) {
  const running = runs.filter((run) => run.autoApprove && run.status === "running");
  if (!running.length && !activeAutoThreadId && !deciding?.size) return snapshot;
  const proposals = snapshot.proposals.filter((proposal) => {
    if (proposalQueueAction(proposal) !== "review") return true;
    if (deciding?.has(proposal.id)) return false;
    if (activeAutoThreadId && proposal.createdByType === "ai" && proposal.sourceId === activeAutoThreadId) return false;
    return !running.some((run) => run.proposalIds.includes(proposal.id));
  });
  const memory = snapshot.memory.filter((fact) =>
    aiMemoryFactStatus(fact) !== "candidate" || !running.some((run) => run.memoryIds.includes(fact.id)));
  return { proposals, memory };
}

export function setProposalHidden(hiddenProposalIds: ReadonlySet<string>, proposalId: string, hidden: boolean): Set<string> {
  const next = new Set(hiddenProposalIds);
  if (hidden) next.add(proposalId);
  else next.delete(proposalId);
  return next;
}

export function proposalChangesExternalLore(proposal: Pick<Proposal, "changesJson">): boolean {
  return proposal.changesJson.some((change) => change.entity === "world" || change.entity === "handout");
}

/** Approval and rejection update history only. A delayed receipt must not reopen a completed proposal. */
export function recordProposalDecision(snapshot: Snapshot, decision: Proposal): Snapshot {
  if (decision.status !== "approved" && decision.status !== "rejected") return snapshot;
  const previous = snapshot.proposals.find((item) => item.id === decision.id && item.campaignId === decision.campaignId);
  if (!previous || proposalQueueAction(previous) !== "review" || previous.updatedAt > decision.updatedAt) return snapshot;
  return { ...snapshot, proposals: snapshot.proposals.map((item) => item === previous ? decision : item) };
}

/** A matching realtime application still permits scene navigation. An undo wins
 * even if it was recorded in the same millisecond as the application. */
export function proposalApplicationState(snapshot: Pick<Snapshot, "proposals">, applied: Proposal) {
  const known = snapshot.proposals.find((item) => item.id === applied.id);
  if (!known) return "new";
  if (known.status === "reverted") return "reverted";
  if (known.campaignId !== applied.campaignId || known.status === "rejected" || known.updatedAt > applied.updatedAt) return "superseded";
  return known.status === "applied" && known.updatedAt === applied.updatedAt ? "current" : "new";
}

export function applyProposalChangesToSnapshot(snapshot: Snapshot, proposal: Proposal): Snapshot {
  if (proposalApplicationState(snapshot, proposal) !== "new") return snapshot;
  return proposal.changesJson.reduce(
    (current, change) => applyProposalChangeToSnapshot(current, change, proposal.updatedAt),
    { ...snapshot, proposals: upsertProposal(snapshot.proposals, proposal) }
  );
}

function proposalStatusSort(status: Proposal["status"]): number {
  if (status === "pending") return 0;
  if (status === "approved") return 1;
  if (status === "rejected") return 2;
  return 3;
}

function upsertProposal(proposals: Proposal[], proposal: Proposal): Proposal[] {
  const index = proposals.findIndex((item) => item.id === proposal.id);
  if (index < 0) return [...proposals, proposal];
  return proposals.map((item) => (item.id === proposal.id ? proposal : item));
}

function applyProposalChangeToSnapshot(snapshot: Snapshot, change: ProposalChange, updatedAt: string): Snapshot {
  switch (change.entity) {
    case "campaign":
      return { ...snapshot, campaigns: applyRecordChange(snapshot.campaigns, change, updatedAt) };
    case "scene":
      return { ...snapshot, scenes: applyRecordChange(snapshot.scenes, change, updatedAt) };
    case "token":
      return { ...snapshot, tokens: applyRecordChange(snapshot.tokens, change, updatedAt) };
    case "actor":
      return { ...snapshot, actors: applyRecordChange(snapshot.actors, change, updatedAt) };
    case "item":
      return { ...snapshot, items: applyRecordChange(snapshot.items, change, updatedAt) };
    case "journal":
      return { ...snapshot, journals: applyRecordChange(snapshot.journals, change, updatedAt) };
    case "chat":
      return { ...snapshot, chat: applyRecordChange(snapshot.chat, change, updatedAt) };
    case "roll":
      return { ...snapshot, rolls: applyRecordChange(snapshot.rolls, change, updatedAt) };
    case "diceMacro":
      return { ...snapshot, diceMacros: applyRecordChange(snapshot.diceMacros, change, updatedAt) };
    case "encounter":
      return { ...snapshot, encounters: applyRecordChange(snapshot.encounters, change, updatedAt) };
    case "campaignSession":
      return { ...snapshot, campaignSessions: applyRecordChange(snapshot.campaignSessions ?? [], change, updatedAt) };
    case "combat":
      return { ...snapshot, combats: applyRecordChange(snapshot.combats, change, updatedAt) };
    case "asset":
      return { ...snapshot, assets: applyRecordChange(snapshot.assets, change, updatedAt) };
    case "fogPreset":
      return { ...snapshot, fogPresets: applyRecordChange(snapshot.fogPresets, change, updatedAt) };
    case "aiMemory":
      return { ...snapshot, memory: applyRecordChange(snapshot.memory, change, updatedAt) };
    case "world":
    case "handout":
    case "pluginStorage":
      return snapshot;
  }
}

function applyRecordChange<T extends { id?: string; updatedAt?: string }>(records: T[], change: ProposalChange, updatedAt: string): T[] {
  if (change.action === "create") {
    const created = change.data as T;
    // Realtime can deliver the authoritative created record before the apply
    // request resolves. Keep that record instead of appending the proposal's
    // draft payload a second time (or replacing server-populated fields).
    if (created.id && records.some((record) => record.id === created.id)) return records;
    return [...records, created];
  }
  const canChange = (record: T) => record.id === change.id && (!record.updatedAt || record.updatedAt <= updatedAt);
  if (change.action === "delete") return records.filter((record) => !canChange(record));
  return records.map((record) => (canChange(record) ? ({ ...record, ...change.data, updatedAt } as T) : record));
}
