import type { EncounterRewardCommand, EncounterRewardPreview, EncounterSplit } from "@open-tabletop/api-contracts/encounter-rewards";
import type { Combat } from "@open-tabletop/core";
import { ArrowLeft, ArrowRight, Check, Trophy, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError, apiPost } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import { errorMessage } from "./browser-output.js";
import { RewardFields, RewardReceipt, Shares } from "./encounter-reward-fields.js";
import { estimateSplit, validSplit } from "./encounter-split.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { useTableDraft } from "./table-tool-drafts.js";
import "./encounter-rewards.css";

interface Props {
  combat: Combat;
  draftKey: string;
  userId: string;
  onRefresh(): Promise<void>;
  onClose(): void;
  onShow?(actorId: string): void;
}
interface Attempt { command: EncounterRewardCommand; key: string }
interface View { plan: EncounterRewardPreview; command: EncounterRewardCommand }

export default function EncounterRewardDialog({ combat, draftKey, userId, onRefresh, onClose, onShow }: Props) {
  const [base, setBase] = useState<View>();
  const [review, setReview] = useState<View>();
  const [retry, setRetry] = useState<Attempt>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const labelId = useId();
  const request = useRef<AbortController | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const { draft, update, notice, reset } = useTableDraft<EncounterSplit>(draftKey, {}, validSplit, busy || !!retry);
  const ref = useModalAccessibility<HTMLFormElement>(onClose, { closeOnEscape: !busy });
  const endpoint = "/api/v1/combats/" + encodeURIComponent(combat.id) + "/dnd/settlement";
  const done = review?.plan.status === "distributed";
  const stale = !!base && base.command.expectedUpdatedAt !== combat.updatedAt && !done;
  const shown = review?.plan ?? (base && estimateSplit(base.plan, draft));

  async function load(attempt: Attempt, initial = false) {
    if (request.current) return;
    const { key, command } = attempt;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const plan = await apiPost<EncounterRewardPreview>(endpoint, command, { idempotencyKey: key, signal: controller.signal });
      if (controller.signal.aborted) return;
      setRetry(undefined);
      const next = { plan, command };
      if (initial) setBase(next);
      else setReview(next);
      if (scroll.current) scroll.current.scrollTop = 0;
      if (plan.status === "distributed") {
        reset();
        try { await onRefresh(); }
        catch { if (!controller.signal.aborted) setError("Rewards recorded. Reopen the table to refresh the sheets."); }
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (command.action === "distribute" && (!(cause instanceof ApiError) || cause.status >= 500)) {
        setRetry(attempt);
        setError("Confirmation didn’t arrive. Retry this exact request to check the award.");
      } else {
        setRetry(undefined);
        setError(errorMessage(cause));
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  // Opening fetches only the current roster. Draft edits stay on this device until Review.
  useEffect(() => {
    void load({ key: browserUuid(), command: { action: "preview", expectedUserId: userId,
      expectedUpdatedAt: combat.updatedAt, split: {} } }, true);
    return () => { request.current?.abort(); request.current = null; };
  }, [endpoint, userId, refresh]);

  function submit() {
    if (!base || !shown || done || busy || shown.blockers.length || stale) return;
    const command: EncounterRewardCommand = review ?
      { ...review.command, action: "distribute", previewKey: review.plan.previewKey } :
      { ...base.command, action: "preview", split: draft };
    void load({ key: browserUuid(), command });
  }

  return createPortal(<div className="modal-backdrop encounter-rewards">
    <form className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby={labelId} ref={ref} tabIndex={-1}
      onSubmit={(event) => { event.preventDefault(); if (!retry && !review) submit(); }}>
      <div className="encounter-top">
        <div className="encounter-heading">
          <h2 id={labelId}><Trophy size={18} aria-hidden="true" />{done ? "Rewards distributed" : review ? "Review rewards" : "Encounter rewards"}</h2>
          <button className="icon-button" aria-label="Close rewards" type="button" onClick={onClose} disabled={busy}><X size={18} /></button>
        </div>
        {shown && <Shares plan={shown} />}
      </div>
      <div className="encounter-body" ref={scroll}>
        {review ? <RewardReceipt plan={review.plan} note={review.command.split.note}
          show={done && onShow ? (actorId) => { onClose(); onShow(actorId); } : undefined} /> :
          shown && <>
            <RewardFields plan={shown} draft={draft} update={update} />
            {notice}
          </>}
        {!shown && busy && <p role="status">Reading the tracker and character sheets…</p>}
      </div>
      <div className="encounter-bottom">
        {error && <p role="alert">{error}</p>}
        {!error && stale && <p role="alert">Combat changed. Refresh the split to check who qualifies.</p>}
        {!error && !stale && !done && !!shown?.blockers.length && <p aria-live="polite">{shown.blockers[0]}</p>}
        <div className="encounter-heading">
          {review && !done && !retry && <button type="button" className="ghost-button" disabled={busy}
            onClick={() => { setReview(undefined); setError(""); }}><ArrowLeft size={15} />Edit split</button>}
          {done ? <button type="button" className="primary-button" onClick={onClose}>Done</button> :
            retry ? <button type="button" className="primary-button" disabled={busy} onClick={() => void load(retry)}>Retry distribution</button> :
            stale || (error && !base) ? <button type="button" className="primary-button" disabled={busy} onClick={() => {
              setReview(undefined);
              setBase(undefined);
              setRefresh((value) => value + 1);
            }}>Refresh split</button> :
            review ? <button type="button" className="primary-button" disabled={busy || !!shown?.blockers.length} onClick={submit}>
              <Check size={16} aria-hidden="true" />Distribute rewards
            </button> : <button type="submit" className="primary-button" disabled={busy || !shown || !!shown.blockers.length}>
              Review split<ArrowRight size={16} aria-hidden="true" />
            </button>}
        </div>
      </div>
    </form>
  </div>, document.body);
}
