import { badRequest, notFound, conflict } from "./route-errors.js";
import { isRecord } from "./route-input.js";
import { validRunSteps } from "@open-tabletop/api-contracts";
import { sessionForUser } from "./session-privacy.js";
import { sessionStepReferences } from "./session-step-references.js";
import { createEvent, createTimestamped, normalizeJournalEntry, type CampaignSession, type EngineEvent, type JournalEntry, type JournalEntryRevision, type PermissionName, type Scene } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";
import { retireSharedDates } from "./table-schedule.js";

interface CampaignSessionCreateBody {
  title?: unknown;
  agenda?: unknown;
  runSteps?: unknown;
  notes?: unknown;
  scheduledFor?: unknown;
  sceneIds?: unknown;
  encounterIds?: unknown;
  expectedCampaignUpdatedAt?: unknown;
}

interface CampaignSessionPatchBody extends CampaignSessionCreateBody {
  status?: unknown;
  expectedUpdatedAt?: unknown;
}

interface CampaignSessionActionBody {
  expectedUpdatedAt?: unknown;
  activateSceneId?: unknown;
  notes?: unknown;
}

interface CampaignSessionAuditInput {
  campaignId: string;
  action: string;
  targetType: "campaign_session" | "journal";
  targetId: string;
  before?: unknown;
  after?: unknown;
}

export interface CampaignSessionRouteDependencies {
  store: StateStore;
  requireCampaignPermission(
    reply: FastifyReply,
    headers: FastifyRequest["headers"],
    campaignId: string,
    permission: PermissionName,
  ): true | FastifyReply;
  requireExpectedRevision(
    reply: FastifyReply,
    input: {
      resourceType: "campaign_session";
      resourceId: string;
      currentUpdatedAt: string;
      expectedUpdatedAt: unknown;
      current: unknown;
      label: "Campaign session";
    },
  ): true | FastifyReply;
  currentUserId(headers: FastifyRequest["headers"]): string;
  nextRevisionTimestamp(current: string): string;
  activateScene(scene: Scene, userId: string, activatedAt: string): void;
  appendAudit(userId: string, input: CampaignSessionAuditInput): void;
  broadcast(event: EngineEvent): void;
}

function idempotencyKey(headers: FastifyRequest["headers"]): string | undefined {
  const value = headers["idempotency-key"];
  const text = Array.isArray(value) ? value[0] : value;
  return typeof text === "string" && text.trim() ? text.trim() : undefined;
}

const SESSION_REPORT_SCHEMA = "otte.session-report/v1";

function synchronizedSessionReportBody(entry: JournalEntry, session: CampaignSession): { body: string; previousStatus: unknown } | undefined {
  if (entry.visibility !== "gm_only" || !entry.tags.includes("session-report") || !entry.tags.includes(`session:${session.id}`)) return undefined;
  const match = /```json\s*\r?\n([\s\S]*?)\r?\n```/.exec(entry.body);
  if (!match || match.index === undefined) return undefined;
  let report: unknown;
  try {
    report = JSON.parse(match[1]!) as unknown;
  } catch {
    return undefined;
  }
  if (!isRecord(report) || report.schema !== SESSION_REPORT_SCHEMA || report.session_id !== session.id) return undefined;
  if (report.session_status === session.status && report.session_number === session.number) return undefined;
  const nextReport = { ...report, session_number: session.number, session_status: session.status };
  const replacement = `\`\`\`json\n${JSON.stringify(nextReport, null, 2)}\n\`\`\``;
  return {
    body: `${entry.body.slice(0, match.index)}${replacement}${entry.body.slice(match.index + match[0].length)}`,
    previousStatus: report.session_status,
  };
}

function synchronizeSessionReportJournals(
  dependencies: CampaignSessionRouteDependencies,
  session: CampaignSession,
  userId: string,
): JournalEntry[] {
  const synchronized: JournalEntry[] = [];
  for (const entry of dependencies.store.state.journals) {
    if (entry.campaignId !== session.campaignId) continue;
    const update = synchronizedSessionReportBody(entry, session);
    if (!update) continue;
    const current = normalizeJournalEntry(entry);
    const previousRevision: JournalEntryRevision = {
      id: `jrev_${current.id}_${current.revision ?? 1}`,
      revision: current.revision ?? 1,
      kind: current.kind ?? "entry",
      parentId: current.parentId,
      title: current.title,
      body: current.body,
      visibility: current.visibility,
      visibleToUserIds: [...current.visibleToUserIds],
      visibleToActorIds: [...current.visibleToActorIds],
      tags: [...current.tags],
      links: (current.links ?? []).map((link) => ({ ...link })),
      canonStatus: current.canonStatus ?? "draft",
      changedBy: userId,
      createdAt: current.updatedAt,
    };
    const updatedAt = dependencies.nextRevisionTimestamp(current.updatedAt);
    Object.assign(entry, {
      body: update.body,
      revision: (current.revision ?? 1) + 1,
      revisions: [...(current.revisions ?? []), previousRevision],
      canonStatus: "in_review" as const,
      canonReviewedBy: undefined,
      canonReviewedAt: undefined,
      canonReviewNote: undefined,
      updatedBy: userId,
      updatedAt,
    });
    dependencies.appendAudit(userId, {
      campaignId: session.campaignId,
      action: "journal.sessionReport.sync",
      targetType: "journal",
      targetId: entry.id,
      before: { sessionId: session.id, sessionStatus: update.previousStatus, visibility: entry.visibility },
      after: { sessionId: session.id, sessionStatus: session.status, visibility: entry.visibility, revision: entry.revision },
    });
    synchronized.push(entry);
  }
  return synchronized;
}

function broadcastSynchronizedSessionReports(dependencies: CampaignSessionRouteDependencies, entries: JournalEntry[], userId: string): void {
  for (const entry of entries) {
    dependencies.broadcast(createEvent({ campaignId: entry.campaignId, type: "journal.updated", actorUserId: userId, targetId: entry.id, payload: entry }));
  }
}

function boundedText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string" || value.length > maxLength) return undefined;
  return value.trim();
}

function normalizeCampaignSessionInput(
  store: StateStore,
  campaignId: string,
  rawBody: unknown,
  existing?: CampaignSession,
):
  | { ok: true; value: Partial<Pick<CampaignSession, "title" | "agenda" | "notes" | "runSteps" | "scheduledFor" | "sceneIds" | "encounterIds">> }
  | { ok: false; error: string } {
  if (!isRecord(rawBody)) return { ok: false, error: "Campaign session body must be a JSON object" };
  const value: Partial<Pick<CampaignSession, "title" | "agenda" | "notes" | "runSteps" | "scheduledFor" | "sceneIds" | "encounterIds">> = {};
  if ("title" in rawBody) {
    const title = boundedText(rawBody.title, 160);
    if (!title) return { ok: false, error: "Session title must be 1-160 characters" };
    value.title = title;
  } else if (!existing) {
    value.title = undefined;
  }
  for (const [field, maxLength] of [["agenda", 20_000], ["notes", 20_000]] as const) {
    if (!(field in rawBody)) continue;
    const text = boundedText(rawBody[field], maxLength);
    if (text === undefined) return { ok: false, error: `${field} must be a string no longer than ${maxLength} characters` };
    value[field] = text;
  }
  if ("runSteps" in rawBody) {
    if (!validRunSteps(rawBody.runSteps)) return { ok: false, error: "Invalid session steps. Check the titles, actions and unique step IDs." };
    const previous = sessionStepReferences(existing?.runSteps);
    const ids = new Map<string, Set<string>>();
    for (const { collection, id, stepId } of sessionStepReferences(rawBody.runSteps)) {
      if (!ids.has(collection)) ids.set(collection, new Set(store.state[collection].filter((row) => row.campaignId === campaignId).map((row) => row.id)));
      if (ids.get(collection)?.has(id)) continue;
      // A removed link can stay in place until the GM edits it. Never bind a new step to an unavailable record.
      if (!previous.some((ref) => ref.collection === collection && ref.stepId === stepId && ref.id === id)) {
        return { ok: false, error: "A session step references a record outside this campaign" };
      }
    }
    value.runSteps = rawBody.runSteps;
  }
  if ("scheduledFor" in rawBody) {
    if (rawBody.scheduledFor === null || rawBody.scheduledFor === "") value.scheduledFor = undefined;
    else if (typeof rawBody.scheduledFor === "string" && Number.isFinite(Date.parse(rawBody.scheduledFor))) value.scheduledFor = new Date(rawBody.scheduledFor).toISOString();
    else return { ok: false, error: "scheduledFor must be an ISO date or null" };
  }
  for (const [field, collection] of [["sceneIds", store.state.scenes] as const, ["encounterIds", store.state.encounters] as const]) {
    if (!(field in rawBody)) continue;
    const ids = rawBody[field];
    if (!Array.isArray(ids) || ids.length > 100 || ids.some((id) => typeof id !== "string" || !id.trim())) {
      return { ok: false, error: `${field} must be an array of at most 100 non-empty ids` };
    }
    const normalizedIds = [...new Set(ids.map((id) => id.trim()))];
    const missingId = normalizedIds.find((id) => !collection.some((record) => record.id === id && record.campaignId === campaignId));
    if (missingId) return { ok: false, error: `${field} contains a record outside this campaign: ${missingId}` };
    value[field] = normalizedIds;
  }
  return { ok: true, value };
}

function campaignSessionAuditSummary(session: CampaignSession): Record<string, unknown> {
  return {
    id: session.id,
    campaignId: session.campaignId,
    number: session.number,
    title: session.title,
    status: session.status,
    scheduledFor: session.scheduledFor,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    sceneCount: session.sceneIds.length,
    encounterCount: session.encounterIds.length,
    agendaCharacters: session.agenda.length,
    notesCharacters: session.notes.length,
    recapProposalId: session.recapProposalId,
    recapJournalId: session.recapJournalId,
  };
}

export function registerCampaignSessionRoutes(
  app: FastifyInstance,
  dependencies: CampaignSessionRouteDependencies,
): void {
  const { store } = dependencies;

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/sessions", async (request, reply) => {
    const allowed = dependencies.requireCampaignPermission(reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    return store.state.campaignSessions
      .filter((session) => session.campaignId === request.params.campaignId)
      .sort((left, right) => left.number - right.number || left.createdAt.localeCompare(right.createdAt));
  });

  app.post<{ Params: { campaignId: string }; Body: CampaignSessionCreateBody }>("/api/v1/campaigns/:campaignId/sessions", async (request, reply) => {
    const allowed = dependencies.requireCampaignPermission(reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    if (!idempotencyKey(request.headers)) return badRequest(reply, "Campaign session creation requires an Idempotency-Key header");
    const userId = dependencies.currentUserId(request.headers);
    const normalized = normalizeCampaignSessionInput(store, request.params.campaignId, request.body ?? {});
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const number = Math.max(0, ...store.state.campaignSessions.filter((session) => session.campaignId === request.params.campaignId).map((session) => session.number)) + 1;
    const session = createTimestamped("cses", {
      campaignId: request.params.campaignId,
      status: "planned" as const,
      title: normalized.value.title ?? `Session ${number}`,
      number,
      agenda: normalized.value.agenda ?? "",
      ...(normalized.value.runSteps && { runSteps: normalized.value.runSteps }),
      notes: normalized.value.notes ?? "",
      scheduledFor: normalized.value.scheduledFor,
      sceneIds: normalized.value.sceneIds ?? [],
      encounterIds: normalized.value.encounterIds ?? [],
      createdBy: userId,
      updatedBy: userId,
    }) satisfies CampaignSession;
    store.state.campaignSessions.push(session);
    dependencies.appendAudit(userId, { campaignId: session.campaignId, action: "campaign.session.create", targetType: "campaign_session", targetId: session.id, after: campaignSessionAuditSummary(session) });
    store.save();
    dependencies.broadcast(createEvent({ campaignId: session.campaignId, type: "campaign.session.created", actorUserId: userId, targetId: session.id, payload: session }));
    return session;
  });

  app.get<{ Params: { sessionId: string } }>("/api/v1/campaign-sessions/:sessionId", async (request, reply) => {
    const session = store.state.campaignSessions.find((item) => item.id === request.params.sessionId);
    if (!session) return notFound(reply, "Campaign session not found");
    const allowed = dependencies.requireCampaignPermission(reply, request.headers, session.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    return session;
  });

  app.patch<{ Params: { sessionId: string }; Body: CampaignSessionPatchBody }>("/api/v1/campaign-sessions/:sessionId", async (request, reply) => {
    const session = store.state.campaignSessions.find((item) => item.id === request.params.sessionId);
    if (!session) return notFound(reply, "Campaign session not found");
    const allowed = dependencies.requireCampaignPermission(reply, request.headers, session.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    if (!idempotencyKey(request.headers)) return badRequest(reply, "Campaign session updates require an Idempotency-Key header");
    const revision = dependencies.requireExpectedRevision(reply, { resourceType: "campaign_session", resourceId: session.id, currentUpdatedAt: session.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: session, label: "Campaign session" });
    if (revision !== true) return revision;
    if (isRecord(request.body) && "status" in request.body) return badRequest(reply, "Use the session start or complete actions to change status");
    const userId = dependencies.currentUserId(request.headers);
    const normalized = normalizeCampaignSessionInput(store, session.campaignId, request.body ?? {}, session);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    if ("scheduledFor" in normalized.value && normalized.value.scheduledFor !== session.scheduledFor
      && store.state.tableTools.some((entry) => entry.campaignId === session.campaignId && entry.schedules?.some((plan) => plan.sessionId === session.id))) {
      return conflict(reply, "Withdraw the shared dates before changing the session time.");
    }
    const before = campaignSessionAuditSummary(session);
    Object.assign(session, normalized.value, { updatedBy: userId, updatedAt: dependencies.nextRevisionTimestamp(session.updatedAt) });
    const synchronizedReports = synchronizeSessionReportJournals(dependencies, session, userId);
    dependencies.appendAudit(userId, { campaignId: session.campaignId, action: "campaign.session.update", targetType: "campaign_session", targetId: session.id, before, after: campaignSessionAuditSummary(session) });
    store.save();
    broadcastSynchronizedSessionReports(dependencies, synchronizedReports, userId);
    dependencies.broadcast(createEvent({ campaignId: session.campaignId, type: "campaign.session.updated", actorUserId: userId, targetId: session.id, payload: session }));
    return session;
  });

  app.post<{ Params: { sessionId: string }; Body: CampaignSessionActionBody }>("/api/v1/campaign-sessions/:sessionId/start", async (request, reply) => {
    const session = store.state.campaignSessions.find((item) => item.id === request.params.sessionId);
    if (!session) return notFound(reply, "Campaign session not found");
    const allowed = dependencies.requireCampaignPermission(reply, request.headers, session.campaignId, "scene.activate");
    if (allowed !== true) return allowed;
    if (!idempotencyKey(request.headers)) return badRequest(reply, "Starting a campaign session requires an Idempotency-Key header");
    const userId = dependencies.currentUserId(request.headers);
    const revision = dependencies.requireExpectedRevision(reply, { resourceType: "campaign_session", resourceId: session.id, currentUpdatedAt: session.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: sessionForUser(store, userId, session), label: "Campaign session" });
    if (revision !== true) return revision;
    if (session.status !== "planned") return conflict(reply, "Only a planned session can be started");
    const existingLive = store.state.campaignSessions.find((item) => item.campaignId === session.campaignId && item.status === "live");
    if (existingLive) return conflict(reply, `Session ${existingLive.number} is already live`);
    const activateSceneId = typeof request.body?.activateSceneId === "string" ? request.body.activateSceneId.trim() : undefined;
    if (request.body?.activateSceneId !== undefined && !activateSceneId) return badRequest(reply, "activateSceneId must be a non-empty string");
    if (activateSceneId && !session.sceneIds.includes(activateSceneId)) return badRequest(reply, "activateSceneId must be linked to this session");
    const scene = activateSceneId ? store.state.scenes.find((item) => item.id === activateSceneId && item.campaignId === session.campaignId) : undefined;
    if (activateSceneId && !scene) return notFound(reply, "Session scene not found");
    const startedAt = dependencies.nextRevisionTimestamp(session.updatedAt);
    if (scene) dependencies.activateScene(scene, userId, startedAt);
    Object.assign(session, { status: "live" as const, startedAt, endedAt: undefined, updatedBy: userId, updatedAt: startedAt });
    const retired = retireSharedDates(store.state, [session]);
    const synchronizedReports = synchronizeSessionReportJournals(dependencies, session, userId);
    dependencies.appendAudit(userId, { campaignId: session.campaignId, action: "campaign.session.start", targetType: "campaign_session", targetId: session.id, after: campaignSessionAuditSummary(session) });
    store.save();
    if (retired) dependencies.broadcast(createEvent({ campaignId: session.campaignId, type: "tableTools.updated", payload: {} }));
    if (scene) dependencies.broadcast(createEvent({ campaignId: scene.campaignId, type: "scene.activated", actorUserId: userId, targetId: scene.id, payload: scene }));
    broadcastSynchronizedSessionReports(dependencies, synchronizedReports, userId);
    dependencies.broadcast(createEvent({ campaignId: session.campaignId, type: "campaign.session.started", actorUserId: userId, targetId: session.id, payload: session }));
    return sessionForUser(store, userId, session);
  });

  app.post<{ Params: { sessionId: string }; Body: CampaignSessionActionBody }>("/api/v1/campaign-sessions/:sessionId/complete", async (request, reply) => {
    const session = store.state.campaignSessions.find((item) => item.id === request.params.sessionId);
    if (!session) return notFound(reply, "Campaign session not found");
    const allowed = dependencies.requireCampaignPermission(reply, request.headers, session.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    if (!idempotencyKey(request.headers)) return badRequest(reply, "Completing a campaign session requires an Idempotency-Key header");
    const revision = dependencies.requireExpectedRevision(reply, { resourceType: "campaign_session", resourceId: session.id, currentUpdatedAt: session.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: session, label: "Campaign session" });
    if (revision !== true) return revision;
    if (session.status !== "live") return conflict(reply, "Only a live session can be completed");
    const notes = request.body?.notes === undefined ? session.notes : boundedText(request.body.notes, 20_000);
    if (notes === undefined) return badRequest(reply, "notes must be a string no longer than 20000 characters");
    const userId = dependencies.currentUserId(request.headers);
    const endedAt = dependencies.nextRevisionTimestamp(session.updatedAt);
    Object.assign(session, { status: "completed" as const, notes, endedAt, updatedBy: userId, updatedAt: endedAt });
    const synchronizedReports = synchronizeSessionReportJournals(dependencies, session, userId);
    dependencies.appendAudit(userId, { campaignId: session.campaignId, action: "campaign.session.complete", targetType: "campaign_session", targetId: session.id, after: campaignSessionAuditSummary(session) });
    store.save();
    broadcastSynchronizedSessionReports(dependencies, synchronizedReports, userId);
    dependencies.broadcast(createEvent({ campaignId: session.campaignId, type: "campaign.session.completed", actorUserId: userId, targetId: session.id, payload: session }));
    return session;
  });

  app.delete<{ Params: { sessionId: string }; Querystring: { expectedUpdatedAt?: string } }>("/api/v1/campaign-sessions/:sessionId", async (request, reply) => {
    const index = store.state.campaignSessions.findIndex((item) => item.id === request.params.sessionId);
    const session = store.state.campaignSessions[index];
    if (!session) return notFound(reply, "Campaign session not found");
    const allowed = dependencies.requireCampaignPermission(reply, request.headers, session.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    if (!idempotencyKey(request.headers)) return badRequest(reply, "Deleting a campaign session requires an Idempotency-Key header");
    const revision = dependencies.requireExpectedRevision(reply, { resourceType: "campaign_session", resourceId: session.id, currentUpdatedAt: session.updatedAt, expectedUpdatedAt: request.query.expectedUpdatedAt, current: session, label: "Campaign session" });
    if (revision !== true) return revision;
    if (session.status !== "planned") return conflict(reply, "Live or completed sessions are auditable records and cannot be deleted");
    const userId = dependencies.currentUserId(request.headers);
    store.state.campaignSessions.splice(index, 1);
    const retired = retireSharedDates(store.state, [session]);
    dependencies.appendAudit(userId, { campaignId: session.campaignId, action: "campaign.session.delete", targetType: "campaign_session", targetId: session.id, before: campaignSessionAuditSummary(session), after: { deleted: true } });
    store.save();
    if (retired) dependencies.broadcast(createEvent({ campaignId: session.campaignId, type: "tableTools.updated", payload: {} }));
    dependencies.broadcast(createEvent({ campaignId: session.campaignId, type: "campaign.session.deleted", actorUserId: userId, targetId: session.id, payload: session }));
    return session;
  });
}
