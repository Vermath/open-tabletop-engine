import { usePaletteTarget } from "./palette-launch.js";
import type { PartyRollClose, PartyRollRequest } from "@open-tabletop/api-contracts";
import { Dices, X } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { ApiError, apiPost, getSessionTransportEpoch } from "./api.js";
import { PartyRollComposer } from "./party-roll-composer.js";
import { PartyRollRoster } from "./party-roll-roster.js";
import { pendingPartyRows } from "./party-roll-state.js";
import { errorMessage } from "./sheet-format.js";
import "./party-roll-panel.css";

export interface PartyRollHandle {
  openRequest(id: string): void;
}

export function PartyRollPanel({ campaignId, draftKey, canManage, requests, truncated, onRefresh, handle }: {
  campaignId: string;
  draftKey?: string;
  truncated?: boolean;
  canManage: boolean;
  requests: PartyRollRequest[];
  handle?: Ref<PartyRollHandle>;
  onRefresh(): Promise<unknown>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const jump = useRef("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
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

  const newest = [...requests].reverse();
  const pending = newest.flatMap((entry) => pendingPartyRows(entry).map((row) => ({ entry, row })));
  const outstanding = new Set(pending.map(({ entry }) => entry.id));
  const ordered = newest.sort((left, right) => Number(outstanding.has(right.id)) - Number(outstanding.has(left.id)));

  async function mutate(path: string, body: object, idempotencyKey?: string, onAccepted?: () => void) {
    if (submitting.current) return;
    const controller = new AbortController();
    submitting.current = controller;
    const epoch = getSessionTransportEpoch();
    const current = () => !controller.signal.aborted && epoch === getSessionTransportEpoch();
    setBusy(true);
    setError("");
    try {
      await apiPost(path, body, { idempotencyKey, signal: controller.signal });
      if (!current()) return;
      // Realtime results can arrive before the refresh. Retire only the accepted draft now.
      onAccepted?.();
      try { await onRefresh(); }
      catch { if (current()) setError("Saved. Reopen the table to refresh the results."); }
    } catch (cause) {
      if (current()) {
        setError(errorMessage(cause));
        if (cause instanceof ApiError && cause.status === 409) await onRefresh().catch(() => undefined);
      }
    } finally {
      submitting.current = null;
      if (current()) setBusy(false);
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

  usePaletteTarget("party-rolls", canManage || requests.length > 0, () => { setError(""); setOpen(true); });
  if (!canManage && !requests.length) return null;
  const first = pending[0];
  const needsReview = first && (first.entry.instruction || first.entry.challenge);
  return <div className="party-roll-control">
    {!canManage && first && <button type="button" className="primary-button" disabled={busy}
      onClick={() => needsReview ? review(first.entry.id) : answer(first.entry.id, first.row.actorId)}>{needsReview ? "Review" : "Roll"} {first.entry.label} · {first.row.actorName}</button>}
    <button type="button" className="ghost-button" aria-haspopup="dialog" title={canManage ? "Party rolls" : "My rolls"} onClick={() => { setError(""); setOpen(true); }}>
      <Dices size={16} aria-hidden="true" /> <span className="party-roll-label">{canManage ? "Party rolls" : "My rolls"}</span>
      {pending.length > 0 && <span aria-label={`${pending.length} pending`}>{pending.length}</span>}
    </button>
    {!open && error && <span role="alert">{error}</span>}
    {open && <dialog ref={dialog} className="party-roll-dialog" aria-label={canManage ? "Party rolls" : "My rolls"}
      onCancel={() => setOpen(false)} onKeyDown={(event) => event.stopPropagation()}>
      <header><h2>{canManage ? "Party rolls" : "My rolls"}</h2><button type="button" className="icon-button" aria-label="Close party rolls" onClick={() => setOpen(false)}><X size={18} /></button></header>
      {canManage ? <PartyRollComposer draftKey={draftKey} path={requestPath} busy={busy}
        onSend={(input, key, onAccepted) => void mutate(requestPath, input, key, onAccepted)} />
        : <p>Each check uses your current sheet. Your roll is private to you, the GMs and chat moderators.</p>}
      {error && <p role="alert">{error}</p>}
      <div aria-live="polite">{ordered.map((entry) => <PartyRollRoster key={entry.id}
        entry={entry} canManage={canManage} busy={busy} onAnswer={answer} onClose={close} />)}</div>
      {truncated && <small>Showing recent checks, with pending requests first. Earlier checks may be missing.</small>}
    </dialog>}
  </div>;
}
