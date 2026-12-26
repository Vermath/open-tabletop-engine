import { usePaletteTarget } from "./palette-launch.js";
import type { PartyRollClose, PartyRollRequest } from "@open-tabletop/api-contracts";
import { Dices, X } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { ApiError, apiPost, getSessionTransportEpoch } from "./api.js";
import { PartyRollComposer } from "./party-roll-composer.js";
import { PartyRollRoster } from "./party-roll-roster.js";
import { pendingPartyRows } from "./party-roll-state.js";
import type { plannedRollEditor } from "./session-run.js";
import { errorMessage } from "./sheet-format.js";
import "./party-roll-panel.css";
import { t } from "./i18n.js";

export interface PartyRollHandle {
  openRequest(id: string): void;
}

export function PartyRollPanel({ campaignId, draftKey, canManage, requests, truncated, onRefresh, handle, planned }: {
  campaignId: string;
  draftKey?: string;
  truncated?: boolean;
  canManage: boolean;
  requests: PartyRollRequest[];
  handle?: Ref<PartyRollHandle>;
  planned?: ReturnType<typeof plannedRollEditor> & { requestId?: string; onSent(id: string): void; onClose(): void };
  onRefresh(): Promise<unknown>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const jump = useRef("");
  const [open, setOpen] = useState(Boolean(planned));
  const [error, setError] = useState("");
  const [phase, setPhase] = useState<"idle" | "sending" | "refreshing">("idle");
  const busy = phase !== "idle";
  const submitting = useRef<AbortController | null>(null);
  const requestPath = `/api/v1/campaigns/${encodeURIComponent(campaignId)}/party-roll-requests`;

  function review(id: string) {
    jump.current = id;
    setError("");
    setOpen(true);
  }

  useEffect(() => () => submitting.current?.abort(), []);
  useImperativeHandle(handle, () => ({
    openRequest(id) {
      if (canManage || !requests.some((request) => request.id === id)) return;
      review(id);
    },
  }), [canManage, requests]);

  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    element?.showModal();
    if (jump.current) {
      const row = element?.querySelector<HTMLElement>("[data-request=" + CSS.escape(jump.current) + "]");
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "center" });
      jump.current = "";
    }
    return () => element?.close();
  }, [open]);

  const newest = (planned ? requests.filter((entry) => entry.id === planned.requestId) : [...requests]).reverse();
  const pending = newest.flatMap((entry) => pendingPartyRows(entry).map((row) => ({ entry, row })));
  const outstanding = new Set(pending.map(({ entry }) => entry.id));
  const ordered = newest.sort((left, right) => Number(outstanding.has(right.id)) - Number(outstanding.has(left.id)));

  async function mutate(path: string, body: object, idempotencyKey?: string, onAccepted?: (requestId: string) => void, onRejected?: () => void) {
    if (submitting.current) return;
    const controller = new AbortController();
    submitting.current = controller;
    const epoch = getSessionTransportEpoch();
    const current = () => !controller.signal.aborted && epoch === getSessionTransportEpoch();
    setPhase("sending");
    setError("");
    try {
      const result = await apiPost<{ id: string }>(path, body, { idempotencyKey, signal: controller.signal });
      if (!current()) return;
      // Realtime results can arrive before the refresh. Retire only the accepted draft now.
      onAccepted?.(result.id);
      // The step now has its receipt. The GM can close the dialog while the
      // table refreshes, without submitting the same request again.
      setPhase("refreshing");
      try { await onRefresh(); }
      catch { if (current()) setError("Saved. Reopen the table to refresh the results."); }
    } catch (cause) {
      if (current()) {
        setError(errorMessage(cause));
        if (cause instanceof ApiError && (cause.status === 400 || cause.status === 409)) onRejected?.();
        if (cause instanceof ApiError && cause.status === 409) {
          setPhase("refreshing");
          await onRefresh().catch(() => undefined);
        }
      }
    } finally {
      submitting.current = null;
      if (current()) setPhase("idle");
    }
  }

  function answer(requestId: string, actorId: string) {
    void mutate(requestPath + "/" + encodeURIComponent(requestId) + "/actors/" + encodeURIComponent(actorId) + "/roll", {});
  }

  function close(entry: PartyRollRequest) {
    if (!canManage || entry.closedAt) return;
    const body: PartyRollClose = { action: "close", requestId: entry.id, expectedUpdatedAt: entry.updatedAt };
    void mutate(requestPath, body, "party-close:" + entry.id + ":" + entry.updatedAt);
  }

  function dismiss() {
    if (planned && phase === "sending") return;
    dialog.current?.close();
    if (planned) planned.onClose();
    else setOpen(false);
  }

  usePaletteTarget("party-rolls", !planned && (canManage || requests.length > 0), () => { setError(""); setOpen(true); });
  if (!canManage && !requests.length) return null;
  const first = pending[0];
  const needsReview = first && (first.entry.instruction || first.entry.challenge);
  return <div className="party-roll-control">
    {!planned && <>
    {!canManage && first && <button type="button" className="primary-button" disabled={busy}
      onClick={() => needsReview ? review(first.entry.id) : answer(first.entry.id, first.row.actorId)}>{needsReview ? t("Review") : t("Roll")} {first.entry.label} · {first.row.actorName}</button>}
    <button type="button" className="ghost-button" aria-haspopup="dialog" title={canManage ? t("Party rolls") : t("My rolls")} onClick={() => { setError(""); setOpen(true); }}>
      <Dices size={16} aria-hidden="true" /> <span className="party-roll-label">{canManage ? t("Party rolls") : t("My rolls")}</span>
      {pending.length > 0 && <span aria-label={t("{0} pending", pending.length)}>{pending.length}</span>}
    </button>
    {!open && error && <span role="alert">{error}</span>}
    </>}
    {open && <dialog ref={dialog} className="party-roll-dialog" aria-label={canManage ? t("Party rolls") : t("My rolls")}
      onCancel={(event) => { event.preventDefault(); dismiss(); }} onKeyDown={(event) => event.stopPropagation()}>
      <header><h2>{canManage ? t("Party rolls") : t("My rolls")}</h2><button type="button" className="icon-button" aria-label={t("Close party rolls")} disabled={!!planned && phase === "sending"} onClick={dismiss}><X size={18} /></button></header>
      {planned?.requestId ? <p role="status">{busy || ordered.length ? t("Roll requested. Follow the results below.") : t("This request is no longer in recent rolls.")}</p>
        : canManage ? <PartyRollComposer draftKey={draftKey} planned={planned} path={requestPath} busy={busy}
          onSend={(input, key, onAccepted, onRejected) => void mutate(requestPath, input, key, (id) => { onAccepted(); planned?.onSent(id); }, onRejected)} />
        : <p>{t("Each check uses your current sheet. Your roll is private to you, the GMs and chat moderators.")}</p>}
      {error && <p role="alert">{error}</p>}
      <div aria-live="polite">{ordered.map((entry) => <PartyRollRoster key={entry.id}
        entry={entry} canManage={canManage} busy={busy} onAnswer={answer} onClose={close} />)}</div>
      {!planned && truncated && <small>{t("Showing recent checks, with pending requests first. Earlier checks may be missing.")}</small>}
    </dialog>}
  </div>;
}
