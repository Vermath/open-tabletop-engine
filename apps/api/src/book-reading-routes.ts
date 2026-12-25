import {
  type BookEntryState, type BookReadingCommand, type BookReadingDetails, type BookReadingEntry, type BookReadingInfo, type BookReadingPage, type BookReadingSave, type BookReadingStart,
  type DndCustomContentKind, type RulebookCampaignReceipt, type StoredBookEntry, type StoredBookReading, type StoredRulebook,
} from "@open-tabletop/api-contracts";
import { bookEntryStates, bookReadingLimits } from "@open-tabletop/api-contracts/book-readings";
import { createEvent, createTimestamped, type Campaign } from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID } from "@open-tabletop/system-sdk";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { bookSections } from "./book-entries.js";
import { bookPolicyProblem, canReadBooks, commandReading, type BookReaderService } from "./book-reader.js";
import { dropReadings } from "./campaign-records.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import { requireContentEditor } from "./dnd-content-items.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import { applyRulebook, bookInfo, RulebookError } from "./rulebook-routes.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

type CampaignParams = { campaignId: string };
type ReadingParams = CampaignParams & { readingId: string };
/** Books one GM can have in progress or waiting for review. */
const booksAtOnce = 5;

export type BookRoutes = AuthenticatedCampaignRoutes & { bookReader: BookReaderService };

function readingInfo(store: StateStore, row: StoredBookReading): BookReadingInfo {
  const counts = Object.fromEntries(bookEntryStates.map((state) => [state, 0])) as Record<BookEntryState, number>;
  const kinds: Partial<Record<DndCustomContentKind, number>> = {};
  for (const entry of store.state.bookReadingEntries) {
    if (entry.readingId !== row.id) continue;
    counts[entry.state]++;
    kinds[entry.kind] = (kinds[entry.kind] ?? 0) + 1;
  }
  return {
    id: row.id, name: row.name, pageCount: row.pageCount, status: row.status, phase: row.status === "ready" ? "done" : row.mapped ? "building" : "finding",
    ...(row.problem && { problem: row.problem }), ...(row.needsSignIn && { needsSignIn: true }), ...(row.listed && { listed: true }),
    sections: { done: row.sections.filter((section) => section.found).length, total: row.sections.length },
    skipped: row.sections.filter((section) => section.skipped).map(({ first, last }) => ({ first, last })),
    counts, kinds, createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}

/** Only a GM who may add content to this campaign, and use its AI, gets this far. */
export function createReadingEditor(dependencies: AuthenticatedCampaignRoutes) {
  const { store } = dependencies;
  return function readingEditor(request: FastifyRequest<{ Params: CampaignParams }>, reply: FastifyReply, changing = true) {
    reply.header("Cache-Control", "private, no-store");
    const userId = requireContentEditor(dependencies, request, reply);
    if (typeof userId !== "string") return { response: userId };
    if (!canReadBooks(store, userId, request.params.campaignId)) return { response: forbidden(reply, "Your seat can’t have the AI read a book for this campaign.") };
    if (changing && !opaqueHeaderText(request.headers["idempotency-key"])) {
      return { response: badRequest(reply, "Reading a book requires an Idempotency-Key header.") };
    }
    const campaign = store.state.campaigns.find((row) => row.id === request.params.campaignId);
    if (!campaign) return { response: notFound(reply, "Campaign not found") };
    return { userId, campaign };
  };
}

/** Save the text and let the AI start on it. `listed` names what is in it, when that is known already. */
export function beginReading({ store, bookReader }: Pick<BookRoutes, "store" | "bookReader">, reply: FastifyReply, input: {
  userId: string; campaign: Campaign; name: string; pages: BookReadingPage[]; listed?: ReadonlyArray<Pick<StoredBookEntry, "kind" | "name" | "pages" | "parent">>;
}) {
  const { userId, campaign, pages, listed } = input;
  const problem = bookPolicyProblem(store, campaign.id);
  if (problem) return forbidden(reply, problem);
  if (store.state.bookReadings.filter((row) => row.ownerUserId === userId).length >= booksAtOnce) {
    return conflict(reply, `You already have ${booksAtOnce} books in progress. Save or remove one first.`);
  }
  // In a list of known entries, only classes and subclasses are looked through first, for the names of their pools.
  const classPages = new Set(listed?.flatMap((entry) => entry.kind === "class" || entry.kind === "subclass" ? entry.pages : []));
  const sections = bookSections(listed ? pages.filter(({ page }) => classPages.has(page)) : pages);
  const row: StoredBookReading = createTimestamped("bkr", {
    campaignId: campaign.id, ownerUserId: userId, name: input.name, pageCount: pages.length, status: "reading" as const, sections, pools: [],
    ...(listed && { listed: true as const, ...(!sections.length && { mapped: true as const }) }),
  });
  store.state.bookReadings.push(row);
  for (const { page, text } of pages) store.state.bookReadingPages.push({ id: `${row.id}:${page}`, readingId: row.id, page, text });
  for (const [order, entry] of (listed ?? []).entries()) {
    store.state.bookReadingEntries.push(createTimestamped("bke", { ...entry, readingId: row.id, order, state: "waiting" as const, notes: [], byHand: [] }));
  }
  appendServerAuditLog(store, userId, { campaignId: campaign.id, targetId: row.id, targetType: "rulebook", action: "dnd.book_reading.start", after: { pages: pages.length, ...(listed && { entries: listed.length }) } });
  store.save();
  bookReader.wake(row.id);
  return reply.code(202).send(readingInfo(store, row));
}

export function registerBookReadingRoutes(app: FastifyInstance, dependencies: BookRoutes) {
  const { store, broadcast, bookReader } = dependencies;

  const readingEditor = createReadingEditor(dependencies);
  const owned = (userId: string, { campaignId, readingId }: ReadingParams) =>
    store.state.bookReadings.find((row) => row.id === readingId && row.campaignId === campaignId && row.ownerUserId === userId);
  function audit(userId: string, campaign: Campaign, readingId: string, action: string, after: Record<string, unknown>) {
    appendServerAuditLog(store, userId, { campaignId: campaign.id, targetId: readingId, targetType: "rulebook", action, after });
  }

  app.get<{ Params: CampaignParams }>("/api/v1/campaigns/:campaignId/dnd/book-readings", async (request, reply) => {
    const seat = readingEditor(request, reply, false);
    if ("response" in seat) return seat.response;
    const readings = store.state.bookReadings.filter((row) => row.ownerUserId === seat.userId && row.campaignId === seat.campaign.id);
    return { readings: readings.map((row) => readingInfo(store, row)) };
  });

  app.post<{ Params: CampaignParams; Body: BookReadingStart }>("/api/v1/campaigns/:campaignId/dnd/book-readings", { bodyLimit: bookReadingLimits.bodyBytes }, async (request, reply) => {
    const seat = readingEditor(request, reply);
    if ("response" in seat) return seat.response;
    const { userId, campaign } = seat;
    const pages = request.body.pages.filter(({ text }) => text.trim()).sort((a, b) => a.page - b.page);
    if (new Set(pages.map(({ page }) => page)).size !== pages.length) return badRequest(reply, "Every page needs its own number.");
    const size = pages.reduce((sum, { text }) => sum + text.length, 0);
    if (size < 200) return badRequest(reply, "This book has no text to read. A scanned book needs text recognition first.");
    if (size > bookReadingLimits.totalCharacters) return badRequest(reply, "This book is too long to read in one go. Split it in two.");
    return beginReading(dependencies, reply, { userId, campaign, name: request.body.name.trim(), pages });
  });

  app.get<{ Params: ReadingParams }>("/api/v1/campaigns/:campaignId/dnd/book-readings/:readingId", async (request, reply) => {
    const seat = readingEditor(request, reply, false);
    if ("response" in seat) return seat.response;
    const row = owned(seat.userId, request.params);
    if (!row) return notFound(reply, "Book not found");
    const entries = store.state.bookReadingEntries.filter((entry) => entry.readingId === row.id).sort((a, b) => a.order - b.order)
      .map(({ id, kind, name, pages, parent, state, notes, byHand, draft }): BookReadingEntry => ({ id, kind, name, pages, ...(parent && { parent }), state, notes, byHand, ...(draft && { draft }) }));
    return { ...readingInfo(store, row), entries } satisfies BookReadingDetails;
  });

  app.post<{ Params: ReadingParams; Body: BookReadingCommand }>("/api/v1/campaigns/:campaignId/dnd/book-readings/:readingId", async (request, reply) => {
    const seat = readingEditor(request, reply);
    if ("response" in seat) return seat.response;
    const row = owned(seat.userId, request.params);
    if (!row) return notFound(reply, "Book not found");
    const problem = request.body.action !== "pause" && bookPolicyProblem(store, seat.campaign.id);
    if (problem) return forbidden(reply, problem);
    if (!commandReading(store, row, request.body)) return conflict(reply, row.status === "ready" ? "This book is already finished." : row.status === "paused" ? "This book is already paused." : "This book is already being read.");
    row.updatedAt = nextRevisionTimestamp(row.updatedAt);
    store.save();
    if (row.status === "reading") bookReader.wake(row.id);
    else bookReader.halt(row.id);
    return readingInfo(store, row);
  });

  app.delete<{ Params: ReadingParams }>("/api/v1/campaigns/:campaignId/dnd/book-readings/:readingId", async (request, reply) => {
    const seat = readingEditor(request, reply);
    if ("response" in seat) return seat.response;
    const row = owned(seat.userId, request.params);
    if (!row) return notFound(reply, "Book not found");
    dropReadings(store, ({ id }) => id === row.id);
    audit(seat.userId, seat.campaign, row.id, "dnd.book_reading.delete", { deleted: true });
    store.save();
    bookReader.halt(row.id);
    return { deleted: true as const };
  });

  app.post<{ Params: ReadingParams; Body: BookReadingSave }>("/api/v1/campaigns/:campaignId/dnd/book-readings/:readingId/book", async (request, reply) => {
    const seat = readingEditor(request, reply);
    if ("response" in seat) return seat.response;
    const { userId, campaign } = seat;
    const row = owned(userId, request.params);
    if (!row) return notFound(reply, "Book not found");
    const { name, description, leaveOut, expectedUpdatedAt } = request.body;
    if (row.status === "reading") return conflict(reply, "The AI is still reading this book. Pause it first, or wait until it is done.");
    const same = requireExpectedRevision(reply, {
      resourceId: campaign.id, resourceType: "campaign", currentUpdatedAt: campaign.updatedAt, expectedUpdatedAt,
      label: "Campaign", current: { id: campaign.id, updatedAt: campaign.updatedAt },
    });
    if (same !== true) return same;
    const skipped = new Set(leaveOut);
    const kept = store.state.bookReadingEntries.filter((entry) => entry.readingId === row.id && entry.draft && !skipped.has(entry.id)).sort((a, b) => a.order - b.order);
    if (!kept.length) return badRequest(reply, "Keep at least one finished entry.");
    const book: StoredRulebook = createTimestamped("rbk", {
      ownerUserId: userId, systemId: DND_5E_SRD_SYSTEM_ID, name: name.trim(), ...(description?.trim() && { description: description.trim() }),
    });
    const entries = kept.map((entry) => createTimestamped("rbe", { bookId: book.id, draft: { ...entry.draft!, sourceName: book.name } }));
    const before = store.state.rulebookEntries;
    store.state.rulebookEntries = [...before, ...entries];
    let counts: ReturnType<typeof applyRulebook>;
    try { counts = applyRulebook(store, campaign, book); }
    catch (error) {
      store.state.rulebookEntries = before;
      if (error instanceof RulebookError) return reply.code(error.status).send({ error: "rulebook_invalid", message: error.message });
      throw error;
    }
    store.state.rulebooks.push(book);
    dropReadings(store, ({ id }) => id === row.id);
    audit(userId, campaign, book.id, "dnd.rulebook.create", { ...counts, fromPages: row.pageCount });
    store.save();
    // One ordinary campaign update refreshes each seat through its own snapshot. The book's contents are never broadcast.
    broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    return reply.code(201).send({ book: bookInfo(store, campaign.id, userId, book.id), campaignUpdatedAt: campaign.updatedAt, ...counts } satisfies RulebookCampaignReceipt);
  });
}
