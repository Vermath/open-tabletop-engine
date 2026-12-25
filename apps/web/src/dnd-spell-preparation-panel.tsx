import { browserUuid } from "./browser-uuid.js";
import type { Dnd5eSrdSpellClass } from "@open-tabletop/api-contracts";
import type {
  Actor,
  Dnd5eSrdSpellPreparationMutationResult,
  Dnd5eSrdSpellPreparationPreviewResponse,
  Dnd5eSrdSpellPreparationTiming,
  Item,
} from "@open-tabletop/core";
import { AlertTriangle, Check, Eye, WandSparkles } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { apiPost } from "./api.js";
import type { RulesCompendiumEntry } from "./actor-sheet-data.js";
import { errorMessage, recordValue } from "./sheet-format.js";
import { ClassCapacity, LongRestChoices, type PendingSpell } from "./spellbook/prepare.js";
import { compareSpells, futureSpell, outsideCapacity, ownedSpell, spellLevelLabel, spellSource } from "./spellbook/spells.js";
import { useFocusAfterRender } from "./use-focus-after-render.js";

export interface SpellPreparationOptions {
  classes?: Dnd5eSrdSpellClass[];
  catalog?: RulesCompendiumEntry[];
  trigger?: HTMLButtonElement;
  onFocused?(): void;
}

export interface DndSpellPreparationPanelProps extends SpellPreparationOptions {
  campaignId: string;
  actor: Actor;
  items: Item[];
  canUpdateActor: boolean;
  onApplied(result: Dnd5eSrdSpellPreparationMutationResult): void;
}

interface MutationAttempt {
  fingerprint: string;
  idempotencyKey: string;
}

type PendingOperation = "preview" | "apply";

export function initialPreparedSpellIds(actor: Actor, items: Item[]): string[] {
  return items
    .filter((item) => ownedSpell(actor, item) && item.data.prepared === true && !outsideCapacity(item))
    .map((item) => item.id)
    .sort();
}

export function spellItemRevisionMap(actor: Actor, items: Item[]): Record<string, string> {
  return Object.fromEntries(
    items
      .filter((item) => ownedSpell(actor, item))
      .map((item) => [item.id, item.updatedAt])
  );
}

function storedPreparationTiming(actor: Actor): Dnd5eSrdSpellPreparationTiming {
  const timing = recordValue(actor.data.spellcasting).changeTiming;
  return timing === "class-level" ? "class-level" : "long-rest";
}

function preparationIdempotencyKey(scope: "preview" | "apply"): string {
  const nonce = browserUuid();
  return `spell-preparation-${scope}:${nonce}`;
}

function encodedSpellPreparationPath(campaignId: string, systemId: string, actorId: string): string {
  return `/api/v1/campaigns/${encodeURIComponent(campaignId)}/systems/${encodeURIComponent(systemId)}/actors/${encodeURIComponent(actorId)}/spell-preparation`;
}

export function DndSpellPreparationPanel({
  campaignId,
  actor,
  items,
  canUpdateActor,
  classes = [],
  catalog = [],
  trigger,
  onFocused,
  onApplied,
}: DndSpellPreparationPanelProps) {
  const actorSpells = items.filter((item) => ownedSpell(actor, item)).sort(compareSpells);
  const normalSpells = actorSpells.filter((item) => !outsideCapacity(item));
  const alwaysAvailableSpells = actorSpells.filter(outsideCapacity);
  const revisionMap = spellItemRevisionMap(actor, items);
  const revisionFingerprint = JSON.stringify(revisionMap);
  const [selectedSpellIds, setSelectedSpellIds] = useState(() => initialPreparedSpellIds(actor, items));
  const [additions, setAdditions] = useState<PendingSpell[]>([]);
  const [chosenTiming, setTiming] = useState<Dnd5eSrdSpellPreparationTiming>();
  const timing = chosenTiming ?? (classes.length === 1 ? classes[0]!.timing : storedPreparationTiming(actor));
  const [preview, setPreview] = useState<Dnd5eSrdSpellPreparationPreviewResponse>();
  const [appliedRevision, setAppliedRevision] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState<PendingOperation>();
  const [failure, setFailure] = useState("");
  const previewAttemptRef = useRef<MutationAttempt | null>(null);
  const applyAttemptRef = useRef<MutationAttempt | null>(null);
  const previewControllerRef = useRef<AbortController | null>(null);
  const activeActorIdRef = useRef<string | undefined>(actor.id);
  const panel = useRef<HTMLElement>(null);
  const review = useRef<HTMLDivElement>(null);
  const previewButton = useRef<HTMLButtonElement>(null);
  const focusAfterRender = useFocusAfterRender();

  useLayoutEffect(() => {
    if (!trigger) return;
    // Loadout can finish loading after the user moved on to another control.
    if (trigger.isConnected && (document.activeElement === trigger || document.activeElement === document.body) && panel.current) {
      panel.current.focus({ preventScroll: true });
      panel.current.scrollIntoView({ block: "start" });
    }
    onFocused?.();
  }, [trigger, onFocused]);

  useLayoutEffect(() => {
    activeActorIdRef.current = actor.id;
    return () => { activeActorIdRef.current = undefined; };
  }, [actor.id]);

  useLayoutEffect(() => {
    setSelectedSpellIds(initialPreparedSpellIds(actor, items));
    setAdditions([]);
    setTiming(undefined);
  }, [actor.id, revisionFingerprint]);

  useLayoutEffect(() => {
    invalidatePreview();
    setPending((operation) => operation === "apply" ? operation : undefined);
    return () => previewControllerRef.current?.abort();
  }, [actor.id, actor.updatedAt, revisionFingerprint, canUpdateActor]);

  function invalidatePreview(): void {
    previewControllerRef.current?.abort();
    previewControllerRef.current = null;
    setPreview(undefined);
    setConfirmed(false);
    setFailure("");
    previewAttemptRef.current = null;
    applyAttemptRef.current = null;
  }

  function setSpellSelected(itemId: string, selected: boolean): void {
    invalidatePreview();
    setAppliedRevision("");
    setSelectedSpellIds((current) => {
      const next = selected
        ? [...new Set([...current, itemId])]
        : current.filter((candidate) => candidate !== itemId);
      return next.sort();
    });
  }

  async function previewPreparation(): Promise<void> {
    if (!canUpdateActor || pending) return;
    const selected = [...selectedSpellIds].sort();
    const input = {
      expectedActorUpdatedAt: actor.updatedAt,
      expectedItemUpdatedAt: revisionMap,
      selectedSpellIds: selected,
      ...(additions.length ? { newClassSpells: additions.map(({ className, compendiumEntryId }) => ({ className, compendiumEntryId })) } : {}),
      timing,
    };
    const fingerprint = JSON.stringify(input);
    const attempt = previewAttemptRef.current?.fingerprint === fingerprint
      ? previewAttemptRef.current
      : { fingerprint, idempotencyKey: preparationIdempotencyKey("preview") };
    previewAttemptRef.current = attempt;
    previewControllerRef.current?.abort();
    const controller = new AbortController();
    previewControllerRef.current = controller;
    setPending("preview");
    setAppliedRevision("");
    setFailure("");
    setConfirmed(false);
    try {
      const result = await apiPost<Dnd5eSrdSpellPreparationPreviewResponse>(
        `${encodedSpellPreparationPath(campaignId, actor.systemId, actor.id)}/preview`,
        input,
        { idempotencyKey: attempt.idempotencyKey, signal: controller.signal }
      );
      if (controller.signal.aborted || previewControllerRef.current !== controller) return;
      if (document.activeElement === previewButton.current || document.activeElement === document.body) focusAfterRender(() => review.current);
      setPreview(result);
      applyAttemptRef.current = null;
    } catch (error) {
      if ((error as { name?: string }).name === "AbortError") return;
      if (controller.signal.aborted || previewControllerRef.current !== controller) return;
      setFailure(errorMessage(error));
    } finally {
      if (!controller.signal.aborted && previewControllerRef.current === controller) setPending(undefined);
    }
  }

  async function applyPreparation(): Promise<void> {
    if (!canUpdateActor || pending || !preview || preview.status !== "ready" || !confirmed) return;
    const operationActorId = actor.id;
    const fingerprint = JSON.stringify({ preparedPreviewKey: preview.preparedPreviewKey, actorUpdatedAt: preview.actorUpdatedAt, itemUpdatedAt: preview.itemUpdatedAt });
    const attempt = applyAttemptRef.current?.fingerprint === fingerprint
      ? applyAttemptRef.current
      : { fingerprint, idempotencyKey: preparationIdempotencyKey("apply") };
    applyAttemptRef.current = attempt;
    setPending("apply");
    setFailure("");
    try {
      const result = await apiPost<Dnd5eSrdSpellPreparationMutationResult>(
        `${encodedSpellPreparationPath(campaignId, actor.systemId, actor.id)}/apply`,
        {
          preparedPreviewKey: preview.preparedPreviewKey,
          expectedActorUpdatedAt: preview.actorUpdatedAt,
          expectedItemUpdatedAt: preview.itemUpdatedAt,
        },
        { idempotencyKey: attempt.idempotencyKey }
      );
      if (activeActorIdRef.current !== operationActorId) return;
      setAppliedRevision(result.actor.updatedAt);
      onApplied(result);
    } catch (error) {
      if (activeActorIdRef.current === operationActorId) setFailure(errorMessage(error));
    } finally {
      if (activeActorIdRef.current === operationActorId) setPending(undefined);
    }
  }

  return (
    <section ref={panel} tabIndex={-1} className="operator-section spell-preparation" aria-label="D&D spell preparation" aria-busy={pending !== undefined}>
      <div className="operator-heading">
        <div className="section-title"><WandSparkles size={15} aria-hidden="true" /> Prepare spells</div>
        <strong>{selectedSpellIds.length + additions.length} selected</strong>
      </div>
      <ClassCapacity classes={classes} additions={additions} selected={normalSpells.filter((item) => selectedSpellIds.includes(item.id))} />
      <small>{canUpdateActor
        ? "Choose when you earned the change. Preparing spells here won’t rest or level up your character."
        : "You can view these spells. Only an editor can change preparation."}</small>
      <fieldset disabled={!canUpdateActor || pending !== undefined}>
        <legend>Allowed change timing</legend>
        <label className="inline-check">
          <input
            type="radio"
            name={`spell-preparation-timing-${actor.id}`}
            value="long-rest"
            checked={timing === "long-rest"}
            onChange={() => { invalidatePreview(); setAppliedRevision(""); setTiming("long-rest"); }}
          />
          <span>Finished a Long Rest</span>
        </label>
        <label className="inline-check">
          <input
            type="radio"
            name={`spell-preparation-timing-${actor.id}`}
            value="class-level"
            checked={timing === "class-level"}
            onChange={() => { invalidatePreview(); setAppliedRevision(""); setTiming("class-level"); }}
          />
          <span>Gained a class level</span>
        </label>
      </fieldset>
      <fieldset disabled={!canUpdateActor || pending !== undefined}>
        <legend>Prepared choices</legend>
        {normalSpells.length === 0 ? (
          <small>No selectable spells on the sheet yet.</small>
        ) : normalSpells.map((item) => (
          <label className="inline-check" key={item.id}>
            <input
              type="checkbox"
              aria-label={spellSource(item) ? item.name + " · " + spellSource(item) : item.name}
              checked={selectedSpellIds.includes(item.id)}
              onChange={(event) => setSpellSelected(item.id, event.currentTarget.checked)}
            />
            <span>{item.name}<small>{[spellSource(item), spellLevelLabel(item), item.data.ritual === true ? "Ritual" : ""].filter(Boolean).join(" · ")}</small></span>
          </label>
        ))}
        {canUpdateActor && <LongRestChoices actor={actor} classes={classes} catalog={catalog} spells={actorSpells}
          additions={additions} allowed={timing === "long-rest"}
          onChange={(next) => { invalidatePreview(); setAppliedRevision(""); setAdditions(next); }} />}
      </fieldset>
      {alwaysAvailableSpells.length > 0 && (
        <details>
          <summary>{alwaysAvailableSpells.length} outside capacity</summary>
          {alwaysAvailableSpells.map((item) =>
            <small key={item.id}>{item.name} · {futureSpell(actor, item) ? "Unlocks at level " + futureSpell(actor, item) : item.data.homebrewAbility ? "Ability" : item.data.level === 0 ? "Cantrip" : "Always prepared"}</small>)}
        </details>
      )}
      <div className="button-row">
        <button ref={previewButton} className="ghost-button" type="button" disabled={!canUpdateActor || pending !== undefined} onClick={() => void previewPreparation()}>
          <Eye size={14} aria-hidden="true" /> {pending === "preview" ? "Previewing..." : "Preview preparation"}
        </button>
      </div>
      {appliedRevision === actor.updatedAt && <strong role="status">Prepared spells updated.</strong>}
      {failure && <div className="import-status" role="alert"><strong>Spell preparation failed</strong><span>{failure}</span></div>}
      {preview && (
        <div ref={review} tabIndex={-1} className="asset-pressure-list" role="region" aria-label="Spell preparation review">
          <div className="admin-meta">
            <span>{preview.requiredTiming === "long-rest" ? "Long Rest" : preview.requiredTiming === "class-level" ? "Class level" : "Manual review"}</span>
            {preview.capacity && <span>{preview.capacity.selected} / {preview.capacity.limit} selected</span>}
            {preview.capacity && <span>{preview.capacity.alwaysPrepared} always prepared</span>}
            {preview.capacity?.classes?.map((entry) => <span key={entry.className}>{entry.className} · {entry.selected} / {entry.limit}</span>)}
          </div>
          {preview.blockers.length > 0 && (
            <div className="import-status" role="alert">
              <strong><AlertTriangle size={14} aria-hidden="true" /> Blockers</strong>
              <ul>{preview.blockers.map((blocker, index) => <li key={`${blocker.code}:${blocker.itemId ?? index}`}>{blocker.message}</li>)}</ul>
            </div>
          )}
          <div>
            <strong>Exact changes</strong>
            {preview.changes.length === 0 ? (
              <div className="admin-meta">No item preparation flags will change.</div>
            ) : (
              <ul>
                {preview.changes.map((change) => {
                  const item = actorSpells.find((spell) => spell.id === change.itemId);
                  const source = change.grant?.className ?? (item && spellSource(item));
                  return <li key={change.itemId}>
                    {change.grant ? "Add and prepare" : change.toPrepared ? "Prepare" : "Unprepare"} {change.name}
                    {source && " · " + source}
                  </li>;
                })}
              </ul>
            )}
          </div>
          {preview.warnings.map((warning) => <div className="admin-meta" key={warning}>{warning}</div>)}
          <label className="inline-check">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={preview.status !== "ready" || !preview.changes.length || pending !== undefined}
              onChange={(event) => setConfirmed(event.currentTarget.checked)}
            />
            <span>I reviewed the timing, capacity, blockers, and exact changes.</span>
          </label>
          <button
            className="primary-button"
            type="button"
            disabled={!canUpdateActor || preview.status !== "ready" || !preview.changes.length || !confirmed || pending !== undefined}
            onClick={() => void applyPreparation()}
          >
            <Check size={14} aria-hidden="true" /> {pending === "apply" ? "Applying..." : "Apply prepared spells"}
          </button>
        </div>
      )}
    </section>
  );
}
