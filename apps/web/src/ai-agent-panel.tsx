import type { MapAsset, Proposal } from "@open-tabletop/core";
import { Bot, Check, Grip, Hand, Image as ImageIcon, KeyRound, Maximize2, Minimize2, Plus, Send, Shield, X } from "lucide-react";
import type { DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { assetBlobUrl } from "./api.js";
import { proposalReviewActionLabel, visibleAiAgentProposals } from "./proposal-review.js";
import { formatNumber, titleCaseLabel } from "./sheet-format.js";
import { clampFloatingPanel, useMovablePanel, type FloatingPanelPosition, type FloatingPanelSize } from "./movable-panel.js";
import { type AiAgentMessage, type CodexAuthStart } from "./ai-agent-event-utils.js";
import { aiAgentReadinessPresentation, useAiStudioReadiness, type AiStudioReadiness } from "./ai-readiness.js";
import { useInitialControlFocus } from "./use-focus-after-render.js";
import { t } from "./i18n.js";

export type AiAgentApprovalMode = "manual" | "auto";

function initialAiAgentPanelSize(): FloatingPanelSize {
  return {
    width: Math.min(420, Math.max(340, window.innerWidth - 32)),
    height: Math.min(640, Math.max(460, window.innerHeight - 40))
  };
}

/** Width reserved for the inspector rail so floating utilities land on the stage, not over chat. */
function floatingPanelInspectorAllowance(): number {
  return window.innerWidth >= 1180 ? 392 : 0;
}

function initialAiAgentPanelPosition(): FloatingPanelPosition {
  const { width, height } = initialAiAgentPanelSize();
  return {
    x: clampFloatingPanel(window.innerWidth - floatingPanelInspectorAllowance() - width - 16, window.innerWidth - 48),
    y: clampFloatingPanel(window.innerHeight - height - 20, window.innerHeight - 48)
  };
}

export default function AiAgentPanel(props: {
  initialFocus: RefObject<boolean>;
  campaignId?: string;
  onSetUp?(): void;
  localDemo: boolean;
  messages: AiAgentMessage[];
  prompt: string;
  status: string;
  busy: boolean;
  codexAuth: CodexAuthStart | null;
  referenceAsset?: MapAsset;
  referenceUploadStatus: string;
  proposals: Proposal[];
  hiddenProposalIds: ReadonlySet<string>;
  canApply: boolean;
  approvalMode: AiAgentApprovalMode;
  onApprovalModeChange(value: AiAgentApprovalMode): void;
  onPromptChange(value: string): void;
  onSend(): void;
  onNewChat(): void;
  onStop(): void;
  onUploadReference(file: File, input?: HTMLInputElement): Promise<void>;
  onClearReference(): void;
  onStartCodexAuth(): void;
  onClose(): void;
  onApply(proposal: Proposal): void;
  onReject(proposal: Proposal): void;
}) {
  const agentProposals = visibleAiAgentProposals(props.proposals, props.messages, props.hiddenProposalIds);
  const providerReadiness = useAiStudioReadiness(props.localDemo ? undefined : props.campaignId);
  const readiness: AiStudioReadiness = props.localDemo
    ? { providerBackedActionsAvailable: true, label: "Local demo agent", detail: "This demo drafts proposals locally without calling an AI provider.", statusClass: "completed" }
    : providerReadiness;
  const readinessPresentation = aiAgentReadinessPresentation(readiness, props.busy, agentProposals.length, props.status);
  const agentPanel = useMovablePanel(initialAiAgentPanelPosition, initialAiAgentPanelSize, { minWidth: 340, minHeight: 420 });
  const feedRef = useRef<HTMLElement | null>(null);
  const followLatest = useRef(true);
  const promptRef = useInitialControlFocus<HTMLTextAreaElement>(!readinessPresentation.composerDisabled, props.initialFocus);
  const [referenceDragActive, setReferenceDragActive] = useState(false);
  const hasStreamingAssistant = props.messages.some((message) => message.role === "assistant" && message.streaming);
  const reading = agentPanel.expanded && !agentPanel.collapsed;
  const readingLabel = reading ? t("Exit reading view") : t("Expand conversation");
  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;
    // Each visit starts at the newest reply. While reading history, keep the
    // same position across rotations, streaming replies and late policy updates.
    followLatest.current = true;
    let width = feed.clientWidth, height = feed.clientHeight;
    const remember = () => {
      // A transient viewport can scroll the pane before its resize notification.
      if (width !== feed.clientWidth || height !== feed.clientHeight) return;
      followLatest.current = feed.scrollHeight - height - feed.scrollTop < 2;
    };
    const observer = new ResizeObserver(() => {
      width = feed.clientWidth;
      height = feed.clientHeight;
      if (followLatest.current) feed.scrollTop = feed.scrollHeight;
    });
    observer.observe(feed);
    feed.addEventListener("scroll", remember);
    return () => {
      observer.disconnect();
      feed.removeEventListener("scroll", remember);
    };
  }, [props.campaignId]);
  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (feed && followLatest.current) feed.scrollTop = feed.scrollHeight;
  }, [props.campaignId, props.busy, props.messages, props.codexAuth, agentProposals.length, readiness.providerBackedActionsAvailable]);
  const dragHasFiles = (event: ReactDragEvent<HTMLElement>): boolean => Array.from(event.dataTransfer.types).includes("Files");
  const draggedImageFile = (event: ReactDragEvent<HTMLElement>): File | undefined => Array.from(event.dataTransfer.files).find((file) => file.type.startsWith("image/"));
  const handleReferenceDragEnter = (event: ReactDragEvent<HTMLFormElement>) => {
    if (!dragHasFiles(event)) return;
    event.preventDefault();
    if (readinessPresentation.composerDisabled) return;
    setReferenceDragActive(true);
  };
  const handleReferenceDragOver = (event: ReactDragEvent<HTMLFormElement>) => {
    if (!dragHasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = readinessPresentation.composerDisabled ? "none" : "copy";
    if (readinessPresentation.composerDisabled) return;
    setReferenceDragActive(true);
  };
  const handleReferenceDragLeave = (event: ReactDragEvent<HTMLFormElement>) => {
    const relatedTarget = event.relatedTarget instanceof Node ? event.relatedTarget : null;
    if (relatedTarget && event.currentTarget.contains(relatedTarget)) return;
    setReferenceDragActive(false);
  };
  const handleReferenceDrop = (event: ReactDragEvent<HTMLFormElement>) => {
    if (!dragHasFiles(event)) return;
    event.preventDefault();
    setReferenceDragActive(false);
    if (readinessPresentation.composerDisabled) return;
    const file = draggedImageFile(event);
    if (file) void props.onUploadReference(file);
  };
  const sendPrompt = () => {
    if (readinessPresentation.composerDisabled || !props.prompt.trim()) return;
    followLatest.current = true;
    props.onSend();
  };
  const handleAiAgentPromptKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      sendPrompt();
    }
  };
  return (
    <aside className="ai-agent-popout movable-panel" aria-label={t("AI Agent")} style={agentPanel.style} {...agentPanel.panelProps}>
      <header className="ai-agent-header floating-panel-header" title={t("Drag panel")} {...agentPanel.dragHandleProps}>
        <Hand className="floating-panel-drag-icon" size={14} aria-hidden="true" />
        <div className="ai-agent-title-block">
          <span className="section-title">{t("AI Agent")}</span>
          {reading ? <strong className="ai-reading-approval">
            {props.canApply && props.approvalMode === "auto" ? t("Auto approve and apply") : t("Ask before applying")}
          </strong> : <strong>{readinessPresentation.headerStatus}</strong>}
        </div>
        <span className="ai-agent-status-pill">{readinessPresentation.pillLabel}</span>
        <button type="button" className="icon-button" aria-label={readingLabel} title={readingLabel}
          onClick={() => { agentPanel.setCollapsed(false); agentPanel.setExpanded(!reading); }}>
          {reading ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
        <button className="icon-button" type="button" aria-label={t("Close AI Agent")} title={t("Close")} onClick={props.onClose}>
          <X size={17} />
        </button>
      </header>
      <div className="ai-agent-body">
        <div className="ai-agent-utility-bar ai-agent-controls">
          <label>
            <span>{t("Approval")}</span>
            <select
              aria-label={t("AI Agent approval mode")}
              value={props.canApply ? props.approvalMode : "manual"}
              onChange={(event) => props.onApprovalModeChange(event.target.value as AiAgentApprovalMode)}
              disabled={!props.canApply}
            >
              <option value="manual">{t("Ask before applying")}</option>
              <option value="auto">{t("Auto approve and apply")}</option>
            </select>
          </label>
          <button className="ghost-button ai-agent-new-chat-button" type="button" onClick={() => { followLatest.current = true; props.onNewChat(); }} disabled={props.busy} aria-label={t("Start new AI Agent chat")} title={t("Start new chat")}>
            <Plus size={16} /> <span>{t("New chat")}</span>
          </button>
        </div>
        <section className="ai-agent-feed" aria-label={t("AI Agent messages")} ref={feedRef} tabIndex={0}>
          {props.messages.length === 0 && readiness.providerBackedActionsAvailable ? (
            <div className="empty-state compact">{t("Ask for table prep, board edits, proposal review, or rules-supported actions.")}</div>
          ) : (
            props.messages.map((message) => (
              <article className={`ai-agent-message ${message.role}`} key={message.id}>
                <span>{message.role === "assistant" ? t("Agent") : message.role === "system" ? t("System") : t("You")}</span>
                {message.progress && message.streaming && <p className="ai-agent-progress">{message.progress}</p>}
                {message.activity && message.activity.length > 0 && (
                  <div className="ai-agent-activity" aria-label={t("Agent activity")}>
                    {message.activity.map((entry, index) => (
                      <p key={`${message.id}-activity-${index}`}>{entry}</p>
                    ))}
                  </div>
                )}
                {message.content.trim() && <p>{message.content}</p>}
                {message.reasoning && message.reasoning.length > 0 && message.streaming && (
                  <div className="ai-agent-reasoning live" aria-label={t("Reasoning summary")}>
                    <span>{t("Reasoning summary")}</span>
                    {message.reasoning.map((trace, index) => (
                      <p key={`${message.id}-reasoning-${index}`}>{trace}</p>
                    ))}
                  </div>
                )}
                {message.reasoning && message.reasoning.length > 0 && !message.streaming && (
                  <details className="ai-agent-reasoning">
                    <summary>{t("Reasoning summary")}</summary>
                    {message.reasoning.map((trace, index) => (
                      <p key={`${message.id}-reasoning-${index}`}>{trace}</p>
                    ))}
                  </details>
                )}
              </article>
            ))
          )}
          {props.busy && !hasStreamingAssistant && (
            <article className="ai-agent-working" aria-live="polite">
              <Bot className="ai-agent-working-bot" size={24} />
              <div>
                <span>{t("Agent working")}</span>
                <div className="ai-agent-working-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            </article>
          )}
          {!readiness.providerBackedActionsAvailable && (
            <div className={`ai-trust-note ai-agent-readiness ai-availability-${readiness.statusClass}`} role="status" aria-label={t("AI Agent availability")}>
              <Shield size={15} />
              <span><strong>{readiness.label}.</strong> {readiness.detail}</span>
              {readiness.needsSetup && props.onSetUp && <button className="primary-button" type="button" onClick={props.onSetUp}>{t("Set up AI")}</button>}
            </div>
          )}
          {props.codexAuth && (
            <section className="ai-agent-auth-callout" aria-label={t("OpenAI sign-in")}>
              <div>
                <strong>{t("ChatGPT sign-in required")}</strong>
                <p>{t("Your request is waiting. Sign in to carry on with it.")}</p>
              </div>
              <button className="primary-button ai-agent-auth-link" type="button" onClick={props.onStartCodexAuth}>
                <KeyRound size={16} /> {t("Sign in to OpenAI")}
              </button>
            </section>
          )}
          {agentProposals.length > 0 && (
            <section className="ai-agent-proposal-list ai-agent-proposals" aria-label={t("AI Agent proposals")}>
              {agentProposals.map((proposal) => (
                <div className="ai-agent-proposal-row" key={proposal.id}>
                  <span className={`status-pill ${proposal.status}`}>{proposal.status}</span>
                  <strong>{proposal.title}</strong>
                  <small>{t("{0} changes", formatNumber(proposal.changesJson.length))}</small>
                  <p>{proposal.summary}</p>
                  <details className="ai-agent-proposal-detail">
                    <summary>{t("Review proposed changes")}</summary>
                    <ul>
                      {proposal.changesJson.slice(0, 8).map((change, index) => (
                        <li key={`${change.entity}:${change.action}:${change.id ?? index}`}>
                          <strong>{titleCaseLabel(change.action)}</strong>
                          <span>{titleCaseLabel(change.entity)}{change.id ? ` · ${change.id}` : ""}</span>
                        </li>
                      ))}
                    </ul>
                    {proposal.changesJson.length > 8 && <small>{t("+{0} more changes", formatNumber(proposal.changesJson.length - 8))}</small>}
                  </details>
                  {(proposal.status === "pending" || proposal.status === "approved") && (
                    <div>
                      <button className="ghost-button" type="button" disabled={!props.canApply} onClick={() => props.onApply(proposal)}>
                        <Check size={14} /> {proposalReviewActionLabel(proposal)}
                      </button>
                      <button className="ghost-button" type="button" disabled={!props.canApply} onClick={() => props.onReject(proposal)}>
                        <X size={14} /> {t("Reject")}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </section>
          )}
        </section>
      </div>
      <form
        className={referenceDragActive ? "ai-agent-composer drag-active" : "ai-agent-composer"}
        onDragEnter={handleReferenceDragEnter}
        onDragOver={handleReferenceDragOver}
        onDragLeave={handleReferenceDragLeave}
        onDrop={handleReferenceDrop}
        onSubmit={(event) => {
          event.preventDefault();
          sendPrompt();
        }}
      >
        {props.referenceAsset && (
          <div className="ai-agent-composer-attachment">
            <span className="ai-agent-reference-thumb">
              <img src={assetBlobUrl(props.referenceAsset)} alt="" />
            </span>
            <span className="ai-agent-reference-name">{props.referenceAsset.name}</span>
            <button className="icon-button ai-agent-attachment-clear" type="button" aria-label={t("Clear attached image reference")} onClick={props.onClearReference} disabled={props.busy}>
              <X size={14} />
            </button>
          </div>
        )}
        {props.referenceUploadStatus && <span className="ai-agent-composer-status">{props.referenceUploadStatus}</span>}
        <textarea ref={promptRef} aria-label={t("AI Agent prompt")} value={props.prompt} placeholder={readiness.providerBackedActionsAvailable ? t("Ask the agent...") : readiness.label} onChange={(event) => props.onPromptChange(event.target.value)} onKeyDown={handleAiAgentPromptKeyDown} disabled={readinessPresentation.composerDisabled} />
        <div className="ai-agent-composer-actions">
          <label className="icon-button ai-agent-attach-button" title={t("Attach image reference")}>
            <input
              className="ai-agent-reference-input"
              type="file"
              accept="image/*"
              aria-label={t("Attach image reference")}
              disabled={readinessPresentation.composerDisabled}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) void props.onUploadReference(file, event.currentTarget);
              }}
            />
            <ImageIcon size={16} />
          </label>
          {props.busy ? (
            <button className="ghost-button ai-agent-stop-button" type="button" onClick={props.onStop}>
              <X size={16} /> {t("Stop")}
            </button>
          ) : (
            <button className="primary-button" type="submit" disabled={readinessPresentation.composerDisabled || !props.prompt.trim()}>
              <Send size={16} /> {t("Send")}
            </button>
          )}
        </div>
      </form>
      <button className="floating-panel-resize-handle" type="button" aria-label={t("Resize AI Agent panel")} title={t("Resize panel")} {...agentPanel.resizeHandleProps}>
        <Grip size={13} aria-hidden="true" />
      </button>
    </aside>
  );
}
