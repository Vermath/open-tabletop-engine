import type { Actor, ChatMessage, DiceRoll, Token } from "@open-tabletop/core";
import { ShieldCheck, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { verifyDiceRoll, type Snapshot } from "./api.js";
import type { EndConcentration } from "./concentration-review.js";
import { editableDamageActor, publicDamageRoll, verifiedDamageTotal, type RollTotal } from "./damage-prefill.js";
import { DeferredPanel, deferredPanelImporters, LazyTypedDamageCard } from "./deferred-panels.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import type { TypedDamageApplyResult } from "./typed-damage-card.js";
import type { DamageScope } from "./typed-damage-plan.js";
import "./roll-damage.css";

interface Callbacks {
  onApplied(result: TypedDamageApplyResult): void;
  onEndConcentration: EndConcentration;
}

interface Options extends Callbacks {
  enabled: boolean;
  campaignId: string;
  currentUserId: string;
  sceneId?: string;
  sessionTransportEpoch: number;
  snapshot: Pick<Snapshot, "session" | "members" | "actors" | "chat" | "rolls">;
  tokens: readonly Token[];
  concealedRollIds: ReadonlySet<string>;
}

interface Selection {
  scope: string;
  messageId: string;
  messageRevision: string;
  rollId: string;
  rollRevision: string;
  authorId: string;
  formula: string;
  total: number;
  anchor: string;
}

/** Recheck the live projection before displaying anything, including while a
 * preview or confirmation is open. The roll and choice of figures stay local. */
export function activeDamageRoll(selection: Selection, scope: string, snapshot: Pick<Snapshot, "chat" | "rolls">, concealed: ReadonlySet<string>, campaignId: string) {
  if (selection.scope !== scope) return;
  const message = snapshot.chat.find(({ id }) => id === selection.messageId);
  const roll = snapshot.rolls.find(({ id }) => id === selection.rollId);
  if (!message || !roll || selection.messageRevision !== message.updatedAt || selection.rollRevision !== roll.updatedAt ||
      selection.authorId !== roll.userId || selection.formula !== roll.formula || selection.total !== roll.total ||
      !publicDamageRoll(campaignId, message, roll, concealed.has(roll.id))) return;
  return roll;
}

export function useRollDamage(options: Options) {
  const { enabled, campaignId, currentUserId, sceneId, sessionTransportEpoch, snapshot, tokens, concealedRollIds } = options;
  const member = enabled && snapshot.session?.user.id === currentUserId
    ? snapshot.members.find((candidate) => candidate.active && candidate.userId === currentUserId &&
      candidate.user.id === currentUserId && candidate.campaignId === campaignId) : undefined;
  const permissions = member?.permissions;
  const allowed = permissions?.includes("chat.read") && permissions.includes("actor.read");
  const manageAll = Boolean(permissions?.includes("actor.update"));
  const manageOwned = Boolean(permissions?.includes("actor.updateOwned"));
  const scope = JSON.stringify([campaignId, currentUserId, sessionTransportEpoch, sceneId, manageAll, manageOwned, permissions?.includes("actor.readPrivate")]);
  const actors = useMemo(() => allowed && permissions ? snapshot.actors.filter((actor) =>
    editableDamageActor(actor, campaignId, currentUserId, permissions)) : [],
    [allowed, snapshot.actors, campaignId, currentUserId, permissions]);
  const [selection, setSelection] = useState<Selection>();
  const roll = selection && activeDamageRoll(selection, scope, snapshot, concealedRollIds, campaignId);
  // The card needs a stable sheet to build the eligible roster. A chat draft
  // starts with no recipients, even if one person is currently selected.
  const anchor = selection && actors.find(({ id }) => id === selection.anchor);
  const active = Boolean(roll && anchor);
  useEffect(() => {
    if (selection && !active) setSelection(undefined);
  }, [selection, active]);

  function open(message: ChatMessage, source: DiceRoll) {
    const first = actors[0];
    if (!first || !publicDamageRoll(campaignId, message, source, concealedRollIds.has(source.id))) return;
    // Fetch the editor while the dialog verifies the roll. The panel handles load errors.
    void deferredPanelImporters.typedDamage().catch(() => undefined);
    setSelection({
      scope, anchor: first.id, messageId: message.id, messageRevision: message.updatedAt, rollId: source.id,
      rollRevision: source.updatedAt, authorId: source.userId, formula: source.formula, total: source.total
    });
  }

  return {
    open: actors.length ? open : undefined,
    dialog: roll && anchor && <RollDamageDialog key={roll.id} roll={roll} anchor={anchor} actors={actors}
      scope={{ viewerId: currentUserId, sceneId, tokens, manageAll }}
      onApplied={options.onApplied} onEndConcentration={options.onEndConcentration} close={() => setSelection(undefined)} />
  };
}

function RollDamageDialog({ roll, anchor, actors, scope, onApplied, onEndConcentration, close }: Callbacks & {
  roll: DiceRoll; anchor: Actor; actors: Actor[]; scope: DamageScope; close(): void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const [pending, setPending] = useState(false);
  const dialog = useModalAccessibility<HTMLDivElement>(() => { if (!pending) close(); }, { initialFocusRef: title });
  const [result, setResult] = useState<RollTotal | "failed">();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    verifyDiceRoll(roll.campaignId, roll.id, controller.signal).then((verification) => {
      if (!controller.signal.aborted) setResult(verifiedDamageTotal(roll, verification) ?? "failed");
    }).catch(() => {
      if (!controller.signal.aborted) setResult("failed");
    });
    return () => controller.abort();
    // The parent unmounts a changed receipt. An unrelated snapshot can replace
    // the roll object without changing its identity or its recorded result.
  }, [roll.id, roll.campaignId, roll.updatedAt, attempt]);

  return <div className="modal-backdrop">
    <div className="modal-dialog roll-damage-dialog" role="dialog" aria-modal="true" aria-labelledby="roll-damage-title" ref={dialog}>
      <header>
        <div>
          <span className="section-title">D&amp;D · Public roll</span>
          <h2 id="roll-damage-title" tabIndex={-1} ref={title}>Damage from chat</h2>
        </div>
        <button className="icon-button" type="button" aria-label="Close damage from chat" disabled={pending} onClick={close}><X size={19} /></button>
      </header>
      {!result ? <p role="status">Checking the recorded total…</p> : result === "failed" ? <>
        <p role="alert">The server could not verify this total. No damage was applied.</p>
        <button className="ghost-button" type="button" onClick={() => setAttempt((count) => count + 1)}>Check again</button>
      </> : <>
        <div className="roll-damage-receipt" role="status">
          <ShieldCheck size={18} aria-hidden="true" /> Replay matched <strong>{result.formula} = {result.amount}</strong>
        </div>
        <p>Use this total without rolling again. Choose the damage type and recipients, then review the HP changes.</p>
        <DeferredPanel label="damage editor">
          <LazyTypedDamageCard campaignId={roll.campaignId} actor={anchor} actors={actors} scope={scope} canApply
            prefill={result} onPendingChange={setPending} onEndConcentration={onEndConcentration}
            onApplied={(change) => { onApplied(change); close(); }} />
        </DeferredPanel>
      </>}
    </div>
  </div>;
}
