import { isRecord } from "./route-input.js";
import type { FastifyReply } from "fastify";

export function badRequest(reply: FastifyReply, message: string): FastifyReply {
  return reply.code(400).send({ error: "bad_request", message });
}

export function unauthorized(reply: FastifyReply, message: string): FastifyReply {
  return reply.code(401).send({ error: "unauthorized", message });
}

export function forbidden(reply: FastifyReply, message: string): FastifyReply {
  return reply.code(403).send({ error: "forbidden", message });
}

export function notFound(reply: FastifyReply, message: string): FastifyReply {
  return reply.code(404).send({ error: "not_found", message });
}

export function conflict(reply: FastifyReply, message: string): FastifyReply {
  return reply.code(409).send({ error: "conflict", message });
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (isRecord(error) && typeof error.message === "string") return error.message;
  return String(error);
}

export function storageRecoveryBusy(reply: FastifyReply): FastifyReply {
  reply.header("Retry-After", "1");
  return reply.code(503).send({
    error: "storage_recovery_in_progress",
    message: "A destructive storage recovery is in progress. Retry this mutation after recovery completes.",
    retryAfterSeconds: 1,
  });
}
