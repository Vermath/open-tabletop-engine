import { browserUuid } from "./browser-uuid.js";
import type { Dnd5eSrdTypedDamageApplyRequest, Dnd5eSrdTypedDamageApplyResult } from "@open-tabletop/api-contracts";
import type { Actor } from "@open-tabletop/core";
import { Check, ShieldAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ApiError, apiPost } from "./api.js";
import type { PreparedTypedDamageResponse } from "./actor-action-review.js";
import type { EndConcentration } from "./concentration-review.js";
import { actorHitPoints } from "./actor-sheet-data.js";
import type { DamagePrefill } from "./damage-prefill.js";
import { errorMessage } from "./sheet-format.js";
import { DamageInputs, DamageRecipients } from "./typed-damage-inputs.js";
import {
  concentrationCheck, damageCatalog, freezeDamageRoll, marksChanged, newDamageDraft, planDamage, reviewConcentration,
  type DamageDraft, type DamagePlan, type DamageSaveOutcome, type DamageScope,
} from "./typed-damage-plan.js";
import { DamageReview } from "./typed-damage-review.js";
import "./typed-damage-card.css";

export type TypedDamageApplyResult = Dnd5eSrdTypedDamageApplyResult;
export { normalizedMixedDamageComponents } from "./typed-damage-plan.js";
export { resolvedMixedDamageComponents, typedDamagePreviewValue } from "./typed-damage-review.js";

interface Props {
  campaignId: string;
  actor: Actor;
  actors: Actor[];
  scope?: DamageScope;
  prefill?: DamagePrefill;
  onDiscardPrefill?(): void;
  onPendingChange?(pending: boolean): void;
  canApply: boolean;
  onApplied(result: TypedDamageApplyResult): void;
  onEndConcentration?: EndConcentration;
}

interface Review {
  preview: PreparedTypedDamageResponse;
  plan: DamagePlan;
}

export function TypedDamageCard(props: Props) {
  const { scope, actor, campaignId, canApply } = props;
  // The whole draft, preview, retry keys and pending request belong to this seat.
  if (!canApply || actor.campaignId !== campaignId || actor.systemId !== "dnd-5e-srd" || ("redacted" in actor && actor.redacted === true)) {
    return <p className="account-summary">Reviewing damage requires permission to edit this character.</p>;
  }
  const key = JSON.stringify([campaignId, scope?.viewerId, scope?.sceneId, scope?.manageAll, actor.id, props.prefill]);
  return <DamageEditor key={key} {...props} />;
}

function DamageEditor({ actor, actors, campaignId, scope, prefill, onDiscardPrefill, onPendingChange, onApplied, onEndConcentration }: Props) {
  const [draft, setDraft] = useState<DamageDraft>(() => newDamageDraft(actor.id, prefill));
  const [review, setReview] = useState<Review>();
  const [retryPlan, setRetryPlan] = useState<DamagePlan>();
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState<"preview" | "apply" | "">("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const previewKey = useRef("");
  const commitKey = useRef("");
  const controller = useRef<AbortController | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const catalog = damageCatalog(actor, actors, scope);
  const hpChanged = prefill?.kind === "hp" && prefill.from !== actorHitPoints(actor)?.current;
  const nextPlan = hpChanged ? "HP changed. Discard this HP edit and check the current amount." : planDamage(draft, catalog);
  const preview = review?.preview;
  const revisions = preview?.preparation?.actorUpdatedAt;
  const eligible = !hpChanged && !marksChanged(draft, catalog) && draft.recipients.every((id) => catalog.entries.has(id));
  const fresh = eligible && !conflict && preview?.batch.targets.every((target) => {
    const id = target.actorId;
    const entry = catalog.entries.get(id);
    const revision = revisions?.[id] ?? concentrationCheck(target)?.expectedActorUpdatedAt;
    return entry && (!revision || revision === entry.actor.updatedAt);
  });
  const ready = fresh && preview?.status === "ready" && preview.preparation !== undefined;

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!pending || !onPendingChange) return;
    onPendingChange(true);
    return () => onPendingChange(false);
  }, [pending, onPendingChange]);
  useEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    root.current?.focus();
  }, [review]);

  function resetReview() {
    restoreFocus.current = true;
    const total = review?.plan.rolled?.total;
    if (total !== undefined) setDraft((current) => ({ ...current, mode: "amount", amount: String(total) }));
    setReview(undefined);
    setRetryPlan(undefined);
    setConfirmed(false);
    setConflict(false);
    setError("");
    previewKey.current = "";
    commitKey.current = "";
  }

  function edit(patch: Partial<DamageDraft>) {
    if (controller.current) return;
    setDraft((current) => ({ ...current, ...patch }));
    setError("");
    previewKey.current = "";
  }

  function apiRoute(id: string) {
    return "/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/systems/dnd-5e-srd/actors/" + encodeURIComponent(id);
  }

  async function request(phase: "preview" | "apply", task: (signal: AbortSignal) => Promise<void>) {
    if (controller.current) return;
    const next = new AbortController();
    controller.current = next;
    setError("");
    setPending(phase);
    try {
      await task(next.signal);
    } catch (caught) {
      if (next.signal.aborted) return;
      if (phase === "apply" && caught instanceof ApiError && (caught.status === 403 || caught.status === 409)) setConflict(true);
      setError(errorMessage(caught));
    } finally {
      if (!next.signal.aborted) {
        controller.current = undefined;
        setPending("");
      }
    }
  }

  async function previewDamage(plan: DamagePlan, signal: AbortSignal) {
    const idempotencyKey = previewKey.current ||= "typed-damage-preview:" + browserUuid();
    const result = await apiPost<PreparedTypedDamageResponse>(apiRoute(plan.actorId) + "/rules-preview", plan.request, { signal, idempotencyKey });
    if (signal.aborted) return;
    const ids = [plan.actorId, ...(plan.request.targetActorIds ?? [])];
    if (result.batch.targets.length !== ids.length || result.batch.targets.some((target, index) => target.actorId !== ids[index])) {
      throw new Error("The server returned a different set of characters. Review the selection again.");
    }
    restoreFocus.current = true;
    setConfirmed(false);
    setReview({ preview: result, plan: freezeDamageRoll(plan, result) });
    setRetryPlan(undefined);
  }

  function prepare(plan: DamagePlan) {
    void request("preview", (signal) => previewDamage(plan, signal));
  }

  function continueAfterSave(target: PreparedTypedDamageResponse["batch"]["targets"][number], outcome: DamageSaveOutcome) {
    const recipient = catalog.entries.get(target.actorId);
    if (!review || !recipient || !fresh || ready || !review.preview.batch.targets.includes(target)) return;
    void request("preview", async (signal) => {
      const { next, reason } = reviewConcentration(review.plan, target, outcome);
      if (reason) {
        if (!onEndConcentration || !await onEndConcentration(recipient.actor, reason, () => !signal.aborted) || signal.aborted) return;
        setRetryPlan(next);
      }
      previewKey.current = "";
      commitKey.current = "";
      await previewDamage(next, signal);
    });
  }

  function commit() {
    const preparation = review?.preview.preparation;
    if (!review || !confirmed || !ready || !preparation) return;
    void request("apply", async (signal) => {
      const idempotencyKey = commitKey.current ||= "typed-damage-commit:" + browserUuid();
      const payload: Dnd5eSrdTypedDamageApplyRequest = {
        preparedPreviewKey: preparation.preparedPreviewKey,
        expectedActorUpdatedAt: preparation.actorUpdatedAt,
        expectedItemUpdatedAt: preparation.itemUpdatedAt,
        ...(preparation.combatUpdatedAt ? { expectedCombatUpdatedAt: preparation.combatUpdatedAt } : {})
      };
      const result = await apiPost<TypedDamageApplyResult>(apiRoute(review.plan.actorId) + "/typed-damage/apply", payload, { signal, idempotencyKey });
      if (signal.aborted) return;
      onApplied(result);
      resetReview();
      setDraft(newDamageDraft(actor.id));
    });
  }

  return <div className="typed-damage" role="group" aria-label={review ? "Review damage" : "Typed damage"}
    ref={root} tabIndex={-1} aria-busy={Boolean(pending)}>
    {prefill?.kind === "hp" && <div className="damage-origin" role="note" aria-label="Requested HP change">
      <strong>HP {prefill.from} → {prefill.from - prefill.amount}</strong>
      <small>Started with {prefill.amount} damage. Defenses and temporary HP can change the result.</small>
      {!review && onDiscardPrefill && <button type="button" className="ghost-button small" disabled={Boolean(pending)}
        onClick={onDiscardPrefill}>Discard HP edit</button>}
    </div>}
    {review ? <>
      {pending ? <span role="status">{pending === "apply" ? "Applying the reviewed changes…" : "Checking concentration and damage…"}</span>
        : retryPlan && eligible ? <>
          <small>Concentration ended. You can review the same damage again.</small>
          <button type="button" className="ghost-button" onClick={() => prepare(retryPlan)}>Review same hit</button>
        </> : fresh
        ? <DamageReview preview={review.preview} plan={review.plan} catalog={catalog}
          onSave={continueAfterSave} canEnd={Boolean(onEndConcentration)} />
        : <p role="alert">The review is out of date. Edit damage and check the recipients before trying again.</p>}
      {ready && <label className="damage-check">
        <input aria-label="Confirm exact typed damage review" type="checkbox" checked={confirmed} disabled={Boolean(pending)}
          onChange={(event) => setConfirmed(event.target.checked)} />
        <span>I reviewed every recipient and HP change.</span>
      </label>}
      <div className="damage-submit" role="group" aria-label="Apply typed damage">
        <button className="ghost-button" type="button" disabled={Boolean(pending)} onClick={resetReview}>Edit damage</button>
        {ready && <button className="primary-button" type="button" disabled={!confirmed || Boolean(pending)} onClick={commit}>
          <Check size={15} /> {pending === "apply" ? "Applying…" : "Apply typed damage"}
        </button>}
      </div>
    </> : <form onSubmit={(event) => { event.preventDefault(); if (typeof nextPlan !== "string") prepare(nextPlan); }}>
      <fieldset disabled={Boolean(pending)}>
        <DamageInputs draft={draft} edit={edit} fromRoll={prefill?.kind === "roll"} />
        <DamageRecipients draft={draft} edit={edit} catalog={catalog} />
        {typeof nextPlan === "string" && <p role="status">{nextPlan}</p>}
        <button className="primary-button" type="submit" disabled={typeof nextPlan === "string" || Boolean(pending)}>
          <ShieldAlert size={15} /> {pending === "preview" ? "Preparing…" : "Review typed damage"}
        </button>
      </fieldset>
    </form>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
