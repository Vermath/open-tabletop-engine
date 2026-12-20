import { forgetOfflineNotebook, sessionOnlyMarker } from "./offline-notebook.js";
import { decodeNotebook, encodeNotebook, type NoteDraft, type PersonalNote } from "./personal-notebook.js";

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

function checkDeviceCopy(book: Notebook) {
  let stored;
  try { stored = localStorage.getItem(book.key); } catch { throw new Error("Cannot read the saved notebook. The current notes are unchanged."); }
  if (stored !== book.raw) throw new Error(book.device || book.problem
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
