import type { Dnd5eSrdTypedDamageApplyRequest, Dnd5eSrdTypedDamageApplyResult } from "@open-tabletop/api-contracts";
import type { Actor } from "@open-tabletop/core";
import { Check, ShieldAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ApiError, apiPost } from "./api.js";
import type { PreparedTypedDamageResponse } from "./actor-action-review.js";
import { errorMessage } from "./sheet-format.js";
import { DamageInputs, DamageRecipients } from "./typed-damage-inputs.js";
import {
  damageCatalog, marksChanged, newDamageDraft, planDamage,
  type DamageDraft, type DamagePlan, type DamageScope,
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
  canApply: boolean;
  onApplied(result: TypedDamageApplyResult): void;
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
  const key = JSON.stringify([campaignId, scope?.viewerId, scope?.sceneId, scope?.manageAll, actor.id]);
  return <DamageEditor key={key} {...props} />;
}

function DamageEditor({ actor, actors, campaignId, scope, onApplied }: Props) {
  const [draft, setDraft] = useState<DamageDraft>(() => newDamageDraft(actor.id));
  const [review, setReview] = useState<Review>();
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
  const nextPlan = planDamage(draft, catalog);
  const preview = review?.preview;
  const revisions = preview?.preparation?.actorUpdatedAt;
  const fresh = !conflict && !marksChanged(draft, catalog) && draft.recipients.every((id) => {
    const entry = catalog.entries.get(id);
    return entry && (!revisions?.[id] || revisions[id] === entry.actor.updatedAt);
  });
  const ready = fresh && preview?.status === "ready" && preview.preparation !== undefined;

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    root.current?.focus();
  }, [review]);

  function resetReview() {
    restoreFocus.current = true;
    setReview(undefined);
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

  function prepare(plan: DamagePlan) {
    void request("preview", async (signal) => {
      const idempotencyKey = previewKey.current ||= "typed-damage-preview:" + globalThis.crypto.randomUUID();
      const result = await apiPost<PreparedTypedDamageResponse>(apiRoute(plan.actorId) + "/rules-preview", plan.request, { signal, idempotencyKey });
      if (signal.aborted) return;
      const ids = [plan.actorId, ...(plan.request.targetActorIds ?? [])];
      if (result.batch.targets.length !== ids.length || result.batch.targets.some((target, index) => target.actorId !== ids[index])) {
        throw new Error("The server returned a different set of characters. Review the selection again.");
      }
      restoreFocus.current = true;
      setConfirmed(false);
      setReview({ preview: result, plan });
    });
  }

  function commit() {
    const preparation = review?.preview.preparation;
    if (!review || !confirmed || !ready || !preparation) return;
    void request("apply", async (signal) => {
      const idempotencyKey = commitKey.current ||= "typed-damage-commit:" + globalThis.crypto.randomUUID();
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
    {review ? <>
      {pending === "apply" ? <p role="status">Applying the reviewed changes…</p> : fresh
        ? <DamageReview preview={review.preview} plan={review.plan} catalog={catalog} />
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
        <DamageInputs draft={draft} edit={edit} />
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
