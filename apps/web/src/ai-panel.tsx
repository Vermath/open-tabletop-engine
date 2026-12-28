import { browserUuid } from "./browser-uuid.js";
import { AiModelPicker } from "./ai-model-picker.js";
import { AiStudioCreate, type AiStudioCreateProps } from "./ai-studio-create.js";
import { ProposalAssetPreview, proposalAssetPreview, proposalAssetPreviews } from "./proposal-asset-preview.js";
import "./ai-studio.css";
import { aiMemoryFactStatus, type AiCampaignPolicy, type AiPrivacyResult, type AiContextScope, type AiMemoryFact, type AiThread, type AiToolCall, type Proposal } from "@open-tabletop/core";
import { Activity, Check, FileText, Map as MapIcon, RefreshCw, RotateCcw, Shield, Sparkles, X } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { ApiError, apiGet, apiPatch, apiPost, type AiUsageSummary, type Snapshot } from "./api.js";
import { aiPolicyChanged, aiStudioProviderActionAvailable, useAiStudioReadiness, type AiStudioReadinessPolicy } from "./ai-readiness.js";
import { t } from "./i18n.js";
import { aiToolCallErrorCode, retryableAiToolCalls } from "./admin-panel-utils.js";
import { hasAppliedAiWork } from "./ai-activity-retry.js";
import { MetricTile } from "./metric-tile.js";
import { appliedProposalSceneId, proposalQueueAction } from "./proposal-review.js";
import { formatCost, formatDateTime, formatDuration, formatNumber, formatTime, recordValue, titleCaseLabel } from "./sheet-format.js";
type AiPanelView = "create" | "results" | "memory" | "operations";
const reviewFilters = ["waiting", "applied", "rejected", "all"] as const;
type ReviewFilter = typeof reviewFilters[number];

function inReviewFilter(proposal: Proposal, filter: ReviewFilter) {
  if (filter === "waiting") return proposalQueueAction(proposal) === "review";
  return filter === "all" || proposal.status === filter;
}

export { aiStudioProviderActionAvailable, aiStudioReadiness } from "./ai-readiness.js";
export type { AiStudioReadiness, AiStudioReadinessPolicy } from "./ai-readiness.js";

type AiPanelProps = Omit<AiStudioCreateProps, "ready" | "memory" | "autoApprove" | "approveAndApply" | "rejectProposal" | "approveMemory"> & {
  campaignId?: string;
  campaignUpdatedAt?: string;
  /** Set in the local demo, which has no server to run AI on. */
  onSignIn?(): void;
  /** Set for anyone who may turn AI on here. */
  onSetUp?(): void;
  canManagePolicy: boolean;
  approvalMode: "manual" | "auto";
  setApprovalMode(mode: "manual" | "auto"): void;
  onModelChanged(): void;
  replayAiThread(thread: AiThread): void;
  retryAiToolCall(toolCall: AiToolCall): void;
  decideResult(proposal: Proposal, action: "apply" | "reject"): Promise<string | undefined>;
  savingResult: boolean;
  records: ProposalRecordCollections;
  accessibleScenes: Snapshot["scenes"];
  memory: AiMemoryFact[];
  aiThreads: AiThread[];
  aiUsage?: AiUsageSummary;
  aiToolCalls: AiToolCall[];
  decideMemory(fact: AiMemoryFact, action: "approve" | "delete"): Promise<string | undefined>;
  decidingMemoryIds: ReadonlySet<string>;
  canPropose: boolean;
};

export function AiPanel(props: AiPanelProps) {
  const readiness = useAiStudioReadiness(props.campaignId);
  const providerActionAvailable = (capabilityAvailable: boolean) => aiStudioProviderActionAvailable(capabilityAvailable, readiness);
  const [codexSound, setCodexSound] = useState(false);
  const [activeView, setActiveView] = useState<AiPanelView>("create");
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("waiting");
  const showSaving = props.savingResult && (reviewFilter === "waiting" || reviewFilter === "all");
  const [proposalSearch, setProposalSearch] = useState("");
  const [decisionErrors, setDecisionErrors] = useState<Record<string, string | undefined>>({});
  const [memoryErrors, setMemoryErrors] = useState<Record<string, string | undefined>>({});
  async function decide(proposal: Proposal, action: "apply" | "reject") {
    const error = await props.decideResult(proposal, action);
    setDecisionErrors((errors) => ({ ...errors, [proposal.id]: error }));
    return error;
  }
  async function decideMemory(fact: AiMemoryFact, action: "approve" | "delete") {
    const error = await props.decideMemory(fact, action);
    setMemoryErrors((errors) => ({ ...errors, [fact.id]: error }));
    return error;
  }
  // A multi-proposal run stops at the first unsuccessful decision.
  async function checkDecision(result: Promise<string | undefined>) {
    const error = await result;
    if (error) throw new Error(error);
  }
  const proposalSearchTerm = proposalSearch.trim().toLowerCase();
  const filteredProposals = props.proposals.filter((proposal) => {
    if (!inReviewFilter(proposal, reviewFilter)) return false;
    if (!proposalSearchTerm) return true;
    return [proposal.title, proposal.summary, proposal.status, proposal.createdByType, proposal.changesJson.map((change) => `${change.entity} ${change.action}`).join(" ")].some((value) => value.toLowerCase().includes(proposalSearchTerm));
  });
  const orderedProposals = filteredProposals.sort((left, right) => proposalStatusSort(left.status) - proposalStatusSort(right.status) || right.updatedAt.localeCompare(left.updatedAt));
  const waiting = props.proposals.filter((proposal) => inReviewFilter(proposal, "waiting"));
  const reviewCount = waiting.length;
  const reviewFilterLabels = { all: t("All##results"), waiting: props.canApply ? t("Waiting for you") : t("Needs approval"), applied: t("Applied"), rejected: t("Rejected") };
  const availableMemory = props.memory.filter((fact) => !props.decidingMemoryIds.has(fact.id));
  const memoryPendingCount = props.canApply ? availableMemory.filter((fact) => aiMemoryFactStatus(fact) === "candidate").length : 0;
  const failedThreads = props.aiThreads.filter((thread) => thread.status === "failed");
  const retryableToolCalls = retryableAiToolCalls(props.aiToolCalls, props.aiThreads);
  const operationsAttentionCount = failedThreads.length + retryableToolCalls.length;
  const ready = readiness.providerBackedActionsAvailable;
  const showView = (view: AiPanelView) => {
    if (view === "results" && activeView !== view) {
      setReviewFilter("waiting");
      setProposalSearch("");
    }
    setActiveView(view);
  };
  const views: Array<{ id: AiPanelView; label: string; icon: React.ReactNode; count?: number }> = [
    { id: "create", label: t("Create"), icon: <Sparkles size={15} /> },
    { id: "results", label: t("Results"), icon: <Check size={15} />, count: props.canApply ? reviewCount : 0 },
    { id: "memory", label: t("Memory"), icon: <FileText size={15} />, count: memoryPendingCount },
    { id: "operations", label: t("Activity and privacy"), icon: <Activity size={15} />, count: operationsAttentionCount },
  ];
  return (
    <div className="panel-stack ai-workspace">
      {(props.onSignIn || !ready) && (
        <div className={`ai-trust-note ai-availability-${props.onSignIn ? "sign-in" : readiness.statusClass}`} role="status" aria-label={t("AI availability")}>
          <Shield size={15} />
          {props.onSignIn
            ? <span><strong>{t("Sign in to use AI.")}</strong> {t("This demo runs only in this tab. Leaving it resets the table.")}</span>
            : <span><strong>{readiness.label}.</strong> {readiness.detail}</span>}
          {props.onSignIn && <button className="primary-button" type="button" onClick={props.onSignIn}>{t("Go to sign-in")}</button>}
          {!props.onSignIn && readiness.needsSetup && props.onSetUp && <button className="primary-button" type="button" onClick={props.onSetUp}>{t("Set up AI")}</button>}
        </div>
      )}

      <div className="ai-studio-bar">
        <nav className="ai-view-tabs" aria-label={t("AI Studio pages")}>
          {views.map((view) => (
            <button key={view.id} className={`tab ${activeView === view.id ? "active" : ""}`} type="button" aria-current={activeView === view.id ? "page" : undefined} onClick={() => showView(view.id)}>
              {view.icon} {view.label}{view.count ? <span className="ai-tab-count">{formatNumber(view.count)}</span> : null}
            </button>
          ))}
        </nav>
        {ready && props.campaignId && (
          <div className="ai-studio-controls">
            <AiModelPicker onCodexSound={setCodexSound} campaignId={props.campaignId} campaignUpdatedAt={props.campaignUpdatedAt} canChange={props.canManagePolicy} onChanged={props.onModelChanged} />
            <label className="ai-studio-control ai-auto-approve">
              <input type="checkbox" role="switch" checked={props.canApply && props.approvalMode === "auto"} disabled={!props.canApply} onChange={(event) => props.setApprovalMode(event.target.checked ? "auto" : "manual")} />
              <span>{t("Auto-approve")}<small>{!props.canApply ? t("You need permission to apply AI changes.")
                : props.approvalMode === "auto" ? t("Results go straight to the table, also from AI Agent")
                : t("Review results before applying them.")}</small></span>
            </label>
          </div>
        )}
      </div>

      {activeView === "create" && <AiStudioCreate {...props} codexSound={codexSound} autoApprove={props.approvalMode === "auto"} ready={ready}
        approveAndApply={(proposal) => checkDecision(decide(proposal, "apply"))}
        rejectProposal={(proposal) => checkDecision(decide(proposal, "reject"))}
        memory={availableMemory} approveMemory={(fact) => checkDecision(decideMemory(fact, "approve"))} />}

      {activeView === "results" && (
        <section className="ai-view-panel" aria-label={t("AI results")}>
          {props.proposals.length > 0 && <div className="ai-review-bar">
            <div className="ai-choice" role="group" aria-label={t("Show")}>
              {reviewFilters.map((filter) => <button className="ghost-button" type="button" key={filter} aria-pressed={filter === reviewFilter} onClick={() => setReviewFilter(filter)}>
                {reviewFilterLabels[filter]} <small>{formatNumber(props.proposals.filter((proposal) => inReviewFilter(proposal, filter)).length)}</small>
              </button>)}
            </div>
            {(props.proposals.length > 5 || proposalSearch) && <input type="search" aria-label={t("Search AI results")} placeholder={t("Search results")} value={proposalSearch} onChange={(event) => setProposalSearch(event.target.value)} />}
          </div>}
          {!props.canApply && reviewCount > 0 && <p className="ai-form-note">{t("You need permission to apply AI changes.")}</p>}
          <section className="ai-proposal-list" aria-label={t("Results")}>
            {showSaving && <p role="status">{t("Saving your decision…")}</p>}
            {orderedProposals.length === 0 && !showSaving ? (
              props.proposals.length === 0 ? (
                <AiEmpty title={t("No results yet")} text={t("Changes from AI Studio and AI Agent will appear here.")} action={t("Create something")} onAction={() => setActiveView("create")} />
              ) : reviewFilter === "waiting" && !reviewCount ? (
                <AiEmpty title={t("Nothing needs review")} text={props.proposals.some((proposal) => proposal.status === "applied")
                  ? t("Choose Applied to see what changed.") : t("Choose All to see past results.")} />
              ) : <AiEmpty text={t("Nothing matches. Try another filter.")} />
            ) : (
              orderedProposals.map((proposal) => (
                <AiProposalReviewCard
                  canApply={props.canApply}
                  playback={props.playback}
                  key={proposal.id}
                  proposal={proposal}
                  records={props.records}
                  sceneId={appliedProposalSceneId(proposal, props.accessibleScenes)}
                  openScene={props.openScene}
                  onDecide={decide}
                  error={decisionErrors[proposal.id]}
                  onRevert={props.revertProposal}
                  canRevert={props.canRevert}
                />
              ))
            )}
          </section>
        </section>
      )}

      {activeView === "memory" && (
        <section className="ai-view-panel ai-memory-list" aria-label={t("What AI remembers")}>
          {props.memory.length === 0 ? (
            <AiEmpty title={t("No facts saved yet")} text={t("Save names, places and plot points, and AI will use them in everything it drafts.")} action={t("Save some facts")} onAction={() => setActiveView("create")} />
          ) : (
            props.memory.map((fact) => {
              const status = aiMemoryFactStatus(fact);
              const saving = props.decidingMemoryIds.has(fact.id);
              return <article className="proposal ai-memory-card" key={fact.id}>
                <p>{fact.text}</p>
                {!saving && memoryErrors[fact.id] && <p role="alert">{memoryErrors[fact.id]}</p>}
                {saving ? <p role="status">{t("Saving your decision…")}</p> : <footer>
                  <span className="ai-run-outcome" data-tone={status === "approved" ? "applied" : status === "candidate" ? "review" : undefined}>
                    {status === "approved" ? t("AI uses this") : status === "candidate" ? reviewFilterLabels.waiting : status === "rejected" ? t("Rejected") : t("No longer in use")}
                  </span>
                  <span className="ai-form-note">{fact.visibility === "public" ? t("Everyone can see this") : t("Only GMs can see this")}</span>
                  {status === "candidate" && (
                    <button className="primary-button" type="button" onClick={() => void decideMemory(fact, "approve")} disabled={!props.canApply}>
                      <Check size={15} /> {t("Approve")}
                    </button>
                  )}
                  <button className="ghost-button" type="button" onClick={() => void decideMemory(fact, "delete")} disabled={!props.canApply}>
                    <X size={15} /> {t("Delete")}
                  </button>
                </footer>}
              </article>;
            })
          )}
        </section>
      )}

      {activeView === "operations" && (
        <section className="ai-view-panel" aria-label={t("AI activity and privacy")}>
          {(failedThreads.length > 0 || retryableToolCalls.length > 0) && (
            <section className="ai-card" aria-label={t("Failed AI work")}>
              <h2>{t("Something didn’t finish")}</h2>
              <p className="ai-form-note">{t("Run again repeats the whole request. Try again repeats only the failed step.")}</p>
              <div className="operator-list">
                {failedThreads.slice(0, 3).map((thread) => (
                  <div className="operator-row tool-call-row" key={`failed-thread-${thread.id}`}>
                    <span>{thread.title}{hasAppliedAiWork(thread, props) && <small className="ai-form-note"> {t("Some changes already took effect. A new run will use manual approval.")}</small>}</span>
                    <strong>{thread.providerError ?? t("AI didn’t answer")}</strong>
                    <button className="ghost-button" type="button" onClick={() => props.replayAiThread(thread)} disabled={!providerActionAvailable(props.canPropose)}>
                      <RotateCcw size={14} /> {t("Run again")}
                    </button>
                  </div>
                ))}
                {retryableToolCalls.slice(0, 4).map((toolCall) => (
                  <div className="operator-row tool-call-row" key={`retry-tool-${toolCall.id}`}>
                    <span>{toolCall.toolName}</span>
                    <strong>{aiToolCallErrorCode(toolCall.output) ?? t("Didn’t finish")}</strong>
                    <button className="ghost-button" type="button" onClick={() => props.retryAiToolCall(toolCall)} disabled={!props.canPropose}>
                      <RefreshCw size={14} /> {t("Try again")}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
          {props.canPropose && <AiUsagePanel summary={props.aiUsage} threads={props.aiThreads} toolCalls={props.aiToolCalls} />}
          {props.campaignId && <AiPolicyPanel key={props.campaignId} campaignId={props.campaignId} canManage={props.canManagePolicy} />}
        </section>
      )}
    </div>
  );
}

function AiProposalReviewCard(props: { proposal: Proposal; playback: AiPanelProps["playback"]; records: ProposalRecordCollections; sceneId?: string; openScene(id: string): void; canApply: boolean; canRevert: boolean; onDecide: AiPanelProps["decideResult"]; error?: string; onRevert(proposal: Proposal): Promise<void> }) {
  const generatedAssets = proposalAssetPreviews(props.proposal);
  const queueAction = proposalQueueAction(props.proposal);
  const { sceneId } = props;
  const changes = changeCounts(props.proposal);
  const revertable = props.proposal.status === "applied" && Boolean(props.proposal.inverseChangesJson?.length && props.proposal.revertGuardsJson?.length);
  const [revertArmed, setRevertArmed] = useState(false);
  const [reverting, setReverting] = useState(false);
  return (
    <article className="proposal ai-proposal-card">
      <header>
        <h3>{props.proposal.title}</h3>
        <span className="ai-run-outcome" data-tone={proposalTone(props.proposal.status)}>{queueAction === "review" && !props.canApply ? t("Needs approval") : proposalStatusLabel(props.proposal.status)}</span>
      </header>
      {generatedAssets.length > 0 && (
        <div className="ai-proposal-asset-strip" aria-label={`${props.proposal.title} generated asset previews`}>
          {generatedAssets.map((asset) => (
            <ProposalAssetPreview asset={asset} key={asset.id} playback={props.playback} deferSound />
          ))}
        </div>
      )}
      <p>{props.proposal.summary}</p>
      {changes.length > 0 && <p className="ai-form-note">{changes.join(" · ")}</p>}
      <details className="proposal-detail">
        <summary>{t("See every change")}</summary>
        <ProposalDiffPreview proposal={props.proposal} records={props.records} />
        <ProposalTimeline proposal={props.proposal} />
      </details>
      {queueAction === "review" && props.error && <p role="alert">{props.error}</p>}
      {queueAction === "review" && (
        <div className="button-row ai-action-row">
          <button className="primary-button" type="button" onClick={() => void props.onDecide(props.proposal, "apply")} disabled={!props.canApply}>
            <Check size={15} /> {props.proposal.status === "approved" ? t("Apply") : t("Use this")}
          </button>
          <button className="ghost-button" type="button" onClick={() => void props.onDecide(props.proposal, "reject")} disabled={!props.canApply}>
            <X size={15} /> {t("Reject")}
          </button>
        </div>
      )}
      {queueAction === "revert" && (
        <div className="button-row ai-action-row">
          {sceneId && !revertArmed && <button className="primary-button" type="button" onClick={() => props.openScene(sceneId)}>
            <MapIcon size={16} /> {t("Open scene")}
          </button>}
          {revertArmed ? (
            <>
              <button className="danger-button" type="button" onClick={() => { setReverting(true); void props.onRevert(props.proposal).finally(() => setReverting(false)); }} disabled={!props.canRevert || reverting}>
                <RotateCcw size={15} /> {reverting ? t("Undoing…") : t("Yes, undo it")}
              </button>
              <button className="ghost-button" type="button" disabled={reverting} onClick={() => setRevertArmed(false)}>{t("Cancel")}</button>
            </>
          ) : (
            <button className="ghost-button" type="button" onClick={() => setRevertArmed(true)} disabled={!props.canRevert || !revertable} title={props.canRevert ? t("Works until someone changes the same records") : t("You need permission to apply AI changes.")}>
              <RotateCcw size={15} /> {t("Undo")}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function AiEmpty(props: { title?: string; text: string; action?: string; onAction?(): void }) {
  return <div className="ai-empty">
    {props.title && <h2>{props.title}</h2>}
    <p>{props.text}</p>
    {props.action && <button className="primary-button" type="button" onClick={props.onAction}><Sparkles size={16} /> {props.action}</button>}
  </div>;
}

function proposalStatusLabel(status: Proposal["status"]): string {
  if (status === "pending" || status === "approved") return t("Waiting for you");
  if (status === "applied") return t("Applied");
  if (status === "rejected") return t("Rejected");
  return status === "draft" ? t("Draft") : t("Undone");
}

function proposalTone(status: Proposal["status"]) {
  if (status === "pending" || status === "approved") return "review";
  return status === "applied" ? "applied" : undefined;
}

/** What a result touches, such as "Scenes 1 · Tokens 4". */
function changeCounts(proposal: Proposal): string[] {
  const counts = new Map<string, number>();
  for (const change of proposal.changesJson) counts.set(change.entity, (counts.get(change.entity) ?? 0) + 1);
  const names: Record<string, string> = {
    scene: t("Scenes"), token: t("Tokens"), actor: t("Creatures and characters"), encounter: t("Encounters"),
    asset: t("Images"), journal: t("Journal pages"), item: t("Items")
  };
  return [...counts].map(([entity, count]) => `${names[entity] ?? titleCaseLabel(entity)} ${formatNumber(count)}`);
}

function proposalStatusSort(status: Proposal["status"]): number {
  if (status === "pending") return 0;
  if (status === "approved") return 1;
  if (status === "draft") return 2;
  if (status === "applied") return 3;
  if (status === "rejected") return 4;
  return 5;
}

type ProposalTimelineEvent = {
  key: string;
  label: string;
  detail: string;
  at?: string;
  status?: Proposal["status"];
};

function ProposalTimeline(props: { proposal: Proposal }) {
  const events = proposalTimelineEvents(props.proposal);
  return (
    <section className="proposal-timeline" aria-label={`${props.proposal.title} proposal timeline`}>
      <div className="section-title">{t("History")}</div>
      <ol className="proposal-timeline-list">
        {events.map((event) => (
          <li className="proposal-timeline-event" key={event.key}>
            <div>
              <strong>{event.label}</strong>
              <p>{event.detail}</p>
            </div>
            <span className={event.status ? `status-pill ${event.status}` : "proposal-timeline-time"}>{event.at ? formatDateTime(event.at) : event.status ?? "linked"}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function proposalTimelineEvents(proposal: Proposal): ProposalTimelineEvent[] {
  const entities = [...new Set(proposal.changesJson.map((change) => change.entity))];
  const changeSummary = `${formatNumber(proposal.changesJson.length)} ${proposal.changesJson.length === 1 ? "change" : "changes"}${entities.length > 0 ? ` across ${entities.join(", ")}` : ""}`;
  if (proposal.history && proposal.history.length > 0) {
    const historyEvents = proposal.history
      .slice()
      .sort((left, right) => left.at.localeCompare(right.at))
      .map((entry, index): ProposalTimelineEvent => ({
        key: `history-${index}-${entry.action}`,
        label: titleCaseLabel(entry.action),
        detail: proposalHistoryDetail(entry, changeSummary),
        at: entry.at,
        status: entry.status
      }));
    if (proposal.sourceId) {
      historyEvents.splice(1, 0, {
        key: "source",
        label: "Linked source",
        detail: `${proposal.createdByType === "ai" ? "AI" : titleCaseLabel(proposal.createdByType)} source ${proposal.sourceId}.`
      });
    }
    historyEvents.push({
      key: "current",
      label: `Current ${proposal.status}`,
      detail: proposalReviewDetail(proposal, changeSummary),
      at: proposal.updatedAt,
      status: proposal.status
    });
    return historyEvents;
  }
  const events: ProposalTimelineEvent[] = [
    {
      key: "created",
      label: "Created",
      detail: `${titleCaseLabel(proposal.createdByType)}${proposal.createdByUserId ? ` by ${proposal.createdByUserId}` : ""} submitted ${changeSummary}.`,
      at: proposal.createdAt
    }
  ];

  if (proposal.sourceId) {
    events.push({
      key: "source",
      label: "Linked source",
      detail: `${proposal.createdByType === "ai" ? "AI" : titleCaseLabel(proposal.createdByType)} source ${proposal.sourceId}.`
    });
  }

  if (proposal.approvedByUserId) {
    events.push({
      key: "approved",
      label: "Approved",
      detail: `Approved by ${proposal.approvedByUserId}${proposal.status === "approved" ? "." : "; exact approval time is superseded by the current status update."}`,
      at: proposal.status === "approved" ? proposal.updatedAt : undefined,
      status: "approved"
    });
  }

  events.push({
    key: "current",
    label: `Current ${proposal.status}`,
    detail: proposalReviewDetail(proposal, changeSummary),
    at: proposal.updatedAt,
    status: proposal.status
  });
  return events;
}

function proposalHistoryDetail(entry: NonNullable<Proposal["history"]>[number], changeSummary: string): string {
  const actor = entry.actorUserId ? `${titleCaseLabel(entry.actorType)} ${entry.actorUserId}` : titleCaseLabel(entry.actorType);
  const transition = entry.previousStatus ? `${entry.previousStatus} to ${entry.status}` : entry.status;
  const note = entry.note ? ` ${entry.note}` : "";
  if (entry.action === "created") return `${actor} created a ${transition} proposal with ${changeSummary}.${note}`;
  if (entry.action === "applied") return `${actor} applied ${changeSummary} to campaign state.${note}`;
  if (entry.action === "rejected") return `${actor} rejected the proposal from ${transition}; campaign state was unchanged.${note}`;
  return `${actor} moved the proposal from ${transition}.${note}`;
}

function proposalReviewDetail(proposal: Proposal, changeSummary: string): string {
  const lastUpdated = new Date(proposal.updatedAt).getTime();
  const ageHours = Number.isFinite(lastUpdated) ? Math.floor((Date.now() - lastUpdated) / (60 * 60 * 1000)) : 0;
  if ((proposal.status === "pending" || proposal.status === "approved") && ageHours >= 24) {
    return `Needs GM attention; ${changeSummary} waiting for ${formatNumber(Math.floor(ageHours / 24))} days.`;
  }
  if (proposal.status === "applied") return `Applied ${changeSummary} to the campaign.`;
  if (proposal.status === "reverted") return `Undid ${changeSummary}.`;
  if (proposal.status === "draft") return `Draft with ${changeSummary}.`;
  if (proposal.status === "rejected") return `Rejected after review; ${changeSummary} left campaign state unchanged.`;
  if (proposal.status === "approved") return `Approved and waiting to apply; ${changeSummary}.`;
  return `Awaiting review; ${changeSummary}.`;
}

type ProposalChange = Proposal["changesJson"][number];
export type ProposalRecordCollections = Pick<Snapshot, "campaigns" | "scenes" | "tokens" | "actors" | "items" | "journals" | "chat" | "rolls" | "diceMacros" | "encounters" | "combats" | "assets" | "fogPresets">;
type ProposalComparableRecord = ProposalRecordCollections[keyof ProposalRecordCollections][number];

function ProposalDiffPreview(props: { proposal: Proposal; records: ProposalRecordCollections }) {
  const changes = props.proposal.changesJson;
  return (
    <section className="proposal-diff" aria-label={t("Changes for {0}", props.proposal.title)}>
      <div className="section-title">{t("Change details")}</div>
      {changes.length === 0 ? (
        <div className="empty-state compact">No structured changes.</div>
      ) : (
        <div className="proposal-change-list">
          {changes.map((change, index) => (
            <ProposalChangePreview change={change} index={index} key={`${props.proposal.id}-${index}`} records={props.records} />
          ))}
        </div>
      )}
    </section>
  );
}

function ProposalChangePreview(props: { change: ProposalChange; index: number; records: ProposalRecordCollections }) {
  const existing = proposalExistingRecord(props.records, props.change);
  const entries = Object.entries(props.change.data).slice(0, 8);
  const generatedAsset = proposalAssetPreview(props.change);
  return (
    <div className="proposal-change">
      <div className="operator-row">
        <strong>{props.change.entity} {props.change.action}</strong>
        <span>{props.change.id ?? "new record"}</span>
      </div>
      <dl>
        {entries.map(([key, value]) => (
          <div key={key}>
            <dt>{titleCaseLabel(key)}</dt>
            <dd>{formatProposalValue(value)}</dd>
          </div>
        ))}
      </dl>
      {generatedAsset && generatedAsset.mimeType !== "audio/wav" && <ProposalAssetPreview asset={generatedAsset} />}
      {props.change.action !== "create" && (
        <ProposalExistingComparison change={props.change} existing={existing} entries={entries} index={props.index} />
      )}
    </div>
  );
}

function ProposalExistingComparison(props: { change: ProposalChange; existing?: ProposalComparableRecord; entries: Array<[string, unknown]>; index: number }) {
  if (!props.change.id) return <p className="proposal-comparison-note">No target id supplied for existing-record comparison.</p>;
  if (!props.existing) return <p className="proposal-comparison-note">Existing {props.change.entity} record is not loaded in this campaign snapshot.</p>;
  return (
    <div className="proposal-comparison" aria-label={`${props.change.entity} ${props.index + 1} existing comparison`}>
      <div className="section-title">Existing Comparison</div>
      <dl>
        {props.entries.map(([key, proposed]) => (
          <div key={key}>
            <dt>{titleCaseLabel(key)}</dt>
            <dd>
              <span>Current</span>
              <strong>{formatProposalValue(recordValue(props.existing)[key])}</strong>
            </dd>
            <dd>
              <span>Proposed</span>
              <strong>{formatProposalValue(proposed)}</strong>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function proposalExistingRecord(records: ProposalRecordCollections, change: ProposalChange): ProposalComparableRecord | undefined {
  if (!change.id) return undefined;
  switch (change.entity) {
    case "campaign":
      return records.campaigns.find((item) => item.id === change.id);
    case "scene":
      return records.scenes.find((item) => item.id === change.id);
    case "token":
      return records.tokens.find((item) => item.id === change.id);
    case "actor":
      return records.actors.find((item) => item.id === change.id);
    case "item":
      return records.items.find((item) => item.id === change.id);
    case "journal":
      return records.journals.find((item) => item.id === change.id);
    case "chat":
      return records.chat.find((item) => item.id === change.id);
    case "roll":
      return records.rolls.find((item) => item.id === change.id);
    case "diceMacro":
      return records.diceMacros.find((item) => item.id === change.id);
    case "encounter":
      return records.encounters.find((item) => item.id === change.id);
    case "combat":
      return records.combats.find((item) => item.id === change.id);
    case "asset":
      return records.assets.find((item) => item.id === change.id);
    case "fogPreset":
      return records.fogPresets.find((item) => item.id === change.id);
    default:
      return undefined;
  }
}

function formatProposalValue(value: unknown): string {
  if (value === null || value === undefined) return "empty";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.length === 0 ? "[]" : value.map(formatProposalValue).join(", ");
  return JSON.stringify(value);
}

interface EffectiveAiPolicyView {
  enabled: boolean;
  status: "enabled" | "disabled" | "unsafe_configuration";
  contextScopes: AiContextScope[];
  retentionDays: number;
  legacyDefault: boolean;
  readinessIssues: string[];
  campaign: AiCampaignPolicy;
  installation: {
    enabled: boolean;
    status: "enabled" | "disabled" | "unsafe_configuration";
    providerTransmissionDisclosure: string;
  };
  provider?: AiStudioReadinessPolicy["provider"];
}

function AiPolicyPanel(props: { campaignId: string; canManage: boolean }) {
  const [policy, setPolicy] = useState<EffectiveAiPolicyView>();
  const [draft, setDraft] = useState<AiCampaignPolicy>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [privacy, setPrivacy] = useState<AiPrivacyResult>();
  const [clearArmed, setClearArmed] = useState(false);

  const load = async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const next = await apiGet<EffectiveAiPolicyView>(`/api/v1/campaigns/${encodeURIComponent(props.campaignId)}/ai/policy`, { signal });
      setPolicy(next);
      setDraft(next.campaign);
    } catch (loadError) {
      if (!signal?.aborted) setError(loadError instanceof Error ? loadError.message : "AI policy could not be loaded.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [props.campaignId]);

  const save = async () => {
    if (!draft || !policy || !props.canManage) return;
    setSaving(true);
    setError("");
    try {
      const next = await apiPatch<EffectiveAiPolicyView>(
        `/api/v1/campaigns/${encodeURIComponent(props.campaignId)}/ai/policy`,
        {
          expectedRevision: policy.campaign.revision,
          enabled: draft.enabled,
          contextScopes: draft.contextScopes,
          providerTransmissionDisclosure: draft.providerTransmissionDisclosure,
          retentionDays: draft.retentionDays
        },
        { idempotencyKey: browserUuid() }
      );
      setPolicy(next);
      setDraft(next.campaign);
      aiPolicyChanged();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "AI policy could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const previewPrivacy = async (changed = false) => {
    setSaving(true);
    setPrivacy(undefined);
    setClearArmed(false);
    setError("");
    try {
      const selection = await apiPost<AiPrivacyResult>(`/api/v1/campaigns/${encodeURIComponent(props.campaignId)}/ai/privacy/preview`, { mode: "all", limit: 1000 });
      if (!selection.dryRun || !selection.targetSetHash) throw new Error(t("AI retention preview failed."));
      setPrivacy(selection);
      setClearArmed(true);
      if (changed) setError(t("AI history changed. Review the new counts before confirming."));
    } catch (previewError) {
      setError(previewError instanceof Error ? previewError.message : "AI retention preview failed.");
    } finally {
      setSaving(false);
    }
  };

  const clearLocalHistory = async () => {
    if (!clearArmed || !privacy?.dryRun || !privacy.targetSetHash || !props.canManage) return;
    setSaving(true);
    setError("");
    try {
      setPrivacy(await apiPost<AiPrivacyResult>(
        `/api/v1/campaigns/${encodeURIComponent(props.campaignId)}/ai/privacy/prune`,
        {
          mode: privacy.mode, limit: privacy.limit, before: privacy.before,
          dryRun: false, confirmation: "CLEAR_AI_OPERATIONAL_HISTORY",
          expectedTargetSetHash: privacy.targetSetHash,
        },
        { idempotencyKey: browserUuid() }
      ));
      setClearArmed(false);
    } catch (clearError) {
      if (clearError instanceof ApiError && clearError.status === 409) {
        await previewPrivacy(true);
        return;
      }
      setError(clearError instanceof Error ? clearError.message : "AI operational history could not be cleared.");
    } finally {
      setSaving(false);
    }
  };

  const toggleScope = (scope: AiContextScope, enabled: boolean) => {
    if (!draft) return;
    setDraft({
      ...draft,
      contextScopes: enabled ? [...new Set([...draft.contextScopes, scope])] : draft.contextScopes.filter((candidate) => candidate !== scope)
    });
  };

  return (
    <section className="ai-card" aria-label={t("AI privacy")} aria-busy={loading || saving}>
      <h2>{t("Privacy")}</h2>
      {loading && <p className="ai-form-note" role="status">{t("Loading…")}</p>}
      {error && <p className="ai-run-error" role="alert">{error} <button className="ghost-button" type="button" onClick={() => void load()}>{t("Try again")}</button></p>}
      {policy && draft && (
        <>
          <p>{policy.installation.providerTransmissionDisclosure}</p>
          <fieldset className="ai-policy-fields" disabled={!props.canManage || saving}>
            <label className="ai-check">
              <input type="checkbox" checked={draft.enabled} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked, status: event.target.checked ? "enabled" : "disabled" })} />
              <span>{t("AI is on for this campaign")}</span>
            </label>
            <label className="ai-check">
              <input type="checkbox" checked={draft.contextScopes.includes("public")} onChange={(event) => toggleScope("public", event.target.checked)} />
              <span>{t("AI can read what players see")}</span>
            </label>
            <label className="ai-check">
              <input type="checkbox" checked={draft.contextScopes.includes("gm_private")} onChange={(event) => toggleScope("gm_private", event.target.checked)} />
              <span>{t("AI can read GM secrets")}<small>{t("Hidden tokens, GM notes and unrevealed scenes")}</small></span>
            </label>
            <label className="ai-policy-days">{t("Days to keep AI history on this server")}
              <input type="number" min={1} max={3650} value={draft.retentionDays} onChange={(event) => setDraft({ ...draft, retentionDays: Number(event.target.value) })} />
            </label>
            <details>
              <summary>{t("Edit the privacy notice")}</summary>
              <textarea aria-label={t("Privacy notice")} value={draft.providerTransmissionDisclosure} onChange={(event) => setDraft({ ...draft, providerTransmissionDisclosure: event.target.value })} />
            </details>
          </fieldset>
          {props.canManage && <div className="ai-run-actions">
            <button className="primary-button" type="button" disabled={saving} onClick={() => void save()}>{saving ? t("Saving…") : t("Save")}</button>
            {clearArmed ? (
              <>
                <button className="danger-button" type="button" disabled={saving} onClick={() => void clearLocalHistory()}>{t("Yes, clear history")}</button>
                <button className="ghost-button" type="button" disabled={saving} onClick={() => setClearArmed(false)}>{t("Cancel")}</button>
              </>
            ) : (
              <button className="ghost-button" type="button" disabled={saving} onClick={() => void previewPrivacy()}>{t("Clear AI history…")}</button>
            )}
          </div>}
          {privacy && (clearArmed || !privacy.dryRun) && (
            <p className="ai-form-note" role="status">
              {privacy.dryRun
                ? t("This removes {0} requests and {1} steps from this server. Saved facts and results stay. OpenAI may keep its own copy.", formatNumber(privacy.categories.aiThreads), formatNumber(privacy.categories.aiToolCalls))
                : t("History cleared. Saved facts and results are still here.")}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function threadStatusLabel(status: AiThread["status"]): string {
  if (status === "completed") return t("Done");
  return status === "failed" ? t("Failed") : t("Working");
}

function AiUsagePanel(props: { summary?: AiUsageSummary; threads: AiThread[]; toolCalls: AiToolCall[] }) {
  const summary = props.summary;
  const recentThreads = props.threads.slice(0, 4);
  const recentToolCalls = props.toolCalls.slice(0, 5);
  const usage = summary?.usage;
  const cost = usage?.estimatedCostUsd ?? 0;
  return (
    <section className="ai-card" aria-label={t("AI activity")}>
      <h2>{t("Activity")}</h2>
      {recentThreads.length === 0 ? <p className="ai-form-note">{t("No AI requests yet.")}</p> : <>
        <div className="metric-grid">
          <MetricTile label={t("Requests")} value={formatNumber(summary?.threadCount ?? props.threads.length)} />
          <MetricTile label={t("Failed")} value={formatNumber(summary?.failedThreadCount)} />
          <MetricTile label={t("Tokens used")} value={formatNumber(usage?.totalTokens)} />
          {cost > 0 && <MetricTile label={t("Estimated cost")} value={cost < 0.01 ? formatCost(cost) : "$" + cost.toFixed(2)} />}
        </div>
        {recentThreads.map((thread) => (
          <article className="ai-thread" key={thread.id}>
            <h3>{thread.title}</h3>
            <span className="ai-run-outcome" data-tone={thread.status === "failed" ? "failed" : thread.status === "completed" ? "applied" : "busy"}>{threadStatusLabel(thread.status)}</span>
            <p className="ai-form-note">{[formatTime(thread.startedAt), formatDuration(thread.durationMs), t("{0} tokens", formatNumber(thread.usage?.totalTokens))].join(" · ")}</p>
            <AiThreadSources thread={thread} />
          </article>
        ))}
        {recentToolCalls.length > 0 && <details>
          <summary>{t("Latest steps")}</summary>
          <div className="operator-list">
            {recentToolCalls.map((toolCall) => (
              <div className="operator-row tool-call-row" key={toolCall.id}>
                <span>{titleCaseLabel(toolCall.toolName)}</span>
                <strong>{toolCall.status === "failed" ? t("Failed") : toolCall.status === "completed" ? t("Done") : t("Working")} · {formatDuration(toolCall.durationMs)}</strong>
              </div>
            ))}
          </div>
        </details>}
      </>}
    </section>
  );
}

function AiThreadSources(props: { thread: AiThread }) {
  const sources = props.thread.sources ?? [];
  const citations = props.thread.citations ?? [];
  const verified = citations.filter((citation) => citation.status === "verified").length;
  const unsupported = citations.filter((citation) => citation.status === "unsupported").length;
  const untrusted = sources.filter((source) => source.trust === "untrusted_campaign_content").length;
  if (sources.length === 0 && citations.length === 0 && !(props.thread.citationWarnings?.length)) return null;
  return (
    <section aria-label={`${props.thread.title} sources and citations`}>
      <div className="button-row ai-action-row" aria-label="Citation status badges">
        <span className="status-pill completed">{verified} verified citations</span>
        {unsupported > 0 && <span className="status-pill failed">{unsupported} unsupported</span>}
        {untrusted > 0 && <span className="status-pill running">{untrusted} untrusted data sources</span>}
      </div>
      {(props.thread.citationWarnings ?? []).map((warning) => (
        <p className="account-summary" role="alert" key={warning.code}>{warning.message}</p>
      ))}
      {sources.length > 0 && (
        <details className="proposal-detail">
          <summary>Sources and provenance ({sources.length})</summary>
          <ul>
            {sources.map((source) => (
              <li key={source.id}>
                <strong>{source.title}</strong> — {titleCaseLabel(source.kind)} · {titleCaseLabel(source.trust)}
                {source.provenance && <span> · {source.provenance.sourceName}{source.provenance.contentVersion ? ` ${source.provenance.contentVersion}` : ""}{source.provenance.license ? ` · ${source.provenance.license}` : ""}</span>}
                {source.locator && <code> {source.locator}</code>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
