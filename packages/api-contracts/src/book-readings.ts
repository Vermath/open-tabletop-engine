import type { DndCustomContentKind, Timestamps } from "./domain-types.js";
import { dndCustomContentKinds } from "./domain-types.js";
import { arrayOf, schemaRef } from "./openapi-helpers.js";
import type { RulebookDraft } from "./rulebooks.js";

// Reading a book: the GM's browser takes the text out of a PDF, the server's AI
// workers turn it into entries, and the GM reviews and saves them as one book.

export const bookReadingLimits = { pages: 1_500, pageCharacters: 20_000, totalCharacters: 6_000_000, bodyBytes: 16 * 1024 * 1024 } as const;

export interface BookReadingPage { page: number; text: string }

/** `ready` runs by itself. `by_hand` keeps some rules as text for the table.
 * `look` needs the GM's eye, and `failed` has nothing that can be saved. */
export const bookEntryStates = ["waiting", "ready", "by_hand", "look", "failed"] as const;
export type BookEntryState = typeof bookEntryStates[number];

export interface BookReadingEntry {
  id: string;
  kind: DndCustomContentKind;
  name: string;
  pages: number[];
  /** The class a subclass belongs to. */
  parent?: string;
  state: BookEntryState;
  /** Problems the GM should look at. */
  notes: string[];
  /** Rules that stay readable text. */
  byHand: string[];
  draft?: RulebookDraft;
}

export interface BookReadingInfo extends Timestamps {
  id: string;
  name: string;
  pageCount: number;
  status: "reading" | "paused" | "ready";
  phase: "finding" | "building" | "done";
  /** Why it stopped, in words for the GM. */
  problem?: string;
  /** Built from a D&D Beyond copy, where the list of entries is known from the start. */
  listed?: true;
  /** The problem goes away once the server's AI account is signed in. */
  needsSignIn?: true;
  sections: { done: number; total: number };
  /** Pages the AI couldn't look through. */
  skipped: Array<{ first: number; last: number }>;
  counts: Record<BookEntryState, number>;
  kinds: Partial<Record<DndCustomContentKind, number>>;
}

export interface BookReadingDetails extends BookReadingInfo { entries: BookReadingEntry[] }

export interface BookReadingStart { name: string; pages: BookReadingPage[] }
export interface BookReadingCommand {
  action: "pause" | "resume" | "retry";
  /** For `retry`. Without it, every entry that failed is built again. */
  entryIds?: string[];
}
export interface BookReadingSave {
  name: string;
  description?: string;
  /** Entries to leave out. Failed ones are never saved. */
  leaveOut: string[];
  /** The campaign's revision, because the new book is turned on in it. */
  expectedUpdatedAt: string;
}

/** What one map worker found in its pages. */
export interface BookFoundEntry { kind: DndCustomContentKind; name: string; pages: number[]; parent?: string; pools?: string[] }

export interface StoredBookReading extends Timestamps {
  id: string;
  campaignId: string;
  ownerUserId: string;
  name: string;
  pageCount: number;
  status: BookReadingInfo["status"];
  problem?: string;
  needsSignIn?: true;
  listed?: true;
  /** Parts of the book to look through. `found` appears when one is done. */
  sections: Array<{ first: number; last: number; found?: BookFoundEntry[]; skipped?: true }>;
  /** Set once the sections are merged into entries. */
  mapped?: true;
  /** Resource pools the book uses, so every worker writes the same key. */
  pools: string[];
  /** The usage record of the current run. */
  threadId?: string;
}
export interface StoredBookPage extends BookReadingPage { id: string; readingId: string }
export interface StoredBookEntry extends BookReadingEntry, Timestamps { readingId: string; order: number }

const id = { type: "string", minLength: 1, maxLength: 200 };
const text = { type: "string" };
const date = { type: "string", format: "date-time" };
const count = { type: "integer", minimum: 0 };
const page = { type: "integer", minimum: 1, maximum: 100_000 };
const kind = { type: "string", enum: dndCustomContentKinds };
const name = { type: "string", minLength: 1, maxLength: 160, pattern: "\\S" };
const info = {
  id, name: text, pageCount: count, status: { type: "string", enum: ["reading", "paused", "ready"] },
  phase: { type: "string", enum: ["finding", "building", "done"] }, problem: text, needsSignIn: { type: "boolean" }, listed: { type: "boolean" },
  sections: { type: "object", additionalProperties: false, required: ["done", "total"], properties: { done: count, total: count } },
  skipped: arrayOf({ type: "object", additionalProperties: false, required: ["first", "last"], properties: { first: page, last: page } }),
  counts: { type: "object", additionalProperties: false, required: [...bookEntryStates], properties: Object.fromEntries(bookEntryStates.map((state) => [state, count])) },
  kinds: { type: "object", additionalProperties: false, properties: Object.fromEntries(dndCustomContentKinds.map((entry) => [entry, count])) },
  createdAt: date, updatedAt: date,
};
const infoRequired = ["id", "name", "pageCount", "status", "phase", "sections", "skipped", "counts", "kinds", "createdAt", "updatedAt"];

export const bookReadingSchemas = {
  BookReadingInfo: { type: "object", additionalProperties: false, required: infoRequired, properties: info },
  BookReadingEntry: {
    type: "object", additionalProperties: false, required: ["id", "kind", "name", "pages", "state", "notes", "byHand"],
    properties: {
      id, kind, name: text, pages: arrayOf(page), parent: text, state: { type: "string", enum: bookEntryStates },
      notes: arrayOf(text), byHand: arrayOf(text), draft: schemaRef("DndCustomContentDraft"),
    },
  },
  BookReadingDetails: {
    type: "object", additionalProperties: false, required: [...infoRequired, "entries"],
    properties: { ...info, entries: arrayOf(schemaRef("BookReadingEntry")) },
  },
  BookReadingPage: {
    type: "object", additionalProperties: false, required: ["page", "text"],
    properties: { page, text: { type: "string", maxLength: bookReadingLimits.pageCharacters } },
  },
  BookReadingStart: {
    type: "object", additionalProperties: false, required: ["name", "pages"],
    properties: { name, pages: { type: "array", items: schemaRef("BookReadingPage"), minItems: 1, maxItems: bookReadingLimits.pages } },
  },
  BookReadingCommand: {
    type: "object", additionalProperties: false, required: ["action"],
    properties: { action: { type: "string", enum: ["pause", "resume", "retry"] }, entryIds: { type: "array", items: id, minItems: 1, maxItems: 5_000, uniqueItems: true } },
  },
  BookReadingSave: {
    type: "object", additionalProperties: false, required: ["name", "leaveOut", "expectedUpdatedAt"],
    properties: { name, description: { type: "string", maxLength: 2_000 }, leaveOut: { type: "array", items: id, maxItems: 5_000, uniqueItems: true }, expectedUpdatedAt: date },
  },
};
