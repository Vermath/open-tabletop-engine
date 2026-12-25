import type { OrganizationMemberRole, ScimAssignableRole } from "@open-tabletop/core";
import type { AdminCheck } from "./admin-health.js";
import type { AdminScimGroupRoleMappingInput, AdminSnapshot, OrganizationMemberInfo } from "./api.js";
import { formatNumber } from "./sheet-format.js";

export function adminPeopleSummary(
  admin: Pick<AdminSnapshot, "users" | "sessions" | "emailOutbox" | "scimGroupRoleMappings"> | undefined,
  organizationMembers: readonly OrganizationMemberInfo[],
  currentUserId: string,
  now: number
) {
  const users = admin?.users ?? [];
  const sessions = admin?.sessions ?? [];
  const emails = admin?.emailOutbox.slice().reverse() ?? [];
  const scimMappings = admin?.scimGroupRoleMappings ?? [];
  const disabledAdminUserCount = users.filter((user) => user.disabled).length;
  const resetRequiredAdminUserCount = users.filter((user) => user.passwordResetRequired).length;
  const sessionBearingAdminUserCount = users.filter((user) => user.sessionCount > 0).length;
  const identityLinkedAdminUserCount = users.filter((user) => user.identityCount > 0).length;
  const sessionExpirySoonMs = now + 24 * 60 * 60 * 1000;
  const expiringSoonSessionCount = sessions.filter((session) => Date.parse(session.expiresAt) <= sessionExpirySoonMs).length;
  const oldestSessionLastSeenAt = sessions.reduce<string | undefined>((oldest, session) => (!oldest || Date.parse(session.lastSeenAt) < Date.parse(oldest) ? session.lastSeenAt : oldest), undefined);
  const newestSessionLastSeenAt = sessions.reduce<string | undefined>((newest, session) => (!newest || Date.parse(session.lastSeenAt) > Date.parse(newest) ? session.lastSeenAt : newest), undefined);
  const newestEmailCreatedAt = emails.reduce<string | undefined>((newest, email) => (!newest || Date.parse(email.createdAt) > Date.parse(newest) ? email.createdAt : newest), undefined);
  const matchedScimMappingCount = scimMappings.filter((mapping) => mapping.group).length;
  const scimMappedMemberCount = scimMappings.reduce((total, mapping) => total + (mapping.group?.memberUserIds.length ?? 0), 0);
  const organizationAdminCount = organizationMembers.filter((member) => member.role === "owner" || member.role === "admin").length;
  const organizationCurrentUser = organizationMembers.find((member) => member.userId === currentUserId);
  return {
    users, sessions, emails, scimMappings,
    disabledAdminUserCount, resetRequiredAdminUserCount, sessionBearingAdminUserCount, identityLinkedAdminUserCount,
    expiringSoonSessionCount, oldestSessionLastSeenAt, newestSessionLastSeenAt, newestEmailCreatedAt,
    matchedScimMappingCount, scimMappedMemberCount, organizationAdminCount, organizationCurrentUser
  };
}

/** Older reports only have the recent jobs. Never replace a reported zero with a sample count. */
export function adminJobSummary(admin: Pick<AdminSnapshot, "jobs"> & Partial<Pick<AdminSnapshot, "jobOperations">> | undefined) {
  const jobs = admin?.jobs ?? [];
  const jobOperations = admin?.jobOperations;
  const queuedJobCount = jobOperations?.totals.byStatus.queued ?? jobs.filter((job) => job.status === "queued").length;
  const runningJobCount = jobOperations?.totals.byStatus.running ?? jobs.filter((job) => job.status === "running").length;
  const failedJobCount = jobOperations?.totals.byStatus.failed ?? jobs.filter((job) => job.status === "failed").length;
  const cancelledJobCount = jobOperations?.totals.byStatus.cancelled ?? jobs.filter((job) => job.status === "cancelled").length;
  const retryableJobCount = jobOperations?.totals.retryableCount ?? jobs.filter((job) => (job.status === "failed" || job.status === "cancelled") && job.attempts < job.maxAttempts).length;
  const newestJobUpdatedAt = jobOperations?.throughput.newestCompletedAt ?? jobs.reduce<string | undefined>((newest, job) => (!newest || Date.parse(job.updatedAt) > Date.parse(newest) ? job.updatedAt : newest), undefined);
  const jobLedgerSummary = !jobOperations
    ? jobs.length === 0 ? "no recent jobs" : `${formatNumber(jobs.length)} recent jobs`
    : jobOperations.totals.totalCount === 0 ? "no recent jobs" : jobOperations.actionRequired ? "action required" : "healthy";
  return {
    jobs, jobOperations, queuedJobCount, runningJobCount, failedJobCount, cancelledJobCount, retryableJobCount,
    newestJobUpdatedAt, jobLedgerSummary
  };
}

export function adminHealthChecks(admin: AdminSnapshot | undefined, productionGapTotal: number): AdminCheck[] {
  const {
    authOperations, storageOperations, jobOperations, assetStorage, assetIntegrity, renderingOperations,
    systemOperations, aiOperations, pluginOperations
  } = admin ?? {};
  return [
    { label: "Sign-in", area: "people", loaded: Boolean(authOperations), codes: authOperations?.actionReasons ?? [], summary: `${formatNumber(authOperations?.users.activeUserCount)} active accounts` },
    { label: "Campaign data", area: "storage", loaded: Boolean(storageOperations), codes: storageOperations?.actionReasons ?? [], summary: `${formatNumber(storageOperations?.records?.total)} records, backed up` },
    { label: "Background work", area: "work", loaded: Boolean(jobOperations), codes: jobOperations?.actionReasons ?? [], summary: jobOperations?.totals.totalCount ? `${formatNumber(jobOperations.totals.totalCount)} jobs, none stuck` : "Nothing waiting" },
    { label: "File storage", area: "storage", loaded: Boolean(assetStorage), codes: assetStorage?.operations.actionReasons ?? [], summary: `${formatNumber(assetStorage?.assetCount)} files` },
    { label: "Uploaded files", area: "storage", loaded: Boolean(assetIntegrity), codes: assetIntegrity?.actionReasons ?? [], summary: `${formatNumber(assetIntegrity?.verified)} checked and intact` },
    { label: "Scenes", area: "content", loaded: Boolean(renderingOperations), codes: renderingOperations?.actionReasons ?? [], summary: `${formatNumber(renderingOperations?.totals.sceneCount)} scenes checked` },
    { label: "Rules systems", area: "content", loaded: Boolean(systemOperations), codes: systemOperations && (systemOperations.productionReadiness.actionRequired || productionGapTotal > 0) ? ["system_content_issues"] : [], summary: "All content loaded" },
    { label: "AI", area: "ai", loaded: Boolean(aiOperations), codes: aiOperations?.actionReasons ?? [], summary: aiOperations?.totals.threadCount ? `${formatNumber(aiOperations.totals.threadCount)} chats` : "No chats yet" },
    { label: "Plugins", area: "plugins", loaded: Boolean(pluginOperations), codes: pluginOperations?.actionReasons ?? [], summary: `${formatNumber(pluginOperations?.totals.packageCount)} available` },
    { label: "Activity log", area: "log", loaded: Boolean(admin), codes: admin?.audit.summary.actionReasons ?? [], summary: `${formatNumber(admin?.audit.count)} recent entries` }
  ];
}

export function adminMemberInput(value: string, role: Exclude<OrganizationMemberRole, "owner">) {
  const email = value.trim();
  return email ? { email, role } : undefined;
}

export type ScimMatchType = "groupDisplayName" | "groupExternalId" | "groupId";

export function adminMappingInput(campaignId: string, role: ScimAssignableRole, match: ScimMatchType, value: string) {
  const groupValue = value.trim();
  if (!campaignId || !groupValue) return;
  const input: AdminScimGroupRoleMappingInput = { campaignId, role };
  input[match] = groupValue;
  return input;
}
