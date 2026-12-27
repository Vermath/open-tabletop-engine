import { browserUuid } from "./browser-uuid.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/alegreya/wght.css";
import "@fontsource-variable/figtree/wght.css";
import "./design-tokens.css";
import "./offline.css";
import { NotebookEditor } from "./personal-notebook-editor.js";
import { forgetOfflineNotebook, offlineNotebookOwner, readOfflineNotebook } from "./offline-notebook.js";
import { canQueueFromSheet, clearOfflineSheet, readOfflineSheet, type OfflineSheet } from "./offline-sheet.js";
import { useFocusAfterRender } from "./use-focus-after-render.js";
import { openOutbox, outboxLimit, type OutboundAction, type PendingPost } from "./table-outbox-store.js";
import { Wordmark } from "./wordmark.js";
import { restoreUiTheme } from "./ui-theme.js";
import { readOfflineTextSize, useTextSize } from "./text-size-state.js";

function OfflineApp() {
  const [card, setCard] = useState(readOfflineSheet);
  const [notebook, setNotebook] = useState(readOfflineNotebook);
  const [editing, setEditing] = useState<{ key: string; removed?: boolean }>();
  const closeEditor = useCallback(() => setEditing(undefined), []);
  const [online, setOnline] = useState(navigator.onLine);
  const [size, setSize] = useState(readOfflineTextSize);
  useTextSize(size);
  const [queued, setQueued] = useState(0);
  const [error, setError] = useState("");
  const [sheetError, setSheetError] = useState(false);
  const waiting = useRef<HTMLHeadingElement>(null);
  const returnLink = useRef<HTMLAnchorElement>(null);
  const focusNext = useFocusAfterRender();
  const refresh = useCallback((event?: Event) => {
    setCard(readOfflineSheet());
    setOnline(navigator.onLine);
    setSize(readOfflineTextSize());
    restoreUiTheme();
    const key = readOfflineNotebook();
    setNotebook(key);
    setEditing(active => {
      if (!active) return;
      const owner = offlineNotebookOwner(active.key, event instanceof StorageEvent ? event : undefined);
      if (owner === "revoked") return;
      // Recovery never reattaches the previous editor, even if storage access returns.
      if (active.removed || (owner === "active" && active.key === key)) return active;
      return { ...active, removed: true };
    });
  }, []);
  useEffect(() => {
    const events = ["online", "offline", "storage", "pageshow"];
    events.forEach(name => window.addEventListener(name, refresh));
    return () => events.forEach(name => window.removeEventListener(name, refresh));
  }, [refresh]);
  return (
    <>
    <main>
      <header>
        <div><Wordmark /><span role="status">{online ? "Local copy" : "Offline"}{card && !card.outboxPaused && queued > 0 && <> · <a className="count" href="#pending">{queued} queued</a></>}</span></div>
        <a ref={returnLink} href="/">{online ? "Return to table" : "Try again"}</a>
      </header>
      {notebook && <section className="offline-notes" aria-label="Offline notebook">
        <button type="button" onClick={() => {
          const key = readOfflineNotebook();
          setNotebook(key);
          if (notebook === key) setEditing({ key });
        }}>My notes</button>
        <button type="button" onClick={() => {
          const removed = forgetOfflineNotebook(notebook);
          setError(removed ? "" : "Couldn’t remove the shortcut. Check your browser’s storage.");
          setNotebook(readOfflineNotebook());
          if (removed) focusNext(() => waiting.current ?? returnLink.current);
        }}>Remove shortcut</button>
        <p>Writing stays on this device. Removing the shortcut leaves your notes intact.</p>
      </section>}
      {error && <p role="alert">{error}</p>}
      {card ? <>
        {/* An update to this same seat keeps unfinished text. Legacy sheets
            have no seat identity, so continue to isolate their revisions. */}
        <Character key={JSON.stringify([card.userId, card.campaignId, card.outboxSeat ?? card.savedAt, card.actorId])} card={card} onCount={setQueued} />
        <footer>
          <span>Copy unfinished text first. Removing the sheet leaves queued actions in this tab.</span>
          <button type="button" onClick={() => {
            if (!clearOfflineSheet(card)) return setSheetError(true);
            setSheetError(false);
            setCard(undefined);
            focusNext(() => waiting.current);
          }}>Remove offline sheet</button>
          {sheetError && <p role="alert">Couldn’t remove this copy. It changed or the browser blocked storage. Finish any message, then reopen the sheet to review it.</p>}
        </footer>
      </> : <section>
        <h1 ref={waiting} tabIndex={-1}>Waiting for the table</h1>
        <p>Keep this tab open for any unsent messages and rolls. Return to the table when your connection is back.</p>
        <p>For next time, open your character’s Stats tab and choose <b>Offline sheet</b> to save a personal copy.</p>
      </section>}
    </main>
    {editing && <NotebookEditor key={editing.key} storageKey={editing.key} shortcutRemoved={editing.removed}
      onOfflineAccessLost={refresh} close={closeEditor} />}
    </>
  );
}

function Character({ card, onCount }: { card: OfflineSheet; onCount(n: number): void }) {
  const { userId, campaignId, outboxSeat } = card;
  // A page restored with Back may still show actions already sent by the
  // live table. Compare against the queue we displayed, even after restore.
  const [outbox, setOutbox] = useState(() => canQueueFromSheet(card) ? openOutbox(campaignId, userId, outboxSeat) : undefined);
  const paused = card.outboxPaused || !outbox;
  const [items, setItems] = useState(outbox?.initial ?? []);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [filter, setFilter] = useState("");
  // A sheet first opened while paused can be refreshed by the same seat.
  // Never re-read an already open outbox over an unreviewed change.
  useEffect(() => {
    if (outbox || !canQueueFromSheet(card)) return;
    const copy = openOutbox(campaignId, userId, outboxSeat);
    setOutbox(copy);
    setItems(copy.initial);
  }, [card, outbox]);
  useEffect(() => onCount(paused ? 0 : items.length), [onCount, items.length, paused]);
  function save(posts: PendingPost[]) {
    if (!outbox || !canQueueFromSheet(card)) {
      setError("The saved sheet changed or could not be read. Copy unfinished text before reopening it.");
      return false;
    }
    if (posts.length > outboxLimit) {
      setError("Outbox full. Remove a queued action or reconnect before sending.");
      return false;
    }
    if (!outbox.write(posts)) {
      setError("The saved outbox changed or storage is blocked. Copy unfinished text before reopening the sheet.");
      return false;
    }
    setItems(posts);
    setError("");
    return true;
  }
  function queue(action: OutboundAction) {
    return save([...items, {
      ...action, userId, queuedAt: Date.now(), idempotencyKey: "append:" + action.kind + ":" + browserUuid()
    }]);
  }
  const filtered = card.rolls.filter(roll => roll.label.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <>
      <section>
        <h1>{card.name}</h1>
        <p>Saved {new Date(card.savedAt).toLocaleString()} · Read only</p>
        <dl>{card.vitals.map(({ label, value }, i) => <div key={i}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        {card.tags.length > 0 && <p className="tags">{card.tags.map((tag, i) => <span key={i}>{tag}</span>)}</p>}
      </section>
      {paused ? <section aria-labelledby="pending">
        <h2 id="pending">Outbox paused</h2>
        <p role="status">Your campaign seat changed. When online, update the offline sheet in Stats to queue new actions. Any earlier actions stay in this tab for the original seat.</p>
        {draft && <label>Copy your unfinished message before leaving<input readOnly value={draft} /></label>}
      </section> : <section aria-labelledby="pending">
        <h2 id="pending">Outbox · {items.length} queued</h2>
        <p>New actions are public. Keep this tab open. {outboxSeat
          ? "Return to this campaign with the same seat to send them."
          : "This older sheet has no saved seat. On return, review queued actions in Chat → Outbox before sending."} The server rolls your saved formulas then. No character resources are spent.</p>
        {error && <p role="alert">{error}</p>}
        <ol>{items.map((item, i) => <li key={item.idempotencyKey}>
          <span>{item.data.visibility === "public" ? "" : "Private · "}
            {item.kind === "chat" ? item.data.body : [item.data.label, item.data.formula].filter(Boolean).join(" · ")}</span>
          <button type="button" aria-label={`Remove queued action ${i + 1}`} onClick={() => save(items.filter(entry => entry !== item))}>Remove</button>
        </li>)}</ol>
        <form onSubmit={event => {
          event.preventDefault();
          if (draft.trim() && queue({ kind: "chat", data: { campaignId, type: "plain", body: draft.trim(), recipientUserIds: [], visibility: "public" } })) setDraft("");
        }}>
          <input aria-label="Message to everyone" placeholder="Message to everyone" maxLength={1000} value={draft} onChange={e => setDraft(e.target.value)} />
          <button type="submit" disabled={!draft.trim()}>Queue</button>
        </form>
      </section>}
      {card.rolls.length > 0 && <section aria-labelledby="rolls">
        <h2 id="rolls">{paused ? "Roll formulas" : "Queue a public roll"}</h2>
        <input type="search" aria-label="Filter rolls" placeholder="Find a check or save" value={filter} onChange={e => setFilter(e.target.value)} />
        <div className="rolls">{filtered.map(({ label, formula }, i) => (
          <button key={i} type="button" disabled={paused} aria-label={paused ? undefined : `Queue ${label} ${formula}`}
            onClick={() => queue({ kind: "roll", data: { campaignId, formula, label, visibility: "public" } })}>
            {label} <strong>{formula}</strong>
          </button>
        ))}</div>
        {!filtered.length && <p>No matching rolls.</p>}
      </section>}
    </>
  );
}

restoreUiTheme();
createRoot(document.getElementById("offline-root")!).render(<OfflineApp />);
