import { isTotpEnabled, isDisabledUser } from "./user-profile.js";
import { ratio, sortTimestampsDesc } from "./operation-summary.js";
import { countBy } from "./collection-counts.js";
import { numberFromRecord, booleanFromRecord, stringFromRecord, isRecord } from "./route-input.js";
import { nowIso, type AuditLog, type EmailOutboxMessage, type User } from "@open-tabletop/core";
import type { StateStore } from "./store.js";
import { adminSessionRiskReport, type AdminSessionRiskReason } from "./admin-identity-operations.js";
import { emailWebhookUrl, publicEmailOutboxMessage } from "./email-outbox.js";
import type { BoundedPasswordVerifier, LoginAttemptThrottle } from "./auth-security.js";
import { publicAuthRuntimeConfig } from "./auth-runtime-config.js";
import { accountCounts } from "./admin-user-summary.js";

interface AuthenticationCapacity {
  passwordWork: ReturnType<BoundedPasswordVerifier["status"]>;
  loginThrottle: ReturnType<LoginAttemptThrottle["status"]>;
}

function summarizeAccounts(store: StateStore) {
  const counts = accountCounts(store);
  const users = store.state.users;
  type Account = Pick<User, "id" | "displayName" | "email"> & {
    passwordResetRequired: boolean;
    sessionCount: number;
    identityCount: number;
  };
  const compare = (left: Account, right: Account) =>
    right.sessionCount - left.sessionCount || left.displayName.localeCompare(right.displayName) || left.id.localeCompare(right.id);
  const disabledUsers: Array<Account & { disabledAt?: string; membershipCount: number }> = [];
  const activePasswordUsersWithoutMfa: Account[] = [];
  let passwordUserCount = 0;
  let mfaEnabledUserCount = 0;
  let passwordResetRequiredUserCount = 0;
  for (const user of users) {
    const mfaEnabled = isTotpEnabled(user.mfa);
    if (user.passwordHash) passwordUserCount++;
    if (mfaEnabled) mfaEnabledUserCount++;
    if (user.passwordResetRequired) passwordResetRequiredUserCount++;
    const disabled = isDisabledUser(user);
    if (!disabled && (!user.passwordHash || mfaEnabled)) continue;
    const { membershipCount, identityCount, sessionCount } = counts(user.id);
    const { id, displayName, email, disabledAt } = user;
    const passwordResetRequired = Boolean(user.passwordResetRequired);
    if (disabled) {
      disabledUsers.push({ id, displayName, email, disabledAt, passwordResetRequired, sessionCount, membershipCount, identityCount });
    } else {
      activePasswordUsersWithoutMfa.push({ id, displayName, email, passwordResetRequired, sessionCount, identityCount });
    }
  }
  return {
    totalUserCount: users.length,
    activeUserCount: users.length - disabledUsers.length,
    disabledUserCount: disabledUsers.length,
    disabledUsers: disabledUsers.sort(compare).slice(0, 10),
    passwordUserCount,
    passwordResetRequiredUserCount,
    mfaEnabledUserCount,
    mfaCoverageRate: ratio(mfaEnabledUserCount, users.length),
    activePasswordUserWithoutMfaCount: activePasswordUsersWithoutMfa.length,
    activePasswordUsersWithoutMfa: activePasswordUsersWithoutMfa.sort(compare).slice(0, 10),
  };
}

function summarizePasswordResets(store: StateStore, nowMs: number) {
  let activeCount = 0;
  let expiredUnusedCount = 0;
  for (const reset of store.state.passwordResetTokens) {
    if (reset.usedAt) continue;
    const expiry = Date.parse(reset.expiresAt);
    if (expiry > nowMs) activeCount++;
    else if (expiry <= nowMs) expiredUnusedCount++;
  }
  return { activeCount, expiredUnusedCount };
}

function authOperationsMetrics(store: StateStore, staleDays: number) {
  const nowMs = Date.now();
  const runtime = publicAuthRuntimeConfig(store);
  const { totals, sessions } = adminSessionRiskReport(store, staleDays, nowMs);
  const audit = summarizeAuthAudit(store.state.auditLogs);
  const identities = store.state.identities;
  return {
    runtime,
    legacyUserHeaderUsage: audit.legacyHeaderUsage,
    loginFailures: audit.loginFailures,
    users: summarizeAccounts(store),
    sessions: { staleDays, totals, recentRiskSessions: sessions.slice(0, 10), cleanupOperations: audit.cleanupOperations },
    passwordResets: summarizePasswordResets(store, nowMs),
    emailOutbox: summarizeEmailOutboxOperations(store.state.emailOutbox, nowMs),
    identities: { identityCount: identities.length, providerCounts: countBy(identities, (identity) => identity.provider) },
  };
}

type AuthMetrics = ReturnType<typeof authOperationsMetrics>;

export function adminAuthOperationsSummary(store: StateStore, staleDays: number, authenticationCapacity: AuthenticationCapacity) {
  const metrics = authOperationsMetrics(store, staleDays);
  const { actionReasons, remediationQueue } = authOperationGuidance(metrics);
  return {
    generatedAt: nowIso(),
    authenticationCapacity,
    actionRequired: actionReasons.length > 0,
    actionReasons,
    remediationQueue,
    ...metrics,
  };
}

interface AuthRemediation {
  code: string;
  severity: "warning" | "critical";
  action: string;
  affectedCount: number;
  samples?: Array<Record<string, unknown>>;
}

// Read the same aggregate counts shown in the response. Samples are capped at
// ten records in the report and five in the queue, independently of totals.
function authOperationGuidance(metrics: AuthMetrics) {
  const { sessions, users, emailOutbox, passwordResets, legacyUserHeaderUsage, loginFailures } = metrics;
  const { authUrls, sessions: authSessions, oidc, workerPrincipals, serverAdmins, legacyUserHeader, nodeEnv } = metrics.runtime;
  const failedEmailCount = emailOutbox.statusCounts.failed ?? 0;
  const pendingEmailCount = emailOutbox.statusCounts.pending ?? 0;
  const actionReasons: string[] = [];
  const remediations: AuthRemediation[] = [];
  if (authUrls.invalidUrlConfig.length > 0 || authUrls.insecureUrlConfig.length > 0) {
    if (authUrls.invalidUrlConfig.length > 0) actionReasons.push("auth_runtime_url_config_invalid");
    if (authUrls.insecureUrlConfig.length > 0) actionReasons.push("auth_runtime_url_insecure");
    remediations.push({
      code: "fix_auth_runtime_url_configuration",
      severity: authUrls.invalidUrlConfig.length > 0 ? "critical" : "warning",
      action:
        "Fix password-reset, web-origin, or email-webhook URL configuration so auth operations can issue secure reset links and deliver email reliably.",
      affectedCount: authUrls.invalidUrlConfig.length + authUrls.insecureUrlConfig.length,
      samples: [
        ...authUrls.invalidUrlConfig.map((name) => ({ env: name, reason: "invalid_url" })),
        ...authUrls.insecureUrlConfig.map((name) => ({ env: name, reason: "insecure_production_http" })),
      ].slice(0, 5),
    });
  }
  if (authUrls.invalidNumericConfig.length > 0) {
    actionReasons.push("auth_runtime_numeric_config_invalid");
    remediations.push({
      code: "fix_auth_runtime_numeric_configuration",
      severity: "warning",
      action:
        "Keep password-reset TTL and email-webhook timeout settings numeric and nonnegative so auth operations do not silently fall back or clamp unexpectedly.",
      affectedCount: authUrls.invalidNumericConfig.length,
      samples: authUrls.invalidNumericConfig.map((name) => ({ env: name, reason: "invalid_number" })).slice(0, 5),
    });
  }
  if (authSessions.invalidNumericConfig.length > 0) {
    actionReasons.push("auth_session_numeric_config_invalid");
    remediations.push({
      code: "fix_auth_session_numeric_configuration",
      severity: "warning",
      action: "Keep session TTL settings numeric and nonnegative so production session lifetime does not silently fall back or clamp unexpectedly.",
      affectedCount: authSessions.invalidNumericConfig.length,
      samples: authSessions.invalidNumericConfig.map((name) => ({ env: name, reason: "invalid_number" })).slice(0, 5),
    });
  }
  if (oidc.invalidConfig.length > 0 || oidc.insecureConfig.length > 0) {
    if (oidc.invalidConfig.length > 0) actionReasons.push("auth_oidc_config_invalid");
    if (oidc.insecureConfig.length > 0) actionReasons.push("auth_oidc_config_insecure");
    remediations.push({
      code: "fix_auth_oidc_configuration",
      severity: oidc.invalidConfig.length > 0 ? "critical" : "warning",
      action:
        "Fix OIDC issuer, client, redirect URI, token-auth, or secret configuration so production SSO can start reliably without exposing provider secrets.",
      affectedCount: oidc.invalidConfig.length + oidc.insecureConfig.length,
      samples: [
        ...oidc.invalidConfig.map((name) => ({ env: name, reason: "invalid_oidc_config" })),
        ...oidc.insecureConfig.map((name) => ({ env: name, reason: "insecure_production_http" })),
      ].slice(0, 5),
    });
  }
  if (authUrls.passwordReset.linkMissingInProduction) {
    actionReasons.push("auth_password_reset_link_unconfigured");
    remediations.push({
      code: "configure_auth_password_reset_link",
      severity: "critical",
      action:
        "Configure OTTE_PASSWORD_RESET_URL or OTTE_WEB_ORIGIN in production so password-reset emails contain browser reset links instead of raw reset tokens.",
      affectedCount: 1,
      samples: [{ env: "OTTE_PASSWORD_RESET_URL", fallbackEnv: "OTTE_WEB_ORIGIN", reason: "missing_production_reset_link" }],
    });
  }
  if (authUrls.emailWebhook.tokenMissingInProduction) {
    actionReasons.push("auth_email_webhook_token_missing");
    remediations.push({
      code: "configure_auth_email_webhook_token",
      severity: "critical",
      action: "Configure OTTE_EMAIL_WEBHOOK_TOKEN for the production email webhook so password-reset delivery is authenticated.",
      affectedCount: 1,
      samples: [{ env: "OTTE_EMAIL_WEBHOOK_TOKEN", reason: "missing_production_webhook_token" }],
    });
  }
  if (oidc.missingInProduction) {
    actionReasons.push("auth_oidc_unconfigured_in_production");
    remediations.push({
      code: "configure_oidc_sso",
      severity: "warning",
      action:
        "Configure OTTE_OIDC_ISSUER and OTTE_OIDC_CLIENT_ID for production SSO, or document that this deployment intentionally relies on local password accounts.",
      affectedCount: 1,
      samples: [{ env: "OTTE_OIDC_ISSUER", companionEnv: "OTTE_OIDC_CLIENT_ID", reason: "missing_production_oidc" }],
    });
  }
  if (serverAdmins.missingInProduction) {
    actionReasons.push("auth_server_admins_unconfigured");
    remediations.push({
      code: "configure_server_admins",
      severity: "critical",
      action: "Configure OTTE_ADMIN_USER_IDS in production so at least one trusted user can access server-admin operations.",
      affectedCount: 1,
      samples: [{ env: "OTTE_ADMIN_USER_IDS", reason: "missing_production_server_admins" }],
    });
  }
  if (workerPrincipals.missingInProduction || workerPrincipals.invalidInProduction) {
    if (workerPrincipals.missingInProduction) actionReasons.push("worker_principal_unconfigured_in_production");
    if (workerPrincipals.invalidInProduction) actionReasons.push("worker_token_hash_config_invalid");
    remediations.push({
      code: "configure_worker_principals",
      severity: "critical",
      action:
        "Configure one or more named SHA-256 worker token hashes before enabling the production worker profile; rotate by temporarily retaining old and new hashes for the same worker ID.",
      affectedCount: Math.max(1, workerPrincipals.invalidEntryCount),
      samples: [
        {
          env: "OTTE_WORKER_TOKEN_HASHES",
          companionEnv: "OTTE_WORKER_PROFILE_ENABLED",
          reason: workerPrincipals.missingInProduction ? "missing_production_worker_principal" : "invalid_worker_token_hash_config",
        },
      ],
    });
  }
  if (sessions.totals.riskSessionCount > 0) {
    actionReasons.push("risk_sessions");
    remediations.push({
      code: "revoke_risk_sessions",
      severity: sessions.totals.unknownUserSessionCount > 0 || sessions.totals.disabledUserSessionCount > 0 ? "critical" : "warning",
      action: "Review recent risk-session samples, then dry-run and revoke expired, stale, disabled-user, or unknown-user sessions.",
      affectedCount: sessions.totals.riskSessionCount,
      samples: sessions.recentRiskSessions
        .slice(0, 5)
        .map((item) => ({ sessionId: item.session.id, userId: item.user.id, reasons: item.reasons, lastSeenAgeDays: item.lastSeenAgeDays })),
    });
  }
  if (users.disabledUserCount > 0) {
    actionReasons.push("disabled_users");
    remediations.push({
      code: "review_disabled_accounts",
      severity: "warning",
      action: "Review disabled accounts with active sessions or memberships and revoke sessions where access should remain blocked.",
      affectedCount: users.disabledUserCount,
      samples: users.disabledUsers
        .slice(0, 5)
        .map((user) => ({
          userId: user.id,
          displayName: user.displayName,
          sessionCount: user.sessionCount,
          membershipCount: user.membershipCount,
        })),
    });
  }
  if (users.passwordResetRequiredUserCount > 0) {
    actionReasons.push("password_reset_required_users");
    remediations.push({
      code: "complete_required_password_resets",
      severity: "warning",
      action: "Issue reset emails or coordinate password changes for users flagged as requiring a password reset.",
      affectedCount: users.passwordResetRequiredUserCount,
    });
  }
  if (failedEmailCount > 0 || pendingEmailCount > 0) {
    if (failedEmailCount > 0) actionReasons.push("failed_email_delivery");
    if (pendingEmailCount > 0) actionReasons.push("pending_email_delivery");
    remediations.push({
      code: "retry_auth_email_delivery",
      severity: "warning",
      action: "Configure the email webhook if needed and retry failed or pending password-reset delivery messages.",
      affectedCount: failedEmailCount + pendingEmailCount,
      samples: [{ failed: failedEmailCount, pending: pendingEmailCount, oldestRetryableAgeSeconds: emailOutbox.oldestRetryableAgeSeconds }],
    });
  }
  if (passwordResets.expiredUnusedCount > 0) {
    actionReasons.push("expired_password_resets");
    remediations.push({
      code: "prune_expired_password_resets",
      severity: "warning",
      action: "Dry-run and prune expired password reset tokens so stale reset material does not accumulate.",
      affectedCount: passwordResets.expiredUnusedCount,
    });
  }
  if (legacyUserHeaderUsage.usageCount > 0) {
    actionReasons.push("legacy_user_header_recent_usage");
    remediations.push({
      code: "replace_legacy_user_header_clients",
      severity: "warning",
      action: "Identify recent x-user-id compatibility clients, migrate them to bearer or OIDC sessions, then disable legacy header compatibility.",
      affectedCount: legacyUserHeaderUsage.usageCount,
      samples: legacyUserHeaderUsage.recentSamples.slice(0, 5),
    });
  }
  if (legacyUserHeaderUsage.blockedAttemptCount > 0) {
    actionReasons.push("legacy_user_header_blocked_attempts");
    remediations.push({
      code: "investigate_blocked_legacy_user_header_clients",
      severity: "warning",
      action: "Investigate clients still attempting x-user-id after compatibility was disabled and migrate them to bearer or OIDC sessions.",
      affectedCount: legacyUserHeaderUsage.blockedAttemptCount,
      samples: legacyUserHeaderUsage.blockedSamples.slice(0, 5),
    });
  }
  if (loginFailures.failureCount > 0) {
    actionReasons.push("auth_login_failures");
    const credentialOrMfaFailures =
      (loginFailures.reasonCounts.invalid_credentials ?? 0) +
      (loginFailures.reasonCounts.invalid_mfa ?? 0) +
      (loginFailures.reasonCounts.mfa_required ?? 0);
    remediations.push({
      code: "review_auth_login_failures",
      severity: credentialOrMfaFailures >= 5 ? "critical" : "warning",
      action: "Review recent failed login attempts for disabled accounts, reset-required users, credential failures, and MFA failures.",
      affectedCount: loginFailures.failureCount,
      samples: loginFailures.recentFailures
        .slice(0, 5)
        .map((failure) => ({ userId: failure.userId, reason: failure.reason, statusCode: failure.statusCode, createdAt: failure.createdAt })),
    });
  }
  if (nodeEnv === "production" && legacyUserHeader.enabled) {
    actionReasons.push("legacy_user_header_enabled_in_production");
    remediations.push({
      code: "disable_legacy_user_header",
      severity: "critical",
      action: "Disable legacy x-user-id compatibility in production and require bearer or OIDC authentication.",
      affectedCount: 1,
      samples: [{ mode: legacyUserHeader.mode }],
    });
  }
  if (users.activePasswordUserWithoutMfaCount > 0) {
    remediations.push({
      code: "enroll_password_users_in_mfa",
      severity: "warning",
      action: "Ask active password users without MFA to enroll TOTP or move them to SSO-only access.",
      affectedCount: users.activePasswordUserWithoutMfaCount,
      samples: users.activePasswordUsersWithoutMfa
        .slice(0, 5)
        .map((user) => ({
          userId: user.id,
          displayName: user.displayName,
          sessionCount: user.sessionCount,
          passwordResetRequired: user.passwordResetRequired,
        })),
    });
  }
  const remediationQueue = remediations
    .sort(
      (left, right) =>
        authRemediationSeverityRank(right.severity) - authRemediationSeverityRank(left.severity) ||
        right.affectedCount - left.affectedCount ||
        left.code.localeCompare(right.code),
    )
    .slice(0, 12);
  return { actionReasons, remediationQueue };
}

function authRemediationSeverityRank(severity: "warning" | "critical"): number {
  return severity === "critical" ? 2 : 1;
}

function summarizeAuthAudit(auditLogs: AuditLog[]) {
  const loginFailures: AuditLog[] = [];
  const acceptedHeaders: AuditLog[] = [];
  const blockedHeaders: AuditLog[] = [];
  const riskRuns: AuditLog[] = [];
  let singleSessionRevocationCount = 0;
  let userSessionRevocationRunCount = 0;
  for (const log of auditLogs) {
    switch (log.action) {
      case "auth.login.failed":
        loginFailures.push(log);
        break;
      case "auth.legacyUserHeader":
        if (legacyUserHeaderAuditStatus(log) === "blocked") blockedHeaders.push(log);
        else acceptedHeaders.push(log);
        break;
      case "admin.sessions.riskRevoke":
        riskRuns.push(log);
        break;
      case "admin.session.revoke":
        singleSessionRevocationCount++;
        break;
      case "admin.user.sessionsRevoke":
        userSessionRevocationRunCount++;
        break;
    }
  }
  return {
    loginFailures: summarizeAuthLoginFailures(loginFailures),
    legacyHeaderUsage: summarizeLegacyUserHeaderUsage(acceptedHeaders, blockedHeaders),
    cleanupOperations: summarizeSessionCleanupOperations(riskRuns, singleSessionRevocationCount, userSessionRevocationRunCount),
  };
}

function summarizeEmailOutboxOperations(messages: EmailOutboxMessage[], nowMs: number) {
  const statusCounts = countBy(messages, (message) => message.status);
  const retryable = messages
    .filter((message) => message.status === "pending" || message.status === "failed")
    .map((message) => ({ message, timestamp: Date.parse(message.createdAt) }))
    .sort((left, right) => left.timestamp - right.timestamp);
  const oldest = retryable[0];
  return {
    messageCount: messages.length,
    statusCounts,
    webhookConfigured: Boolean(emailWebhookUrl()),
    retryableCount: retryable.length,
    oldestRetryableAgeSeconds: oldest?.message.createdAt ? Math.max(0, Math.floor((nowMs - oldest.timestamp) / 1000)) : 0,
    recentRetryableMessages: retryable
      .slice(-10)
      .reverse()
      .map(({ message }) => redactedEmailOutboxOperationMessage(message)),
  };
}

function summarizeSessionCleanupOperations(logs: AuditLog[], singleSessionRevocationCount: number, userSessionRevocationRunCount: number) {
  const riskRevokeRuns = logs.sort(sortTimestampsDesc).map((log) => {
    const after = isRecord(log.after) ? log.after : {};
    return {
      auditLogId: log.id,
      actorUserId: log.actorUserId,
      createdAt: log.createdAt,
      staleDays: numberFromRecord(after, "staleDays", 1, 365) ?? 30,
      dryRun: booleanFromRecord(after, "dryRun") ?? false,
      reasons: Array.isArray(after.reasons)
        ? after.reasons.filter(
            (reason): reason is AdminSessionRiskReason =>
              typeof reason === "string" && ["expired", "stale", "disabled_user", "unknown_user"].includes(reason),
          )
        : [],
      matched: numberFromRecord(after, "matched", 0, 1000000) ?? 0,
      revoked: numberFromRecord(after, "revoked", 0, 1000000) ?? 0,
    };
  });
  const riskRevokeDryRunCount = riskRevokeRuns.filter((run) => run.dryRun).length;
  return {
    riskRevokeRunCount: riskRevokeRuns.length,
    riskRevokeDryRunCount,
    riskRevokeMutationCount: riskRevokeRuns.length - riskRevokeDryRunCount,
    riskRevokeMatchedCount: riskRevokeRuns.reduce((total, run) => total + run.matched, 0),
    riskRevokeRevokedCount: riskRevokeRuns.reduce((total, run) => total + run.revoked, 0),
    latestRiskRevokeAt: riskRevokeRuns[0]?.createdAt,
    singleSessionRevocationCount,
    userSessionRevocationRunCount,
    recentRiskRevokeRuns: riskRevokeRuns.slice(0, 10),
  };
}

function summarizeAuthLoginFailures(auditLogs: AuditLog[]) {
  const logs = auditLogs.sort(sortTimestampsDesc);
  const failures = logs.map((log) => {
    const after = isRecord(log.after) ? log.after : {};
    const userId = log.actorUserId ?? log.targetId;
    return {
      auditLogId: log.id,
      userId,
      userKnown: Boolean(userId),
      reason: stringFromRecord(after, "reason") ?? "unknown",
      statusCode: numberFromRecord(after, "statusCode", 100, 599) ?? 0,
      createdAt: log.createdAt,
    };
  });
  return {
    failureCount: failures.length,
    distinctKnownUserCount: new Set(failures.map((failure) => failure.userId).filter((userId): userId is string => Boolean(userId))).size,
    unknownIdentityCount: failures.filter((failure) => !failure.userKnown || failure.reason === "unknown_identity").length,
    reasonCounts: countBy(failures, (failure) => failure.reason),
    statusCounts: countBy(failures, (failure) => String(failure.statusCode)),
    recentFailures: failures.slice(0, 10),
  };
}

function summarizeLegacyUserHeaderUsage(acceptedLogs: AuditLog[], blockedLogs: AuditLog[]) {
  acceptedLogs.sort(sortTimestampsDesc);
  blockedLogs.sort(sortTimestampsDesc);
  const userCounts = countBy(acceptedLogs, (log) => log.actorUserId ?? "unknown");
  const sample = (log: AuditLog) => ({
    auditLogId: log.id,
    userId: log.actorUserId ?? log.targetId ?? "unknown",
    createdAt: log.createdAt,
    mode: (log.after as { mode?: string } | undefined)?.mode ?? "unknown",
    source: (log.after as { source?: string } | undefined)?.source ?? "unknown",
  });
  return {
    usageCount: acceptedLogs.length,
    blockedAttemptCount: blockedLogs.length,
    distinctUserCount: Object.keys(userCounts).length,
    lastSeenAt: acceptedLogs[0]?.createdAt,
    lastBlockedAt: blockedLogs[0]?.createdAt,
    userCounts,
    recentSamples: acceptedLogs.slice(0, 10).map(sample),
    blockedSamples: blockedLogs.slice(0, 10).map(sample),
  };
}

function legacyUserHeaderAuditStatus(log: AuditLog): string {
  return (log.after as { status?: string } | undefined)?.status ?? "accepted";
}

function redactedEmailOutboxOperationMessage(message: EmailOutboxMessage) {
  const safeMessage = publicEmailOutboxMessage(message);
  return {
    id: safeMessage.id,
    to: safeMessage.to,
    subject: safeMessage.subject,
    status: safeMessage.status,
    provider: safeMessage.provider,
    createdAt: safeMessage.createdAt,
    updatedAt: safeMessage.updatedAt,
    sentAt: safeMessage.sentAt,
    error: safeMessage.error,
    metadata: safeMessage.metadata,
  };
}
