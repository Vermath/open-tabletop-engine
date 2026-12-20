import { canCampaign, canReadJournalEntry, journalLinkTargetVisibleToUser, journalPayloadForUser } from "./campaign-record-access.js";
import { isRecord, normalizeNonEmptyString, normalizeBoundedText, opaqueHeaderText } from "./route-input.js";
import { badRequest, notFound, conflict } from "./route-errors.js";
import { staleWriteConflict } from "./resource-revision.js";
import { saveCampaignRecord } from "./campaign-record-write.js";
import { appendServerAuditLog } from "./server-audit.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import {
  createEvent,
  createId,
  createTimestamped,
  normalizeJournalEntry,
  type JournalBacklink,
  type JournalCanonStatus,
  type JournalEntityLink,
  type JournalEntityType,
  type JournalEntry,
  type JournalEntryRevision
} from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";
import { detachMapPins } from "./scene-map-pins.js";
import type { ContentRouteDependencies, RequireCampaignPermissionForUser } from "./campaign-route-types.js";

interface JournalRoutes extends ContentRouteDependencies {
  requireCampaignPermissionForUser: RequireCampaignPermissionForUser;
}

export function registerJournalRoutes(app: FastifyInstance, dependencies: JournalRoutes) {
  const {
    store, broadcast, requireCampaignPermission, currentUserId, requireUser,
    requireCampaignActiveOrganization, requireCampaignPermissionForUser
  } = dependencies;

  function readEntry(entryId: string, headers: FastifyRequest["headers"], reply: FastifyReply) {
    const entry = store.state.journals.find((item) => item.id === entryId);
    if (!entry) return notFound(reply, "Journal entry not found");
    const userId = requireUser(store, reply, headers);
    if (typeof userId !== "string") return userId;
    const activeOrganization = requireCampaignActiveOrganization(store, reply, headers, userId, entry.campaignId);
    if (activeOrganization !== true) return activeOrganization;
    if (!canReadJournalEntry(store, userId, entry)) return notFound(reply, "Journal entry not found");
    return { entry, userId };
  }

  function checkRevision(reply: FastifyReply, userId: string, entry: JournalEntry, expected: unknown) {
    const expectedUpdatedAt = normalizeNonEmptyString(expected);
    if (!expectedUpdatedAt || !Number.isFinite(Date.parse(expectedUpdatedAt))) {
      return badRequest(reply, "expectedUpdatedAt must be a valid date-time");
    }
    if (expectedUpdatedAt === entry.updatedAt) return true;
    return staleWriteConflict(reply, {
      resourceType: "journal", resourceId: entry.id, expectedUpdatedAt,
      currentUpdatedAt: entry.updatedAt, current: journalPayloadForUser(store, userId, entry)
    });
  }

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/journal", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "journal.read");
    if (allowed !== true) return allowed;
    return store.state.journals.filter((item) => item.campaignId === request.params.campaignId && canReadJournalEntry(store, userId, item)).map((item) => journalPayloadForUser(store, userId, item));
  });

  app.post<{ Params: { campaignId: string }; Body: JournalEntryCreateBody }>("/api/v1/campaigns/:campaignId/journal", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "journal.create");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Journal creation requires an Idempotency-Key header");
    const normalized = normalizeJournalMutation(store, userId, request.params.campaignId, request.body ?? {}, { create: true });
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const value = normalized.value;
    const entry = createTimestamped("jnl", {
      campaignId: request.params.campaignId,
      worldId: value.worldId ?? undefined, parentId: value.parentId ?? undefined,
      kind: value.kind ?? "entry", title: value.title ?? "New Journal Entry", body: value.body ?? "",
      visibility: value.visibility ?? "gm_only", visibleToUserIds: value.visibleToUserIds ?? [],
      visibleToActorIds: value.visibleToActorIds ?? [], tags: value.tags ?? [], links: value.links ?? [],
      revision: 1, revisions: [], canonStatus: value.kind === "folder" ? "draft" : "in_review",
      createdBy: userId, updatedBy: userId
    }) satisfies JournalEntry;
    store.state.journals.push(entry);
    saveCampaignRecord(dependencies, userId, entry, {
      action: "journal.create", targetType: "journal", event: "journal.created",
      after: journalAuditSnapshot(entry)
    });
    return journalPayloadForUser(store, userId, entry);
  });

  app.get<{ Params: { entryId: string } }>("/api/v1/journal/:entryId", async (request, reply) => {
    const reader = readEntry(request.params.entryId, request.headers, reply);
    if (!("entry" in reader)) return reader;
    const { entry, userId } = reader;
    return journalPayloadForUser(store, userId, entry);
  });

  app.get<{ Params: { entryId: string } }>("/api/v1/journal/:entryId/backlinks", async (request, reply) => {
    const reader = readEntry(request.params.entryId, request.headers, reply);
    if (!("entry" in reader)) return reader;
    const { entry, userId } = reader;
    const backlinks: JournalBacklink[] = store.state.journals
      .filter((source) => source.campaignId === entry.campaignId && source.id !== entry.id && canReadJournalEntry(store, userId, source))
      .flatMap((source) => (normalizeJournalEntry(source).links ?? [])
        .filter((link) => link.targetType === "journal" && link.targetId === entry.id)
        .map((link) => ({ sourceEntryId: source.id, sourceTitle: source.title, link })));
    return { entryId: entry.id, backlinks };
  });

  app.get<{ Params: { entryId: string } }>("/api/v1/journal/:entryId/history", async (request, reply) => {
    const entry = store.state.journals.find((item) => item.id === request.params.entryId);
    if (!entry) return notFound(reply, "Journal entry not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, entry.campaignId, "journal.readSecret");
    if (allowed !== true) return allowed;
    const journal = normalizeJournalEntry(entry);
    const current = journalRevisionSnapshot(journal, journal.updatedBy);
    return { entryId: journal.id, currentRevision: journal.revision ?? 1, revisions: [...(journal.revisions ?? []), current].sort((left, right) => right.revision - left.revision) };
  });

  app.patch<{ Params: { entryId: string }; Body: JournalEntryPatchBody }>("/api/v1/journal/:entryId", async (request, reply) => {
    const entry = store.state.journals.find((item) => item.id === request.params.entryId);
    if (!entry) return notFound(reply, "Journal entry not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, entry.campaignId, "journal.update");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Journal updates require an Idempotency-Key header");
    const current = checkRevision(reply, userId, entry, request.body?.expectedUpdatedAt);
    if (current !== true) return current;
    const normalized = normalizeJournalMutation(store, userId, entry.campaignId, request.body ?? {}, { current: entry });
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const before = beginJournalRevision(entry, userId);
    Object.assign(entry, normalized.value);
    if (entry.kind !== "folder") {
      entry.canonStatus = "in_review";
      entry.canonReviewedBy = undefined;
      entry.canonReviewedAt = undefined;
      entry.canonReviewNote = undefined;
    }
    saveCampaignRecord(dependencies, userId, entry, {
      action: "journal.update", targetType: "journal", event: "journal.updated",
      refreshFor: (reader) => {
        const couldRead = canReadJournalEntry(store, reader, before);
        if (couldRead === canReadJournalEntry(store, reader, entry)) return false;
        if (couldRead) return true;
        // Sharing the journal also reveals any table shortcuts previously
        // omitted for this reader. An isolated journal delta can't add them.
        const manage = canCampaign(store, reader, entry.campaignId, "campaign.update");
        return (manage || canCampaign(store, reader, entry.campaignId, "dice.roll")) &&
          store.state.rollableTables.some(table => table.campaignId === entry.campaignId &&
            (manage || table.visibility === "public") && table.entries.some(({ link }) =>
              link?.kind === "journal" && link.id === entry.id));
      },
      before, after: journalAuditSnapshot(entry)
    });
    return journalPayloadForUser(store, userId, entry);
  });

  app.post<{ Params: { entryId: string }; Body: JournalCanonReviewBody }>("/api/v1/journal/:entryId/canon-review", async (request, reply) => {
    const entry = store.state.journals.find((item) => item.id === request.params.entryId);
    if (!entry) return notFound(reply, "Journal entry not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, entry.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Journal canon review requires an Idempotency-Key header");
    const current = checkRevision(reply, userId, entry, request.body?.expectedUpdatedAt);
    if (current !== true) return current;
    if ((entry.kind ?? "entry") !== "entry") return badRequest(reply, "Only journal entries can be reviewed as campaign canon");
    const status = normalizeJournalCanonStatus(request.body?.status);
    if (!status) return badRequest(reply, "status must be draft, in_review, canonical, or rejected");
    const note = request.body?.note;
    if (note !== undefined && typeof note !== "string") return badRequest(reply, "note must be a string");
    if (typeof note === "string" && note.length > 500) return badRequest(reply, "note must be 500 characters or fewer");
    const before = beginJournalRevision(entry, userId);
    entry.canonStatus = status;
    entry.canonReviewedBy = userId;
    entry.canonReviewedAt = entry.updatedAt;
    entry.canonReviewNote = typeof note === "string" && note.trim() ? note.trim() : undefined;
    saveCampaignRecord(dependencies, userId, entry, {
      action: "journal.canonReview", targetType: "journal", event: "journal.updated",
      before, after: journalAuditSnapshot(entry)
    });
    return journalPayloadForUser(store, userId, entry);
  });

  app.delete<{ Params: { entryId: string }; Querystring: { expectedUpdatedAt?: string } }>("/api/v1/journal/:entryId", async (request, reply) => {
    const index = store.state.journals.findIndex((item) => item.id === request.params.entryId);
    const entry = store.state.journals[index];
    if (!entry) return notFound(reply, "Journal entry not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, entry.campaignId, "journal.delete");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Journal deletion requires an Idempotency-Key header");
    const current = checkRevision(reply, userId, entry, request.query.expectedUpdatedAt);
    if (current !== true) return current;
    if (store.state.journals.some((child) => child.campaignId === entry.campaignId && child.parentId === entry.id)) {
      return conflict(reply, "Move or delete this journal folder's children before deleting it");
    }
    if (store.state.journals.some((source) => source.campaignId === entry.campaignId && (source.links ?? []).some((link) => link.targetType === "journal" && link.targetId === entry.id))) {
      return conflict(reply, "Remove journal backlinks before deleting this entry");
    }
    store.state.journals.splice(index, 1);
    const pinScenes = detachMapPins(store.state, entry.campaignId, "journal", entry.id, nextRevisionTimestamp);
    for (const session of store.state.campaignSessions) if (session.recapJournalId === entry.id) session.recapJournalId = undefined;
    appendServerAuditLog(store, userId, { campaignId: entry.campaignId, action: "journal.delete", targetType: "journal", targetId: entry.id, before: journalAuditSnapshot(entry), after: { deleted: true } });
    store.save();
    for (const scene of pinScenes) broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.updated", targetId: scene.id, payload: scene }));
    broadcast(createEvent({ campaignId: entry.campaignId, type: "journal.deleted", actorUserId: userId, targetId: entry.id, payload: entry }));
    return journalPayloadForUser(store, userId, entry);
  });
}

type JournalFields = Partial<Pick<JournalEntry,
  "kind" | "title" | "body" | "visibility" | "visibleToUserIds" | "visibleToActorIds" | "tags" | "links"
>> & { worldId?: string | null; parentId?: string | null };

type JournalEntryCreateBody = JournalFields & { expectedCampaignUpdatedAt?: unknown };
type JournalEntryPatchBody = JournalFields & { expectedUpdatedAt?: string };

interface JournalCanonReviewBody {
  status?: unknown;
  note?: unknown;
  expectedUpdatedAt?: unknown;
}

const journalKinds = new Set<NonNullable<JournalEntry["kind"]>>(["folder", "entry"]);

const journalCanonStatuses = new Set<JournalCanonStatus>(["draft", "in_review", "canonical", "rejected"]);

const journalEntityTypes = new Set<JournalEntityType>(["actor", "scene", "item", "journal", "handout", "encounter"]);

function normalizeJournalMutation(store: StateStore, userId: string, campaignId: string, rawBody: unknown, options: { create?: boolean; current?: JournalEntry } = {}): { ok: true; value: JournalEntryPatchBody } | { ok: false; error: string } {
  if (!isRecord(rawBody)) return { ok: false, error: "Journal body must be a JSON object" };
  const patch: JournalEntryPatchBody = {};
  const create = options.create === true;

  if (create || "worldId" in rawBody) {
    if (rawBody.worldId !== null && rawBody.worldId !== undefined && typeof rawBody.worldId !== "string") {
      return { ok: false, error: "Journal worldId must be a string or null" };
    }
    const worldId = rawBody.worldId === null ? undefined : (rawBody.worldId as string | undefined);
    if (worldId && !store.state.worlds.some((world) => world.id === worldId && world.campaignId === campaignId)) {
      return { ok: false, error: "Journal worldId must reference a world in the same campaign" };
    }
    patch.worldId = worldId;
  }

  if (create || "kind" in rawBody) {
    const kind = rawBody.kind ?? "entry";
    if (typeof kind !== "string" || !journalKinds.has(kind as NonNullable<JournalEntry["kind"]>)) {
      return { ok: false, error: "Journal kind must be folder or entry" };
    }
    patch.kind = kind as NonNullable<JournalEntry["kind"]>;
  }

  if (create || "title" in rawBody) {
    const title = normalizeBoundedText(rawBody.title ?? "New Journal Entry", 200);
    if (!title) return { ok: false, error: "Journal title must be 1-200 characters" };
    patch.title = title;
  }
  if (create || "body" in rawBody) {
    const body = normalizeBoundedText(rawBody.body ?? "", 100_000);
    if (body === undefined) return { ok: false, error: "Journal body must be 100000 characters or fewer" };
    patch.body = body;
  }

  if (create || "visibility" in rawBody) {
    const visibility = rawBody.visibility ?? "gm_only";
    if (visibility !== "gm_only" && visibility !== "public" && visibility !== "specific_players" && visibility !== "specific_characters") {
      return { ok: false, error: "Journal visibility is invalid" };
    }
    patch.visibility = visibility;
  }

  for (const field of ["visibleToUserIds", "visibleToActorIds", "tags"] as const) {
    if (!create && !(field in rawBody)) continue;
    const value = rawBody[field] ?? [];
    if (!Array.isArray(value) || value.length > 100 || !value.every((item) => typeof item === "string" && item.trim().length > 0)) {
      return { ok: false, error: `Journal ${field} must be an array of at most 100 non-empty strings` };
    }
    patch[field] = [...new Set(value.map((item) => item.trim()))];
  }
  if ((patch.tags ?? []).some((tag) => tag.length > 80)) return { ok: false, error: "Journal tags must be 80 characters or fewer" };
  if ((patch.visibleToUserIds ?? []).some((targetUserId) => !store.state.members.some((member) => member.campaignId === campaignId && member.userId === targetUserId))) {
    return { ok: false, error: "Journal visibleToUserIds must reference campaign members" };
  }
  if ((patch.visibleToActorIds ?? []).some((actorId) => !store.state.actors.some((actor) => actor.campaignId === campaignId && actor.id === actorId))) {
    return { ok: false, error: "Journal visibleToActorIds must reference actors in the same campaign" };
  }

  if (create || "links" in rawBody) {
    const rawLinks = rawBody.links ?? [];
    if (!Array.isArray(rawLinks)) return { ok: false, error: "Journal links must be an array" };
    if (rawLinks.length > 100) return { ok: false, error: "Journal links must contain at most 100 entries" };
    const links: JournalEntityLink[] = [];
    const seenTargets = new Set<string>();
    for (const rawLink of rawLinks) {
      if (!isRecord(rawLink) || typeof rawLink.targetType !== "string" || !journalEntityTypes.has(rawLink.targetType as JournalEntityType) || !normalizeNonEmptyString(rawLink.targetId)) {
        return { ok: false, error: "Each journal link must include a supported targetType and targetId" };
      }
      const targetType = rawLink.targetType as JournalEntityType;
      const targetId = normalizeNonEmptyString(rawLink.targetId)!;
      if (targetType === "journal" && targetId === options.current?.id) return { ok: false, error: "A journal entry cannot link to itself" };
      if (!journalLinkTargetVisibleToUser(store, userId, campaignId, targetType, targetId)) {
        return { ok: false, error: "Journal link target was not found or is not visible" };
      }
      const targetKey = `${targetType}:${targetId}`;
      if (seenTargets.has(targetKey)) continue;
      seenTargets.add(targetKey);
      if (rawLink.label !== undefined && (typeof rawLink.label !== "string" || rawLink.label.length > 120)) {
        return { ok: false, error: "Journal link labels must be 120 characters or fewer" };
      }
      links.push({ id: normalizeNonEmptyString(rawLink.id) ?? createId("jlnk"), targetType, targetId, ...(typeof rawLink.label === "string" && rawLink.label.trim() ? { label: rawLink.label.trim() } : {}) });
    }
    patch.links = links;
  }

  if (create || "parentId" in rawBody) {
    if (rawBody.parentId !== null && rawBody.parentId !== undefined && typeof rawBody.parentId !== "string") {
      return { ok: false, error: "Journal parentId must be a string or null" };
    }
    const parentId = rawBody.parentId === null ? undefined : normalizeNonEmptyString(rawBody.parentId);
    if (parentId) {
      const parent = store.state.journals.find((candidate) => candidate.id === parentId && candidate.campaignId === campaignId);
      if (!parent || (parent.kind ?? "entry") !== "folder" || !canReadJournalEntry(store, userId, parent)) {
        return { ok: false, error: "Journal parent must reference a visible folder in the same campaign" };
      }
      if (parent.id === options.current?.id || journalParentChainContains(store, campaignId, parent, options.current?.id)) {
        return { ok: false, error: "Journal folders cannot contain themselves or create a cycle" };
      }
    }
    patch.parentId = parentId;
  }

  const nextVisibility = patch.visibility ?? options.current?.visibility ?? "gm_only";
  const nextVisibleUsers = patch.visibleToUserIds ?? (options.current?.visibility === "specific_players" ? options.current.visibleToUserIds : []);
  const nextVisibleActors = patch.visibleToActorIds ?? (options.current?.visibility === "specific_characters" ? options.current.visibleToActorIds : []);
  if (nextVisibility === "specific_players" && nextVisibleUsers.length === 0) return { ok: false, error: "Specific-player journal entries require at least one visible player" };
  if (nextVisibility === "specific_characters" && nextVisibleActors.length === 0) return { ok: false, error: "Specific-character journal entries require at least one visible character" };
  if (nextVisibility !== "specific_players" && (create || "visibility" in rawBody || "visibleToUserIds" in rawBody)) patch.visibleToUserIds = [];
  if (nextVisibility !== "specific_characters" && (create || "visibility" in rawBody || "visibleToActorIds" in rawBody)) patch.visibleToActorIds = [];
  const nextKind = patch.kind ?? options.current?.kind ?? "entry";
  if (options.current && nextKind === "entry" && store.state.journals.some((child) => child.campaignId === campaignId && child.parentId === options.current?.id)) {
    return { ok: false, error: "Move this folder's children before converting it to an entry" };
  }

  return { ok: true, value: patch };
}

function normalizeJournalCanonStatus(value: unknown): JournalCanonStatus | undefined {
  return typeof value === "string" && journalCanonStatuses.has(value as JournalCanonStatus) ? (value as JournalCanonStatus) : undefined;
}

function journalParentChainContains(store: StateStore, campaignId: string, start: JournalEntry, targetId: string | undefined): boolean {
  if (!targetId) return false;
  const visited = new Set<string>();
  let current: JournalEntry | undefined = start;
  while (current?.parentId && !visited.has(current.id)) {
    if (current.parentId === targetId) return true;
    visited.add(current.id);
    current = store.state.journals.find((candidate) => candidate.id === current?.parentId && candidate.campaignId === campaignId);
  }
  return false;
}

function beginJournalRevision(entry: JournalEntry, userId: string) {
  const normalized = normalizeJournalEntry(entry);
  const { revisions, ...before } = normalized;
  entry.revisions = [...(revisions ?? []), journalRevisionSnapshot(normalized, userId)];
  entry.revision = (entry.revision ?? 1) + 1;
  entry.updatedAt = nextRevisionTimestamp(entry.updatedAt);
  entry.updatedBy = userId;
  return before;
}

function journalRevisionSnapshot(journal: JournalEntry, changedBy: string): JournalEntryRevision {
  const revision = journal.revision ?? 1;
  return {
    id: `jrev_${journal.id}_${revision}`, revision, kind: journal.kind ?? "entry",
    parentId: journal.parentId, title: journal.title, body: journal.body, visibility: journal.visibility,
    visibleToUserIds: [...journal.visibleToUserIds], visibleToActorIds: [...journal.visibleToActorIds],
    tags: [...journal.tags], links: (journal.links ?? []).map((link) => ({ ...link })),
    canonStatus: journal.canonStatus ?? "draft", changedBy, createdAt: journal.updatedAt
  };
}

function journalAuditSnapshot(entry: JournalEntry): Omit<JournalEntry, "revisions"> {
  const { revisions: _revisions, ...snapshot } = normalizeJournalEntry(entry);
  return snapshot;
}
