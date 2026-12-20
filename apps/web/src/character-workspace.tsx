import type {
  CharacterAdvancementEntry, CharacterAdvancementHistory, CharacterChangeReceipt, CharacterDuplicatePreview, DuplicateCharacter, UndoCharacterAdvancement,
} from "@open-tabletop/api-contracts";
import { ArrowRight, Check, Copy, Printer, Undo2, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError, apiGet, apiPost } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import { CharacterPrintSheet } from "./character-print-sheet.js";
import type { CharacterChangeActions, CharacterTool, PrivateCharacterSheet } from "./character-tools.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { errorMessage, formatDateTime } from "./browser-output.js";
import "./character-workspace.css";

type Workspace = PrivateCharacterSheet & CharacterChangeActions & { tool: CharacterTool; onClose(): void };
type Review = CharacterAdvancementHistory | CharacterDuplicatePreview;
type Command = { endpoint: string; body: UndoCharacterAdvancement | DuplicateCharacter; key: string };

function Entry({ entry }: { entry: CharacterAdvancementEntry }) {
  return (
    <article className="character-entry">
      <header>
        <h3>{entry.title}</h3>
        <time dateTime={entry.recordedAt}>{formatDateTime(entry.recordedAt)}</time>
      </header>
      {entry.undoneAt && <p>Undone {formatDateTime(entry.undoneAt)}</p>}
      {entry.fromArchive && <p>From a campaign archive</p>}
      {entry.choices.length > 0 && <ul>{entry.choices.map((value, i) => <li key={i}>{value}</li>)}</ul>}
      {!!entry.changes.length && <dl>
        {entry.changes.map(({ label, before, after }, i) => <div key={i}>
          <dt>{label}</dt>
          <dd><span>{before}</span><ArrowRight size={15} aria-label="to" /><strong>{after}</strong></dd>
        </div>)}
      </dl>}
      {entry.addedSpells.length > 0 && <p><strong>New spells</strong> · {entry.addedSpells.join(", ")}</p>}
      {entry.updatedSpells.length > 0 && <p><strong>Updated spells</strong> · {entry.updatedSpells.join(", ")}</p>}
    </article>
  );
}

export function CharacterTimeline({ history, onUndo }: { history: CharacterAdvancementHistory; onUndo?(body: UndoCharacterAdvancement): void }) {
  const [confirmId, setConfirmId] = useState<string>();
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirmId) {
      keep.current?.focus();
      keep.current?.scrollIntoView({ block: "nearest" });
    }
  }, [confirmId]);
  const [latest, ...older] = history.entries;
  const { undo } = history;
  if (!latest) return <p>No level changes recorded. New advancements will appear here.</p>;
  return <>
    <Entry entry={latest} />
    {undo && latest.id === undo.entryId && onUndo && (confirmId !== latest.id
      ? <button type="button" className="ghost-button" onClick={() => setConfirmId(latest.id)}>
        <Undo2 aria-hidden="true" size={16} /> Undo last advancement
      </button>
      : <section className="character-confirm" aria-label="Confirm advancement undo">
        <h3>Reverse {latest.title}?</h3>
        <p>This restores the previous sheet and spell choices for everyone with access. Newly learned spells from this step are removed. This entry stays in the history.</p>
        <div className="admin-actions">
          <button ref={keep} className="ghost-button" type="button" onClick={() => setConfirmId(undefined)}>Keep advancement</button>
          <button className="primary-button" type="button" onClick={() => onUndo(undo)}>Confirm undo</button>
        </div>
      </section>)}
    {history.undoUnavailable && <p>{history.undoUnavailable}</p>}
    {older.map((entry) => <Entry key={entry.id} entry={entry} />)}
    {history.olderCount > 0 && <p>Showing the last {history.entries.length} entries. {history.olderCount} older {history.olderCount === 1 ? "entry was" : "entries were"} retired.</p>}
  </>;
}

function CopyReview({ review, name, setName, onCopy }: {
  review: CharacterDuplicatePreview; name: string; setName(value: string): void; onCopy(body: DuplicateCharacter): void;
}) {
  const nextName = name.trim();
  const same = nextName.toLowerCase() === review.sourceName.trim().toLowerCase();
  return <>
    <p>Start with {review.sourceName}’s current sheet, including character data and {review.itemCount} linked {review.itemCount === 1 ? "item" : "items"}.</p>
    <p>You own the new character in this campaign. Tokens, sharing, invitations and level history stay with the original.</p>
    {review.warnings.map((message) => <p key={message}>{message}</p>)}
    <label>New character name
      <input type="text" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
    </label>
    {same && <p>Choose a different name so you can tell them apart.</p>}
    <button type="button" className="primary-button" disabled={!nextName || same} onClick={() => onCopy({
      name: nextName, expectedUpdatedAt: review.expectedUpdatedAt, reviewHash: review.reviewHash,
    })}><Copy size={15} aria-hidden="true" /> Create independent copy</button>
  </>;
}

function CharacterOperation({ actor, items, tool, onCharacterChange, onShowCharacter, onClose }: Workspace) {
  const base = "/api/v1/campaigns/" + encodeURIComponent(actor.campaignId) + "/systems/" + encodeURIComponent(actor.systemId) + "/actors/" + encodeURIComponent(actor.id);
  const copy = tool === "duplicate";
  const path = base + (copy ? "/duplicate" : "/advancement/history");
  const current = JSON.stringify([actor.updatedAt, ...items.map((item) => [item.id, item.updatedAt])]);
  const [revision, setRevision] = useState(current);
  const [generation, setGeneration] = useState(0);
  const [review, setReview] = useState<Review>();
  const [name, setName] = useState(() => actor.name.slice(0, 110).trimEnd() + " (copy)");
  const [receipt, setReceipt] = useState<CharacterChangeReceipt>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Command>();
  const live = useRef(false);

  useEffect(() => {
    live.current = true;
    const controller = new AbortController();
    apiGet<Review>(path, { signal: controller.signal }).then((value) => {
      if (!controller.signal.aborted) setReview(value);
    }).catch((cause) => { if (!controller.signal.aborted) setError(errorMessage(cause)); });
    return () => { live.current = false; controller.abort(); };
  }, [path, generation]);

  // A received write is final even if the next snapshot fails. Only retry
  // the read in that case. An unknown outcome keeps its exact original key.
  async function refresh(completed: boolean) {
    setPending(true);
    setError("");
    try {
      await onCharacterChange?.();
      if (!completed && live.current) {
        setReview(undefined);
        setRevision(current);
        setGeneration((value) => value + 1);
      }
    } catch (cause) {
      if (live.current) setError("Could not refresh the table. " + errorMessage(cause));
    } finally { if (live.current) setPending(false); }
  }

  async function send(command: Command) {
    if (pending || receipt) return;
    setPending(true);
    setRetry(undefined);
    setError("");
    try {
      const result = await apiPost<CharacterChangeReceipt>(command.endpoint, command.body, { idempotencyKey: command.key });
      if (!live.current) return;
      setReceipt(result);
      await refresh(true);
    } catch (cause) {
      if (!live.current) return;
      if (!(cause instanceof ApiError) || cause.status >= 500) setRetry(command);
      setError(errorMessage(cause));
      setPending(false);
    }
  }

  const write = (body: Command["body"]) => void send({
    endpoint: base + (copy ? "/duplicate" : "/advancement/undo"), body, key: browserUuid(),
  });
  const reviewedRevision = review && ("reviewHash" in review ? review.expectedUpdatedAt : review.undo?.expectedUpdatedAt);
  const stale = revision !== current || (reviewedRevision && actor.updatedAt !== reviewedRevision);

  return <>
    {receipt && <p role="status" className="character-receipt"><Check aria-hidden="true" size={18} />
      {copy ? name.trim() + " was created." : "Advancement undone. The previous sheet has been restored."}
    </p>}
    {pending ? <p role={receipt ? undefined : "status"}>{receipt ? "Refreshing the table…" : "Checking the table…"}</p>
      : error ? <>
        <p role="alert">{error}</p>
        {retry ? <>
          <p>The host may have saved this change. Retry the same request to check. If you close this window, check the sheet and Party before trying again.</p>
          <button className="ghost-button" type="button" onClick={() => void send(retry)}>Retry request</button>
        </> : <button className="ghost-button" type="button" onClick={() => void refresh(Boolean(receipt))}>
          {receipt ? "Refresh table" : "Review again"}
        </button>}
      </> : receipt ? copy && onShowCharacter && (
        <button className="primary-button" type="button" onClick={() => { onClose(); onShowCharacter(receipt.actorId); }}>Open copy</button>
      ) : stale ? <>
        <p role="alert">The character or its items changed. Review the current sheet before continuing.</p>
        <button className="ghost-button" type="button" onClick={() => void refresh(false)}>Review again</button>
      </> : !review ? <p role="status">Reading the private sheet…</p>
      : "reviewHash" in review ? <CopyReview review={review} name={name} setName={setName} onCopy={write} />
      : <CharacterTimeline history={review} onUndo={onCharacterChange && write} />}
  </>;
}

const headings = { history: "Level history", duplicate: "Duplicate character", print: "Print character sheet" };

export default function CharacterWorkspace(props: Workspace) {
  const id = useId();
  const ref = useModalAccessibility<HTMLDivElement>(props.onClose);
  const print = props.tool === "print";
  const ready = props.sheet && (!props.sheet.actorUpdatedAt || props.sheet.actorUpdatedAt === props.actor.updatedAt);
  return createPortal(
    <div className="modal-backdrop character-workspace" data-sheet-print={print && ready ? "" : undefined}>
      <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby={id} ref={ref} tabIndex={-1}>
        <header className="character-commands">
          <div><h2 id={id}>{headings[props.tool]}</h2><p>{props.actor.name}</p></div>
          {print && <button className="primary-button" type="button" disabled={!ready} onClick={() => window.print()}>
            <Printer size={15} aria-hidden="true" /> Print or save PDF
          </button>}
          <button className="icon-button" aria-label="Close character tools" type="button" onClick={props.onClose}><X size={18} /></button>
        </header>
        <div className="character-contents">
          {print ? ready ? <CharacterPrintSheet {...props} /> : <p role="status">Waiting for the current sheet…</p>
            : <CharacterOperation {...props} />}
        </div>
      </div>
    </div>,
    document.body,
  );
}
