import type { Actor, JournalEntry } from "@open-tabletop/core";
import { ArrowLeft, ArrowUpRight, HardDrive, NotebookPen, PencilLine, Pin, Search, Trash2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { NotebookFiles } from "./personal-notebook-files.js";
import { discardDamagedCopy, loadNotebook, saveNotebook } from "./personal-notebook-store.js";
import {
  matchingNotes, notebookKey, notebookLimits, notebookTargets, noteId, targetKey,
  type NotebookContext, type NoteFilter, type NoteLink, type PersonalNote,
} from "./personal-notebook.js";
import { downloadBlob, errorMessage, formatDateTime } from "./sheet-format.js";
import "./personal-notebook.css";

interface Props {
  seat: CampaignMemberInfo;
  context: NotebookContext;
  actors: Actor[];
  journals: JournalEntry[];
  onJournal(id: string): void;
  close(): void;
}

const groups = { journal: "Journal", actor: "Character", scene: "Scene" };
const blank = { text: "", task: false, link: "" };
const draftOf = (row: PersonalNote) => ({ text: row.text, task: row.task, link: row.link ? targetKey(row.link) : "" });

export default function PersonalNotebook({ seat, context, actors, journals, onJournal, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [book, setBook] = useState(() => loadNotebook(notebookKey(seat), context.session));
  const [files, setFiles] = useState(false);
  const [filter, setFilter] = useState<NoteFilter>("all");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState(blank);
  const [edit, setEdit] = useState<string>();
  const [deleting, setDeleting] = useState<string>();
  const [closing, setClosing] = useState(false);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const targets = useMemo(() => notebookTargets(seat, journals, actors, context.scenes), [seat, journals, actors, context.scenes]);
  const { notes, device } = book;
  const rows = matchingNotes(notes, filter, search, targets);
  const editing = notes.find((row) => row.id === edit);
  const original = editing ? draftOf(editing) : blank;
  const dirty = original.text !== draft.text || original.task !== draft.task || original.link !== draft.link;
  const tasks = notes.filter((row) => row.task);
  const done = tasks.filter((row) => row.done).length;
  const filters = { all: "All " + notes.length, tasks: "To do " + (tasks.length - done), done: "Done " + done };

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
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

  function save(next: PersonalNote[], message: string, persistent = device) {
    try {
      setBook(saveNotebook(context.session, book, next, persistent));
      setNotice(message);
      setError("");
      setDeleting(undefined);
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    }
  }

  function startEdit(note?: PersonalNote) {
    setEdit(note?.id);
    setDraft(note ? draftOf(note) : blank);
    setDeleting(undefined);
    setError("");
    if (note) {
      input.current?.focus({ preventScroll: true });
      input.current?.scrollIntoView({ block: "center" });
    }
  }

  function submit() {
    if (!dirty || !draft.text.trim()) return;
    const reference = targets.get(draft.link);
    const now = Date.now();
    const note: PersonalNote = {
      id: editing?.id ?? noteId(), text: draft.text.trim(), task: draft.task,
      done: !!editing?.done && draft.task, pinned: !!editing?.pinned,
      createdAt: editing?.createdAt ?? now, updatedAt: Math.max(editing?.updatedAt ?? 0, now),
      link: reference ? { kind: reference.kind, id: reference.id } : draft.link ? editing?.link : undefined,
    };
    if (!save([note, ...notes.filter((row) => row.id !== note.id)], editing ? "Changes saved." : draft.task ? "Task added." : "Note added.")) return;
    startEdit();
    setFilter("all");
    setSearch("");
  }

  function toggle(note: PersonalNote, field: "done" | "pinned") {
    const value = !note[field];
    const message = field === "done" ? value ? "Task completed." : "Task reopened." : value ? "Pinned." : "Unpinned.";
    save(notes.map((row) => row === note ? { ...row, [field]: value, updatedAt: Math.max(Date.now(), row.updatedAt) } : row), message);
  }

  function follow(link: NoteLink) {
    if (dirty || !targets.has(targetKey(link))) return;
    close();
    if (link.kind === "scene") context.openScene(link.id);
    else if (link.kind === "actor") context.openActor(link.id);
    else onJournal(link.id);
  }

  function requestClose() {
    if (dirty) setClosing(true);
    else close();
  }

  return <dialog className="personal-notebook" ref={dialog} aria-label="My notes" aria-modal="true"
    onCancel={(event) => { event.preventDefault(); if (closing) setClosing(false); else requestClose(); }}
    onKeyDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
    <header>
      <NotebookPen size={20} aria-hidden="true" />
      <h2>{files ? "Files & storage" : "My notes"}</h2>
      <button type="button" className="ghost-button" disabled={dirty || closing} aria-label={files ? "Back to notes" : "Files and storage"}
        onClick={() => { setNotice(""); setError(""); setDeleting(undefined); startEdit(); setFiles(!files); }}>
        {files ? <ArrowLeft size={16} aria-hidden="true" /> : <HardDrive size={16} aria-hidden="true" />} {files ? "Notes" : "Files"}
      </button>
      <button type="button" className="icon-button" aria-label="Close my notes" onClick={requestClose}><X size={18} /></button>
    </header>

    {closing && <div className="notebook-confirm" role="alert">
      <strong>Discard the unsaved draft?</strong>
      <button type="button" className="ghost-button" onClick={() => setClosing(false)}>Keep editing</button>
      <button type="button" className="ghost-button" onClick={close}>Discard and close</button>
    </div>}
    <div className="notebook-body" inert={closing || undefined}>
      <p className="notebook-status">{device
        ? "Saved on this device · unencrypted, even after sign-out."
        : "Session only · cleared on reload, sign-out or closing this tab."} Nothing is shared with the table.</p>
      {book.problem && <p role="alert">{book.problem === "damaged"
        ? "The saved notebook could not be read. Its contents are untouched. You can still take temporary notes."
        : "Browser storage is unavailable. You can still take temporary notes."}</p>}
      {changed && <p role="alert">These notes changed in another tab. Download this copy or reopen My notes to see the latest version.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="sr-only" role="status">{notice}</div>
      {files ? <NotebookFiles book={book} save={save} changed={changed}
        discardDamaged={() => { setBook(discardDamagedCopy(book)); setError(""); }} /> : <>
        <form className="notebook-compose" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <textarea ref={input} rows={3} aria-label="Personal note" value={draft.text} maxLength={notebookLimits.text}
            placeholder="A clue, a promise, a question for next time…" autoComplete="off"
            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
            onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); submit(); } }} />
          {(targets.size > 0 || draft.link) && <select aria-label="Link a table record" value={draft.link}
            onChange={(event) => setDraft({ ...draft, link: event.target.value })}>
            <option value="">No linked record</option>
            {draft.link && !targets.has(draft.link) && <option value={draft.link} disabled>Reference unavailable</option>}
            {Object.entries(groups).map(([kind, label]) => {
              const choices = Array.from(targets.values()).filter((row) => row.kind === kind);
              return !!choices.length && <optgroup key={kind} label={label}>
                {choices.map((row) => <option key={row.id} value={targetKey(row)}>{row.name}</option>)}
              </optgroup>;
            })}
          </select>}
          <div className="notebook-actions">
            <label><input type="checkbox" checked={draft.task} onChange={(event) => setDraft({ ...draft, task: event.target.checked })} /> Task</label>
            {(error || changed) && dirty && draft.text.trim() && <button type="button" className="ghost-button"
              onClick={() => downloadBlob("my-draft.txt", new Blob([draft.text], { type: "text/plain;charset=utf-8" }))}>Save draft file</button>}
            {(editing || dirty) && <button type="button" className="ghost-button" onClick={() => startEdit()}>Cancel</button>}
            <button type="submit" className="primary-button" disabled={changed || !dirty || !draft.text.trim()}>
              {editing ? "Save edit" : draft.task ? "Add task" : "Add note"}
            </button>
          </div>
        </form>
        {notes.length > 0 && <div className="notebook-search">
          <label><Search size={15} aria-hidden="true" /><input type="search" aria-label="Search my notes" value={search}
            onChange={(event) => setSearch(event.target.value)} placeholder="Search notes and links" /></label>
          <div role="group" aria-label="Filter notes">{(Object.keys(filters) as NoteFilter[]).map((id) =>
            <button key={id} type="button" className="ghost-button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{filters[id]}</button>)}</div>
        </div>}
        {!rows.length && <p>{notes.length ? "No notes match this view." : "Use Files to keep notes on this device or open a backup."}</p>}
        <ul aria-label="Personal notes">{rows.map((row) => {
          const source = row.link && targets.get(targetKey(row.link));
          return <li key={row.id} data-done={row.done || undefined} data-pinned={row.pinned || undefined}>
            <div className="notebook-actions">
              {row.task && <label><input type="checkbox" checked={row.done} disabled={changed || editing === row}
                onChange={() => toggle(row, "done")} /> {row.done ? "Done" : "To do"}</label>}
              <time dateTime={new Date(row.updatedAt).toISOString()}>{formatDateTime(new Date(row.updatedAt).toISOString())}</time>
              <button type="button" className="icon-button" aria-label="Pin note" title="Pin note" aria-pressed={row.pinned}
                disabled={changed} onClick={() => toggle(row, "pinned")}><Pin size={15} /></button>
              <button type="button" className="icon-button" aria-label="Edit note" title="Edit note" disabled={dirty || changed}
                onClick={() => startEdit(row)}><PencilLine size={15} /></button>
              <button type="button" className="icon-button" aria-label="Delete note" title="Delete note" disabled={dirty || changed}
                onClick={() => setDeleting(row.id)}><Trash2 size={15} /></button>
            </div>
            <p>{row.text}</p>
            {row.link && (source ? <button type="button" className="ghost-button notebook-link" disabled={dirty} onClick={() => follow(source)}>
              <ArrowUpRight size={15} aria-hidden="true" /> {groups[source.kind]} · {source.name}
            </button> : <small>Reference unavailable</small>)}
            {deleting === row.id && <div className="notebook-confirm">
              <strong>Delete this {row.task ? "task" : "note"}?</strong>
              <button type="button" className="ghost-button" onClick={() => setDeleting(undefined)}>Keep</button>
              <button type="button" className="ghost-button" disabled={dirty || changed}
                onClick={() => { if (save(notes.filter((note) => note.id !== row.id), "Deleted.") && editing === row) startEdit(); }}>Delete</button>
            </div>}
          </li>;
        })}</ul>
      </>}
    </div>
  </dialog>;
}
