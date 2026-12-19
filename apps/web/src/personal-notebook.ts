import { searchKey } from "./player-text.js";
import { browserUuid } from "./browser-uuid.js";
import type { Actor, JournalEntry, Scene } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { canUseNotebook } from "./offline-notebook.js";
export { notebookKey } from "./offline-notebook.js";

export interface NotebookContext {
  /** Discarded with the signed-in workspace. Temporary notes never enter browser storage. */
  session: Map<string, string>;
  scenes: readonly Pick<Scene, "id" | "campaignId" | "name">[];
  openScene(id: string): void;
  openActor(id: string): void;
}

export type NoteLink = { kind: "actor" | "scene" | "journal"; id: string };
export type NoteTarget = NoteLink & { name: string };
export interface NoteDraft {
  text: string;
  task: boolean;
  link: string;
  edit?: string;
}

export interface PersonalNote {
  id: string;
  text: string;
  task: boolean;
  done: boolean;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  link?: NoteLink;
}

export const notebookLimits = { count: 200, text: 20_000, bytes: 512 * 1024 } as const;
export const targetKey = (target: NoteLink) => target.kind + ":" + target.id;

export function notebookTargets(seat: CampaignMemberInfo, journals: JournalEntry[], actors: Actor[], scenes: NotebookContext["scenes"]) {
  const { campaignId, permissions } = seat;
  const available = new Map<string, NoteTarget>();
  function add(row: NoteTarget) {
    if (row.id && row.id.length <= 512) available.set(targetKey(row), row);
  }
  if (!canUseNotebook(seat)) return available;
  const owned = new Set(actors.filter((row) => row.campaignId === campaignId && row.ownerUserId === seat.userId).map((row) => row.id));
  for (const row of journals) {
    if (row.campaignId !== campaignId || row.kind === "folder") continue;
    if (row.visibility !== "public" && !permissions.includes("journal.readSecret")
      && !row.visibleToUserIds?.includes(seat.userId) && !row.visibleToActorIds?.some((id) => owned.has(id))) continue;
    add({ kind: "journal", id: row.id, name: row.title });
  }
  if (permissions.includes("actor.read")) {
    for (const row of actors) if (row.campaignId === campaignId) add({ kind: "actor", id: row.id, name: row.name });
  }
  if (permissions.includes("scene.read")) {
    for (const row of scenes) if (row.campaignId === campaignId) add({ kind: "scene", id: row.id, name: row.name });
  }
  return available;
}

export type NoteFilter = "all" | "tasks" | "done";

export function matchingNotes(notes: PersonalNote[], filter: NoteFilter, search: string, targets: Map<string, NoteTarget>) {
  const query = searchKey(search.trim());
  return notes.filter((row) => {
    if (filter !== "all" && (!row.task || row.done !== (filter === "done"))) return false;
    const reference = row.link && targets.get(targetKey(row.link));
    return !query || searchKey(row.text + " " + (reference?.name ?? "")).includes(query);
  }).sort((a, b) => Number(b.pinned) - Number(a.pinned) || Number(a.done) - Number(b.done) || b.updatedAt - a.updatedAt);
}

export function noteId() {
  return browserUuid();
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 8_640_000_000_000_000;
}

function parseNote(value: unknown, portable: boolean): PersonalNote {
  const keys = ["text", "task", "done", "pinned", "createdAt", "updatedAt"];
  if (!portable) keys.push("id", "link");
  if (!record(value) || Object.keys(value).some((key) => !keys.includes(key))
    || typeof value.text !== "string" || !value.text.trim() || value.text.length > notebookLimits.text
    || typeof value.task !== "boolean" || typeof value.done !== "boolean" || (value.done && !value.task)
    || typeof value.pinned !== "boolean" || !stamp(value.createdAt) || !stamp(value.updatedAt) || value.updatedAt < value.createdAt) {
    throw new Error("A note has invalid text, fields or dates.");
  }
  const id = portable ? noteId() : value.id;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new Error("Invalid note identifier.");
  const note: PersonalNote = {
    id, text: value.text, task: value.task, done: value.done, pinned: value.pinned,
    createdAt: value.createdAt, updatedAt: value.updatedAt,
  };
  if (value.link !== undefined) {
    const link = value.link;
    if (!record(link) || (link.kind !== "scene" && link.kind !== "actor" && link.kind !== "journal")
      || typeof link.id !== "string" || !link.id || link.id.length > 512) throw new Error("Invalid local reference.");
    note.link = { kind: link.kind, id: link.id };
  }
  return note;
}

const format = "open-tabletop.personal-notebook";
function checkSize(text: string) {
  if (text.length > notebookLimits.bytes || new TextEncoder().encode(text).byteLength > notebookLimits.bytes) {
    throw new Error("Each notebook can hold up to 512 KiB. Download a backup before removing older entries.");
  }
}

function checkCount(count: number) {
  if (count > notebookLimits.count) throw new Error("A notebook can hold up to 200 entries.");
}

export function savedLink(key: string): NoteLink | undefined {
  const separator = key.indexOf(":");
  const kind = key.slice(0, separator);
  const id = key.slice(separator + 1);
  if (separator > 0 && (kind === "scene" || kind === "journal" || kind === "actor") && id && id.length <= 512) return { kind, id };
}

function parseDraft(value: unknown, notes: PersonalNote[]): NoteDraft {
  if (!record(value) || Object.keys(value).some((key) => !["text", "task", "link", "edit"].includes(key))
    || typeof value.text !== "string" || value.text.length > notebookLimits.text
    || typeof value.task !== "boolean" || typeof value.link !== "string"
    || (value.link && !savedLink(value.link))
    || (value.edit !== undefined && (typeof value.edit !== "string" || !notes.some((row) => row.id === value.edit)))) {
    throw new Error("The saved draft could not be read.");
  }
  return { text: value.text, task: value.task, link: value.link, edit: value.edit };
}

/** Record identifiers and link targets never leave this browser, even in a backup. */
export function encodeNotes(notes: PersonalNote[], portable = false) {
  return serialize(validatedNotes(notes, portable));
}

function validatedNotes(notes: PersonalNote[], portable: boolean) {
  checkCount(notes.length);
  if (new Set(notes.map((row) => row.id)).size !== notes.length) throw new Error("Duplicate note identifier.");
  return notes.map((row) => {
    const note = parseNote(row, false);
    const { text, task, done, pinned, createdAt, updatedAt } = note;
    return portable ? { text, task, done, pinned, createdAt, updatedAt } : note;
  });
}

function serialize(notes: unknown[], draft?: NoteDraft) {
  const result = JSON.stringify({ format, version: 1, notes, draft });
  checkSize(result);
  return result;
}

/** Write the draft and entries together. A submit can never leave a duplicate draft after a reload. */
export function encodeNotebook(notes: PersonalNote[], draft: NoteDraft | undefined, previous: PersonalNote[]) {
  // Notes are immutable once validated. Don't revalidate all 200 entries for every keystroke.
  return serialize(notes === previous ? notes : validatedNotes(notes, false), draft && parseDraft(draft, notes));
}

export function decodeNotebook(raw: string, portable = false) {
  checkSize(raw);
  let data: unknown;
  try { data = JSON.parse(raw); } catch { throw new Error("Choose a readable notebook backup (.json)."); }
  if (!record(data) || data.format !== format || data.version !== 1 || !Array.isArray(data.notes)
    || Object.keys(data).some((key) => !["format", "version", "notes"].includes(key) && (portable || key !== "draft"))) throw new Error("Choose a supported personal notebook backup.");
  checkCount(data.notes.length);
  const notes = data.notes.map((row) => parseNote(row, portable));
  if (new Set(notes.map((note) => note.id)).size !== notes.length) throw new Error("Duplicate note identifier.");
  return { notes, draft: data.draft === undefined ? undefined : parseDraft(data.draft, notes) };
}

export function decodeNotes(raw: string, portable = false): PersonalNote[] {
  return decodeNotebook(raw, portable).notes;
}

export async function reviewNotebook(file: Pick<File, "size" | "arrayBuffer">, current: PersonalNote[]) {
  if (file.size > notebookLimits.bytes) throw new Error("Choose a notebook backup up to 512 KiB.");
  const rows = decodeNotes(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()), true);
  const key = (row: PersonalNote) => JSON.stringify([row.task, row.text.trim()]);
  const known = new Set(current.map(key));
  const additions = rows.filter((row) => {
    const id = key(row);
    if (known.has(id)) return false;
    known.add(id);
    return true;
  });
  // A full restore can exceed the space left beside an existing draft. Keep
  // the default merge available and let saveNotebook check the chosen rows.
  encodeNotes([...current, ...additions]);
  return { additions, skipped: rows.length - additions.length, all: rows };
}

export function notesAsText(notes: PersonalNote[]) {
  return [...notes].sort((a, b) => a.createdAt - b.createdAt).map((row) => {
    const task = row.task ? row.done ? "[x] " : "[ ] " : "";
    return new Date(row.createdAt).toISOString().slice(0, 10) + (row.pinned ? " · Pinned" : "") + "\n" + task + row.text;
  }).join("\n\n") + "\n";
}
