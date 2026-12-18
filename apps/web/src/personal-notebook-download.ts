import { downloadBlob } from "./browser-output.js";
import { encodeNotes, notesAsText, type PersonalNote } from "./personal-notebook.js";

export function downloadNotebook(notes: PersonalNote[], text = false) {
  const prefix = "my-notes-" + new Date().toISOString().slice(0, 10);
  if (text) downloadBlob(prefix + ".txt", new Blob([notesAsText(notes)], { type: "text/plain;charset=utf-8" }));
  else downloadBlob(prefix + ".json", new Blob([encodeNotes(notes, true)], { type: "application/json" }));
}
