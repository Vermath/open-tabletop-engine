import { outsideWriter } from "./request-durability.js";
import type { AdminRouteDependencies } from "./admin-route-types.js";
import { auditActivityTime } from "./asset-read-audit.js";
import { countBy, topCountEntries } from "./collection-counts.js";
import { normalizeNonEmptyString } from "./route-input.js";
import { badRequest } from "./route-errors.js";
import { nowIso, type AuditLog } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";

interface AuditRouteDependencies extends AdminRouteDependencies {
  flushAssetReadAudit(): Promise<void>;
}

export function registerAdminAuditRoutes(app: FastifyInstance, dependencies: AuditRouteDependencies) {
  const { store, requireServerAdmin, appendReadAudit, flushAssetReadAudit } = dependencies;

  app.get<{ Querystring: AdminAuditLogQuery }>("/api/v1/admin/audit-logs", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    // A stale session can own the writer even on a GET. The audit drain
    // needs that same writer, then access must be checked against live state.
    await outsideWriter(request, store, () => flushAssetReadAudit());
    if (requireServerAdmin(reply, request.headers) !== adminUserId) return reply;
    const options = normalizeAdminAuditLogQuery(request.query);
    if ("error" in options) return badRequest(reply, options.error);
    appendReadAudit(adminUserId, {
      action: "admin.auditLogs.export",
      targetType: "audit_log",
      after: { filters: options.filters, format: options.format, limit: options.limit },
    });
    const auditLogs = filterAuditLogs(store.state.auditLogs, options);
    const exportedAt = nowIso();
    if (options.format === "ndjson") {
      reply.header("content-type", "application/x-ndjson; charset=utf-8");
      reply.header(
        "content-disposition",
        `attachment; filename=\"opentabletop-audit-${exportedAt.replace(/[:.]/g, "-")}.ndjson\"`,
      );
      return (
        auditLogs.map((entry) => JSON.stringify(entry)).join("\n") + (auditLogs.length > 0 ? "\n" : "")
      );
    }
    const summary = adminAuditLogExportSummary(auditLogs, options);
    return { exportedAt, count: auditLogs.length, filters: options.filters, summary, auditLogs };
  });
}

interface AdminAuditLogQuery {
  campaignId?: string;
  actorUserId?: string;
  actorType?: string;
  action?: string;
  targetType?: string;
  targetId?: string;
  since?: string;
  until?: string;
  limit?: string | number;
  format?: string;
}

interface AdminAuditLogOptions {
  filters: {
    campaignId?: string;
    actorUserId?: string;
    actorType?: AuditLog["actorType"];
    action?: string;
    targetType?: string;
    targetId?: string;
    since?: string;
    until?: string;
  };
  limit: number;
  format: "json" | "ndjson";
}

function normalizeAdminAuditLogQuery(query: AdminAuditLogQuery): AdminAuditLogOptions | { error: string } {
  if (Object.values(query).some(Array.isArray))
    return { error: "Audit export filters must have a single value" };
  const format = query.format === undefined || query.format === "" ? "json" : query.format;
  if (format !== "json" && format !== "ndjson")
    return { error: "Audit export format must be json or ndjson" };
  const limit = normalizeAuditLogLimit(query.limit);
  if (!limit) return { error: "Audit export limit must be an integer from 1 to 10000" };
  const since = normalizeAuditLogDate(query.since, "since");
  if ("error" in since) return since;
  const until = normalizeAuditLogDate(query.until, "until");
  if ("error" in until) return until;
  const actorType = normalizeAuditActorType(query.actorType);
  if (query.actorType && !actorType)
    return { error: "Audit actorType must be user, ai, plugin, or system" };

  return {
    format,
    limit,
    filters: compactRecord({
      campaignId: normalizeNonEmptyString(query.campaignId),
      actorUserId: normalizeNonEmptyString(query.actorUserId),
      actorType,
      action: normalizeNonEmptyString(query.action),
      targetType: normalizeNonEmptyString(query.targetType),
      targetId: normalizeNonEmptyString(query.targetId),
      since: since.value,
      until: until.value,
    }),
  };
}

function filterAuditLogs(
  auditLogs: readonly AuditLog[],
  { filters, limit }: AdminAuditLogOptions,
): AuditLog[] {
  const since = filters.since ? Date.parse(filters.since) : undefined;
  const until = filters.until ? Date.parse(filters.until) : undefined;
  const exactFields = (
    ["campaignId", "actorUserId", "actorType", "action", "targetType", "targetId"] as const
  ).filter((key) => filters[key] !== undefined);

  // Parse matching timestamps once. Equivalent dates in different time zones
  // still sort by the log ID, and both endpoints of the interval are inclusive.
  const matching: Array<{ entry: AuditLog; timestamp: number }> = [];
  for (const entry of auditLogs) {
    if (exactFields.some((key) => entry[key] !== filters[key])) continue;
    const timestamp = Date.parse(auditActivityTime(entry));
    if (since !== undefined && timestamp < since) continue;
    if (until !== undefined && timestamp > until) continue;
    matching.push({ entry, timestamp });
  }
  return matching
    .sort((left, right) => right.timestamp - left.timestamp || right.entry.id.localeCompare(left.entry.id))
    .slice(0, limit)
    .map(({ entry }) => entry);
}

function adminAuditLogExportSummary(auditLogs: AuditLog[], options: AdminAuditLogOptions) {
  const truncated = auditLogs.length >= options.limit;
  const oldest = auditLogs.at(-1);
  const newest = auditLogs.at(0);
  const adminActionCount = auditLogs.filter((entry) => entry.action.startsWith("admin.")).length;
  return {
    actionRequired: truncated,
    actionReasons: truncated ? ["audit_export_limit_reached"] : [],
    remediationQueue: truncated
      ? [
          {
            code: "narrow_audit_export_filters",
            severity: "warning" as const,
            action:
              "Narrow audit export filters by action, target type, actor, campaign, or time range before treating this sample as complete.",
            affectedCount: auditLogs.length,
            samples: oldest
              ? [
                  {
                    oldestReturnedAt: auditActivityTime(oldest),
                    newestReturnedAt: newest && auditActivityTime(newest),
                    limit: options.limit,
                    filters: options.filters,
                  },
                ]
              : [],
          },
        ]
      : [],
    byAction: topCountEntries(
      countBy(auditLogs, (entry) => entry.action),
      8,
    ),
    byTargetType: topCountEntries(
      countBy(auditLogs, (entry) => entry.targetType),
      8,
    ),
    byActorType: topCountEntries(
      countBy(auditLogs, (entry) => entry.actorType),
      8,
    ),
    byCampaign: topCountEntries(
      countBy(
        auditLogs.filter((entry) => entry.campaignId),
        (entry) => entry.campaignId ?? "unknown",
      ),
      8,
    ),
    adminActionCount,
    oldestReturnedAt: oldest && auditActivityTime(oldest),
    newestReturnedAt: newest && auditActivityTime(newest),
    truncated,
  };
}

function normalizeAuditLogLimit(value: string | number | undefined): number | undefined {
  if (value === undefined || (typeof value === "string" && value.trim() === "")) return 1000;
  const limit = Number(value);
  return Number.isInteger(limit) && limit > 0 && limit <= 10_000 ? limit : undefined;
}

function normalizeAuditLogDate(
  value: string | undefined,
  name: string,
): { value?: string } | { error: string } {
  if (value === undefined || value.trim() === "") return {};
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return { error: `Audit ${name} must be a valid ISO date` };
  return { value: parsed.toISOString() };
}

function normalizeAuditActorType(value: string | undefined): AuditLog["actorType"] | undefined {
  return value === "user" || value === "ai" || value === "plugin" || value === "system" ? value : undefined;
}

function compactRecord<T extends Record<string, unknown>>(
  record: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}
