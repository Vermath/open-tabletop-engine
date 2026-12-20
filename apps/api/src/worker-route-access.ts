import { forbidden } from "./route-errors.js";
import type { ServerAuditLogInput } from "./server-audit.js";
import { createTimestamped, nowIso, type AuditLog, type WorkerJobRecord } from "@open-tabletop/core";
import type { FastifyReply } from "fastify";
import type { StateStore } from "./store.js";
import {
  activeWorkerLeaseError,
  authenticateWorkerPrincipal,
  workerDispatchMatches,
  workerJobIdFromHeaders,
  workerLeaseRevisionFromHeaders,
  type WorkerDispatchRequest,
  type WorkerPrincipal
} from "./worker-identity.js";
import { appendJobLog } from "./admin-job-operations.js";

export interface WorkerJobExecution extends WorkerPrincipal {
  job: WorkerJobRecord;
}

export type WorkerRouteAuthorization = { ok: true; execution: WorkerJobExecution } | { ok: false; response: FastifyReply };

export function appendWorkerAuditLog(store: StateStore, execution: WorkerJobExecution, input: Omit<ServerAuditLogInput, "before"> & { after?: Record<string, unknown> }): AuditLog {
  const log = createTimestamped("audit", { campaignId: input.campaignId, actorType: "system" as const, action: input.action, targetType: input.targetType, targetId: input.targetId, after: { ...(input.after ?? {}), workerId: execution.workerId, jobId: execution.job.id, jobType: execution.job.type } }) satisfies AuditLog;
  store.state.auditLogs.push(log);
  return log;
}

export function authenticateWorkerRoute(reply: FastifyReply, headers: Record<string, string | string[] | undefined>): { ok: true; principal: WorkerPrincipal } | { ok: false; response: FastifyReply } {
  const result = authenticateWorkerPrincipal(headers);
  if (result.ok) return result;
  return { ok: false, response: reply.code(result.statusCode).send({ error: result.statusCode === 401 ? "unauthorized" : "forbidden", message: result.message }) };
}

export function authorizeWorkerLeaseRoute(store: StateStore, reply: FastifyReply, headers: Record<string, string | string[] | undefined>, jobId: string): WorkerRouteAuthorization {
  const authentication = authenticateWorkerRoute(reply, headers);
  if (!authentication.ok) return authentication;
  const job = store.state.jobs.find((candidate) => candidate.id === jobId);
  if (!job || activeWorkerLeaseError(job, authentication.principal, workerJobIdFromHeaders(headers), workerLeaseRevisionFromHeaders(headers))) {
    return { ok: false, response: forbidden(reply, "Worker job lease rejected") };
  }
  return { ok: true, execution: { ...authentication.principal, job } };
}

export function authorizeWorkerDispatchRoute(store: StateStore, reply: FastifyReply, headers: Record<string, string | string[] | undefined>, request: WorkerDispatchRequest): WorkerRouteAuthorization {
  const jobId = workerJobIdFromHeaders(headers);
  if (!jobId) return { ok: false, response: forbidden(reply, "Worker job lease rejected") };
  const authorization = authorizeWorkerLeaseRoute(store, reply, headers, jobId);
  if (!authorization.ok) return authorization;
  const { execution } = authorization;
  if (execution.job.dispatchStartedAt || !workerDispatchMatches(execution.job, request)) {
    return { ok: false, response: forbidden(reply, "Worker operation is not authorized by this job lease") };
  }
  const now = nowIso();
  execution.job.dispatchStartedAt = now;
  execution.job.updatedAt = now;
  appendJobLog(execution.job, { at: now, level: "info", message: `Dispatch claimed by ${execution.workerId}` });
  appendWorkerAuditLog(store, execution, { action: "worker.job.dispatch", targetType: "job", targetId: execution.job.id, after: { method: request.method, path: request.path } });
  store.save();
  return authorization;
}
