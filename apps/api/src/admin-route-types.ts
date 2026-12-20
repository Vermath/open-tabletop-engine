import type { ServerAuditLogInput } from "./server-audit.js";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";

/** Admin registration keeps session resolution and serialized read auditing in the application. */
export interface AdminRouteDependencies {
  store: StateStore;
  requireServerAdmin(reply: FastifyReply, headers: FastifyRequest["headers"]): string | FastifyReply;
  appendReadAudit(adminUserId: string, input: ServerAuditLogInput): void;
  appendAudit(adminUserId: string, input: ServerAuditLogInput): void;
}
