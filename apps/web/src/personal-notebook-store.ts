import { decodeNotes, encodeNotes, type PersonalNote } from "./personal-notebook.js";

export interface Notebook {
  key: string;
  notes: PersonalNote[];
  device: boolean;
  raw: string | null;
  problem?: "unavailable" | "damaged";
}

export function loadNotebook(key: string, session: Map<string, string>): Notebook {
  const memory = session.get(key);
  const blank = { key, notes: memory ? decodeNotes(memory) : [], device: false, raw: null };
  let raw;
  try { raw = localStorage.getItem(key); } catch { return { ...blank, problem: "unavailable" }; }
  if (raw === null) return blank;
  try {
    const notes = decodeNotes(raw);
    return memory ? blank : { key, notes, device: true, raw };
  }
  catch { return { ...blank, raw, problem: "damaged" }; }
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
  localStorage.removeItem(book.key);
  return { ...book, raw: null, problem: undefined };
}

/** Check the exact bytes we opened. Never overwrite a different tab's edits or silently change storage. */
export function saveNotebook(session: Map<string, string>, book: Notebook, notes: PersonalNote[], device = book.device): Notebook {
  const { key } = book;
  const raw = encodeNotes(notes);
  if (device || book.device) {
    if (book.problem) throw new Error("Device storage is unavailable. Keep working in this session.");
    checkDeviceCopy(book);
    try {
      if (device) localStorage.setItem(key, raw);
      else localStorage.removeItem(key);
    } catch {
      throw new Error("The browser couldn’t update its saved copy. Your current notes are unchanged. Check available storage.");
    }
  }
  if (device || !notes.length) session.delete(key);
  else session.set(key, raw);
  return { ...book, notes, device, raw: device ? raw : book.problem ? book.raw : null };
}
