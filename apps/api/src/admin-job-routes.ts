import { isRecord, optionalJsonObjectBody, opaqueHeaderText } from "./route-input.js";
import { badRequest, forbidden, notFound, conflict } from "./route-errors.js";
import { createTimestamped, nowIso, type JobLogEntry, type JobProgress, type JobStatus, type WorkerJobRecord } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { normalizeCampaignImportWorkerPayload, workerAuthorizationRequested, type WorkerPrincipal } from "./worker-identity.js";
import {
  type PublicJobInfo,
  adminJobMetrics,
  clearJobLease,
  adminJobOperations,
  appendJobLog,
  deliverJobAlert,
  jobAlertWebhookUrl,
  jobLeaseRequestHash,
  leaseNextAdminJob,
  leasedJobInfo,
  normalizeAdminJobLeaseSeconds,
  normalizeAdminJobLimit,
  normalizeAdminJobMaxAttempts,
  normalizeJobExpectedUpdatedAt,
  normalizeJobLeaseRequestId,
  normalizeJobLeaseRevision,
  normalizeJobLogEntry,
  normalizeJobProgress,
  normalizeJobStatus,
  normalizeJobType,
  normalizeJobTypeFilter,
  normalizeWorkerId,
  publicJobInfo,
  transitionAdminJob
} from "./admin-job-operations.js";
import { normalizeOperatorDeliveryId } from "./operator-mutation.js";
import type { AssetStorage } from "./asset-storage.js";
import { type DurableMutationCoordinator, outsideWriter, runDurablePhase, persistPhasedMutationState } from "./request-durability.js";
import { workerExportCleanup } from "./worker-export.js";
import type { AdminRouteDependencies } from "./admin-route-types.js";
import { type WorkerJobExecution, appendWorkerAuditLog, authenticateWorkerRoute, authorizeWorkerLeaseRoute } from "./worker-route-access.js";

interface AdminJobQuery {
  type?: string;
  status?: string;
  limit?: string;
}

type JobParams = { jobId: string };
type JobWriter =
  | { ok: true; adminUserId: string; workerExecution?: never }
  | { ok: true; workerExecution: WorkerJobExecution; adminUserId?: never }
  | { ok: false; response: FastifyReply };

export function registerAdminJobRoutes(app: FastifyInstance, dependencies: AdminRouteDependencies & { assetStorage: AssetStorage; durableMutations: DurableMutationCoordinator }) {
  const cleanupExports = workerExportCleanup(dependencies.assetStorage);
  const { store, requireServerAdmin, appendAudit, appendReadAudit, durableMutations } = dependencies;
  const cleanups = new WeakMap<FastifyRequest, NonNullable<ReturnType<typeof cleanupExports>>>();
  const pending = new Set<Promise<void>>();
  app.addHook("onClose", async () => { await Promise.all(pending); });
  const getJob = (jobId: string) => store.state.jobs.find((item) => item.id === jobId);

  function authorizeJobWrite(reply: FastifyReply, headers: FastifyRequest["headers"], jobId: string): JobWriter {
    if (workerAuthorizationRequested(headers)) {
      const access = authorizeWorkerLeaseRoute(store, reply, headers, jobId);
      return access.ok ? { ok: true, workerExecution: access.execution } : access;
    }
    const adminUserId = requireServerAdmin(reply, headers);
    return typeof adminUserId === "string" ? { ok: true, adminUserId } : { ok: false, response: adminUserId };
  }

  function saveAdminJob(adminUserId: string, job: WorkerJobRecord, action: string, before?: PublicJobInfo) {
    const after = publicJobInfo(job);
    appendAudit(adminUserId, { action, targetType: "job", targetId: job.id, before, after });
    store.save();
    return after;
  }

  app.get<{ Querystring: AdminJobQuery }>("/api/v1/admin/jobs", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const type = request.query.type === undefined ? undefined : normalizeJobType(request.query.type);
    if (request.query.type !== undefined && !type) return badRequest(reply, "Job type is not supported");
    const status = request.query.status === undefined ? undefined : normalizeJobStatus(request.query.status);
    if (request.query.status !== undefined && !status) return badRequest(reply, "Job status must be queued, running, succeeded, failed, or cancelled");
    const limit = normalizeAdminJobLimit(request.query.limit);
    if (!limit) return badRequest(reply, "limit must be an integer from 1 to 500");
    const jobs = store.state.jobs
      .filter((job) => (!type || job.type === type) && (!status || job.status === status))
      .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
      .slice(0, limit)
      .map(publicJobInfo);
    appendReadAudit(adminUserId, { action: "admin.jobs.list", targetType: "job", after: { type, status, limit, count: jobs.length } });
    return jobs;
  });

  app.post("/api/v1/admin/jobs", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Job creation requires an Idempotency-Key header");
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "Job request body must be a JSON object");
    const type = typeof body.type === "string" ? normalizeJobType(body.type) : undefined;
    if (!type) return badRequest(reply, "Job type is required and must be supported");
    const maxAttempts = normalizeAdminJobMaxAttempts(body.maxAttempts);
    if (!maxAttempts) return badRequest(reply, "maxAttempts must be an integer from 1 to 10");
    if (body.payload !== undefined && !isRecord(body.payload)) return badRequest(reply, "Job payload must be a JSON object");
    if (type === "campaign.import" && !normalizeCampaignImportWorkerPayload(body.payload)) {
      return badRequest(reply, "campaign.import payload requires exactly archive, optional mode, and a valid expectedUpdatedAt date-time");
    }
    const now = nowIso();
    const job = createTimestamped("job", { type, status: "queued" as const, payload: body.payload ?? {}, attempts: 0, maxAttempts, queuedAt: now, createdByUserId: adminUserId, updatedByUserId: adminUserId, logs: [{ at: now, level: "info" as const, message: "Job queued" }] }) satisfies WorkerJobRecord;
    store.state.jobs.push(job);
    const created = saveAdminJob(adminUserId, job, "admin.jobs.create");
    return reply.code(201).send(created);
  });

  app.post("/api/v1/admin/jobs/lease", {
    onResponse: async (request, reply) => {
      const cleanup = cleanups.get(request);
      if (!cleanup || reply.statusCode >= 400) return;
      const task = cleanup((remove) => runDurablePhase(request, store, durableMutations, () => {
        if (remove(store.state.jobs)) persistPhasedMutationState(request, store);
      })).catch(() => { app.log.warn("Export cleanup could not save its result. A later pass will retry."); });
      pending.add(task);
      void task.finally(() => pending.delete(task));
    },
  }, async (request, reply) => {
    let adminUserId: string | undefined;
    let workerPrincipal: WorkerPrincipal | undefined;
    if (workerAuthorizationRequested(request.headers)) {
      const authentication = authenticateWorkerRoute(reply, request.headers);
      if (!authentication.ok) return authentication.response;
      workerPrincipal = authentication.principal;
    } else {
      const authorized = requireServerAdmin(reply, request.headers);
      if (typeof authorized !== "string") return authorized;
      adminUserId = authorized;
    }
    const idempotencyKey = opaqueHeaderText(request.headers["idempotency-key"]);
    if (!idempotencyKey) return badRequest(reply, "Job leasing requires an Idempotency-Key header");
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "Job lease body must be a JSON object");
    if (body.workerId !== undefined && typeof body.workerId !== "string") return badRequest(reply, "workerId must be a string");
    const requestedWorkerId = normalizeWorkerId(body.workerId);
    if (workerPrincipal && requestedWorkerId && requestedWorkerId !== workerPrincipal.workerId) return forbidden(reply, "Worker identity mismatch");
    const workerId = workerPrincipal?.workerId ?? requestedWorkerId ?? adminUserId!;
    const leaseSeconds = normalizeAdminJobLeaseSeconds(body.leaseSeconds);
    if (!leaseSeconds) return badRequest(reply, "leaseSeconds must be an integer from 1 to 3600");
    const typeFilter = normalizeJobTypeFilter(body.types);
    if ("error" in typeFilter) return badRequest(reply, typeFilter.error);
    const leaseRequestId = normalizeJobLeaseRequestId(body.leaseRequestId);
    if (!leaseRequestId) return badRequest(reply, "leaseRequestId is required and must be an opaque value of 160 characters or fewer");
    if (leaseRequestId !== idempotencyKey) return badRequest(reply, "leaseRequestId must exactly match the Idempotency-Key header");
    const cleanup = cleanupExports(store.state.jobs);
    if (cleanup) cleanups.set(request, cleanup);
    const leaseResult = leaseNextAdminJob(store.state.jobs, { workerId, leaseSeconds, leaseRequestId, leaseRequestHash: jobLeaseRequestHash({ workerId, leaseSeconds, types: typeFilter.value }), adminUserId, types: typeFilter.value });
    if (leaseResult.status === "idle") return reply.code(204).send();
    if (leaseResult.status === "conflict") return conflict(reply, leaseResult.error);
    const leased = leaseResult.job;
    if (leaseResult.status === "replayed") return reply.header("Idempotency-Replayed", "true").send(leasedJobInfo(leased));
    const audit = { action: "admin.jobs.lease", targetType: "job", targetId: leased.id, after: { type: leased.type, attempts: leased.attempts, leasedBy: leased.leasedBy, leaseRequestId: leased.leaseRequestId, leaseRevision: leased.leaseRevision, leaseExpiresAt: leased.leaseExpiresAt } };
    if (workerPrincipal) appendWorkerAuditLog(store, { ...workerPrincipal, job: leased }, audit);
    else appendAudit(adminUserId!, audit);
    store.save();
    return leasedJobInfo(leased);
  });

  app.get("/api/v1/admin/jobs/operations", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const operations = adminJobOperations(store.state.jobs);
    appendReadAudit(adminUserId, { action: "admin.jobs.operations.inspect", targetType: "job_operations", after: { actionRequired: operations.actionRequired, actionReasons: operations.actionReasons, queuedCount: operations.totals.byStatus.queued, runningCount: operations.totals.byStatus.running, failedCount: operations.totals.byStatus.failed, expiredLeaseCount: operations.leases.expiredCount, staleHeartbeatCount: operations.leases.staleHeartbeatCount } });
    return operations;
  });

  app.get("/api/v1/admin/jobs/metrics", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    return reply.header("content-type", "text/plain; version=0.0.4; charset=utf-8").send(adminJobMetrics(store.state.jobs));
  });

  app.post("/api/v1/admin/jobs/alerts", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Job alerts require an Idempotency-Key header");
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "Job alert body must be a JSON object");
    if (body.dryRun !== undefined && typeof body.dryRun !== "boolean") return badRequest(reply, "dryRun must be a boolean");
    if (body.force !== undefined && typeof body.force !== "boolean") return badRequest(reply, "force must be a boolean");
    if (body.reason !== undefined && typeof body.reason !== "string") return badRequest(reply, "reason must be a string");
    const deliveryId = normalizeOperatorDeliveryId(body.deliveryId);
    if (!deliveryId) return badRequest(reply, "deliveryId is required and must be an opaque value of 160 characters or fewer");
    const dryRun = body.dryRun === true;
    const force = body.force === true;
    const reason = typeof body.reason === "string" ? body.reason.slice(0, 240) : undefined;
    const operations = adminJobOperations(store.state.jobs);
    const before = { configured: Boolean(jobAlertWebhookUrl()), dryRun, force, actionRequired: operations.actionRequired, actionReasons: operations.actionReasons };
    const result = await outsideWriter(request, store, () =>
      deliverJobAlert(operations, { dryRun, force, reason, adminUserId, deliveryId }));
    appendAudit(adminUserId, { action: "admin.jobs.alerts.deliver", targetType: "job_operations", before, after: { status: result.status, deliveryId, configured: result.configured, actionRequired: result.actionRequired, actionReasons: result.actionReasons, ...("webhookStatus" in result ? { webhookStatus: result.webhookStatus } : {}), ...("error" in result ? { error: result.error } : {}) } });
    store.save();
    if (requireServerAdmin(reply, request.headers) !== adminUserId) return reply;
    if (result.status === "failed") return reply.code(502).send(result);
    return result;
  });

  app.get<{ Params: JobParams }>("/api/v1/admin/jobs/:jobId", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const job = getJob(request.params.jobId);
    if (!job) return notFound(reply, "Job not found");
    appendReadAudit(adminUserId, { action: "admin.jobs.inspect", targetType: "job", targetId: job.id, after: { type: job.type, status: job.status, attempts: job.attempts } });
    return publicJobInfo(job);
  });

  app.patch<{ Params: JobParams }>("/api/v1/admin/jobs/:jobId", async (request, reply) => {
    const writer = authorizeJobWrite(reply, request.headers, request.params.jobId);
    if (!writer.ok) return writer.response;
    const { adminUserId, workerExecution } = writer;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Job updates require an Idempotency-Key header");
    const job = workerExecution?.job ?? getJob(request.params.jobId);
    if (!job) return notFound(reply, "Job not found");
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "Job update body must be a JSON object");
    const revision = workerExecution
      ? requireLeaseRevision(reply, job, body.leaseRevision)
      : requireJobRevision(reply, job, body.expectedUpdatedAt, "admin job updates");
    if (revision !== true) return revision;
    const report = readJobReport(body, "update");
    if (!report.ok) return badRequest(reply, report.error);
    let nextStatus: JobStatus | undefined;
    if (body.status !== undefined) {
      nextStatus = typeof body.status === "string" ? normalizeJobStatus(body.status) : undefined;
      if (!nextStatus) return badRequest(reply, "Job status must be queued, running, succeeded, failed, or cancelled");
      if (workerExecution && nextStatus !== "succeeded" && nextStatus !== "failed") return forbidden(reply, "Worker may only settle a job as succeeded or failed");
      if (workerExecution && nextStatus === "succeeded" && !job.dispatchStartedAt) return conflict(reply, "Worker dispatch has not started");
    }
    if (workerExecution && !nextStatus) return forbidden(reply, "Worker job settlement requires a terminal status");

    // Stage the report and transition together. appendJobLog replaces the log array,
    // so a rejected transition cannot change either the saved job or its audit history.
    const next = { ...job };
    applyJobReport(next, report);
    if (body.output !== undefined) next.output = body.output;
    if (report.error !== undefined) next.error = report.error;
    if (nextStatus) {
      const transition = transitionAdminJob(next, nextStatus, adminUserId);
      if ("error" in transition) return conflict(reply, transition.error);
    }
    const before = workerExecution ? undefined : publicJobInfo(job);
    Object.assign(job, next, { updatedAt: nowIso() });
    if (!workerExecution) {
      job.updatedByUserId = adminUserId;
      return saveAdminJob(adminUserId, job, "admin.jobs.update", before);
    }
    appendWorkerAuditLog(store, workerExecution, {
      action: "admin.jobs.update", targetType: "job", targetId: job.id,
      after: { status: job.status, progress: job.progress, completedAt: job.completedAt, error: job.error }
    });
    store.save();
    return publicJobInfo(job);
  });

  app.post<{ Params: JobParams }>("/api/v1/admin/jobs/:jobId/heartbeat", async (request, reply) => {
    const writer = authorizeJobWrite(reply, request.headers, request.params.jobId);
    if (!writer.ok) return writer.response;
    const { adminUserId, workerExecution } = writer;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Job heartbeats require an Idempotency-Key header");
    const job = workerExecution?.job ?? getJob(request.params.jobId);
    if (!job) return notFound(reply, "Job not found");
    if (job.status !== "running") return conflict(reply, "Only running jobs can receive heartbeats");
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "Job heartbeat body must be a JSON object");
    const revision = workerExecution
      ? requireLeaseRevision(reply, job, body.leaseRevision)
      : requireJobRevision(reply, job, body.expectedUpdatedAt, "admin job heartbeats");
    if (revision !== true) return revision;
    if (body.workerId !== undefined && typeof body.workerId !== "string") return badRequest(reply, "workerId must be a string");
    const workerId = normalizeWorkerId(body.workerId);
    if (workerExecution && workerId && workerId !== workerExecution.workerId) return forbidden(reply, "Worker identity mismatch");
    if (workerId && job.leasedBy && job.leasedBy !== workerId) return conflict(reply, "Job is leased by another worker");
    const leaseSeconds = normalizeAdminJobLeaseSeconds(body.leaseSeconds);
    if (!leaseSeconds) return badRequest(reply, "leaseSeconds must be an integer from 1 to 3600");
    const report = readJobReport(body, "heartbeat");
    if (!report.ok) return badRequest(reply, report.error);
    applyJobReport(job, report);
    const now = nowIso();
    job.lastHeartbeatAt = now;
    job.leaseExpiresAt = new Date(Date.parse(now) + leaseSeconds * 1000).toISOString();
    job.updatedAt = now;
    if (adminUserId) job.updatedByUserId = adminUserId;
    const audit = { action: "admin.jobs.heartbeat", targetType: "job", targetId: job.id, after: { type: job.type, leasedBy: job.leasedBy, lastHeartbeatAt: job.lastHeartbeatAt, leaseExpiresAt: job.leaseExpiresAt } };
    if (workerExecution) appendWorkerAuditLog(store, workerExecution, audit);
    else appendAudit(adminUserId, audit);
    store.save();
    return publicJobInfo(job);
  });

  app.post<{ Params: JobParams }>("/api/v1/admin/jobs/:jobId/retry", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Job retries require an Idempotency-Key header");
    const job = getJob(request.params.jobId);
    if (!job) return notFound(reply, "Job not found");
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "Job retry body must be a JSON object");
    const revision = requireJobRevision(reply, job, body.expectedUpdatedAt, "job retries");
    if (revision !== true) return revision;
    if (job.status !== "failed" && job.status !== "cancelled") return conflict(reply, "Only failed or cancelled jobs can be retried");
    if (job.attempts >= job.maxAttempts) return conflict(reply, "Job has exhausted its retry attempts");
    const before = publicJobInfo(job);
    const now = nowIso();
    job.status = "queued";
    job.queuedAt = now;
    job.startedAt = undefined;
    job.completedAt = undefined;
    job.cancelledAt = undefined;
    job.cancelledByUserId = undefined;
    clearJobLease(job);
    job.dispatchStartedAt = undefined;
    job.error = undefined;
    job.updatedAt = now;
    job.updatedByUserId = adminUserId;
    appendJobLog(job, { at: now, level: "info", message: "Job requeued for retry" });
    return saveAdminJob(adminUserId, job, "admin.jobs.retry", before);
  });

  app.post<{ Params: JobParams }>("/api/v1/admin/jobs/:jobId/cancel", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Job cancellation requires an Idempotency-Key header");
    const job = getJob(request.params.jobId);
    if (!job) return notFound(reply, "Job not found");
    if (job.status !== "queued" && job.status !== "running") return conflict(reply, "Only queued or running jobs can be cancelled");
    const body = optionalJsonObjectBody(request.body);
    if (!body) return badRequest(reply, "Job cancel body must be a JSON object");
    const revision = requireJobRevision(reply, job, body.expectedUpdatedAt, "job cancellation");
    if (revision !== true) return revision;
    if (body.reason !== undefined && typeof body.reason !== "string") return badRequest(reply, "reason must be a string");
    const before = publicJobInfo(job);
    const now = nowIso();
    job.status = "cancelled";
    job.cancelledAt = now;
    job.completedAt = now;
    job.cancelledByUserId = adminUserId;
    clearJobLease(job);
    job.dispatchStartedAt = undefined;
    job.updatedAt = now;
    job.updatedByUserId = adminUserId;
    const reason = typeof body.reason === "string" ? body.reason.slice(0, 240) : undefined;
    appendJobLog(job, { at: now, level: "warning", message: reason ? `Job cancelled: ${reason}` : "Job cancelled" });
    return saveAdminJob(adminUserId, job, "admin.jobs.cancel", before);
  });
}

function requireJobRevision(reply: FastifyReply, job: WorkerJobRecord, revision: unknown, action: string) {
  const expected = normalizeJobExpectedUpdatedAt(revision);
  if (!expected) return badRequest(reply, `expectedUpdatedAt is required for ${action}`);
  if (expected !== job.updatedAt) return conflict(reply, "Job changed after it was inspected");
  return true;
}

function requireLeaseRevision(reply: FastifyReply, job: WorkerJobRecord, revision: unknown) {
  const leaseRevision = normalizeJobLeaseRevision(revision);
  if (!leaseRevision || leaseRevision !== job.leaseRevision) return conflict(reply, "Worker leaseRevision does not match the active job lease");
  return true;
}

interface JobReport {
  progress?: JobProgress;
  log?: JobLogEntry;
  error?: string;
}

function readJobReport(
  body: Record<string, unknown>, action: "update" | "heartbeat"
): ({ ok: true } & JobReport) | { ok: false; error: string } {
  const progress = body.progress === undefined ? { value: undefined } : normalizeJobProgress(body.progress);
  if ("error" in progress) return { ok: false, error: progress.error };
  const error = action === "update" ? body.error : undefined;
  if (error !== undefined && typeof error !== "string") return { ok: false, error: "Job error must be a string" };
  const log = body.log === undefined ? { value: undefined } : normalizeJobLogEntry(body.log);
  if ("error" in log) return { ok: false, error: log.error };
  return { ok: true, progress: progress.value, log: log.value, error: error?.slice(0, 1000) };
}

function applyJobReport(job: WorkerJobRecord, report: JobReport) {
  if (report.progress !== undefined) job.progress = report.progress;
  if (report.log) appendJobLog(job, report.log);
}
