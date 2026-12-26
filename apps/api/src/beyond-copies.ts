/** Keeps what a GM copied from D&D Beyond, so it can be built from later without asking D&D Beyond again. */
import type { BeyondCopyFile, BeyondCopyInfo, BeyondCounts, DndCustomContentKind, StoredBeyondBook, StoredBeyondCopy } from "@open-tabletop/api-contracts";
import { beyondCopyLimits } from "@open-tabletop/api-contracts/beyond-copy";
import { dndCustomContentKinds } from "@open-tabletop/api-contracts/domain-types";
import { createTimestamped, nowIso } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { flushStore } from "./app-values.js";
import { BeyondStopped, homebrewSource, pullBeyond, type BeyondRecord } from "./beyond-client.js";
import { alreadyIncluded, type BeyondNames } from "./beyond-text.js";
import { canReadBooks } from "./book-reader.js";
import type { DurableMutationCoordinator } from "./request-durability.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

const zip = promisify(gzip), unzip = promisify(gunzip);
/** What one uploaded file may unpack to in all. */
const fileBytes = 400 * 1024 * 1024;

export class BeyondFileError extends Error {}

const pack = async (value: unknown) => (await zip(JSON.stringify(value))).toString("base64");
async function unpack(data: string, limit: number = beyondCopyLimits.bookBytes): Promise<{ value: unknown; bytes: number }> {
  const bytes = await unzip(Buffer.from(data, "base64"), { maxOutputLength: limit });
  return { value: JSON.parse(bytes.toString("utf8")) as unknown, bytes: bytes.length };
}

function readRecords(value: unknown): BeyondRecord[] | undefined {
  if (!Array.isArray(value)) return;
  const records = value.flatMap((row): BeyondRecord[] => {
    if (!isRecord(row) || !isRecord(row.data) || typeof row.name !== "string" || !row.name.trim() || row.name.length > 160) return [];
    const kind = dndCustomContentKinds.find((entry) => entry === row.kind);
    const words = (entry: unknown): entry is string => typeof entry === "string" && entry.length <= 160;
    return kind ? [{ kind, name: row.name, ...(words(row.parent) && { parent: row.parent }), ...(Array.isArray(row.classes) && { classes: row.classes.filter(words) }), data: row.data }] : [];
  });
  return records.length === value.length ? records : undefined;
}

export const recordsOf = async (book: Pick<StoredBeyondBook, "data">) => readRecords((await unpack(book.data)).value) ?? [];
export async function namesOf(copy: StoredBeyondCopy): Promise<BeyondNames> {
  const { value } = await unpack(copy.names);
  return isRecord(value) ? value : {};
}

type PackedBook = Pick<StoredBeyondBook, "sourceId" | "name" | "data" | "counts" | "included">;
async function packBook(sourceId: number, name: string, records: readonly BeyondRecord[]): Promise<PackedBook> {
  const counts: BeyondCounts = {}, included: BeyondCounts = {};
  for (const record of records) {
    counts[record.kind] = (counts[record.kind] ?? 0) + 1;
    if (alreadyIncluded(record)) included[record.kind] = (included[record.kind] ?? 0) + 1;
  }
  return { sourceId, name, data: await pack(records), counts, included };
}

/** Validate and repack only request data. No live store objects may cross this boundary. */
export async function prepareBeyondFile(file: BeyondCopyFile) {
  let left = fileBytes;
  const books = new Map<number, PackedBook>();
  let names: unknown;
  try {
    names = (await unpack(file.names, 4 * 1024 * 1024)).value;
    for (const book of file.books) {
      const { value, bytes } = await unpack(book.data, Math.min(left, beyondCopyLimits.bookBytes));
      left -= bytes;
      const records = readRecords(value);
      if (!records) throw new BeyondFileError();
      books.set(book.sourceId, await packBook(book.sourceId, book.name.trim(), records));
    }
  } catch (error) { throw new BeyondFileError("This file isn’t a D&D Beyond copy, or it is damaged.", { cause: error }); }
  if (!isRecord(names)) throw new BeyondFileError("This file isn’t a D&D Beyond copy, or it is damaged.");
  return { copiedAt: file.copiedAt, names: await pack(names), books: [...books.values()] };
}

export interface BeyondCopierRuntime {
  app: FastifyInstance;
  store: StateStore;
  durableMutations: DurableMutationCoordinator;
  fetch?: typeof fetch;
  pauseMs?: number;
}

export function createBeyondCopier({ app, store, durableMutations, fetch: send, pauseMs }: BeyondCopierRuntime) {
  // The cookie lives in the running job and nowhere else.
  const running = new Map<string, { stop: AbortController; progress: NonNullable<BeyondCopyInfo["copying"]> }>();
  const problems = new Map<string, string>();
  let closed = false;

  const copyOf = (userId: string) => store.state.beyondCopies.find((row) => row.ownerUserId === userId);
  const booksOf = (userId: string) => {
    const copy = copyOf(userId);
    return copy ? store.state.beyondBooks.filter((row) => row.copyId === copy.id) : [];
  };

  function save(userId: string, input: Pick<StoredBeyondCopy, "copiedAt" | "names" | "missing"> & { books: readonly PackedBook[] }, replace: boolean) {
    const { books, ...rest } = input;
    let copy = copyOf(userId);
    if (!copy) store.state.beyondCopies.push(copy = createTimestamped("bcp", { ownerUserId: userId, ...rest }));
    else Object.assign(copy, rest, { updatedAt: nextRevisionTimestamp(copy.updatedAt) });
    const { id } = copy, fresh = new Set(books.map((book) => book.sourceId));
    store.state.beyondBooks = store.state.beyondBooks.filter((row) => row.copyId !== id || !replace && !fresh.has(row.sourceId));
    for (const book of books) store.state.beyondBooks.push(createTimestamped("bcb", { copyId: id, ...book }));
  }

  function loadPrepared(userId: string, input: Awaited<ReturnType<typeof prepareBeyondFile>>) {
    problems.delete(userId);
    save(userId, { ...input, missing: copyOf(userId)?.missing ?? [] }, false);
  }

  /** Parts D&D Beyond didn't send this time stay as they were in the last copy. */
  async function keepOlder(userId: string, books: Map<number, { name: string; records: BeyondRecord[] }>, missing: readonly DndCustomContentKind[], signal: AbortSignal) {
    if (!missing.length) return;
    for (const old of booksOf(userId)) {
      signal.throwIfAborted();
      if (!missing.some((kind) => old.counts[kind])) continue;
      const book = books.get(old.sourceId) ?? { name: old.name, records: [] };
      const known = new Set(book.records.map((record) => record.kind + ":" + String(record.data.id)));
      const records = await recordsOf(old);
      signal.throwIfAborted();
      book.records.push(...records.filter((record) => missing.includes(record.kind) && !known.has(record.kind + ":" + String(record.data.id))));
      if (book.records.length) books.set(old.sourceId, book);
    }
  }

  async function copy(userId: string, campaignId: string, cookie: string, stop: AbortController) {
    const { signal } = stop;
    try {
      const pulled = await pullBeyond({
        cookie, signal, ...(send && { fetch: send }), ...(pauseMs !== undefined && { pauseMs }),
        onStep: (step, done, total) => { const job = running.get(userId); if (job?.stop === stop) job.progress = { step, done, total }; },
      });
      signal.throwIfAborted();
      await keepOlder(userId, pulled.books, pulled.missing, signal);
      const books: PackedBook[] = [];
      for (const [sourceId, book] of pulled.books) {
        signal.throwIfAborted();
        books.push(await packBook(sourceId, book.name, book.records));
      }
      signal.throwIfAborted();
      const names = await pack(pulled.names);
      signal.throwIfAborted();
      await durableMutations.runExclusive(() => {
        signal.throwIfAborted();
        if (!canReadBooks(store, userId, campaignId)) throw new BeyondStopped("You can no longer add content to this campaign.");
        save(userId, { copiedAt: nowIso(), names, missing: pulled.missing, books }, true);
        store.save();
        flushStore(store);
      });
      if (pulled.problem) problems.set(userId, pulled.problem);
    } catch (error) {
      if (signal.aborted) return;
      if (!(error instanceof BeyondStopped)) app.log.error({ err: error }, "A D&D Beyond copy failed");
      problems.set(userId, error instanceof BeyondStopped ? error.message : "Something went wrong while copying. Try again.");
    } finally {
      if (running.get(userId)?.stop === stop) running.delete(userId);
    }
  }

  return {
    book: (userId: string, sourceId: number) => booksOf(userId).find((row) => row.sourceId === sourceId),
    copyOf,
    busy: (userId: string) => running.has(userId),

    info(userId: string): BeyondCopyInfo {
      const saved = copyOf(userId), copying = running.get(userId)?.progress, problem = problems.get(userId);
      return {
        ...(copying && { copying }), ...(problem && { problem }), missing: saved?.missing ?? [], ...(saved && { copiedAt: saved.copiedAt }),
        books: booksOf(userId).map(({ sourceId, name, counts, included }) => ({ sourceId, name, counts, included }))
          .sort((a, b) => Number(a.sourceId === homebrewSource) - Number(b.sourceId === homebrewSource) || a.name.localeCompare(b.name)),
      };
    },

    start(userId: string, campaignId: string, cookie: string) {
      const stop = new AbortController();
      problems.delete(userId);
      running.set(userId, { stop, progress: { step: "Signing in", done: 0, total: 1 } });
      void copy(userId, campaignId, cookie, stop);
      // An accepted refresh can reach this point after preClose. Initialise its
      // normal progress and replay response, then cancel the first wait just
      // as if preClose had arrived immediately after the request.
      if (closed) stop.abort();
    },

    stop(userId: string) {
      running.get(userId)?.stop.abort();
      running.delete(userId);
    },

    /** Deletes the saved copy. The caller saves the store. */
    drop(userId: string): boolean {
      const saved = copyOf(userId);
      problems.delete(userId);
      if (!saved) return false;
      store.state.beyondBooks = store.state.beyondBooks.filter((row) => row.copyId !== saved.id);
      store.state.beyondCopies = store.state.beyondCopies.filter((row) => row.id !== saved.id);
      return true;
    },

    file(userId: string): BeyondCopyFile | undefined {
      const saved = copyOf(userId);
      return saved && { format: "open-tabletop-dndbeyond-copy", version: 1, copiedAt: saved.copiedAt, names: saved.names, books: booksOf(userId).map(({ sourceId, name, data }) => ({ sourceId, name, data })) };
    },

    /** Adds the books of a file. The caller saves the store. */
    loadPrepared,
    async load(userId: string, file: BeyondCopyFile) {
      loadPrepared(userId, await prepareBeyondFile(file));
    },

    close() {
      closed = true;
      for (const { stop } of running.values()) stop.abort();
    },
  };
}

export type BeyondCopierService = ReturnType<typeof createBeyondCopier>;
