import type { CampaignPluginInstallation, CampaignPluginReceipt, CampaignPluginReview } from "@open-tabletop/core";
import { AlertTriangle, ArchiveRestore, CheckCircle2, Database, History, Plug, RefreshCw, Shield, Trash2, Unplug, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError, apiGet, apiPost } from "./api.js";
import type { SystemManagementContext } from "./declarative-system-controls.js";
import {
  campaignPluginReviewPath, pluginReceiptSummary, preparePluginDecision, proposalsLabel, storageLabel,
  type PluginAction, type PluginDecision,
} from "./campaign-plugin-review.js";
import { errorMessage, formatDateTime } from "./sheet-format.js";
import "./campaign-plugin-manager.css";

const labels = { uninstall: "Uninstall", restore: "Restore", discard: "Discard recovery" };
const icons = { uninstall: Unplug, restore: ArchiveRestore, discard: Trash2 };
type Choose = (item: CampaignPluginInstallation, action: PluginAction) => void;

function PluginIdentity({ item }: { item: CampaignPluginInstallation }) {
  const Icon = item.recovery ? History : Plug;
  return <>
    <div className="plugin-item-title">
      <Icon size={19} aria-hidden="true" />
      <h3>{item.name}{item.pluginId !== item.name && <small>{item.pluginId}</small>}</h3>
      {item.version && <strong>v{item.version}</strong>}
    </div>
    {item.warning && <p className="plugin-warning"><AlertTriangle size={16} aria-hidden="true" /> {item.warning}</p>}
    <div className="plugin-grants">
      <span><Shield size={15} aria-hidden="true" />{item.recovery ? "Saved" : "Granted"}</span>
      {item.permissions.length ? item.permissions.map((permission) => <code key={permission}>{permission}</code>) : "No permissions"}
      {item.grantCount > 1 && <strong>{item.grantCount} grants</strong>}
    </div>
    <div className="plugin-effects">
      <span><Database size={15} aria-hidden="true" />{storageLabel(item.storage)}</span>
      {item.recovery ? <>
        <span>{proposalsLabel(item.recovery.closedProposals)} closed</span>
        <span>Expires <time dateTime={item.recovery.expiresAt}>{formatDateTime(item.recovery.expiresAt)}</time></span>
      </> : <>
        <span>{item.pending} pending</span><span>{item.approved} approved</span>
      </>}
    </div>
  </>;
}

export function PluginInstallationCard({ item, choose }: { item: CampaignPluginInstallation; choose: Choose }) {
  function button(action: PluginAction) {
    const Icon = icons[action];
    return <button className="ghost-button" type="button" onClick={() => choose(item, action)}
      disabled={Boolean(item.blocked || action === "restore" && item.recoveryBlocked)}>
      <Icon size={15} aria-hidden="true" />{labels[action]}
    </button>;
  }
  return <article aria-label={item.name}>
    <PluginIdentity item={item} />
    {item.blocked ? <p className="plugin-warning">{item.blocked}</p> :
      item.recovery && item.recoveryBlocked !== item.warning && item.recoveryBlocked && <p className="plugin-warning">{item.recoveryBlocked}</p>}
    <div className="plugin-controls">
      {item.recovery ? <>{button("discard")}{button("restore")}</> : button("uninstall")}
    </div>
  </article>;
}

export function PluginConfirmation({ decision, recoveryDays, disabled, toggle }: {
  decision: PluginDecision; recoveryDays: number; disabled: boolean; toggle(): void;
}) {
  const { action, item, keepRecovery } = decision;
  const open = item.approved + item.pending;
  return <article aria-label={item.name}>
    <PluginIdentity item={item} />
    {action === "uninstall" ? <>
      <p>Remove this campaign’s grants and stored data. Commands and event handlers stop. Applied changes and audit history stay in place.</p>
      {open > 0 && <p className="plugin-warning"><AlertTriangle size={16} aria-hidden="true" />
        {proposalsLabel(open)} will close permanently, including any already approved.</p>}
      {item.recoveryBlocked ? <p className="plugin-warning">{item.recoveryBlocked}</p> :
        <label className="plugin-keep">
          <input type="checkbox" checked={keepRecovery} disabled={disabled} onChange={toggle} />
          <span>Keep a recovery for {recoveryDays} days
            <small>Save the exact grant and data for this campaign. Restoring requires the same trusted package.</small>
          </span>
        </label>}
      {!keepRecovery && <p className="plugin-warning">This uninstall cannot be undone.</p>}
    </> : action === "restore" ?
      <p>Restore the saved permissions and data to this campaign. Commands and event handlers can run again. Closed proposals stay closed.</p> :
      <p className="plugin-warning">Permanently delete this saved grant and its data. This removes the option to restore it.</p>}
  </article>;
}

interface ManagerProps {
  context: Pick<SystemManagementContext, "campaign" | "currentUserId" | "onChanged">;
  close(): void;
}

export function CampaignPluginManager({ context, close }: ManagerProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | undefined>(undefined);
  const [review, setReview] = useState<CampaignPluginReview>();
  const [recovery, setRecovery] = useState(false);
  const [decision, setDecision] = useState<PluginDecision>();
  const [phase, setPhase] = useState<"loading" | "ready" | "saving" | "stale" | "retry">("loading");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const { id, updatedAt } = context.campaign;
  const name = "name" in context.campaign && typeof context.campaign.name === "string" ? context.campaign.name : id;
  const saved = review?.items.filter((item) => item.recovery) ?? [];
  const live = review?.items.filter((item) => !item.recovery) ?? [];
  const list = recovery ? saved : live;
  const saving = phase === "saving";
  const stale = phase === "stale" || (phase === "ready" && review && updatedAt > review.campaignUpdatedAt);
  const canConfirm = !stale && (phase === "ready" || phase === "retry");
  const actionLabel = decision && labels[decision.action];

  async function refresh(sync = false) {
    request.current?.abort();
    const controller = request.current = new AbortController();
    setPhase("loading");
    setError("");
    setDecision(undefined);
    setReview(undefined);
    try {
      const [result, shell] = await Promise.allSettled([
        apiGet<CampaignPluginReview>(campaignPluginReviewPath(id), { signal: controller.signal }),
        sync ? context.onChanged() : Promise.resolve(),
      ]);
      if (controller.signal.aborted) return;
      if (result.status === "rejected") throw result.reason;
      if (result.value.campaignId !== id) throw new Error("Open the installation review again.");
      setReview(result.value);
      if (shell.status === "rejected") setError("Reload the campaign to see current marketplace details.");
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorMessage(failure));
    } finally {
      if (!controller.signal.aborted) setPhase("ready");
    }
  }

  useLayoutEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element?.showModal();
    void refresh();
    return () => {
      request.current?.abort();
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [id, context.currentUserId]);

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
    if (dialog.current) dialog.current.scrollTop = 0;
  }, [decision?.item, recovery]);

  function choose(item: CampaignPluginInstallation, action: PluginAction) {
    setStatus("");
    setDecision({ item, action, keepRecovery: action === "uninstall" && !item.recoveryBlocked });
  }

  function cancel() {
    if (saving) return;
    if (!decision) return close();
    if (phase === "retry" || stale) void refresh();
    else setDecision(undefined);
  }

  async function submit() {
    if (!review || !decision || !canConfirm) return;
    const controller = request.current = new AbortController();
    setPhase("saving");
    setError("");
    try {
      const { path, payload, idempotencyKey } = preparePluginDecision(review, context.currentUserId, decision);
      const receipt = await apiPost<CampaignPluginReceipt>(path, payload, { signal: controller.signal, idempotencyKey });
      if (controller.signal.aborted) return;
      setStatus(pluginReceiptSummary(decision.item.name, receipt));
      setRecovery(Boolean(receipt.recoverableUntil) || decision.action === "discard" && saved.length > 1);
      await refresh(true);
    } catch (failure) {
      if (controller.signal.aborted) return;
      const rejected = failure instanceof ApiError && failure.status >= 400 && failure.status < 500;
      if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) {
        setReview(undefined);
        setDecision(undefined);
      }
      setPhase(rejected ? "stale" : "retry");
      setError(rejected ? errorMessage(failure) : "The result is uncertain. Retry the same request or refresh to check.");
    }
  }

  return createPortal(<dialog ref={dialog} className="plugin-manager" aria-labelledby={titleId}
    onKeyDown={(event) => event.stopPropagation()} onCancel={(event) => { event.preventDefault(); cancel(); }}>
    <header>
      <div>
        <small>{name}</small>
        <h2 id={titleId} tabIndex={-1} ref={heading}>{decision ? actionLabel : "Manage installations"}</h2>
      </div>
      <button type="button" className="icon-button" aria-label="Refresh review" title="Refresh review"
        disabled={saving || phase === "loading"} onClick={() => { setStatus(""); void refresh(true); }}>
        <RefreshCw size={17} aria-hidden="true" />
      </button>
      <button className="icon-button" type="button" aria-label="Close installations" disabled={saving} onClick={close}>
        <X size={20} aria-hidden="true" />
      </button>
    </header>
    {!decision && <p>Changes apply only here. Server packages and other campaigns stay in place.</p>}
    {status && <p className="plugin-success" role="status"><CheckCircle2 size={17} aria-hidden="true" />{status}</p>}
    {error && <p role="alert" className="plugin-warning">{error}</p>}
    {stale && !error && <p role="alert" className="plugin-warning">The campaign changed. Refresh the review to continue.</p>}
    {phase === "loading" && !status && <p role="status">Checking installations…</p>}
    {review && !decision && <>
      <nav aria-label="Campaign plugins">
        <button type="button" aria-pressed={!recovery} onClick={() => setRecovery(false)}>Installed · {live.length}</button>
        <button type="button" aria-pressed={recovery} onClick={() => setRecovery(true)}>Recovery · {saved.length}/{review.recoveryLimit}</button>
      </nav>
      {recovery && <p>Recoveries expire after {review.recoveryDays} days. Restore or discard one before reinstalling its plugin.</p>}
      {!list.length && <p className="plugin-empty">{recovery ? "No recoveries available." : "No campaign plugins to manage."}</p>}
      {list.map((item) => <PluginInstallationCard key={item.revision} item={item} choose={choose} />)}
    </>}
    {review && decision && <>
      <PluginConfirmation decision={decision} recoveryDays={review.recoveryDays} disabled={phase !== "ready" || !!stale}
        toggle={() => setDecision({ ...decision, keepRecovery: !decision.keepRecovery })} />
      <footer>
        <button className="ghost-button" type="button" disabled={saving} onClick={cancel}>Cancel</button>
        <button className="primary-button" type="button" data-destructive={decision.action === "discard" || decision.action === "uninstall" && !decision.keepRecovery}
          disabled={!canConfirm} onClick={() => void submit()}>
          {saving ? "Saving…" : phase === "retry" ? "Retry " + actionLabel!.toLowerCase() :
            decision.action === "uninstall" && !decision.keepRecovery ? "Uninstall permanently" : "Confirm " + actionLabel!.toLowerCase()}
        </button>
      </footer>
    </>}
    {(stale || !review && phase !== "loading") && <button type="button" className="ghost-button" disabled={saving}
      onClick={() => void refresh(true)}>Reload installations</button>}
  </dialog>, document.body);
}
