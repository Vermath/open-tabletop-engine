import type { AreaSpell, AreaSpellReceipt } from "@open-tabletop/api-contracts";
import { WandSparkles, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError, apiPost, getSessionTransportEpoch } from "../api.js";
import { browserUuid } from "../browser-uuid.js";
import { errorMessage } from "../sheet-format.js";
import { SpellAim } from "./aim.js";
import { pendingReactions, type SpellLaunch } from "./launcher.js";
import { SpellOutcome } from "./outcome.js";
import { SpellInvitations } from "./reactions.js";
import { SpellReview } from "./review.js";
import type { CastTable, SendSpell } from "./types.js";
import "./spell.css";

interface Props {
  table: CastTable;
  pending: AreaSpell[];
  launch?: SpellLaunch;
  close(): void;
}

export default function AreaSpellDialog({ table, pending, launch, close }: Props) {
  const { seat, snapshot } = table;
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController>(null);
  const retry = useRef<{ identity: string; key: string }>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ receipt: AreaSpellReceipt; entry?: AreaSpell }>();
  const [selected, select] = useState(() => launch
    ? pending.find(row => row.mine)?.id : (pending.find(row => pendingReactions(row)) ?? pending[0])?.id);
  const entry = selected && pending.find(row => row.id === selected) || undefined;
  const name = (actorId: string) => snapshot.actors.find(row => row.id === actorId && row.campaignId === seat.campaignId)?.name ?? "Character";
  const aiming = !selected && launch;
  const label = (row: AreaSpell) => row.review ? row.spellName + " · " + name(row.review.casterId) : row.spellName ?? "Spell reaction";

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      request.current?.abort();
      element?.close();
    };
  }, []);

  async function send(command: SendSpell, accepted?: () => void) {
    if (request.current) return;
    const epoch = getSessionTransportEpoch();
    const controller = new AbortController();
    request.current = controller;
    const current = () => !controller.signal.aborted && epoch === getSessionTransportEpoch();
    setBusy(true);
    setError("");
    try {
      const body = { ...command, expectedUserId: seat.userId };
      const identity = JSON.stringify(body);
      if (retry.current?.identity !== identity) retry.current = { identity, key: "area-spell:" + browserUuid() };
      const path = "/api/v1/campaigns/" + encodeURIComponent(seat.campaignId) + "/area-spells";
      const receipt = await apiPost<AreaSpellReceipt>(path, body, { idempotencyKey: retry.current.key, signal: controller.signal });
      if (!current()) return;
      retry.current = undefined;
      accepted?.();
      select(receipt.id);
      if (receipt.undo) table.onUndo(receipt.undo);
      if (receipt.status === "applied" || receipt.status === "countered" || receipt.status === "cancelled") {
        setDone({ receipt, entry });
      }
      try { await table.refresh(); }
      catch { if (current()) setError("Saved. Reopen the table to refresh the results."); }
    } catch (cause) {
      if (!current()) return;
      setError(errorMessage(cause));
      if (cause instanceof ApiError && [403, 404, 409].includes(cause.status)) {
        await table.refresh().catch(() => undefined);
      }
    } finally {
      request.current = null;
      if (current()) setBusy(false);
    }
  }

  return createPortal(<dialog ref={dialog} className="spell-dialog" aria-label="Area spells" aria-modal="true"
    onCancel={event => { event.preventDefault(); close(); }} onKeyDown={event => event.stopPropagation()}>
    <header>
      <WandSparkles size={20} aria-hidden="true" />
      <h2>{done ? "Spell result" : aiming ? "Aim an area spell" : "Area spells"}</h2>
      {!aiming && !done && (pending.length > 1 || !entry && pending.length > 0) &&
        <select aria-label="Pending area spell" value={selected ?? ""} disabled={busy} onChange={event => {
          select(event.target.value);
          setError("");
        }}>
          {!entry && <option value={selected ?? ""}>Choose a spell</option>}
          {pending.map(row => <option key={row.id} value={row.id}>{label(row)}</option>)}
        </select>}
      <button className="icon-button" type="button" aria-label="Close area spells" onClick={close}><X size={17} /></button>
    </header>
    {error && <p role="alert">{error}</p>}
    {busy && <span className="sr-only" role="status">Updating this spell</span>}
    {done ? <div className="spell-page">
      {done.receipt.result && done.entry?.review ? <>
        <h3><bdi>{label(done.entry)}</bdi></h3>
        <SpellOutcome review={done.entry.review} result={done.receipt.result} applied name={name} />
        <small>Results recorded. {done.receipt.undo && "Undo is available from the tabletop."}</small>
      </> : <p>Spell cancelled. No resources spent.</p>}
      <button type="button" className="primary-button" onClick={close}>Back to table</button>
    </div>
    : aiming ? <SpellAim launch={aiming} table={table} send={send} busy={busy} />
    : entry?.review ? <SpellReview key={entry.id + (entry.stage === "rolled" ? entry.updatedAt : "")}
      entry={entry} review={entry.review} name={name} table={table} send={send} busy={busy} />
    : entry ? <div className="spell-page"><SpellInvitations key={entry.id} name={name} entry={entry} send={send} busy={busy} /></div>
    : <p role="status">{busy ? "Checking the spell…" : "This request is closed or no longer available. If resolved, check Chat for your receipt."}</p>}
  </dialog>, document.body);
}
