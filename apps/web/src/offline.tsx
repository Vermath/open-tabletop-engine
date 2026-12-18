import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/alegreya/wght.css";
import "@fontsource-variable/figtree/wght.css";
import "./design-tokens.css";
import "./offline.css";
import { NotebookEditor } from "./personal-notebook-editor.js";
import { forgetOfflineNotebook, readOfflineNotebook } from "./offline-notebook.js";
import { clearOfflineSheet, readOfflineSheet, type OfflineSheet } from "./offline-sheet.js";
import { useFocusAfterRender } from "./use-focus-after-render.js";
import { loadOutbox, outboxLimit, storeOutbox, type OutboundAction, type PendingPost } from "./table-outbox-store.js";

function OfflineApp() {
  const [card, setCard] = useState(readOfflineSheet);
  const [notebook, setNotebook] = useState(readOfflineNotebook);
  const [editing, setEditing] = useState<string>();
  const [online, setOnline] = useState(navigator.onLine);
  const [queued, setQueued] = useState(0);
  const [error, setError] = useState("");
  const [sheetError, setSheetError] = useState(false);
  const waiting = useRef<HTMLHeadingElement>(null);
  const focusNext = useFocusAfterRender();
  useEffect(() => {
    const refresh = () => {
      setCard(readOfflineSheet());
      setOnline(navigator.onLine);
      const key = readOfflineNotebook();
      setNotebook(key);
      setEditing(active => active === key ? active : undefined);
    };
    const events = ["online", "offline", "storage", "pageshow"];
    events.forEach(name => window.addEventListener(name, refresh));
    return () => events.forEach(name => window.removeEventListener(name, refresh));
  }, []);
  return (
    <>
    <main>
      <header>
        <img alt="" width={34} height={34} src="/favicon.svg" />
        <div><strong>OpenTabletop</strong><span role="status">{online ? "Online" : "Offline"}{card && queued > 0 && <> · <a className="count" href="#pending">{queued} queued</a></>}</span></div>
        <a href="/">{online ? "Return to table" : "Try again"}</a>
      </header>
      {notebook && <section className="offline-notes" aria-label="Offline notebook">
        <button type="button" onClick={() => {
          const key = readOfflineNotebook();
          setNotebook(key);
          if (notebook === key) setEditing(key);
        }}>My notes</button>
        <button type="button" onClick={() => {
          if (!forgetOfflineNotebook(notebook)) setError("Couldn’t remove the shortcut. Check your browser’s storage.");
          setNotebook(readOfflineNotebook());
        }}>Remove shortcut</button>
        <p>Writing stays on this device. Removing the shortcut leaves your notes intact.</p>
      </section>}
      {error && <p role="alert">{error}</p>}
      {card ? <>
        <Character key={card.userId + card.campaignId + card.actorId + card.savedAt} card={card} onCount={setQueued} />
        <footer>
          <span>Removing the sheet leaves queued actions in this tab.</span>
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
    {editing && notebook === editing && <NotebookEditor key={editing} storageKey={editing} close={() => setEditing(undefined)} />}
    </>
  );
}

function Character({ card, onCount }: { card: OfflineSheet; onCount(n: number): void }) {
  const { userId, campaignId } = card;
  const [items, setItems] = useState(() => loadOutbox(campaignId, userId));
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [filter, setFilter] = useState("");
  useEffect(() => onCount(items.length), [onCount, items.length]);
  function save(posts: PendingPost[]) {
    const current = readOfflineSheet();
    if (!current || current.userId !== userId || current.campaignId !== campaignId || current.savedAt !== card.savedAt) {
      setError("This copy changed. Reopen the sheet to continue.");
      return false;
    }
    if (posts.length > outboxLimit) {
      setError("Outbox full. Remove a queued action or reconnect before sending.");
      return false;
    }
    if (!storeOutbox(campaignId, userId, posts)) {
      setError("This browser cannot save your action. Check storage or reconnect to the table.");
      return false;
    }
    setItems(posts);
    setError("");
    return true;
  }
  function queue(action: OutboundAction) {
    return save([...items, {
      ...action, userId, queuedAt: Date.now(), idempotencyKey: "append:" + action.kind + ":" + crypto.randomUUID()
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
      <section aria-labelledby="pending">
        <h2 id="pending">Outbox · {items.length} queued</h2>
        <p>New actions are public. Keep this tab open and return to this campaign to send them. The server rolls your saved formulas then. No character resources are spent.</p>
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
      </section>
      {card.rolls.length > 0 && <section aria-labelledby="rolls">
        <h2 id="rolls">Queue a public roll</h2>
        <input type="search" aria-label="Filter rolls" placeholder="Find a check or save" value={filter} onChange={e => setFilter(e.target.value)} />
        <div className="rolls">{filtered.map(({ label, formula }, i) => (
          <button key={i} type="button" aria-label={`Queue ${label} ${formula}`}
            onClick={() => queue({ kind: "roll", data: { campaignId, formula, label, visibility: "public" } })}>
            {label} <strong>{formula}</strong>
          </button>
        ))}</div>
        {!filtered.length && <p>No matching rolls.</p>}
      </section>}
    </>
  );
}

createRoot(document.getElementById("offline-root")!).render(<OfflineApp />);
