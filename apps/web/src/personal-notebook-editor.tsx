import { composingKey } from "./player-text.js";
import type { Actor, JournalEntry } from "@open-tabletop/core";
import { ArrowLeft, ArrowUpRight, HardDrive, NotebookPen, PencilLine, Pin, Search, Trash2, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { useStableHandlers } from "./board-render-stability.js";
import { readOfflineNotebook } from "./offline-notebook.js";
import { tableMount } from "./table-path.js";
import { downloadNotebook } from "./personal-notebook-download.js";
import type { NotebookFiles } from "./personal-notebook-files.js";
import { useFocusAfterRender } from "./use-focus-after-render.js";
import { NotebookRecovery } from "./personal-notebook-recovery.js";
import {
  discardDamagedCopy, loadNotebook, NotebookChangedError, restoreNotebook, reviewSavedNotebook, saveNotebook, type Notebook,
} from "./personal-notebook-store.js";
import {
  savedLink, matchingNotes, notebookLimits, notebookTargets, noteId, targetKey,
  type NotebookContext, type NoteDraft, type NoteFilter, type NoteLink, type NoteTarget, type PersonalNote,
} from "./personal-notebook.js";
import { downloadBlob, errorMessage, formatDateTime } from "./browser-output.js";
import "./personal-notebook.css";

export interface LiveNotebook {
  seat: CampaignMemberInfo;
  context: NotebookContext;
  actors: Actor[];
  journals: JournalEntry[];
  onJournal(id: string): void;
  Files: typeof NotebookFiles;
}

const groups = { journal: "Journal", actor: "Character", scene: "Scene" };
const offlineAccessError = "Offline access changed. Copy or download this draft before closing.";
const blank: NoteDraft = { text: "", task: false, link: "" };
const sameDraft = (a: NoteDraft, b: NoteDraft) => a.text === b.text && a.task === b.task && a.link === b.link;
const draftOf = (row: PersonalNote) => ({ text: row.text, task: row.task, link: row.link ? targetKey(row.link) : "" });

export function NotebookEditor({ storageKey, online, shortcutRemoved, onOfflineAccessLost, close }: {
  storageKey: string;
  online?: LiveNotebook;
  shortcutRemoved?: boolean;
  onOfflineAccessLost?(): void;
  close(): void;
}) {
  const [memory] = useState(() => new Map<string, string>());
  const session = online?.context.session ?? memory;
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const filesButton = useRef<HTMLButtonElement>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const promptId = useId();
  const storageHint = useId();
  const lengthHint = useId();
  const keepNote = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const focusNext = useFocusAfterRender();
  const [book, setBook] = useState(() => loadNotebook(storageKey, session));
  const [review, setReview] = useState<Notebook>();
  const compare = useRef<HTMLButtonElement>(null);
  const [files, setFiles] = useState(false);
  const [filter, setFilter] = useState<NoteFilter>("all");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState(book.draft ?? blank);
  const [deleting, setDeleting] = useState<string>();
  const [prompt, setPrompt] = useState<"close" | NoteDraft>();
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ message: string; visible?: boolean }>();
  const { seat, context, actors, journals } = online ?? {};
  const targets = useMemo(() => seat && journals && actors && context
    ? notebookTargets(seat, journals, actors, context.scenes) : new Map<string, NoteTarget>(),
  [seat, journals, actors, context?.scenes]);
  const { notes, device } = book;
  // The offline dialog owns no session that survives closing it. If opening
  // failed, offer a file instead. Failed writes on a readable book can retry.
  const offlineProblem = online ? undefined : book.problem;
  const rows = useMemo(() => matchingNotes(notes, filter, search, targets), [notes, filter, search, targets]);
  const editing = notes.find((row) => row.id === draft.edit);
  const original = editing ? draftOf(editing) : blank;
  const dirty = !sameDraft(original, draft);
  const remaining = notebookLimits.text - draft.text.length;
  const tooLong = remaining < 0;
  const unsaved = dirty ? changed || !book.draft || !sameDraft(book.draft, draft) : !!book.draft;
  const staleDiscard = prompt && prompt !== "close" && (prompt !== draft || changed || unsaved);
  const storageMessage = !device ? "Session only · cleared on reload, sign-out, password change or closing this tab."
    : changed ? "Autosave is paused. The device copy is unencrypted."
    : unsaved ? "Your latest changes aren’t saved. The device copy is unencrypted."
    : "Autosaves on this device · unencrypted, even after sign-out.";
  const tasks = notes.filter((row) => row.task);
  const done = tasks.filter((row) => row.done).length;
  const filters = { all: "All " + notes.length, tasks: "To do " + (tasks.length - done), done: "Done " + done };

  useLayoutEffect(() => {
    const element = dialog.current;
    // Keyboard users can type immediately. Tapping My notes should not
    // raise the phone keyboard over the saved entries.
    const compose = document.activeElement?.matches(":focus-visible");
    element?.showModal();
    if (compose) input.current?.focus();
    return () => element?.close();
  }, []);

  useEffect(() => {
    if (!device) return;
    const check = (event: StorageEvent) => {
      if (event.key === null || (event.key === book.key && event.newValue !== book.raw)) setChanged(true);
    };
    window.addEventListener("storage", check);
    return () => window.removeEventListener("storage", check);
  }, [device, book.key, book.raw]);

  // A removed shortcut or blocked read can leave unsaved text in this tab. Show
  // only that text for copying or download. A sign-out unmounts this editor.
  useLayoutEffect(() => {
    if (!shortcutRemoved) return;
    if (!unsaved || !dirty || !draft.text) close();
    else input.current?.focus();
  }, [shortcutRemoved, close, unsaved, dirty, draft.text]);

  // Only warn when this tab has changes the notebook failed to keep.
  // A normal autosave or an intentional session-only choice needs no prompt.
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  // Only the exact draft shown when the prompt opened may be discarded.
  useLayoutEffect(() => {
    if (!staleDiscard) return;
    setPrompt(undefined);
    focusNext(() => compare.current ?? input.current);
  }, [staleDiscard]);

  function checkAccess(persistent = device) {
    if (!online && (!persistent || readOfflineNotebook() !== storageKey)) {
      onOfflineAccessLost?.();
      throw new Error(offlineAccessError);
    }
  }

  function save(next: PersonalNote[], message: string, persistent = device, nextDraft: NoteDraft | null = dirty ? draft : null) {
    if (nextDraft && nextDraft.text.length > notebookLimits.text) return false;
    try {
      checkAccess(persistent);
      setBook(saveNotebook(session, book, next, persistent, nextDraft ?? undefined));
      setNotice({ message });
      setError("");
      setDeleting(undefined);
      return true;
    } catch (cause) {
      if (device && cause instanceof NotebookChangedError) setChanged(true);
      setError(errorMessage(cause));
      return false;
    }
  }

  function downloadDraft() {
    try { downloadBlob("my-draft.txt", new Blob([draft.text], { type: "text/plain;charset=utf-8" })); }
    catch (cause) { setError(errorMessage(cause)); }
  }

  function reviewDraft() {
    try {
      checkAccess();
      setReview(reviewSavedNotebook(book));
      setDeleting(undefined);
      setError("");
    } catch (cause) { setError(errorMessage(cause)); }
  }

  function loadReview(keep: boolean) {
    if (!review) return;
    try {
      checkAccess();
      const latest = restoreNotebook(session, book, review, keep ? draft : undefined);
      setBook(latest);
      setDraft(latest.draft ?? blank);
      setReview(undefined);
      setChanged(false);
      setSearch("");
      setFilter("all");
      setError("");
      setNotice({ visible: true, message: keep ? "Your text was added separately. The saved draft was left intact." : "Saved copy loaded." });
      focusNext(() => input.current);
    } catch (cause) {
      if (cause instanceof NotebookChangedError) {
        setChanged(true);
        setReview(undefined);
        focusNext(() => compare.current);
      }
      setError(errorMessage(cause));
    }
  }

  function changeDraft(next: NoteDraft) {
    setDraft(next);
    if (!changed) save(notes, "", device, sameDraft(original, next) ? null : next);
  }

  function startEdit(note?: PersonalNote) {
    setDraft(note ? { ...draftOf(note), edit: note.id } : blank);
    setDeleting(undefined);
    setError("");
    if (note || document.activeElement?.matches(":focus-visible")) focusNext(() => input.current);
  }

  function submit() {
    if (changed || tooLong || !dirty || !draft.text.trim()) return;
    // A target may disappear mid-edit. Resolve names and navigation only from
    // this seat's visible targets, keeping the selected reference in the note.
    const now = Date.now();
    const note: PersonalNote = {
      id: editing?.id ?? noteId(), text: draft.text.trim(), task: draft.task,
      done: !!editing?.done && draft.task, pinned: !!editing?.pinned,
      createdAt: editing?.createdAt ?? now, updatedAt: Math.max(editing?.updatedAt ?? 0, now),
      link: savedLink(draft.link),
    };
    if (!save([note, ...notes.filter((row) => row.id !== note.id)], editing ? "Changes saved." : draft.task ? "Task added." : "Note added.", device, null)) return;
    startEdit();
    setFilter("all");
    setSearch("");
  }

  function nearbyNote(index: number) {
    const items = list.current?.children;
    const item = items?.item(Math.min(index, items.length - 1));
    return item?.querySelector<HTMLButtonElement>("[data-edit-note]:enabled") ?? searchBox.current ?? input.current;
  }

  function toggle(note: PersonalNote, field: "done" | "pinned", control: HTMLElement, index: number) {
    const value = !note[field];
    const message = field === "done" ? value ? "Task completed." : "Task reopened." : value ? "Pinned." : "Unpinned.";
    const saved = save(notes.map((row) => row === note ? { ...row, [field]: value, updatedAt: Math.max(Date.now(), row.updatedAt) } : row), message);
    // Pinning reorders the list. Completing a filtered task can remove it.
    if (saved && control.matches(":focus-visible")) focusNext(() => control.isConnected ? control : nearbyNote(index));
  }

  function follow(link: NoteLink) {
    if (!online || dirty || !targets.has(targetKey(link))) return;
    close();
    if (link.kind === "scene") online.context.openScene(link.id);
    else if (link.kind === "actor") online.context.openActor(link.id);
    else online.onJournal(link.id);
  }

  function askToDiscard(action: "close" | NoteDraft) {
    setPrompt(action);
    focusNext(() => keepEditing.current);
  }

  function requestClose() {
    if (unsaved) askToDiscard("close");
    else close();
  }

  function confirmDiscard() {
    if (!prompt || staleDiscard) return;
    if (prompt === "close") return close();
    setPrompt(undefined);
    if (save(notes, "Draft discarded.", device, null)) startEdit();
    else focusNext(() => compare.current ?? input.current);
  }

  function cancelPrompt() {
    if (prompt || review) {
      setPrompt(undefined);
      setReview(undefined);
      focusNext(() => files ? filesButton.current : input.current);
    } else if (deleting) {
      setDeleting(undefined);
      focusNext(() => deleteButton.current?.matches(":enabled") ? deleteButton.current : input.current);
    } else if (files) {
      setFiles(false);
      focusNext(() => input.current);
    } else requestClose();
  }

  // Typing updates the draft on every keystroke. Keep the saved entries
  // mounted and route actions such as pinning through the latest draft.
  const actions = useStableHandlers({
    toggle, startEdit, follow, cancelPrompt,
    askDelete(row: PersonalNote, control: HTMLButtonElement) {
      deleteButton.current = control;
      setDeleting(row.id);
      focusNext(() => keepNote.current);
    },
    remove(row: PersonalNote, control: HTMLButtonElement, index: number) {
      if (!save(notes.filter((note) => note.id !== row.id), "Deleted.")) return;
      if (editing === row) startEdit();
      if (control.matches(":focus-visible")) focusNext(() => nearbyNote(index));
    },
  });
  const entries = useMemo(() => (
    <ul ref={list} aria-label="Personal notes">{rows.map((row, index) => {
      const timestamp = new Date(row.updatedAt).toISOString();
      const source = row.link && targets.get(targetKey(row.link));
      return <li key={row.id} data-done={row.done || undefined} data-pinned={row.pinned || undefined}>
        <div className="notebook-actions" role="group" aria-label={`Actions for ${row.task ? "task" : "note"} ${index + 1}`}>
          {row.task && <label><input type="checkbox" checked={row.done} disabled={changed || tooLong || editing === row}
            onChange={(event) => actions.toggle(row, "done", event.currentTarget, index)} /> {row.done ? "Done" : "To do"}</label>}
          <time dateTime={timestamp}>{formatDateTime(timestamp)}</time>
          <button type="button" className="icon-button" aria-label="Pin note" title="Pin note" aria-pressed={row.pinned}
            disabled={changed || tooLong} onClick={(event) => actions.toggle(row, "pinned", event.currentTarget, index)}><Pin size={15} /></button>
          <button type="button" className="icon-button" data-edit-note aria-label="Edit note" title="Edit note" disabled={dirty || changed}
            onClick={() => actions.startEdit(row)}><PencilLine size={15} /></button>
          <button type="button" className="icon-button" aria-label="Delete note" title="Delete note" disabled={dirty || changed}
            onClick={(event) => actions.askDelete(row, event.currentTarget)}><Trash2 size={15} /></button>
        </div>
        <p dir="auto">{row.text}</p>
        {row.link && (source ? <button type="button" className="ghost-button notebook-link" disabled={dirty} onClick={() => actions.follow(source)}>
          <ArrowUpRight size={15} aria-hidden="true" /> {groups[source.kind]} · <bdi>{source.name}</bdi>
        </button> : <small>Reference unavailable</small>)}
        {deleting === row.id && <div className="notebook-confirm" role="alert">
          <strong>Delete this {row.task ? "task" : "note"}?</strong>
          <button type="button" ref={keepNote} className="ghost-button" onClick={actions.cancelPrompt}>Keep</button>
          <button type="button" className="ghost-button" disabled={dirty || changed}
            onClick={(event) => actions.remove(row, event.currentTarget, index)}>Delete</button>
        </div>}
      </li>;
    })}</ul>
  ), [actions, rows, targets, changed, editing, dirty, deleting, tooLong]);

  if (shortcutRemoved) return <dialog className="personal-notebook" ref={dialog} aria-label="Unsaved draft" aria-modal="true"
    onCancel={event => { event.preventDefault(); input.current?.focus(); }}>
    <header><NotebookPen size={20} aria-hidden="true" /><h2>Unsaved draft</h2></header>
    <div className="notebook-body">
      <p role="alert" id={storageHint}>{offlineAccessError}</p>
      <textarea dir="auto" ref={input} rows={5} readOnly aria-label="Draft text" aria-describedby={storageHint} value={draft.text} />
      {error && error !== offlineAccessError && <p role="alert">{error}</p>}
      <div className="notebook-actions">
        <button type="button" className="primary-button" onClick={downloadDraft}>Save draft file</button>
        <button type="button" className="ghost-button" onClick={close}>Discard and close</button>
      </div>
    </div>
  </dialog>;

  return <dialog className="personal-notebook" ref={dialog} aria-label="My notes" aria-modal="true" data-unsaved-notebook={unsaved || undefined}
    onCancel={(event) => { event.preventDefault(); cancelPrompt(); }}
    onKeyDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
    <header>
      <NotebookPen size={20} aria-hidden="true" />
      <h2>{files ? "Files & storage" : "My notes"}</h2>
      {online ? <button ref={filesButton} type="button" className="ghost-button" disabled={!!prompt || !!review} aria-label={files ? "Back to notes" : "Files and storage"}
        onClick={() => { setNotice(undefined); setDeleting(undefined); if (!dirty && !unsaved) startEdit(); setFiles(!files); }}>
        {files ? <ArrowLeft size={16} aria-hidden="true" /> : <HardDrive size={16} aria-hidden="true" />} {files ? "Notes" : "Files"}
      </button> : !offlineProblem && <button type="button" className="ghost-button" disabled={!!prompt || !notes.length} onClick={() => {
        try { downloadNotebook(notes); } catch (cause) { setError(errorMessage(cause)); }
      }}>Save backup</button>}
      <button type="button" className="icon-button" aria-label="Close my notes" disabled={!!prompt} onClick={requestClose}><X size={18} /></button>
    </header>

    {prompt && <div className="notebook-confirm" role="alert">
      <strong id={promptId}>{prompt === "close" ? "Close without saving your latest changes?"
        : editing ? "Discard these edits? Your saved entry won’t change." : "Discard this draft? This cannot be undone."}</strong>
      <button type="button" ref={keepEditing} className="ghost-button" aria-describedby={promptId} onClick={cancelPrompt}>Keep editing</button>
      <button type="button" className="ghost-button" onClick={confirmDiscard}>{prompt === "close" ? "Discard and close" : "Discard"}</button>
    </div>}
    {offlineProblem ? <div className="notebook-body" inert={!!prompt || undefined}>
      <p role="alert" id={storageHint}>
        {offlineProblem === "damaged" ? "The saved notebook could not be read. Its contents are untouched."
          : "Browser storage is unavailable."}
        {" "}This draft will disappear when you close My notes. Copy your text or choose Save draft file first.
      </p>
      <textarea dir="auto" ref={input} rows={5} aria-label="Personal note" aria-describedby={storageHint} autoComplete="off"
        value={draft.text} onChange={event => setDraft({ ...blank, text: event.target.value })} />
      {error && <p role="alert">{error}</p>}
      <div className="notebook-actions">
        <button type="button" className="primary-button" onClick={downloadDraft} disabled={!draft.text}>Save draft file</button>
      </div>
      <p className="notebook-status">{offlineProblem === "damaged"
        ? "Return to the live table for storage options in My notes → Files."
        : "Reopen My notes after restoring browser storage access."} Nothing is shared with the table.</p>
    </div> : <div className="notebook-body" inert={!!prompt || undefined}>
      <p className="notebook-status" id={storageHint}>{storageMessage} Nothing is shared with the table.
        {unsaved && online && " Close My notes before using Back or Forward."}</p>
      {book.problem && <p role="alert">{book.problem === "damaged"
        ? "The saved notebook could not be read. Its contents are untouched. You can still take temporary notes."
        : "Browser storage is unavailable. You can still take temporary notes."}</p>}
      {changed && !review && <p role="alert">These notes changed in another tab. Review the saved copy before continuing.</p>}
      {error && <p role="alert">{error}</p>}
      {!files && !review && (changed || unsaved) && <div className="notebook-actions">
        {!changed && !tooLong && <button type="button" className="ghost-button" onClick={() => {
          if (save(notes, "Draft changes saved.")) focusNext(() => input.current);
        }}>Retry autosave</button>}
        <button ref={compare} type="button" className="ghost-button" onClick={reviewDraft}>Review saved copy</button>
      </div>}
      <div className={notice?.visible && !changed && !error ? "notebook-result" : "sr-only"} role="status">{notice?.message}</div>
      {!online && <p className="notebook-status">Open the live table to follow links. Backups include finished entries only.</p>}
      {online && !files && !review && (tableMount || import.meta.env.MODE === "table-sample") && (
        <p className="notebook-status">
          {tableMount ? "This link can expire or be replaced. A new link opens a separate notebook." : "This sample opens a new notebook when the server restarts."}
          {" "}Save a copy in <strong>Files</strong> before leaving.
        </p>
      )}
      {review ? <NotebookRecovery current={book} saved={review} draft={draft}
        cancel={cancelPrompt} load={loadReview} download={downloadDraft} />
        : online && files ? <online.Files seat={online.seat} book={book} save={save} changed={changed} unsaved={unsaved}
        downloadDraft={dirty && draft.text.trim() ? downloadDraft : undefined} clear={() => {
          if (!save([], "Notebook erased.", device, null)) return false;
          startEdit();
          return true;
        }}
        discardDamaged={() => { setBook(discardDamagedCopy(book)); setError(""); }} /> : <>
        <form className="notebook-compose" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          {dirty && <small role="status">{unsaved ? "Draft not saved" : device ? "Draft saved on this device" : "Draft kept in this session"}</small>}
          {remaining <= 200 && <small id={lengthHint} role={tooLong ? "alert" : undefined}>
            {tooLong ? "Over the 20,000 character limit. Save a draft file or shorten the text to resume autosave."
              : remaining + " characters left"}
          </small>}
          <textarea dir="auto" ref={input} rows={3} aria-label="Personal note" aria-keyshortcuts="Control+Enter Meta+Enter"
            value={draft.text} aria-invalid={tooLong || undefined} aria-describedby={remaining <= 200 ? `${storageHint} ${lengthHint}` : storageHint}
            placeholder="A clue, a promise, a question for next time…" autoComplete="off"
            onChange={(event) => changeDraft({ ...draft, text: event.target.value })}
            onKeyDown={(event) => {
              if (composingKey(event.nativeEvent) || event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
              event.preventDefault();
              if (!event.repeat) submit();
            }} />
          {(targets.size > 0 || draft.link) && <select aria-label="Link a table record" value={draft.link}
            onChange={(event) => changeDraft({ ...draft, link: event.target.value })}>
            <option value="">No linked record</option>
            {draft.link && !targets.has(draft.link) && <option value={draft.link} disabled>Reference unavailable</option>}
            {Object.entries(groups).map(([kind, label]) => {
              const choices = Array.from(targets.values()).filter((row) => row.kind === kind);
              return !!choices.length && <optgroup key={kind} label={label}>
                {choices.map((row) => <option key={row.id} dir="auto" value={targetKey(row)}>{row.name}</option>)}
              </optgroup>;
            })}
          </select>}
          <div className="notebook-actions">
            <label><input type="checkbox" checked={draft.task} onChange={(event) => changeDraft({ ...draft, task: event.target.checked })} /> Task</label>
            {(error || changed || unsaved || !online) && dirty && draft.text.trim() && <button type="button" className="ghost-button"
              onClick={downloadDraft}>Save draft file</button>}
            {!changed && !unsaved && (editing || dirty) && <button type="button" className="ghost-button"
              onClick={() => dirty ? askToDiscard(draft) : startEdit()}>{dirty ? "Discard draft" : "Cancel"}</button>}
            <button type="submit" className="primary-button" disabled={changed || tooLong || !dirty || !draft.text.trim()}>
              {editing ? "Save edit" : draft.task ? "Add task" : "Add note"}
              <kbd aria-hidden="true">Ctrl/⌘ + Enter</kbd>
            </button>
          </div>
        </form>
        {notes.length > 0 && <div className="notebook-search">
          <label><Search size={15} aria-hidden="true" /><input dir="auto" ref={searchBox} type="search" aria-label="Search my notes" value={search}
            onKeyDown={(event) => {
              if (event.key === "Escape" && search && !composingKey(event.nativeEvent)) {
                event.preventDefault();
                setSearch("");
              }
            }}
            onChange={(event) => setSearch(event.target.value)} placeholder="Search notes and links" /></label>
          <div role="group" aria-label="Filter notes">{(Object.keys(filters) as NoteFilter[]).map((id) =>
            <button key={id} type="button" className="ghost-button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{filters[id]}</button>)}</div>
        </div>}
        {!rows.length && <p>{notes.length ? "No notes match this view." : online ? "Add a note to start your list, or open a backup in Files." : "Add a note to start your list."}</p>}
        {entries}
      </>}
    </div>}
  </dialog>;
}
