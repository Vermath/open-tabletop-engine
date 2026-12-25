import type {
  DndCustomContentKind, RulebookCampaignReceipt, RulebookCreate, RulebookDetails, RulebookDraft, RulebookInfo, RulebookList, RulebookPatch,
  RulebookStamp, StoredRulebook, StoredRulebookEntry,
} from "@open-tabletop/api-contracts";
import { createEvent, createTimestamped, type Campaign, type Item } from "@open-tabletop/core";
import { buildDndCustomContent, DND_5E_SRD_SYSTEM_ID } from "@open-tabletop/system-sdk";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { cloneCompendiumProvenance, dndCustomContentPayload, isDndCustomContentItem } from "./campaign-compendium.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import { requireContentEditor } from "./dnd-content-items.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, notFound } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import { rulebookStamp } from "./rulebook-stamp.js";
import { appendServerAuditLog } from "./server-audit.js";
import { cloneRecord } from "./stable-json.js";
import type { StateStore } from "./store.js";

type CampaignParams = { campaignId: string };
type BookParams = CampaignParams & { bookId: string };

export class RulebookError extends Error {
  constructor(readonly status: 400 | 409 | 422, message: string) { super(message); }
}

const entriesOf = (store: StateStore, bookId: string) => store.state.rulebookEntries.filter((entry) => entry.bookId === bookId);

/** Everything a book put in one campaign, including markers for entries the GM deleted there. */
function copiesIn(store: StateStore, campaignId: string, bookId: string): Array<{ item: Item; stamp: RulebookStamp & { removed?: true } }> {
  return store.state.items.flatMap((item) => {
    if (item.campaignId !== campaignId || item.actorId !== undefined) return [];
    const stamp = rulebookStamp(item.data);
    return stamp?.bookId === bookId ? [{ item, stamp }] : [];
  });
}

function changesFor(entries: StoredRulebookEntry[], copies: ReturnType<typeof copiesIn>) {
  const byEntry = new Map(copies.map((copy) => [copy.stamp.entryId, copy]));
  const current = new Set(entries.map((entry) => entry.id));
  const outdated = entries.flatMap((entry) => {
    const copy = byEntry.get(entry.id);
    return copy && !copy.stamp.removed && copy.stamp.entryUpdatedAt !== entry.updatedAt ? [{ entry, copy }] : [];
  });
  return {
    added: entries.filter((entry) => !byEntry.has(entry.id)),
    changed: outdated.filter(({ copy }) => !copy.stamp.edited),
    kept: outdated.filter(({ copy }) => copy.stamp.edited).length,
    removed: copies.filter(({ stamp }) => !current.has(stamp.entryId) && !stamp.edited),
  };
}

function countKinds(kinds: string[]): RulebookInfo["counts"] {
  const counts: RulebookInfo["counts"] = {};
  for (const kind of kinds as DndCustomContentKind[]) counts[kind] = (counts[kind] ?? 0) + 1;
  return counts;
}

export function bookInfo(store: StateStore, campaignId: string, userId: string, bookId: string): RulebookInfo | undefined {
  const book = store.state.rulebooks.find((row) => row.id === bookId && row.ownerUserId === userId);
  const copies = copiesIn(store, campaignId, bookId);
  const shown = copies.filter(({ stamp }) => !stamp.removed);
  if (!book && !shown.length) return;
  const entries = book ? entriesOf(store, bookId) : [];
  const changes = changesFor(entries, copies);
  return {
    id: bookId, owned: !!book, ...(!store.state.rulebooks.some((row) => row.id === bookId) && { deleted: true }), name: book?.name ?? copies[0]!.stamp.bookName,
    ...(book && { updatedAt: book.updatedAt }), ...(book?.description && { description: book.description }),
    counts: countKinds(book ? entries.map((entry) => entry.draft.kind) : shown.map(({ item }) => item.type)),
    ...(copies.length && {
      campaign: {
        entries: shown.length, edited: shown.filter(({ stamp }) => stamp.edited).length,
        // Nobody else can bring this campaign up to date, so don't offer it.
        added: book ? changes.added.length : 0, changed: book ? changes.changed.length : 0, removed: book ? changes.removed.length : 0,
      },
    }),
  };
}

/** Check an entry again with the rules this server has now. */
function checkedDraft(draft: RulebookDraft) {
  const result = buildDndCustomContent({ ...draft, id: "rulebook-entry" });
  if (!result.ok) throw new RulebookError(422, draft.name + " needs a fix before it can be used: " + (result.errors[0]?.message ?? "check its rules."));
  return result.entry;
}

function itemContent(book: StoredRulebook, entry: StoredRulebookEntry): Pick<Item, "type" | "name" | "data"> {
  const built = checkedDraft(entry.draft);
  const rulebook: RulebookStamp = { bookId: book.id, bookName: book.name, entryId: entry.id, entryUpdatedAt: entry.updatedAt };
  return {
    type: built.type, name: built.name,
    data: { ...cloneRecord(built.data), compendiumProvenance: cloneCompendiumProvenance(built.provenance), rulebook },
  };
}

/** Copy a saved book into a campaign, or bring its older copy up to date.
 * The GM's own edits and deletions in that campaign stay as they are. */
export function applyRulebook(store: StateStore, campaign: Campaign, book: StoredRulebook) {
  const { added, changed, kept, removed } = changesFor(entriesOf(store, book.id), copiesIn(store, campaign.id, book.id));
  // Build everything first, so a problem in one entry changes nothing.
  const newContent = added.map((entry) => itemContent(book, entry));
  const newVersions = changed.map(({ entry, copy }) => ({ item: copy.item, content: itemContent(book, entry) }));
  const changedAt = nextRevisionTimestamp(campaign.updatedAt);
  for (const { item, content } of newVersions) Object.assign(item, content, { updatedAt: nextRevisionTimestamp(item.updatedAt) });
  const gone = new Set(removed.map(({ item }) => item.id));
  if (gone.size) store.state.items = store.state.items.filter((item) => !gone.has(item.id));
  for (const content of newContent) {
    store.state.items.push({ ...createTimestamped("itm", { campaignId: campaign.id, systemId: DND_5E_SRD_SYSTEM_ID, ...content }), updatedAt: changedAt });
  }
  campaign.updatedAt = changedAt;
  return { added: added.length, changed: changed.length, removed: removed.length, kept };
}

/** Put campaign entries in a book and link them, or save this campaign's version of ones already in it. */
export function saveToRulebook(store: StateStore, campaignId: string, book: StoredRulebook, itemIds: string[]) {
  const wanted = new Set(itemIds);
  const items = store.state.items.filter((item) => wanted.has(item.id) && isDndCustomContentItem(item, campaignId));
  if (items.length !== wanted.size) throw new RulebookError(409, "One of those entries was removed. Refresh the library.");
  const entries = new Map(entriesOf(store, book.id).map((entry) => [entry.id, entry]));
  const plan = items.map((item) => {
    const stamp = rulebookStamp(item.data);
    if (stamp && stamp.bookId !== book.id && store.state.rulebooks.some((row) => row.id === stamp.bookId)) throw new RulebookError(409, item.name + " already belongs to " + stamp.bookName + ".");
    const draft = dndCustomContentPayload(item).draft as RulebookDraft;
    checkedDraft(draft);
    return { item, draft, entry: stamp?.bookId === book.id ? entries.get(stamp.entryId) : undefined };
  });
  for (const { item, draft, entry } of plan) {
    const saved: StoredRulebookEntry = entry ?? createTimestamped("rbe", { bookId: book.id, draft });
    if (entry) {
      entry.draft = draft;
      entry.updatedAt = nextRevisionTimestamp(entry.updatedAt);
    } else store.state.rulebookEntries.push(saved);
    const rulebook: RulebookStamp = { bookId: book.id, bookName: book.name, entryId: saved.id, entryUpdatedAt: saved.updatedAt };
    item.data = { ...item.data, rulebook };
    item.updatedAt = nextRevisionTimestamp(item.updatedAt);
  }
  return plan.length;
}

export function registerRulebookRoutes(app: FastifyInstance, dependencies: AuthenticatedCampaignRoutes) {
  const { store, broadcast } = dependencies;

  /** Books are only for people who may add content to this campaign. */
  function bookEditor(request: FastifyRequest<{ Params: CampaignParams }>, reply: FastifyReply, changing = true) {
    reply.header("Cache-Control", "private, no-store");
    const userId = requireContentEditor(dependencies, request, reply);
    if (typeof userId !== "string") return { response: userId };
    if (changing && !opaqueHeaderText(request.headers["idempotency-key"])) {
      return { response: badRequest(reply, "Changing books requires an Idempotency-Key header.") };
    }
    const campaign = store.state.campaigns.find((row) => row.id === request.params.campaignId);
    if (!campaign) return { response: notFound(reply, "Campaign not found") };
    return { userId, campaign };
  }
  const owned = (userId: string, bookId: string) =>
    store.state.rulebooks.find((row) => row.id === bookId && row.ownerUserId === userId);
  const sameCampaign = (reply: FastifyReply, campaign: Campaign, expectedUpdatedAt: string) => requireExpectedRevision(reply, {
    resourceId: campaign.id, resourceType: "campaign", currentUpdatedAt: campaign.updatedAt, expectedUpdatedAt,
    label: "Campaign", current: { id: campaign.id, updatedAt: campaign.updatedAt },
  });
  const sameBook = (reply: FastifyReply, book: StoredRulebook, expectedUpdatedAt: string) => requireExpectedRevision(reply, {
    resourceId: book.id, resourceType: "rulebook", currentUpdatedAt: book.updatedAt, expectedUpdatedAt,
    label: "Book", current: { id: book.id, updatedAt: book.updatedAt },
  });
  function failed(reply: FastifyReply, error: unknown) {
    if (!(error instanceof RulebookError)) throw error;
    return error.status === 409 ? conflict(reply, error.message)
      : reply.code(error.status).send({ error: error.status === 422 ? "rulebook_invalid" : "bad_request", message: error.message });
  }
  function finish(userId: string, campaign: Campaign, bookId: string, action: string, counts: Omit<RulebookCampaignReceipt, "book" | "campaignUpdatedAt">) {
    appendServerAuditLog(store, userId, { campaignId: campaign.id, targetId: bookId, targetType: "rulebook", action, after: { ...counts } });
    store.save();
    // One ordinary campaign update refreshes each seat through its own snapshot. The book's contents are never broadcast.
    broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    return { book: bookInfo(store, campaign.id, userId, bookId), campaignUpdatedAt: campaign.updatedAt, ...counts } satisfies RulebookCampaignReceipt;
  }

  app.get<{ Params: CampaignParams }>("/api/v1/campaigns/:campaignId/dnd/rulebooks", async (request, reply) => {
    const seat = bookEditor(request, reply, false);
    if ("response" in seat) return seat.response;
    const { userId, campaign } = seat;
    const ids = new Set(store.state.rulebooks.filter((book) => book.ownerUserId === userId).map((book) => book.id));
    for (const item of store.state.items) {
      if (item.campaignId !== campaign.id || item.actorId !== undefined) continue;
      const stamp = rulebookStamp(item.data);
      if (stamp) ids.add(stamp.bookId);
    }
    const books = [...ids].flatMap((id) => bookInfo(store, campaign.id, userId, id) ?? []);
    return { campaignUpdatedAt: campaign.updatedAt, books: books.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)) } satisfies RulebookList;
  });

  app.post<{ Params: CampaignParams; Body: RulebookCreate }>("/api/v1/campaigns/:campaignId/dnd/rulebooks", async (request, reply) => {
    const seat = bookEditor(request, reply);
    if ("response" in seat) return seat.response;
    const { userId, campaign } = seat;
    const { name, description, itemIds, expectedUpdatedAt } = request.body;
    const same = sameCampaign(reply, campaign, expectedUpdatedAt);
    if (same !== true) return same;
    const book: StoredRulebook = createTimestamped("rbk", {
      ownerUserId: userId, systemId: DND_5E_SRD_SYSTEM_ID, name: name.trim(), ...(description?.trim() && { description: description.trim() }),
    });
    try {
      const added = saveToRulebook(store, campaign.id, book, itemIds);
      store.state.rulebooks.push(book);
      campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
      return reply.code(201).send(finish(userId, campaign, book.id, "dnd.rulebook.create", { added, changed: 0, removed: 0, kept: 0 }));
    } catch (error) { return failed(reply, error); }
  });

  app.get<{ Params: BookParams }>("/api/v1/campaigns/:campaignId/dnd/rulebooks/:bookId", async (request, reply) => {
    const seat = bookEditor(request, reply, false);
    if ("response" in seat) return seat.response;
    const { userId, campaign } = seat;
    const book = owned(userId, request.params.bookId);
    if (!book) return notFound(reply, "Book not found");
    const entries = entriesOf(store, book.id).map(({ bookId: _book, ...entry }) => entry)
      .sort((a, b) => a.draft.name.localeCompare(b.draft.name) || a.id.localeCompare(b.id));
    return { ...bookInfo(store, campaign.id, userId, book.id)!, entries } satisfies RulebookDetails;
  });

  app.patch<{ Params: BookParams; Body: RulebookPatch }>("/api/v1/campaigns/:campaignId/dnd/rulebooks/:bookId", async (request, reply) => {
    const seat = bookEditor(request, reply);
    if ("response" in seat) return seat.response;
    const { userId, campaign } = seat;
    const book = owned(userId, request.params.bookId);
    if (!book) return notFound(reply, "Book not found");
    const { expectedUpdatedAt, name, description, itemIds, removeEntryIds } = request.body;
    const same = sameBook(reply, book, expectedUpdatedAt);
    if (same !== true) return same;
    const removing = new Set(removeEntryIds);
    if (removing.size && entriesOf(store, book.id).filter((entry) => removing.has(entry.id)).length !== removing.size) {
      return conflict(reply, "One of those entries is already gone. Refresh the book.");
    }
    try {
      if (itemIds) saveToRulebook(store, campaign.id, book, itemIds);
    } catch (error) { return failed(reply, error); }
    if (removing.size) store.state.rulebookEntries = store.state.rulebookEntries.filter((entry) => entry.bookId !== book.id || !removing.has(entry.id));
    if (name !== undefined) book.name = name.trim();
    if (description !== undefined) {
      if (description.trim()) book.description = description.trim();
      else delete book.description;
    }
    book.updatedAt = nextRevisionTimestamp(book.updatedAt);
    if (itemIds) campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
    finish(userId, campaign, book.id, "dnd.rulebook.update", { added: itemIds?.length ?? 0, changed: 0, removed: removing.size, kept: 0 });
    return bookInfo(store, campaign.id, userId, book.id);
  });

  app.delete<{ Params: BookParams; Querystring: { expectedUpdatedAt: string } }>("/api/v1/campaigns/:campaignId/dnd/rulebooks/:bookId", async (request, reply) => {
    const seat = bookEditor(request, reply);
    if ("response" in seat) return seat.response;
    const book = owned(seat.userId, request.params.bookId);
    if (!book) return notFound(reply, "Book not found");
    const same = sameBook(reply, book, request.query.expectedUpdatedAt);
    if (same !== true) return same;
    store.state.rulebooks = store.state.rulebooks.filter((row) => row.id !== book.id);
    store.state.rulebookEntries = store.state.rulebookEntries.filter((entry) => entry.bookId !== book.id);
    appendServerAuditLog(store, seat.userId, {
      campaignId: seat.campaign.id, targetId: book.id, targetType: "rulebook", action: "dnd.rulebook.delete", before: { name: book.name }, after: { deleted: true },
    });
    store.save();
    return { deleted: true as const };
  });

  app.post<{ Params: BookParams; Body: { expectedUpdatedAt: string } }>("/api/v1/campaigns/:campaignId/dnd/rulebooks/:bookId/campaign", async (request, reply) => {
    const seat = bookEditor(request, reply);
    if ("response" in seat) return seat.response;
    const { userId, campaign } = seat;
    const book = owned(userId, request.params.bookId);
    if (!book) return notFound(reply, "Book not found");
    const same = sameCampaign(reply, campaign, request.body.expectedUpdatedAt);
    if (same !== true) return same;
    try {
      return finish(userId, campaign, book.id, "dnd.rulebook.use", applyRulebook(store, campaign, book));
    } catch (error) { return failed(reply, error); }
  });

  app.delete<{ Params: BookParams; Querystring: { expectedUpdatedAt: string } }>(
    "/api/v1/campaigns/:campaignId/dnd/rulebooks/:bookId/campaign", async (request, reply) => {
      const seat = bookEditor(request, reply);
      if ("response" in seat) return seat.response;
      const { userId, campaign } = seat;
      const { bookId } = request.params;
      const copies = copiesIn(store, campaign.id, bookId);
      if (!copies.length) return notFound(reply, "That book isn’t on in this campaign.");
      const same = sameCampaign(reply, campaign, request.query.expectedUpdatedAt);
      if (same !== true) return same;
      const gone = new Set(copies.map(({ item }) => item.id));
      store.state.items = store.state.items.filter((item) => !gone.has(item.id));
      campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
      const removed = copies.filter(({ stamp }) => !stamp.removed).length;
      return finish(userId, campaign, bookId, "dnd.rulebook.stop", { added: 0, changed: 0, removed, kept: 0 });
    },
  );
}
