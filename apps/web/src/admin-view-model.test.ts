import { describe, expect, it } from "vitest";
import type { AdminJob, AdminJobOperations, AdminSnapshot, OrganizationMemberInfo } from "./api.js";
import { adminHealthChecks, adminJobSummary, adminMappingInput, adminMemberInput, adminPeopleSummary } from "./admin-view-model.js";

describe("administration report", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  const date = (days: number) => new Date(now + days * 86_400_000).toISOString();

  it("uses an inclusive 24-hour cutoff, preserves the original outbox and counts each mapped group", () => {
    const report = {
      users: [
        { disabled: true, sessionCount: 0, identityCount: 2 },
        { passwordResetRequired: true, sessionCount: 2, identityCount: 1 }
      ],
      sessions: [
        { lastSeenAt: date(-2), expiresAt: date(1) },
        { lastSeenAt: date(-5), expiresAt: date(-1) },
        { lastSeenAt: date(-1), expiresAt: new Date(now + 86_400_001).toISOString() }
      ],
      emailOutbox: [{ createdAt: date(-1) }, { createdAt: date(-3) }],
      scimGroupRoleMappings: [{ group: { memberUserIds: ["a", "b"] } }, {}, { group: { memberUserIds: ["a"] } }]
    } as Pick<AdminSnapshot, "users" | "sessions" | "emailOutbox" | "scimGroupRoleMappings">;
    const members = [{ userId: "a", role: "owner" }, { userId: "b", role: "admin" }, { userId: "c", role: "member" }] as OrganizationMemberInfo[];
    const summary = adminPeopleSummary(report, members, "b", now);
    expect(summary).toMatchObject({
      disabledAdminUserCount: 1, resetRequiredAdminUserCount: 1, sessionBearingAdminUserCount: 1, identityLinkedAdminUserCount: 2,
      expiringSoonSessionCount: 2, oldestSessionLastSeenAt: date(-5), newestSessionLastSeenAt: date(-1),
      newestEmailCreatedAt: date(-1), emails: [{ createdAt: date(-3) }, { createdAt: date(-1) }],
      organizationAdminCount: 2, organizationCurrentUser: members[1], matchedScimMappingCount: 2, scimMappedMemberCount: 3
    });
    expect(report.emailOutbox[0]?.createdAt).toBe(date(-1));
    expect(adminPeopleSummary(undefined, [], "b", now)).toMatchObject({
      users: [], organizationCurrentUser: undefined, expiringSoonSessionCount: 0, oldestSessionLastSeenAt: undefined
    });
  });

  it("distinguishes totals from the most recent jobs, even when totals are zero", () => {
    const jobs = [
      { status: "failed", attempts: 3, maxAttempts: 3, updatedAt: date(-2) },
      { status: "cancelled", attempts: 1, maxAttempts: 2, updatedAt: date(-1) },
      { status: "running", attempts: 1, maxAttempts: 2, updatedAt: date(-4) }
    ] as AdminJob[];
    expect(adminJobSummary({ jobs })).toMatchObject({
      jobLedgerSummary: "3 recent jobs", queuedJobCount: 0, runningJobCount: 1, failedJobCount: 1, cancelledJobCount: 1,
      retryableJobCount: 1, newestJobUpdatedAt: date(-1)
    });
    const jobOperations = {
      totals: { totalCount: 4, byStatus: { queued: 4, running: 0, failed: 0, cancelled: 0 }, retryableCount: 0 },
      throughput: { newestCompletedAt: date(-3) }, actionRequired: true
    } as AdminJobOperations;
    expect(adminJobSummary({ jobs, jobOperations })).toMatchObject({
      jobLedgerSummary: "action required", queuedJobCount: 4, runningJobCount: 0, failedJobCount: 0, cancelledJobCount: 0,
      retryableJobCount: 0, newestJobUpdatedAt: date(-3)
    });
    expect(adminJobSummary({ jobs, jobOperations: { ...jobOperations, actionRequired: false } }).jobLedgerSummary).toBe("healthy");
    expect(adminJobSummary(undefined).jobLedgerSummary).toBe("no recent jobs");
  });

  it("keeps the order of health links and separates pending checks from loaded warnings", () => {
    const pending = adminHealthChecks(undefined, 0);
    expect(pending.map((check) => check.area)).toEqual(["people", "storage", "work", "storage", "storage", "content", "content", "ai", "plugins", "log"]);
    expect(pending.every((check) => !check.loaded && check.codes.length === 0)).toBe(true);
    const report = {
      systemOperations: { productionReadiness: { actionRequired: false } },
      audit: { summary: { actionReasons: ["review"] }, count: 2 }
    } as AdminSnapshot;
    expect(adminHealthChecks(report, 0)[6]).toMatchObject({ loaded: true, codes: [] });
    expect(adminHealthChecks(report, 1)[6]).toMatchObject({ label: "Rules systems", codes: ["system_content_issues"] });
    expect(adminHealthChecks(report, 1)[9]).toMatchObject({ loaded: true, codes: ["review"], summary: "2 recent entries" });
  });
});

describe("admin form payloads", () => {
  it("only trims the submitted email and keeps the chosen role", () => {
    expect(adminMemberInput(" \n\t", "member")).toBeUndefined();
    expect(adminMemberInput(" Ada+Auth@EXAMPLE.org ", "admin")).toEqual({ email: "Ada+Auth@EXAMPLE.org", role: "admin" });
  });

  it("requires a campaign and sends exactly one trimmed SCIM identifier", () => {
    for (const key of ["groupDisplayName", "groupExternalId", "groupId"] as const) {
      expect(adminMappingInput("", "player", key, "group")).toBeUndefined();
      expect(adminMappingInput("c", "player", key, " \t")).toBeUndefined();
      expect(adminMappingInput("c", "gm", key, " A B ")).toEqual({ campaignId: "c", role: "gm", [key]: "A B" });
    }
  });
});
