import { type DurableMutationCoordinator, persistPhasedMutationState, runDurablePhase } from "./request-durability.js";
import type { ServerAuditLogInput } from "./server-audit.js";
import { createTimestamped, nowIso, type AuditLog, type WorkerJobRecord } from "@open-tabletop/core";
import type { FastifyReply, FastifyRequest } from "fastify";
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

type LeaseCheck = { ok: true; execution: WorkerJobExecution } | { ok: false; statusCode: 401 | 403; message: string };

function leaseResult(reply: FastifyReply, result: LeaseCheck): WorkerRouteAuthorization {
  if (result.ok) return result;
  return { ok: false, response: reply.code(result.statusCode).send({ error: result.statusCode === 401 ? "unauthorized" : "forbidden", message: result.message }) };
}

function checkLease(store: StateStore, headers: FastifyRequest["headers"], jobId: string): LeaseCheck {
  const authentication = authenticateWorkerPrincipal(headers);
  if (!authentication.ok) return authentication;
  const job = store.state.jobs.find((candidate) => candidate.id === jobId);
  if (!job || activeWorkerLeaseError(job, authentication.principal, workerJobIdFromHeaders(headers), workerLeaseRevisionFromHeaders(headers))) {
    return { ok: false, statusCode: 403, message: "Worker job lease rejected" };
  }
  return { ok: true, execution: { ...authentication.principal, job } };
}

export function workerLeaseCurrent(store: StateStore, headers: FastifyRequest["headers"], execution: WorkerJobExecution): boolean {
  return checkLease(store, headers, execution.job.id).ok;
}

export function authorizeWorkerLeaseRoute(store: StateStore, reply: FastifyReply, headers: FastifyRequest["headers"], jobId: string): WorkerRouteAuthorization {
  return leaseResult(reply, checkLease(store, headers, jobId));
}

export function authorizeWorkerDispatchRoute(store: StateStore, reply: FastifyReply, headers: FastifyRequest["headers"], request: WorkerDispatchRequest): WorkerRouteAuthorization {
  return leaseResult(reply, claimDispatch(store, headers, request));
}

// A dispatch claim is itself a durable mutation, even on a GET. Send any
// rejection after releasing the gate so onSend can safely acquire it.
export async function authorizePhasedWorkerDispatch(
  store: StateStore, coordinator: DurableMutationCoordinator, request: FastifyRequest, reply: FastifyReply, dispatch: WorkerDispatchRequest,
): Promise<WorkerRouteAuthorization> {
  if (request.method !== dispatch.method) return leaseResult(reply, { ok: false, statusCode: 403, message: "Worker method mismatch" });
  const result = await runDurablePhase(request, store, coordinator, () => {
    const access = claimDispatch(store, request.headers, dispatch);
    if (access.ok) persistPhasedMutationState(request, store);
    return access;
  });
  return leaseResult(reply, result);
}

function claimDispatch(store: StateStore, headers: FastifyRequest["headers"], request: WorkerDispatchRequest): LeaseCheck {
  const jobId = workerJobIdFromHeaders(headers);
  if (!jobId) return { ok: false, statusCode: 403, message: "Worker job lease rejected" };
  const authorization = checkLease(store, headers, jobId);
  if (!authorization.ok) return authorization;
  const { execution } = authorization;
  if (execution.job.dispatchStartedAt || !workerDispatchMatches(execution.job, request)) {
    return { ok: false, statusCode: 403, message: "Worker operation is not authorized by this job lease" };
  }
  const now = nowIso();
  execution.job.dispatchStartedAt = now;
  execution.job.updatedAt = now;
  appendJobLog(execution.job, { at: now, level: "info", message: `Dispatch claimed by ${execution.workerId}` });
  appendWorkerAuditLog(store, execution, { action: "worker.job.dispatch", targetType: "job", targetId: execution.job.id, after: { method: request.method, path: request.path } });
  store.save();
  return authorization;
}
