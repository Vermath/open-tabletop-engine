import { CloudOff, LoaderCircle, Send, X } from "lucide-react";
import { useRef, useSyncExternalStore } from "react";
import { whisperNames } from "./chat-recipient.js";
import type { TableOutbox } from "./table-outbox.js";
import "./table-outbox.css";

export function TableOutboxStatus({ outbox, memberNames }: { outbox: TableOutbox; memberNames: ReadonlyMap<string, string> }) {
  const { items, legacyCount, offline, error, persisted, sending, direct } = useSyncExternalStore(outbox.subscribe, outbox.snapshot, outbox.snapshot);
  const dialog = useRef<HTMLDialogElement>(null);
  if ((!items.length && !offline) || (direct && items.length === 1)) return null;
  const first = items[0];
  const review = !sending && (legacyCount || first?.reviewRequired || error);
  const label = review ? "Needs review" : items.length ? `${items.length} queued${persisted ? "" : " · Keep page open"}` : "Offline";
  return <>
    <button className="ghost-button small table-outbox-button" type="button" aria-haspopup="dialog"
      aria-label={`Outbox · ${label}`} title="View queued rolls and messages" onClick={() => dialog.current?.showModal()}>
      {sending ? <LoaderCircle size={14} /> : offline ? <CloudOff size={14} /> : <Send size={14} />}
      <span aria-live="polite">{label}</span>
    </button>
    <dialog ref={dialog} aria-label="Table outbox" className="table-outbox">
      <header><h2>Outbox</h2><button className="icon-button" type="button" aria-label="Close outbox" onClick={() => dialog.current?.close()}><X size={16} /></button></header>
      <p>{offline ? "You’re offline. " : ""}{review ? "Sending is paused." : "Queued actions send in order when you reconnect."} The server rolls the dice when it receives your request.</p>
      <small>{persisted ? "Keep this tab open. Signing out clears its outbox." : "Some actions are only in memory. Keep this page open until everything is sent."}</small>
      {legacyCount > 0 && <p role="alert">An earlier version saved actions for this account without a seat. Check the first action and its audience before sending it from this seat. Review each older action separately.</p>}
      {!legacyCount && first?.reviewRequired && !sending && !error &&
        <p role="alert">A previous attempt stopped. Check the first action and its audience before retrying.</p>}
      {error && <p role="alert" className="creator-error">{error}</p>}
      <ol aria-label="Queued actions">
        {items.map((item, i) => (
          <li key={item.idempotencyKey}>
            <div>
              <small>{i < legacyCount && "Check seat · "}{item.kind === "roll" ? "Roll" : item.data.inlineRoll ? "Inline roll" : "Message"}
                {item.kind === "chat" && item.data.speakAs && " as character"} · {item.data.visibility === "public" ? "Everyone" : item.data.visibility === "whisper" ? "Whisper" : "GM only"} · {new Date(item.queuedAt).toLocaleTimeString()}</small>
              {item.kind === "chat" && item.data.visibility === "whisper" &&
                <p>To {whisperNames(item.data.recipientUserIds, memberNames)} · Moderators can read</p>}
              {item.kind === "chat" && item.data.speakAs && <p>Character ID · {item.data.speakAs.actorId}</p>}
              {item.kind === "roll" && item.data.label && <small>{item.data.label}</small>}
              <p>{item.kind === "roll" ? item.data.formula : item.data.body}</p>
            </div>
            <button className="ghost-button small" type="button" disabled={sending === item.idempotencyKey}
              aria-label={`Remove queued action ${i + 1}`} onClick={() => outbox.discard(item.idempotencyKey)}>Remove</button>
          </li>
        ))}
      </ol>
      {!items.length ? <p>No pending actions.</p> : <>
        <small>Removing an action stops retries. It cannot recall an action already received by the server.</small>
        <button className="primary-button" type="button" disabled={offline || !!sending} onClick={() => void outbox.retry(first)}>
          {sending ? "Sending…" : legacyCount ? "Send first from this seat" : review ? "Retry first action" : "Retry now"}
        </button>
      </>}
    </dialog>
  </>;
}
