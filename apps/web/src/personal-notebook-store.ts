import { forgetOfflineNotebook, sessionOnlyMarker } from "./offline-notebook.js";
import { decodeNotebook, encodeNotebook, notebookLimits, noteId, type NoteDraft, type PersonalNote } from "./personal-notebook.js";

export interface Notebook {
  key: string;
  notes: PersonalNote[];
  draft?: NoteDraft;
  device: boolean;
  raw: string | null;
  problem?: "unavailable" | "damaged";
}

// An explicit opt-out must survive reloads, even when there are no entries. It contains no writing.
export { sessionOnlyMarker };

export function loadNotebook(key: string, session: Map<string, string>): Notebook {
  const memory = session.get(key);
  const blank = { key, ...(memory ? decodeNotebook(memory) : { notes: [] }), device: false, raw: null };
  let raw;
  try { raw = localStorage.getItem(key); } catch { return { ...blank, problem: "unavailable" }; }
  if (raw === sessionOnlyMarker) return { ...blank, raw };
  if (raw === null) return { ...blank, device: !memory };
  try {
    const saved = decodeNotebook(raw);
    // Temporary work stays temporary if a different tab enabled device storage.
    return memory ? blank : { key, ...saved, device: true, raw };
  } catch { return { ...blank, raw, problem: "damaged" }; }
}

export class NotebookChangedError extends Error {}

function checkDeviceCopy(book: Notebook) {
  let stored;
  try { stored = localStorage.getItem(book.key); } catch { throw new Error("Cannot read the saved notebook. The current notes are unchanged."); }
  if (stored !== book.raw) throw new NotebookChangedError(book.device || book.problem
    ? "The saved notebook changed in another tab. Download this copy before reopening My notes."
    : "Another tab saved a notebook. Download your temporary notes, then clear this session’s notes and reopen My notes.");
}

export function discardDamagedCopy(book: Notebook): Notebook {
  if (book.problem !== "damaged") throw new Error("There is no damaged copy to remove.");
  checkDeviceCopy(book);
  localStorage.setItem(book.key, sessionOnlyMarker);
  if (localStorage.getItem(book.key) !== sessionOnlyMarker) throw new Error("Could not remove the unreadable copy.");
  forgetOfflineNotebook(book.key);
  return { ...book, raw: sessionOnlyMarker, problem: undefined };
}

/** Check the exact bytes we opened. Never overwrite a different tab's edits or silently change storage. */
export function saveNotebook(
  session: Map<string, string>, book: Notebook, notes: PersonalNote[], device = book.device, draft?: NoteDraft
): Notebook {
  const { key } = book;
  const encoded = encodeNotebook(notes, draft, book.notes);
  let raw = book.raw;
  if (device || book.device) {
    if (book.problem) throw new Error("Device storage is unavailable. Keep working in this session.");
    checkDeviceCopy(book);
    raw = !device ? sessionOnlyMarker : notes.length || draft ? encoded : null;
    try {
      if (raw === null) localStorage.removeItem(key);
      else localStorage.setItem(key, raw);
      if (localStorage.getItem(key) !== raw) throw new Error("Write not confirmed");
      if (!device) forgetOfflineNotebook(key);
    } catch {
      throw new Error("The browser couldn’t update its saved copy. Your saved notes are unchanged. Check available storage.");
    }
  }
  if (device || (!notes.length && !draft)) session.delete(key);
  else session.set(key, encoded);
  return { ...book, notes, draft, device, raw };
}

/** A temporary notebook always restores its own session, never another tab's copy. */
export function reviewSavedNotebook(book: Notebook): Notebook {
  if (!book.device) return book;
  const saved = loadNotebook(book.key, new Map());
  if (saved.problem) throw new Error("Unable to read the saved copy. Your current writing is still here.");
  return saved;
}

export function canKeepBoth(current: Notebook, reviewed: Notebook, draft: NoteDraft) {
  const text = draft.text.trim();
  return current.key === reviewed.key && current.device && reviewed.device
    && reviewed.raw !== null && reviewed.raw !== current.raw && !reviewed.problem
    && reviewed.notes.length < notebookLimits.count && !!text && draft.text.length <= notebookLimits.text
    && reviewed.draft?.text.trim() !== text && !reviewed.notes.some(note => note.text === text);
}

/** Loading a copy is read-only. Keeping both appends a fresh unlinked entry
 * without replacing a newer draft, reviving an erased notebook or changing a
 * storage preference. Recheck even if the browser missed a storage event. */
export function restoreNotebook(
  session: Map<string, string>, current: Notebook, reviewed: Notebook, keep?: NoteDraft
): Notebook {
  if (current.key !== reviewed.key || (current.device && session.has(current.key))) {
    throw new Error("This review belongs to a different notebook. Reopen My notes.");
  }
  const latest = reviewSavedNotebook(current);
  if (latest.raw !== reviewed.raw || (!current.device && latest !== reviewed)) {
    throw new NotebookChangedError("The saved copy changed again. Review the latest version before choosing.");
  }
  if (!keep) return latest;
  if (!canKeepBoth(current, latest, keep)) throw new Error("This copy cannot accept a separate entry.");
  const now = Date.now();
  const copy = {
    id: noteId(), text: keep.text.trim(), task: keep.task,
    done: false, pinned: false, createdAt: now, updatedAt: now,
  };
  return saveNotebook(session, latest, [copy, ...latest.notes], true, latest.draft);
}
