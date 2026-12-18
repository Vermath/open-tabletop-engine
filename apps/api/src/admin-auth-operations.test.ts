import { emptyState } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { adminAuthOperationsSummary } from "./admin-auth-operations.js";
import { BoundedPasswordVerifier, LoginAttemptThrottle } from "./auth-security.js";
import { MemoryStateStore } from "./store.js";

const stamp = "2026-01-01T12:00:00.000Z";
const timestamps = { createdAt: stamp, updatedAt: stamp };

function report(store: MemoryStateStore) {
  return adminAuthOperationsSummary(store, 30, {
    passwordWork: new BoundedPasswordVerifier().status(),
    loginThrottle: new LoginAttemptThrottle().status(),
  });
}

describe("admin authentication operations", () => {
  it("reports every affected account while limiting sorted, redacted samples independently", () => {
    const store = new MemoryStateStore(emptyState());
    const { users, sessions, members, identities } = store.state;
    for (let i = 0; i < 30; i++) {
      const id = String(i).padStart(2, "0");
      users.push({
        ...timestamps, id, displayName: id, passwordHash: "private-password",
        ...(i % 2 ? { disabledAt: stamp, scim: { externalId: "private-scim" } } : {}),
      });
      const userId = id;
      members.push({ ...timestamps, id, campaignId: "camp", userId, role: "player" });
      identities.push({ ...timestamps, id, userId, provider: "oidc", issuer: "https://id.example", subject: "private-subject" });
      for (let session = 0; session < (i >= 26 ? 2 : 1); session++) {
        sessions.push({
          ...timestamps, id: id + "-" + session, userId, lastSeenAt: stamp,
          expiresAt: "2001-01-01T00:00:00.000Z", tokenHash: "private-session",
        });
      }
    }
    const operations = report(store);
    expect(operations.users).toMatchObject({
      totalUserCount: 30, activeUserCount: 15, disabledUserCount: 15, activePasswordUserWithoutMfaCount: 15,
    });
    expect(operations.users.disabledUsers.map((user) => user.id)).toEqual(["27", "29", "01", "03", "05", "07", "09", "11", "13", "15"]);
    expect(operations.users.disabledUsers[0]).toMatchObject({ membershipCount: 1, identityCount: 1, sessionCount: 2 });
    expect(operations.users.activePasswordUsersWithoutMfa.map((user) => user.id)).toEqual(["26", "28", "00", "02", "04", "06", "08", "10", "12", "14"]);
    expect(operations.sessions.totals).toMatchObject({ riskSessionCount: 34, expiredSessionCount: 34, disabledUserSessionCount: 17 });
    expect(operations.sessions.recentRiskSessions).toHaveLength(10);
    for (const code of ["review_disabled_accounts", "enroll_password_users_in_mfa"]) {
      const action = operations.remediationQueue.find((item) => item.code === code);
      expect(action?.affectedCount).toBe(15);
      expect(action?.samples).toHaveLength(5);
    }
    expect(JSON.stringify(operations)).not.toContain("private-");
  });

  it("separates reset counts and keeps retry order stable without including email bodies", () => {
    const store = new MemoryStateStore(emptyState());
    const { passwordResetTokens, emailOutbox } = store.state;
    const expired = "2001-01-01T00:00:00.000Z";
    const active = "9999-01-01T00:00:00.000Z";
    const reset = { ...timestamps, userId: "user", email: "user@example.com", tokenHash: "private-reset" };
    passwordResetTokens.push(
      { ...reset, id: "a", expiresAt: expired },
      { ...reset, id: "b", expiresAt: active },
      { ...reset, id: "c", expiresAt: expired, usedAt: stamp },
      { ...reset, id: "d", expiresAt: "invalid" }
    );
    const message = { ...timestamps, to: reset.email, subject: "Reset", text: "private-token", provider: "webhook" as const };
    emailOutbox.push(
      { ...message, id: "first", status: "failed" },
      { ...message, id: "sent", status: "delivered" },
      { ...message, id: "second", status: "pending" }
    );
    const operations = report(store);
    expect(operations.passwordResets).toEqual({ activeCount: 1, expiredUnusedCount: 1 });
    expect(operations.emailOutbox).toMatchObject({
      messageCount: 3, retryableCount: 2, recentRetryableMessages: [{ id: "second" }, { id: "first" }]
    });
    expect(operations.actionReasons.filter((reason) => /email_delivery|expired_password_resets/.test(reason)))
      .toEqual(["failed_email_delivery", "pending_email_delivery", "expired_password_resets"]);
    expect(operations.remediationQueue).toContainEqual(expect.objectContaining({
      code: "retry_auth_email_delivery", severity: "warning", affectedCount: 2
    }));
    expect(JSON.stringify(operations)).not.toContain("private-");
  });
});
