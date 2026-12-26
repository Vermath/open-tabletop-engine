import type { BeyondCopyFile, BeyondCopyStart, BeyondReadingStart, DndCustomContentKind } from "@open-tabletop/api-contracts";
import { beyondCopyLimits } from "@open-tabletop/api-contracts/beyond-copy";
import { bookReadingLimits } from "@open-tabletop/api-contracts/book-readings";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { beyondCookie } from "./beyond-client.js";
import { BeyondFileError, namesOf, prepareBeyondFile, recordsOf, type BeyondCopierService } from "./beyond-copies.js";
import { alreadyIncluded, beyondPages } from "./beyond-text.js";
import { beginReading, createReadingEditor, type BookRoutes } from "./book-reading-routes.js";
import { canReadBooks } from "./book-reader.js";
import { activeOrganizationIdForUser, currentUserIdWithoutSessionTouch, findSessionFromCredential } from "./request-access.js";
import { idempotencyContextSymbol } from "./request-body-identity.js";
import { beyondUploadPath, prepareBeyondUpload, type DurableMutationCoordinator, type StorageRecoveryMaintenanceGate } from "./request-durability.js";
import { badRequest, conflict, notFound, storageRecoveryBusy } from "./route-errors.js";
import { appendServerAuditLog } from "./server-audit.js";
import { sessionCredentialFromRequest } from "./session-transport-auth.js";
import type { StateStore } from "./store.js";

const busy = "A copy is running. Wait for it, or stop it first.";
type CampaignParams = { campaignId: string };
/** Classes come first and next to their subclasses, because the reader looks through them for pools. */
const kindOrder: DndCustomContentKind[] = ["class", "subclass", "species", "background", "feat", "spell", "item", "monster", "condition", "rule"];

const preparedFiles = new WeakMap<FastifyRequest, {
  owner: string;
  id?: string;
  updatedAt?: string;
  input: Awaited<ReturnType<typeof prepareBeyondFile>> | BeyondFileError;
}>();

/** After validation and replay reservation, before authentication writes. Failed checks still use the normal route errors. */
export function registerBeyondUploadPreparation(app: FastifyInstance, store: StateStore, copier: BeyondCopierService, coordinator: DurableMutationCoordinator, recovery: StorageRecoveryMaintenanceGate) {
  app.addHook("preHandler", async (request, reply) => {
    if (reply.sent || request.method !== "POST" || request.routeOptions.url !== beyondUploadPath || !Reflect.has(request, idempotencyContextSymbol)) return;
    const owner = currentUserIdWithoutSessionTouch(store, request.headers);
    const { campaignId } = request.params as CampaignParams;
    if (!owner || !canReadBooks(store, owner, campaignId) || copier.busy(owner)) return;
    const campaign = store.state.campaigns.find((row) => row.id === campaignId);
    if (!campaign || campaign.archivedAt) return;
    if (campaign.organizationId) {
      const session = findSessionFromCredential(store, sessionCredentialFromRequest(undefined, request.headers));
      if (activeOrganizationIdForUser(store, owner, session?.activeOrganizationId) !== campaign.organizationId) return;
    }

    const copy = copier.copyOf(owner);
    const version = copy && { id: copy.id, updatedAt: copy.updatedAt };
    const file = request.body as BeyondCopyFile;
    const input = await prepareBeyondUpload(request, owner, store, coordinator, async () => {
      try { return await prepareBeyondFile(file); }
      catch (error) {
        if (error instanceof BeyondFileError) return error;
        throw error;
      }
    });
    if (recovery.isActive) return storageRecoveryBusy(reply);
    preparedFiles.set(request, { owner, ...version, input });
  });
}

export function registerBeyondRoutes(app: FastifyInstance, dependencies: BookRoutes & { beyondCopier: BeyondCopierService }) {
  const { store, beyondCopier } = dependencies;
  const readingEditor = createReadingEditor(dependencies);
  const audit = (userId: string, campaignId: string, action: string, after: Record<string, unknown>) =>
    appendServerAuditLog(store, userId, { campaignId, targetId: userId, targetType: "rulebook", action, after });

  app.get<{ Params: CampaignParams }>("/api/v1/campaigns/:campaignId/dnd/beyond-copy", async (request, reply) => {
    const seat = readingEditor(request, reply, false);
    return "response" in seat ? seat.response : beyondCopier.info(seat.userId);
  });

  app.post<{ Params: CampaignParams; Body: BeyondCopyStart }>("/api/v1/campaigns/:campaignId/dnd/beyond-copy", async (request, reply) => {
    const seat = readingEditor(request, reply);
    if ("response" in seat) return seat.response;
    const cookie = beyondCookie(request.body.cookie);
    if (!cookie) return badRequest(reply, "That doesn’t look like a CobaltSession cookie. Copy its whole value.");
    if (beyondCopier.busy(seat.userId)) return conflict(reply, "A copy is already running.");
    audit(seat.userId, seat.campaign.id, "dnd.beyond_copy.start", {});
    store.save();
    beyondCopier.start(seat.userId, seat.campaign.id, cookie);
    return reply.code(202).send(beyondCopier.info(seat.userId));
  });

  app.delete<{ Params: CampaignParams }>("/api/v1/campaigns/:campaignId/dnd/beyond-copy", async (request, reply) => {
    const seat = readingEditor(request, reply);
    if ("response" in seat) return seat.response;
    if (beyondCopier.busy(seat.userId)) return conflict(reply, busy);
    if (!beyondCopier.drop(seat.userId)) return notFound(reply, "Nothing is saved yet");
    audit(seat.userId, seat.campaign.id, "dnd.beyond_copy.delete", { deleted: true });
    store.save();
    return beyondCopier.info(seat.userId);
  });

  // Its own address, so stopping a copy that just finished can't delete it.
  app.delete<{ Params: CampaignParams }>("/api/v1/campaigns/:campaignId/dnd/beyond-copy/run", async (request, reply) => {
    const seat = readingEditor(request, reply);
    if ("response" in seat) return seat.response;
    beyondCopier.stop(seat.userId);
    return beyondCopier.info(seat.userId);
  });

  app.get<{ Params: CampaignParams }>("/api/v1/campaigns/:campaignId/dnd/beyond-copy/file", async (request, reply) => {
    const seat = readingEditor(request, reply, false);
    if ("response" in seat) return seat.response;
    return beyondCopier.file(seat.userId) ?? notFound(reply, "Nothing is saved yet");
  });

  app.post<{ Params: CampaignParams; Body: BeyondCopyFile }>("/api/v1/campaigns/:campaignId/dnd/beyond-copy/file", { bodyLimit: beyondCopyLimits.partBytes + 1024 * 1024 }, async (request, reply) => {
    const seat = readingEditor(request, reply);
    if ("response" in seat) return seat.response;
    if (beyondCopier.busy(seat.userId)) return conflict(reply, busy);
    const prepared = preparedFiles.get(request);
    if (prepared) {
      const copy = beyondCopier.copyOf(seat.userId);
      if (prepared.owner !== seat.userId || prepared.id !== copy?.id || prepared.updatedAt !== copy?.updatedAt) {
        return conflict(reply, "Your saved copy changed while loading. Try again.");
      }
      if (prepared.input instanceof BeyondFileError) return badRequest(reply, prepared.input.message);
      beyondCopier.loadPrepared(seat.userId, prepared.input);
    } else {
      try { await beyondCopier.load(seat.userId, request.body); }
      catch (error) {
        if (error instanceof BeyondFileError) return badRequest(reply, error.message);
        throw error;
      }
    }
    audit(seat.userId, seat.campaign.id, "dnd.beyond_copy.load", { books: request.body.books.length });
    store.save();
    return beyondCopier.info(seat.userId);
  });

  app.post<{ Params: CampaignParams; Body: BeyondReadingStart }>("/api/v1/campaigns/:campaignId/dnd/beyond-copy/readings", async (request, reply) => {
    const seat = readingEditor(request, reply);
    if ("response" in seat) return seat.response;
    const { sourceId, kinds, withIncluded } = request.body;
    const copy = beyondCopier.copyOf(seat.userId), book = beyondCopier.book(seat.userId, sourceId);
    if (!copy || !book) return notFound(reply, "This book isn’t in your copy");
    const wanted = (await recordsOf(book)).filter((record) => kinds.includes(record.kind) && (withIncluded || !alreadyIncluded(record)))
      .sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || (a.parent ?? "").localeCompare(b.parent ?? "") || a.name.localeCompare(b.name));
    if (!wanted.length) return badRequest(reply, "There is nothing left to build. The app already includes all of this.");
    const { pages, entries } = beyondPages(wanted, await namesOf(copy));
    if (pages.length > bookReadingLimits.pages || pages.reduce((sum, { text }) => sum + text.length, 0) > bookReadingLimits.totalCharacters) {
      return badRequest(reply, "This is too much to build in one go. Choose fewer kinds.");
    }
    return beginReading(dependencies, reply, { userId: seat.userId, campaign: seat.campaign, name: book.name.slice(0, 160), pages, listed: entries });
  });
}
