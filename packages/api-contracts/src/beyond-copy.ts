import type { DndCustomContentKind, Timestamps } from "./domain-types.js";
import { dndCustomContentKinds } from "./domain-types.js";
import { arrayOf, schemaRef } from "./openapi-helpers.js";

// A GM's own D&D Beyond content, copied once and kept on the server. The AI
// builds books from this copy, so D&D Beyond is only needed for the copying.

/** `partBytes` keeps one uploaded part of a saved file below the proxy's request limit. */
export const beyondCopyLimits = { cookieCharacters: 8_000, books: 2_000, partBytes: 24 * 1024 * 1024, bookBytes: 64 * 1024 * 1024 } as const;

export type BeyondCounts = Partial<Record<DndCustomContentKind, number>>;

export interface BeyondBookInfo {
  sourceId: number;
  name: string;
  counts: BeyondCounts;
  /** How many of those have the same name as something the app already includes. */
  included: BeyondCounts;
}

export interface BeyondCopyInfo {
  copying?: { step: string; done: number; total: number };
  /** Why the last copy stopped early, in words for the GM. */
  problem?: string;
  /** Kinds that the last copy couldn't get. */
  missing: DndCustomContentKind[];
  copiedAt?: string;
  books: BeyondBookInfo[];
}

export interface BeyondCopyStart {
  /** The CobaltSession cookie of the GM's own account. Used for this copy only, and never saved. */
  cookie: string;
}

/** One book of the copy, as D&D Beyond sent it. `data` is gzipped JSON in base64. */
export interface BeyondFileBook { sourceId: number; name: string; data: string }
export interface BeyondCopyFile {
  format: "open-tabletop-dndbeyond-copy";
  version: 1;
  copiedAt: string;
  /** Names for the numbers in the records. Same encoding as a book. */
  names: string;
  books: BeyondFileBook[];
}

export interface BeyondReadingStart {
  sourceId: number;
  kinds: DndCustomContentKind[];
  /** Also build entries that have the same name as something the app already includes. */
  withIncluded?: boolean;
}

export interface StoredBeyondCopy extends Timestamps { id: string; ownerUserId: string; copiedAt: string; names: string; missing: DndCustomContentKind[] }
export interface StoredBeyondBook extends BeyondFileBook, Timestamps { id: string; copyId: string; counts: BeyondCounts; included: BeyondCounts }

const count = { type: "integer", minimum: 0 };
const text = { type: "string" };
const date = { type: "string", format: "date-time" };
const kind = { type: "string", enum: dndCustomContentKinds };
const sourceId = { type: "integer", minimum: 0, maximum: 10_000_000 };
const name = { type: "string", minLength: 1, maxLength: 200, pattern: "\\S" };
const packed = { type: "string", maxLength: beyondCopyLimits.partBytes, pattern: "^[A-Za-z0-9+/]+={0,2}$" };
const counts = { type: "object", additionalProperties: false, properties: Object.fromEntries(dndCustomContentKinds.map((entry) => [entry, count])) };

export const beyondCopySchemas = {
  BeyondBookInfo: { type: "object", additionalProperties: false, required: ["sourceId", "name", "counts", "included"], properties: { sourceId, name: text, counts, included: counts } },
  BeyondCopyInfo: {
    type: "object", additionalProperties: false, required: ["missing", "books"],
    properties: {
      copying: { type: "object", additionalProperties: false, required: ["step", "done", "total"], properties: { step: text, done: count, total: count } },
      problem: text, missing: arrayOf(kind), copiedAt: date, books: arrayOf(schemaRef("BeyondBookInfo")),
    },
  },
  BeyondCopyStart: {
    type: "object", additionalProperties: false, required: ["cookie"],
    properties: { cookie: { type: "string", minLength: 1, maxLength: beyondCopyLimits.cookieCharacters, writeOnly: true } },
  },
  BeyondCopyFile: {
    type: "object", additionalProperties: false, required: ["format", "version", "copiedAt", "names", "books"],
    properties: {
      format: { type: "string", enum: ["open-tabletop-dndbeyond-copy"] }, version: { type: "integer", enum: [1] }, copiedAt: date, names: packed,
      books: { type: "array", maxItems: beyondCopyLimits.books, items: { type: "object", additionalProperties: false, required: ["sourceId", "name", "data"], properties: { sourceId, name, data: packed } } },
    },
  },
  BeyondReadingStart: {
    type: "object", additionalProperties: false, required: ["sourceId", "kinds"],
    properties: { sourceId, kinds: { type: "array", items: kind, minItems: 1, uniqueItems: true }, withIncluded: { type: "boolean" } },
  },
};
