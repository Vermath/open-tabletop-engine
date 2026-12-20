import { useId, useLayoutEffect, useRef } from "react";
import { canKeepBoth, type Notebook } from "./personal-notebook-store.js";
import type { NoteDraft } from "./personal-notebook.js";

interface Props {
  current: Notebook;
  saved: Notebook;
  draft: NoteDraft;
  cancel(): void;
  download(): void;
  load(keep: boolean): void;
}

export function NotebookRecovery({ current, saved, draft, cancel, download, load }: Props) {
  const cancelButton = useRef<HTMLButtonElement>(null);
  const description = useId();
  const another = saved.raw !== current.raw;
  const keep = canKeepBoth(current, saved, draft);
  const entries = saved.notes.length + (saved.notes.length === 1 ? " finished entry" : " finished entries");
  const choice = another ? "Load saved copy" : saved.draft ? "Restore saved draft" : "Discard local draft";
  useLayoutEffect(() => { cancelButton.current?.focus(); }, [saved]);

  return <section className="notebook-recovery" aria-label="Compare drafts">
    <div className="notebook-actions">
      <h3>Compare drafts</h3>
      {draft.text.trim() && <button type="button" className="ghost-button" onClick={download}>Save draft file</button>}
    </div>
    <div className="notebook-version">
      <strong>This tab · {draft.task ? "Task" : "Note"}</strong>
      <p dir="auto">{draft.text.trim() || "No text in this draft."}</p>
    </div>
    <div className="notebook-version">
      <strong>{saved.draft ? "Saved draft" : "Saved copy"} · {entries}{saved.draft?.task ? " · Task" : ""}</strong>
      <p dir="auto">{saved.draft?.text.trim() || "No saved draft text."}</p>
    </div>
    <p id={description}>{another && !saved.device
      ? "Device storage was turned off. Loading this copy clears the old entries from this tab and keeps new notes in this session."
      : another && saved.raw === null
        ? "The device copy was erased. Loading it clears the old entries from this tab."
        : "Loading the saved copy discards unsaved changes in this tab."}</p>
    {keep && <p><strong>Keep both</strong> adds your text as a new {draft.task ? "task" : "note"} without a link. The saved draft stays intact.</p>}
    <div className="notebook-actions">
      <button type="button" ref={cancelButton} aria-describedby={description} className="ghost-button" onClick={cancel}>Keep editing</button>
      <button type="button" className="ghost-button" onClick={() => load(false)}>{choice}</button>
      {keep && <button type="button" className="primary-button" onClick={() => load(true)}>Keep both</button>}
    </div>
  </section>;
}
