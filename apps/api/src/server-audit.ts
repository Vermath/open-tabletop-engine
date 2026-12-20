import { createTimestamped, type AuditLog } from "@open-tabletop/core";
import type { StateStore } from "./store.js";

export interface ServerAuditLogInput {
  campaignId?: string;
  action: string;
  targetType: string;
  targetId?: string;
  before?: unknown;
  after?: unknown;
}

export function appendServerAuditLog(store: StateStore, actorUserId: string, input: ServerAuditLogInput): AuditLog {
  const log = createTimestamped("audit", {
    campaignId: input.campaignId,
    actorUserId,
    actorType: "user" as const,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    before: input.before,
    after: input.after
  }) satisfies AuditLog;
  store.state.auditLogs.push(log);
  return log;
}
