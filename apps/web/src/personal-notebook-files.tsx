import { Download, Upload } from "lucide-react";
import { useId, useRef, useState } from "react";
import { errorMessage, formatDateTime } from "./browser-output.js";
import { downloadNotebook } from "./personal-notebook-download.js";
import type { CampaignMemberInfo } from "./api.js";
import { OfflineNotebookSetting } from "./offline-notebook-setting.js";
import { tableMount } from "./table-path.js";
import { useFocusAfterRender } from "./use-focus-after-render.js";
import { sessionOnlyMarker, type Notebook } from "./personal-notebook-store.js";
import { reviewNotebook, type PersonalNote } from "./personal-notebook.js";

interface Props {
  book: Notebook;
  seat: CampaignMemberInfo;
  changed: boolean;
  unsaved: boolean;
  downloadDraft?: () => void;
  discardDamaged(): void;
  clear(): boolean;
  save(notes: PersonalNote[], message: string, device?: boolean): boolean;
}

export function NotebookFiles({ seat, book, save, clear, changed, unsaved, downloadDraft, discardDamaged }: Props) {
  const { notes, device } = book;
  const file = useRef<HTMLInputElement>(null);
  const storage = useRef<HTMLButtonElement>(null);
  const backup = useRef<HTMLButtonElement>(null);
  const repeated = useRef<HTMLInputElement>(null);
  const erase = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const promptId = useId();
  const repeatedHint = useId();
  const destination = useId();
  const focusNext = useFocusAfterRender();
  const [checking, setChecking] = useState(false);
  const [review, setReview] = useState<Awaited<ReturnType<typeof reviewNotebook>> & { includeRepeated: boolean }>();
  const [confirm, setConfirm] = useState<"move" | "clear" | "damaged">();
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const count = notes.length + (notes.length === 1 ? " entry" : " entries") + (book.draft ? " and a draft" : "");
  const computing = checking || !!review || changed || unsaved;
  const additions = review?.includeRepeated ? review.all : review?.additions ?? [];

  function ask(action: NonNullable<typeof confirm>) {
    setResult("");
    setConfirm(action);
    focusNext(() => cancel.current);
  }

  function finish() {
    const opener = review ? backup : confirm === "clear" ? erase : storage;
    setConfirm(undefined);
    setReview(undefined);
    focusNext(() => opener.current ?? storage.current ?? backup.current);
  }

  const cancelButton = <button type="button" ref={cancel} className="ghost-button"
    aria-describedby={promptId} onClick={finish}>Cancel</button>;

  async function inspect(source: File) {
    setChecking(true);
    setResult("");
    setError("");
    try {
      const entries = await reviewNotebook(source, notes);
      setReview({ ...entries, includeRepeated: false });
      focusNext(() => repeated.current ?? cancel.current);
    } catch (cause) {
      setError(errorMessage(cause));
      focusNext(() => backup.current);
    }
    finally { setChecking(false); }
  }

  function download(text: boolean) {
    try {
      downloadNotebook(notes, text);
    } catch (cause) { setError(errorMessage(cause)); }
  }

  function apply(next: PersonalNote[], message: string, persistent = device) {
    if (!save(next, message, persistent)) return;
    finish();
    setError("");
    setResult(message);
  }

  return <div className="notebook-files" onKeyDown={(event) => {
    if (event.key === "Escape" && (confirm || review)) {
      event.preventDefault();
      finish();
    }
  }}>
    <section>
      <h3>{device ? "This device" : "This session"} · {count}</h3>
      <p>{device ? "On a shared device, back up your work privately, choose Use session only and sign out before handing it over."
        : book.raw === sessionOnlyMarker ? "Temporary notes stay in memory. This browser remembers the session-only setting for this notebook."
        : "Temporary notes stay in memory. Download a copy before leaving."}</p>
      {book.problem === "unavailable" ? <p>
        After restoring storage access for this site, close and reopen My notes in this tab.
        To save temporary work, choose Files → Keep on device.
        Reloading the page erases temporary writing.
      </p> : book.problem === "damaged" ? confirm === "damaged" ? <div className="notebook-confirm">
        <p id={promptId}>Erase the unreadable browser copy permanently? Temporary notes will stay open.</p>
        {cancelButton}
        <button type="button" className="ghost-button" onClick={() => {
          try { discardDamaged(); finish(); setError(""); setResult("Unreadable copy removed."); }
          catch (cause) { setError(errorMessage(cause)); }
        }}>Erase unreadable copy</button>
      </div> : <button type="button" ref={storage} className="ghost-button" disabled={computing || !!confirm}
        onClick={() => ask("damaged")}>Remove damaged data</button>
      : confirm === "move" ? <div className="notebook-confirm">
        <p id={promptId}>{device ? "Delete the browser copy and keep notes only until reload or sign-out? This turns off autosave on this device for this notebook."
          : "Anyone with access to this browser profile can read the unencrypted copy, even after sign-out. All future edits will be saved here."}</p>
        {cancelButton}
        <button type="button" className="primary-button" disabled={changed} onClick={() => apply(notes,
          device ? "Browser copy removed." : "Notes saved on this device.", !device)}>
          {device ? "Remove saved copy" : "Save on this device"}
        </button>
      </div> : <button type="button" ref={storage} className="ghost-button" disabled={computing || !!confirm}
        onClick={() => ask("move")}>
        {device ? "Use session only" : "Keep on device"}
      </button>}
    </section>
    {device && <OfflineNotebookSetting seat={seat} disabled={computing || !!confirm} />}
    {result && <p role="status">{result}</p>}
    {error && <p role="alert">{error}</p>}
    <section>
      <h3>Downloads</h3>
      {tableMount && <p>This shared link won’t reopen offline. Save a copy before the host stops sharing.</p>}
      <p>Use <strong>Save backup</strong> to move notes to another device, role or table link. The JSON backup and readable text include finished entries without links or drafts.
        {downloadDraft && <> Choose <strong>Save draft file</strong> separately for unfinished text.</>}</p>
      {unsaved && <p>Review or save your changes in Notes before changing storage, erasing entries or adding a backup.</p>}
      <div className="notebook-actions">
        <button type="button" className="ghost-button" disabled={!notes.length} onClick={() => download(false)}>
          <Download size={15} aria-hidden="true" /> Save backup
        </button>
        <button type="button" className="ghost-button" disabled={!notes.length} onClick={() => download(true)}>Save text</button>
        {downloadDraft && <button type="button" className="ghost-button" onClick={downloadDraft}>Save draft file</button>}
      </div>
    </section>
    <section>
      <h3>Open a backup</h3>
      <p>Review up to 200 entries and 512 KiB before adding them. Existing entries stay unchanged.</p>
      <input type="file" ref={file} accept=".json,application/json" hidden aria-label="Personal notebook backup"
        onChange={(event) => {
          const source = event.target.files?.[0];
          event.target.value = "";
          if (source && !computing && !confirm) void inspect(source);
        }} />
      {!review && <button type="button" ref={backup} className="ghost-button" disabled={computing || !!confirm} onClick={() => file.current?.click()}>
        <Upload size={15} aria-hidden="true" /> {checking ? "Checking…" : "Review backup"}
      </button>}
      {review && <div className="notebook-confirm">
        <strong id={promptId} aria-live="polite" aria-atomic="true">{review.includeRepeated
          ? `${additions.length} to add · 0 skipped` : `${additions.length} new · ${review.skipped} skipped`}</strong>
        {review.skipped > 0 && <>
          <label><input ref={repeated} type="checkbox" checked={review.includeRepeated} aria-describedby={`${promptId} ${repeatedHint}`}
            onChange={(event) => setReview({ ...review, includeRepeated: event.currentTarget.checked })} />
            Include repeated entries
          </label>
          <p className="notebook-status" id={repeatedHint}>
            The same text and type (note or task) count as a repeat, even within this file.
            Include repeats to add separate copies with their own pins and completion status.
          </p>
        </>}
        {!!additions.length && <ul aria-label="Notes to add" tabIndex={0}>{additions.map((note) => {
          const timestamp = new Date(note.updatedAt).toISOString();
          return <li key={note.id}>
            <small>{note.task ? note.done ? "Completed task" : "Task" : "Note"}{note.pinned ? " · Pinned" : ""}
              {" · "}<time dateTime={timestamp}>{formatDateTime(timestamp)}</time></small>
            <p dir="auto">{note.text}</p>
          </li>;
        })}</ul>}
        {!!additions.length && <p id={destination}>{device
          ? "These entries will stay on this device, even after sign-out."
          : "These entries will stay in this session only. Reloading or signing out clears them. Keep your backup."}</p>}
        {cancelButton}
        {!!additions.length && <button type="button" className="primary-button" disabled={changed || unsaved}
          aria-describedby={destination} onClick={() => apply([...notes, ...additions], device
            ? "Reviewed entries added. Saved on this device."
            : "Reviewed entries added for this session only. Keep your backup.")}>Add reviewed notes</button>}
      </div>}
    </section>
    {(!!notes.length || !!book.draft) && <section>
      {confirm === "clear" ? <div className="notebook-confirm">
        <p id={promptId}>Erase {count} from {device ? "this browser" : "this session"}? This cannot be undone. Downloaded files stay on disk.</p>
        {cancelButton}
        <button type="button" className="ghost-button" disabled={changed}
          onClick={() => { if (clear()) { setResult("Notebook erased."); finish(); setError(""); } }}>Erase all notes</button>
      </div> : <button type="button" ref={erase} className="ghost-button" disabled={computing || !!confirm}
        onClick={() => ask("clear")}>Clear notebook</button>}
    </section>}
  </div>;
}
