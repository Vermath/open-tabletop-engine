import type { Actor, Combat, CombatEnvironmentMechanic, CombatEnvironmentMechanicTrigger } from "@open-tabletop/core";
import { Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiDelete, apiPatch, apiPost, type CampaignMemberInfo } from "./api.js";
import { environmentDraft, environmentDraftKey, environmentPayload, isEnvironmentDraft } from "./combat-environment-draft.js";
import { EnvironmentEditor } from "./combat-environment-editor.js";
import type { EndConcentration } from "./concentration-review.js";
import { isStaleWriteError, sharedMutationIdempotencyKey, staleDraftPreservedMessage } from "./shared-mutation.js";
import { errorMessage, formatNumber, titleCaseLabel } from "./sheet-format.js";
import { TypedDamageCard, type TypedDamageApplyResult } from "./typed-damage-card.js";
import type { DamageScope } from "./typed-damage-plan.js";
import { useDeviceDraft } from "./use-device-draft.js";

export interface EnvironmentControls {
  dndSeat?: CampaignMemberInfo;
  environmentDamage?: {
    scope: DamageScope;
    onApplied(result: TypedDamageApplyResult): void;
    onEndConcentration?: EndConcentration;
  };
}

interface Props extends EnvironmentControls {
  combat: Combat;
  actors: Actor[];
  canManage: boolean;
  onStatus(message: string): void;
  onCombatUpdated(combat: Combat): void;
  onRefresh(): Promise<void>;
}

const drawerId = (combat: Combat) => "environment-" + combat.id;
const timing = (when: "before" | "after") => when === "before" ? "Before this turn" : "After this turn";

export function EnvironmentReminder({ combat }: { combat: Combat }) {
  const due = combat.turnPresentation?.environmentActions ?? [];
  if (!due.length) return null;
  return <div className="admin-list" aria-live="polite">
    {due.map(({ mechanicId, when }) => {
      const rule = combat.environmentMechanics?.find((row) => row.id === mechanicId);
      if (!rule) return null;
      return <button type="button" className="ghost-button" aria-controls={drawerId(combat)} key={mechanicId}
        onClick={() => {
          const drawer = document.getElementById(drawerId(combat));
          if (!(drawer instanceof HTMLDetailsElement)) return;
          drawer.open = true;
          document.getElementById(drawerId(combat) + "-" + mechanicId)?.focus();
        }}>
        <Sparkles size={14} aria-hidden="true" /> {timing(when)} · {rule.name}
      </button>;
    })}
  </div>;
}

function scheduleText({ schedule }: CombatEnvironmentMechanic) {
  const { timing, initiativeCount, startsAtRound, intervalRounds } = schedule;
  if (timing === "manual") return "Manual";
  const phase = timing === "initiative_count" ? "Initiative " + initiativeCount : titleCaseLabel(timing);
  return phase + " · from round " + startsAtRound + (intervalRounds === 1 ? " · every round" : " · every " + intervalRounds + " rounds");
}

export function CombatEnvironment(props: Props) {
  const { combat, canManage, dndSeat, actors, environmentDamage } = props;
  const rules = combat.environmentMechanics ?? [];
  const history = combat.environmentMechanicTriggers ?? [];
  const key = canManage ? environmentDraftKey(combat, dndSeat) : undefined;
  const [draft, setDraft, device] = useDeviceDraft(key, () => environmentDraft(), isEnvironmentDraft);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [deleting, setDeleting] = useState("");
  const [review, setReview] = useState<CombatEnvironmentMechanicTrigger>();
  const [applying, setApplying] = useState(false);
  const alive = useRef(true);
  const busy = useRef(false);
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const clean = JSON.stringify(draft) === JSON.stringify(environmentDraft());
  const [open, setOpen] = useState(() => !!(rules.length || history.length || device.restored));
  const available = actors.filter((row) => row.campaignId === combat.campaignId && row.systemId === "dnd-5e-srd" &&
    !("redacted" in row && row.redacted === true));
  const payload = environmentPayload(draft, combat);
  const damageAvailable = Boolean(environmentDamage && canManage && available.length);
  useEffect(() => { if (!damageAvailable) setReview(undefined); }, [damageAvailable]);
  const path = "/api/v1/combats/" + combat.id + "/environment-mechanics";
  const expectedUpdatedAt = combat.updatedAt;

  async function send(action: "create" | "edit" | "toggle" | "trigger" | "delete", body: object, id = "") {
    if (!canManage || busy.current || applying) return;
    busy.current = true;
    setPending(true);
    setError("");
    const endpoint = id ? path + "/" + id : path;
    const idempotencyKey = sharedMutationIdempotencyKey("combat:mechanic:" + action + ":" + combat.id + ":" + id, expectedUpdatedAt, body);
    try {
      let replayed = false;
      const result = action === "delete"
        ? await apiDelete<Combat>(endpoint + "?expectedUpdatedAt=" + encodeURIComponent(expectedUpdatedAt), { idempotencyKey })
        : action === "toggle" || action === "edit"
          ? await apiPatch<Combat>(endpoint, body, { idempotencyKey })
          : await apiPost<Combat>(endpoint + (action === "trigger" ? "/trigger" : ""), body, { idempotencyKey, onReplay: () => { replayed = true; } });
      if (result.id !== combat.id || result.campaignId !== combat.campaignId) throw new Error("Refresh combat to verify this change.");
      if (action === "edit" || action === "create") device.reset(environmentDraft());
      if (!alive.current) return;
      setDeleting("");
      if (replayed) {
        props.onStatus("Already recorded. Refreshing combat and trigger history.");
        await props.onRefresh();
        return;
      }
      props.onCombatUpdated(result);
      const trigger = action === "trigger" ? result.environmentMechanicTriggers?.at(-1) : undefined;
      if (trigger?.mechanicId === id && trigger.damage && environmentDamage && available.length) setReview(trigger);
      props.onStatus(trigger ? (trigger.optionName || trigger.mechanicName) + " triggered" :
        action === "delete" ? "Environment mechanic deleted" : "Environment mechanic saved");
    } catch (cause) {
      if (!alive.current) return;
      let message = errorMessage(cause);
      if (isStaleWriteError(cause)) {
        try { await props.onRefresh(); message = staleDraftPreservedMessage; }
        catch { message = "Combat changed. Refresh to check the latest turn before retrying."; }
      }
      if (alive.current) setError(message);
    } finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
  }

  function trigger(rule: CombatEnvironmentMechanic, optionId?: string) {
    const summary = !optionId && rule.description.length > 1000 ? rule.name : undefined;
    void send("trigger", { expectedUpdatedAt, optionId, summary }, rule.id);
  }

  return <details id={drawerId(combat)} className="create-drawer" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary><Sparkles size={15} /> Lair &amp; regional mechanics <strong>{formatNumber(rules.length)}</strong>
      {!open && history.at(-1)?.round === combat.round && <small> · {history.at(-1)?.optionName ?? history.at(-1)?.mechanicName}</small>}
    </summary>
    {error && <p role="alert" className="field-error">{error}</p>}
    {rules.length === 0 && <p className="empty-state compact">No environment prompts authored for this combat.</p>}
    <div className="admin-list">
      {rules.map((rule) => {
        const due = combat.turnPresentation?.environmentActions?.find((row) => row.mechanicId === rule.id);
        const repeated = rule.lastTriggeredRound === combat.round;
        const deletion = JSON.stringify([rule.id, rule.updatedAt]);
        const disabled = !rule.enabled || pending || applying || !!review;
        return <article key={rule.id} className="operator-item admin-item" id={drawerId(combat) + "-" + rule.id} tabIndex={-1} aria-label={rule.name}>
          <div className="combatant-header">
            <strong>{rule.name}</strong>
            <span className={"status-pill" + (due ? " warning" : "")}>
              {!rule.enabled ? "Disabled" : due ? timing(due.when) : repeated ? "Used this round" : titleCaseLabel(rule.kind)}
            </span>
          </div>
          <small>{rule.visibility === "gm_only" ? "GM only" : "Public"} · {scheduleText(rule)}</small>
          <p>{rule.description}</p>
          {rule.options.map((option) => <div className="admin-list" key={option.id}>
            <strong>{option.name}</strong>
            <small>{option.description}{option.damage ? " · " + option.damage.formula + " " + option.damage.damageType : ""}</small>
            {canManage && <button type="button" className="ghost-button small" disabled={disabled} onClick={() => trigger(rule, option.id)}>
              {repeated ? "Trigger again · " : "Trigger · "}{option.name}
            </button>}
          </div>)}
          {canManage && <>
            {!rule.options.length && rule.description.length > 1000 && <small>Only the title fits in history. Add a choice for a shorter summary.</small>}
            <div className="admin-actions">
              {!rule.options.length && <button type="button" className="ghost-button small" disabled={disabled}
                onClick={() => trigger(rule)}>{repeated ? "Trigger again" : "Trigger"}</button>}
              <button type="button" className="ghost-button small" disabled={pending || !clean}
                onClick={() => { setDraft(environmentDraft(rule)); editor.current?.focus(); }}>Edit</button>
              <button type="button" className="ghost-button small" disabled={pending}
                onClick={() => void send("toggle", { expectedUpdatedAt, enabled: !rule.enabled }, rule.id)}>
                {rule.enabled ? "Disable" : "Enable"}
              </button>
              {deleting === deletion ? <>
                <button type="button" className="ghost-button small" onClick={() => setDeleting("")}>Cancel</button>
                <button type="button" className="ghost-button small danger" disabled={pending || draft.source?.id === rule.id}
                  onClick={() => void send("delete", { expectedUpdatedAt }, rule.id)}>Confirm delete</button>
              </> : <button type="button" className="ghost-button small danger" disabled={pending || draft.source?.id === rule.id}
                onClick={() => setDeleting(deletion)}>Delete</button>}
            </div>
          </>}
        </article>;
      })}
      {canManage && review?.damage && environmentDamage && available[0] && <section aria-label="Environment damage" className="operator-item admin-item">
        <strong>{review.optionName} · {review.damage.formula} {review.damage.damageType}</strong>
        <p>Recorded for round {review.round}. Choose recipients and review before applying damage.</p>
        <TypedDamageCard campaignId={combat.campaignId} actors={available} actor={available[0]} canApply
          scope={environmentDamage.scope} prefill={{ kind: "environment", ...review.damage }}
          onApplied={(result) => { setReview(undefined); environmentDamage.onApplied(result); }}
          onPendingChange={setApplying} onEndConcentration={environmentDamage.onEndConcentration} />
        <button type="button" className="ghost-button" disabled={applying} onClick={() => setReview(undefined)}>Close without damage</button>
      </section>}
    </div>
    {!!history.length && <details className="create-drawer">
      <summary>Trigger history · {history.length}</summary>
      {history.slice().reverse().map((entry) => <article key={entry.id} className="operator-item admin-item">
        <strong>Round {entry.round} · {entry.mechanicName}{entry.optionName && " · " + entry.optionName}</strong>
        <small>{entry.visibility === "public" ? "Public" : "GM only"} · {entry.summary}
          {entry.damage ? " · " + entry.damage.formula + " " + entry.damage.damageType : ""}</small>
      </article>)}
    </details>}
    {canManage && <div ref={editor} tabIndex={-1}>
      {!clean && !!rules.length && <small>Finish or discard this draft before editing another mechanic.</small>}
      {device.notice}
      <EnvironmentEditor draft={draft} update={setDraft} round={combat.round} clean={clean} stale={!payload}
        disabled={pending} conflict={device.status === "conflict"} discard={() => device.discard(environmentDraft())}
        save={() => { if (payload) void send(draft.source ? "edit" : "create", payload, draft.source?.id); }} />
    </div>}
  </details>;
}
