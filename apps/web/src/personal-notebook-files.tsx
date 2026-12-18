import { Download, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { downloadBlob, errorMessage } from "./sheet-format.js";
import type { CampaignMemberInfo } from "./api.js";
import { OfflineNotebookSetting } from "./offline-notebook-setting.js";
import type { Notebook } from "./personal-notebook-store.js";
import { encodeNotes, notesAsText, reviewNotebook, type PersonalNote } from "./personal-notebook.js";

interface Props {
  book: Notebook;
  seat: CampaignMemberInfo;
  changed: boolean;
  discardDamaged(): void;
  clear(): boolean;
  save(notes: PersonalNote[], message: string, device?: boolean): boolean;
}

export function downloadNotebook(notes: PersonalNote[], text = false) {
  const prefix = "my-notes-" + new Date().toISOString().slice(0, 10);
  if (text) downloadBlob(prefix + ".txt", new Blob([notesAsText(notes)], { type: "text/plain;charset=utf-8" }));
  else downloadBlob(prefix + ".json", new Blob([encodeNotes(notes, true)], { type: "application/json" }));
}

export function NotebookFiles({ seat, book, save, clear, changed, discardDamaged }: Props) {
  const { notes, device } = book;
  const file = useRef<HTMLInputElement>(null);
  const [checking, setChecking] = useState(false);
  const [review, setReview] = useState<Awaited<ReturnType<typeof reviewNotebook>>>();
  const [confirm, setConfirm] = useState<"move" | "clear" | "damaged">();
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const count = notes.length + (notes.length === 1 ? " entry" : " entries") + (book.draft ? " and a draft" : "");
  const computing = checking || !!review || changed;

  async function inspect(source: File) {
    setChecking(true);
    setResult("");
    setError("");
    try { setReview(await reviewNotebook(source, notes)); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setChecking(false); }
  }

  function download(text: boolean) {
    try {
      downloadNotebook(notes, text);
    } catch (cause) { setError(errorMessage(cause)); }
  }

  function apply(next: PersonalNote[], message: string, persistent = device) {
    if (!save(next, message, persistent)) return;
    setConfirm(undefined);
    setReview(undefined);
    setError("");
    setResult(message);
  }

  return <div className="notebook-files">
    <section>
      <h3>{device ? "This device" : "This session"} · {count}</h3>
      <p>{device ? "Move notes to this session before handing over a shared device."
        : "Temporary notes stay in memory. This choice applies on future visits."}</p>
      {book.problem === "damaged" ? confirm === "damaged" ? <div className="notebook-confirm">
        <p>Erase the unreadable browser copy permanently? Temporary notes will stay open.</p>
        <button type="button" className="ghost-button" onClick={() => setConfirm(undefined)}>Cancel</button>
        <button type="button" className="ghost-button" onClick={() => {
          try { discardDamaged(); setConfirm(undefined); setError(""); setResult("Unreadable copy removed."); }
          catch (cause) { setError(errorMessage(cause)); }
        }}>Erase unreadable copy</button>
      </div> : <button type="button" className="ghost-button" disabled={computing || !!confirm}
        onClick={() => setConfirm("damaged")}>Remove damaged data</button>
      : confirm === "move" ? <div className="notebook-confirm">
        <p>{device ? "Delete the browser copy and keep notes only until reload or sign-out? This turns off autosave on this device for this notebook."
          : "Anyone with access to this browser profile can read the unencrypted copy, even after sign-out. All future edits will be saved here."}</p>
        <button type="button" className="ghost-button" onClick={() => setConfirm(undefined)}>Cancel</button>
        <button type="button" className="primary-button" disabled={changed} onClick={() => apply(notes,
          device ? "Browser copy removed." : "Notes saved on this device.", !device)}>
          {device ? "Remove saved copy" : "Save on this device"}
        </button>
      </div> : <button type="button" className="ghost-button" disabled={computing || !!book.problem || !!confirm}
        onClick={() => { setResult(""); setConfirm("move"); }}>
        {device ? "Use session only" : "Keep on device"}
      </button>}
    </section>
    {device && <OfflineNotebookSetting seat={seat} disabled={computing || !!confirm} />}
    {result && <p role="status">{result}</p>}
    {error && <p role="alert">{error}</p>}
    <section>
      <h3>Downloads</h3>
      <p>Both files contain finished entries in plain text. Drafts and links stay here. Only the JSON backup can be reopened.</p>
      <div className="notebook-actions">
        <button type="button" className="ghost-button" disabled={!notes.length} onClick={() => download(false)}>
          <Download size={15} aria-hidden="true" /> Save backup
        </button>
        <button type="button" className="ghost-button" disabled={!notes.length} onClick={() => download(true)}>Save text</button>
      </div>
    </section>
    <section>
      <h3>Open a backup</h3>
      <p>Review up to 200 entries and 512 KiB here before adding them. Matching text of the same type keeps its current state.</p>
      <input type="file" ref={file} accept=".json,application/json" hidden aria-label="Personal notebook backup"
        onChange={(event) => {
          const source = event.target.files?.[0];
          event.target.value = "";
          if (source && !computing && !confirm) void inspect(source);
        }} />
      {!review && <button type="button" className="ghost-button" disabled={computing || !!confirm} onClick={() => file.current?.click()}>
        <Upload size={15} aria-hidden="true" /> {checking ? "Checking…" : "Review backup"}
      </button>}
      {review && <div className="notebook-confirm">
        <strong>{review.additions.length} new · {review.skipped} skipped</strong>
        {!!review.additions.length && <ul aria-label="Notes to add">{review.additions.map((note) => <li key={note.id}>
          <small>{note.task ? note.done ? "Completed task" : "Task" : "Note"}{note.pinned ? " · Pinned" : ""}</small>
          <p>{note.text}</p>
        </li>)}</ul>}
        <button type="button" className="ghost-button" onClick={() => setReview(undefined)}>Cancel</button>
        {!!review.additions.length && <button type="button" className="primary-button" disabled={changed}
          onClick={() => apply([...notes, ...review.additions], "Reviewed entries added.")}>Add reviewed notes</button>}
      </div>}
    </section>
    {(!!notes.length || !!book.draft) && <section>
      {confirm === "clear" ? <div className="notebook-confirm">
        <p>Erase {count} from {device ? "this browser" : "this session"}? This cannot be undone. Downloaded files stay on disk.</p>
        <button type="button" className="ghost-button" onClick={() => setConfirm(undefined)}>Cancel</button>
        <button type="button" className="ghost-button" disabled={changed}
          onClick={() => { if (clear()) { setResult("Notebook erased."); setConfirm(undefined); setError(""); } }}>Erase all notes</button>
      </div> : <button type="button" className="ghost-button" disabled={computing || !!confirm}
        onClick={() => { setResult(""); setConfirm("clear"); }}>Clear notebook</button>}
    </section>}
  </div>;
}
