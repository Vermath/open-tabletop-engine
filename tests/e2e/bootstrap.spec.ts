import { createFirstOwner } from "./first-owner.js";
import { expectCurrentCampaign } from "./table-seats.js";
import { routeOnce } from "./route-once.js";
import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const apiBaseUrl = `http://127.0.0.1:${Number(process.env.OTTE_E2E_BOOTSTRAP_API_PORT ?? 4110)}`;
const emailWebhookPort = Number(process.env.OTTE_E2E_BOOTSTRAP_EMAIL_WEBHOOK_PORT ?? 4112);
const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
let emailWebhookServer: Server | undefined;
let emailWebhookShouldSucceed = false;
let emailWebhookDeliveries = 0;

test.afterEach(async () => {
  const server = emailWebhookServer;
  emailWebhookServer = undefined;
  emailWebhookShouldSucceed = false;
  emailWebhookDeliveries = 0;
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

async function startEmailWebhook(): Promise<void> {
  emailWebhookServer = createServer((request, response) => {
    if (request.method !== "POST" || request.url !== "/email") {
      response.writeHead(404).end();
      return;
    }
    emailWebhookDeliveries += 1;
    if (!emailWebhookShouldSucceed) {
      response.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ ok: false }));
      return;
    }
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true }));
  });
  await new Promise<void>((resolve) => emailWebhookServer!.listen(emailWebhookPort, "127.0.0.1", resolve));
}

function base32Decode(input: string): Buffer {
  const bytes: number[] = [];
  let value = 0;
  let bits = 0;
  for (const char of input.toUpperCase().replace(/[=\s-]/g, "")) {
    const index = base32Alphabet.indexOf(char);
    if (index < 0) throw new Error(`Invalid base32 character: ${char}`);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
      value &= (1 << bits) - 1;
    }
  }
  return Buffer.from(bytes);
}

function totpCode(secret: string, nowMs = Date.now()): string {
  const counter = Math.floor(nowMs / 30_000);
  const counterBytes = Buffer.alloc(8);
  counterBytes.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBytes.writeUInt32BE(counter % 0x100000000, 4);
  const digest = createHmac("sha1", base32Decode(secret)).update(counterBytes).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary = ((digest[offset]! & 0x7f) << 24) | ((digest[offset + 1]! & 0xff) << 16) | ((digest[offset + 2]! & 0xff) << 8) | (digest[offset + 3]! & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

async function openManageCategory(page: Page, categoryName: string) {
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await expect(panel).toBeVisible();
  await panel.locator(".manage-category-button", { hasText: categoryName }).click();
  return panel;
}

async function openCreateDrawer(root: Locator, label: string) {
  const details = root.locator("details.create-drawer").filter({ hasText: label }).first();
  await expect(details.locator("summary")).toBeVisible();
  const isOpen = await details.evaluate((element) => (element as HTMLDetailsElement).open);
  if (!isOpen) {
    await details.evaluate((element) => {
      (element as HTMLDetailsElement).open = true;
      element.scrollIntoView({ block: "nearest" });
    });
  }
}

test("clean deployment routes to owner bootstrap and opens the starter campaign", async ({ page, request }) => {
  // This one clean deployment goes through registration, recovery and the full
  // admin console. Keep the short per-action checks as it moves between screens.
  test.setTimeout(360_000);
  await startEmailWebhook();
  await page.goto("/");

  await createFirstOwner(page, { campaign: "Bootstrap E2E Campaign", email: "owner.e2e@example.test", password: "correct horse", name: "Bootstrap Owner" });

  await expectCurrentCampaign(page, "Bootstrap E2E Campaign");
  let managePanel = await openManageCategory(page, "Campaign");
  await expect(managePanel.getByText("Campaign Settings")).toBeVisible();
  await expect(managePanel.locator(".manage-category-button", { hasText: "Server Admin" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Explore demo" })).not.toBeVisible();

  managePanel = await openManageCategory(page, "Account");
  await managePanel.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
  await expect(page.getByRole("button", { name: "SSO" })).toHaveCount(0);
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset Password" })).toBeVisible();
  await page.getByRole("textbox", { name: "Reset email" }).fill("owner.e2e@example.test");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("a reset link is on its way")).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
  await page.getByRole("textbox", { name: "Login email" }).fill("owner.e2e@example.test");
  await page.getByLabel("Login password").fill("correct horse");
  await page.locator("form").filter({ has: page.getByLabel("Login password") }).getByRole("button", { name: "Login" }).click();
  await expectCurrentCampaign(page, "Bootstrap E2E Campaign");

  managePanel = await openManageCategory(page, "Account");
  await managePanel.getByLabel("Current password").fill("correct horse");
  await managePanel.getByLabel("New password").fill("updated horse");
  await managePanel.getByRole("button", { name: "Password", exact: true }).click();
  await expect(page.getByText("Password changed")).toBeVisible();
  await managePanel.getByLabel("MFA password").fill("updated horse");
  await managePanel.getByRole("button", { name: "Enable MFA", exact: true }).click();
  await expect(page.getByText("Scan or enter the TOTP secret")).toBeVisible();
  const mfaSecret = await managePanel.getByLabel("MFA secret").inputValue();
  const enrollmentCode = totpCode(mfaSecret);
  await managePanel.getByLabel("MFA code").fill(enrollmentCode);
  await managePanel.getByRole("button", { name: "Confirm MFA", exact: true }).click();
  await expect(page.locator(".status", { hasText: /^MFA enabled$/ })).toBeVisible();
  const codes = managePanel.getByLabel("MFA recovery codes");
  await expect(codes).toContainText("-");
  const recovery = (await codes.inputValue()).trim().split(/\s+/);
  expect(new Set(recovery).size).toBeGreaterThanOrEqual(3);

  await managePanel.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
  await page.getByRole("textbox", { name: "Login email" }).fill("owner.e2e@example.test");
  await page.getByLabel("Login password").fill("updated horse");
  await page.locator("form").filter({ has: page.getByLabel("Login password") }).getByRole("button", { name: "Login" }).click();
  await expect(page.getByText(/mfa_required|MFA code required/)).toBeVisible();
  // Enrollment consumes this time step. An immediate login needs a fresh
  // credential, independent of which side of a 30-second boundary we hit.
  const loginCode = page.getByLabel("Login MFA code");
  await loginCode.fill(enrollmentCode);
  const rejection = page.waitForResponse("**/api/v1/auth/login");
  await page.locator("form").filter({ has: page.getByLabel("Login password") }).getByRole("button", { name: "Login" }).click();
  expect((await rejection).status()).toBe(401);
  await loginCode.fill(recovery[0]!);
  await page.locator("form").filter({ has: page.getByLabel("Login password") }).getByRole("button", { name: "Login" }).click();
  await expectCurrentCampaign(page, "Bootstrap E2E Campaign");
  const resetToken = await page.evaluate(
    async ({ apiBaseUrl }) => {
      const userId = localStorage.getItem("otte:userId");
      if (!userId) throw new Error("No browser user id available for reset setup");
      const usersResponse = await fetch(`${apiBaseUrl}/api/v1/admin/users`, {
        credentials: "include"
      });
      if (!usersResponse.ok) throw new Error(await usersResponse.text());
      const users = await usersResponse.json();
      const user = Array.isArray(users) ? users.find((candidate) => candidate?.id === userId) : undefined;
      if (typeof user?.updatedAt !== "string") throw new Error("Current owner revision not found for reset setup");
      const response = await fetch(`${apiBaseUrl}/api/v1/admin/users/${encodeURIComponent(userId)}/password-reset`, {
        method: "POST",
        credentials: "include",
        headers: {
          "content-type": "application/json",
          "Idempotency-Key": `bootstrap-password-reset-${crypto.randomUUID()}`
        },
        body: JSON.stringify({ expectedUpdatedAt: user.updatedAt, returnTo: `${window.location.origin}/reset-password` })
      });
      if (!response.ok) throw new Error(await response.text());
      const payload = await response.json();
      const token = String(payload.email?.text ?? "").match(/token=(opr_[A-Za-z0-9_-]+)|token: (opr_[A-Za-z0-9_-]+)/)?.slice(1).find(Boolean);
      if (!token) throw new Error("Password reset token not found in outbox text");
      return token;
    },
    { apiBaseUrl }
  );
  await page.goto(`/reset-password?token=${encodeURIComponent(resetToken)}`);
  await expect(page.getByRole("heading", { name: "Reset Password" })).toBeVisible();
  await page.getByLabel("New password").fill("reset horse");
  await page.getByLabel("Confirm password").fill("reset horse");
  const confirm = page.getByRole("button", { name: "Reset", exact: true });
  await confirm.click();
  const resetCode = page.getByLabel("MFA or Recovery Code", { exact: true });
  await expect(resetCode).toBeVisible();
  await resetCode.fill(recovery[0]!);
  await confirm.click();
  await expect(resetCode).toHaveValue("");
  await resetCode.fill(recovery[1]!);
  await confirm.click();
  await expectCurrentCampaign(page, "Bootstrap E2E Campaign");

  managePanel = await openManageCategory(page, "Account");
  await managePanel.getByLabel("MFA password").fill("reset horse");
  await managePanel.getByLabel("MFA code or recovery code").fill(recovery[2]!);
  await managePanel.getByRole("button", { name: "Disable MFA", exact: true }).click();
  await expect(page.locator(".status", { hasText: /^MFA disabled$/ })).toBeVisible();
  let workspaceSelector = managePanel.getByLabel("Active organization workspace");
  await expect(workspaceSelector).toContainText("Bootstrap Owner's Workspace");
  await expect(managePanel.locator(".mini-form-meta")).toContainText("Owner - 1 campaigns");
  await managePanel.getByRole("textbox", { name: "New workspace name" }).fill("Side Workspace");
  await managePanel.getByRole("button", { name: "Workspace", exact: true }).click();
  await expect(managePanel.locator(".status", { hasText: "Workspace created: Side Workspace" })).toBeVisible();
  await expect(workspaceSelector).toContainText("Side Workspace");
  await expect(managePanel.locator(".mini-form-meta")).toContainText("Owner - 0 campaigns");
  managePanel = await openManageCategory(page, "Campaign");
  await openCreateDrawer(managePanel, "New campaign");
  await managePanel.getByRole("textbox", { name: "Campaign name", exact: true }).fill("Side Workspace Campaign");
  await managePanel.getByRole("button", { name: "4. Review" }).click();
  await managePanel.getByRole("button", { name: "Create Campaign Setup", exact: true }).click();
  await expectCurrentCampaign(page, "Side Workspace Campaign");
  managePanel = await openManageCategory(page, "Account");
  workspaceSelector = managePanel.getByLabel("Active organization workspace");
  await expect(workspaceSelector).toContainText("Side Workspace");
  await expect(managePanel.locator(".mini-form-meta")).toContainText("Owner - 1 campaigns");
  await workspaceSelector.selectOption({ label: "Bootstrap Owner's Workspace" });
  await expect(managePanel.locator(".status", { hasText: "Workspace switched to Bootstrap Owner's Workspace" })).toBeVisible();
  await expectCurrentCampaign(page, "Bootstrap E2E Campaign");
  await expect(page.getByLabel("Current campaign", { exact: true })).not.toHaveText("Side Workspace Campaign");
  managePanel = await openManageCategory(page, "People");
  await managePanel.getByRole("textbox", { name: "Invite email", exact: true }).fill("revoked-invite.e2e@example.test");
  await managePanel.getByRole("combobox", { name: "Invite role" }).selectOption("observer");
  await managePanel.getByRole("button", { name: "Create invite link" }).click();
  const organizationInviteRoster = managePanel.getByLabel("Organization invite roster");
  const revokedInviteRow = organizationInviteRoster.locator(".operator-row", { hasText: "revoked-invite.e2e@example.test" });
  await expect(revokedInviteRow).toContainText("pending");
  await revokedInviteRow.getByRole("button", { name: "Revoke invite" }).click();
  await expect(revokedInviteRow).toContainText("revoked");
  managePanel = await openManageCategory(page, "Account");
  workspaceSelector = managePanel.getByLabel("Active organization workspace");
  await workspaceSelector.selectOption({ label: "Side Workspace" });
  await expect(managePanel.locator(".status", { hasText: "Workspace switched to Side Workspace" })).toBeVisible();
  await expectCurrentCampaign(page, "Side Workspace Campaign");
  managePanel = await openManageCategory(page, "People");
  await expect(organizationInviteRoster).not.toContainText("revoked-invite.e2e@example.test");
  await managePanel.getByRole("textbox", { name: "Invite email", exact: true }).fill("side-invite.e2e@example.test");
  await managePanel.getByRole("combobox", { name: "Invite role" }).selectOption("player");
  await managePanel.getByRole("button", { name: "Create invite link" }).click();
  const sideInviteRow = organizationInviteRoster.locator(".operator-row", { hasText: "side-invite.e2e@example.test" });
  await expect(sideInviteRow).toContainText("pending");
  managePanel = await openManageCategory(page, "Account");
  workspaceSelector = managePanel.getByLabel("Active organization workspace");
  await workspaceSelector.selectOption({ label: "Bootstrap Owner's Workspace" });
  await expect(managePanel.locator(".status", { hasText: "Workspace switched to Bootstrap Owner's Workspace" })).toBeVisible();
  await expectCurrentCampaign(page, "Bootstrap E2E Campaign");
  managePanel = await openManageCategory(page, "People");
  await expect(organizationInviteRoster).not.toContainText("side-invite.e2e@example.test");
  const memberRegister = await request.post(`${apiBaseUrl}/api/v1/auth/register`, {
    data: {
      email: "org-member.e2e@example.test",
      displayName: "Org Member",
      password: "correct horse"
    }
  });
  expect(memberRegister.ok()).toBeTruthy();
  const sideMemberRegister = await request.post(`${apiBaseUrl}/api/v1/auth/register`, {
    data: {
      email: "side-member.e2e@example.test",
      displayName: "Side Member",
      password: "correct horse"
    }
  });
  expect(sideMemberRegister.ok()).toBeTruthy();

  let riskSessionCleanupPreviewRequests = 0;
  let riskSessionCleanupRequests = 0;
  let expiredPasswordResetPrunePreviewRequests = 0;
  let expiredPasswordResetPruneRequests = 0;
  let adminPasswordResetRequests = 0;
  const riskSessionTargetSetHash = `sha256:${"d".repeat(64)}`;
  const expiredPasswordResetTargetSetHash = `sha256:${"e".repeat(64)}`;
  await page.route("**/api/v1/admin/auth/operations", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (!body?.sessions?.totals || !body?.passwordResets) {
      throw new Error(`Unexpected admin auth operations response (${response.status()}): ${JSON.stringify(body)}`);
    }
    body.sessions.totals.sessionCount = Math.max(body.sessions.totals.sessionCount ?? 0, riskSessionCleanupRequests === 0 ? 1 : 0);
    body.sessions.totals.riskSessionCount = riskSessionCleanupRequests === 0 ? 1 : 0;
    body.sessions.totals.staleSessionCount = riskSessionCleanupRequests === 0 ? 1 : 0;
    body.sessions.recentRiskSessions = riskSessionCleanupRequests === 0
      ? [{ session: { id: "sess_risk_e2e" }, user: { displayName: "Risk Session User" }, reasons: ["stale"], lastSeenAgeDays: 45, expiresInMs: 0 }]
      : [];
    body.passwordResets.expiredUnusedCount = expiredPasswordResetPruneRequests === 0 ? 1 : 0;
    await route.fulfill({ response, json: body });
  });
  await page.route("**/api/v1/admin/sessions/risk/revoke", async (route) => {
    const body = route.request().postDataJSON() as { dryRun?: boolean; targetSetHash?: string };
    if (body.dryRun === true) {
      riskSessionCleanupPreviewRequests += 1;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ matched: 1, revoked: 0, remainingRiskSessionCount: 1, targetSetHash: riskSessionTargetSetHash }) });
      return;
    }
    expect(body.targetSetHash).toBe(riskSessionTargetSetHash);
    riskSessionCleanupRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ matched: 1, revoked: 1, remainingRiskSessionCount: 0, targetSetHash: riskSessionTargetSetHash }) });
  });
  await page.route("**/api/v1/admin/password-resets/prune", async (route) => {
    const body = route.request().postDataJSON() as { dryRun?: boolean; targetSetHash?: string };
    if (body.dryRun === true) {
      expiredPasswordResetPrunePreviewRequests += 1;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ matched: 1, pruned: 0, expiredRemaining: 1, targetSetHash: expiredPasswordResetTargetSetHash }) });
      return;
    }
    expect(body.targetSetHash).toBe(expiredPasswordResetTargetSetHash);
    expiredPasswordResetPruneRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ matched: 1, pruned: 1, expiredRemaining: 0, targetSetHash: expiredPasswordResetTargetSetHash }) });
  });
  await page.route("**/api/v1/admin/users/*/password-reset", async (route) => {
    adminPasswordResetRequests += 1;
    const response = await route.fetch();
    await route.fulfill({ response });
  });

  let assetIntegrityQuarantined = false;
  let quarantineRequests = 0;
  let assetCdnPurgeRequests = 0;
  let assetStorageMigrationRequests = 0;
  let assetStorageCleanupRequests = 0;
  const assetQuarantineTargetSetHash = `sha256:${"a".repeat(64)}`;
  const assetMigrationTargetSetHash = `sha256:${"b".repeat(64)}`;
  const assetCleanupTargetSetHash = `sha256:${"c".repeat(64)}`;
  await page.route("**/api/v1/admin/assets/storage", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.runtime.delivery.purgeWebhookConfigured = true;
    body.runtime.delivery.purgeWebhookTokenConfigured = true;
    body.operations.migrationBacklog = {
      ...(body.operations.migrationBacklog ?? {}),
      assetCount: assetStorageMigrationRequests === 0 ? 1 : 0,
      bytes: assetStorageMigrationRequests === 0 ? 4096 : 0,
      providerCounts: assetStorageMigrationRequests === 0 ? { legacy: 1 } : {},
      assets: assetStorageMigrationRequests === 0
        ? [{ assetId: "asset_migration_e2e", name: "Migration E2E Asset", fromProvider: "legacy", toProvider: "local", sizeBytes: 4096 }]
        : []
    };
    body.operations.cleanupBacklog = {
      ...(body.operations.cleanupBacklog ?? {}),
      assetCount: assetStorageCleanupRequests === 0 ? 1 : 0,
      bytes: assetStorageCleanupRequests === 0 ? 2048 : 0,
      deletedAssetCount: assetStorageCleanupRequests === 0 ? 1 : 0,
      expiredAssetCount: 0,
      oldestEligibleAgeSeconds: assetStorageCleanupRequests === 0 ? 172800 : 0,
      assets: assetStorageCleanupRequests === 0
        ? [{ assetId: "asset_cleanup_e2e", name: "Cleanup E2E Asset", provider: "local", sizeBytes: 2048, reason: "deleted_asset", eligibleAgeSeconds: 172800 }]
        : []
    };
    body.operations.delivery.purgeOperations.totalCount = assetCdnPurgeRequests;
    body.operations.delivery.purgeOperations.purgedCount = assetCdnPurgeRequests;
    body.operations.delivery.purgeOperations.recent = assetCdnPurgeRequests === 0
      ? []
      : [{ id: "purge_e2e_missing_asset", assetId: "asset_missing_e2e", status: "purged", reason: "Purged from admin console", createdAt: new Date().toISOString() }];
    await route.fulfill({ response, json: body });
  });
  await page.route("**/api/v1/admin/assets/integrity", async (route) => {
    const body = assetIntegrityQuarantined
      ? {
          provider: "local",
          assetCount: 1,
          verified: 1,
          missing: 0,
          mismatched: 0,
          cleanupEligible: 0,
          skipped: 0,
          failed: 0,
          actionRequired: 0,
          actionReasons: [],
          remediationQueue: [],
          healthy: true,
          results: [{ assetId: "asset_missing_e2e", name: "Missing E2E Asset", campaignId: "camp_demo", provider: "local", status: "verified" }]
        }
      : {
          provider: "local",
          assetCount: 1,
          verified: 0,
          missing: 1,
          mismatched: 0,
          cleanupEligible: 0,
          skipped: 0,
          failed: 0,
          actionRequired: 1,
          actionReasons: ["missing_asset_bytes"],
          remediationQueue: [{ code: "restore_missing_asset_bytes", severity: "error", action: "Restore object storage backup or archive the affected asset.", affectedCount: 1 }],
          healthy: false,
          results: [{ assetId: "asset_missing_e2e", name: "Missing E2E Asset", campaignId: "camp_demo", provider: "local", status: "missing", reason: "object bytes missing", expectedSizeBytes: 2048, actualSizeBytes: 0 }]
        };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.route("**/api/v1/admin/assets/integrity/quarantine", async (route) => {
    const request = route.request().postDataJSON() as { dryRun?: boolean };
    if (request.dryRun) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ dryRun: true, targetSetHash: assetQuarantineTargetSetHash, assetCount: 1, matched: 1, archived: 0, planned: 1, skipped: 0, failed: 0, changed: false, reason: "Archived from admin integrity console" })
      });
      return;
    }
    quarantineRequests += 1;
    assetIntegrityQuarantined = true;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ dryRun: false, targetSetHash: assetQuarantineTargetSetHash, assetCount: 1, matched: 1, archived: 1, planned: 0, skipped: 0, failed: 0, changed: true, reason: "Archived from admin integrity console" })
    });
  });
  await page.route("**/api/v1/admin/assets/*/purge-cache", async (route) => {
    assetCdnPurgeRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ assetId: "asset_missing_e2e", status: "purged", reason: "Purged from admin console" }) });
  });
  await page.route("**/api/v1/admin/assets/migrate", async (route) => {
    const request = route.request().postDataJSON() as { dryRun?: boolean };
    if (request.dryRun) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ dryRun: true, targetSetHash: assetMigrationTargetSetHash, assetCount: 1, migrated: 0, planned: 1, skipped: 0, failed: 0, targetProvider: "local", changed: false }) });
      return;
    }
    assetStorageMigrationRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ dryRun: false, targetSetHash: assetMigrationTargetSetHash, assetCount: 1, migrated: 1, planned: 0, skipped: 0, failed: 0, targetProvider: "local", changed: true }) });
  });
  await page.route("**/api/v1/admin/assets/cleanup", async (route) => {
    const request = route.request().postDataJSON() as { dryRun?: boolean };
    if (request.dryRun) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ dryRun: true, targetSetHash: assetCleanupTargetSetHash, assetCount: 1, deleted: 0, missingMarked: 0, planned: 1, skipped: 0, failed: 0, changed: false }) });
      return;
    }
    assetStorageCleanupRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ dryRun: false, targetSetHash: assetCleanupTargetSetHash, assetCount: 1, deleted: 1, missingMarked: 0, planned: 0, skipped: 0, failed: 0, changed: true }) });
  });
  let staleAiThreadsCleared = false;
  let staleAiToolsCleared = false;
  let staleAiProposalsCleared = false;
  let staleAiApprovedProposalsCleared = false;
  let staleAiThreadRecoveryRequests = 0;
  let staleAiToolRecoveryRequests = 0;
  let staleAiProposalRecoveryRequests = 0;
  let staleAiApprovedProposalRecoveryRequests = 0;
  const staleAiTargetSetHash = `sha256:${"a".repeat(64)}`;
  await page.route("**/api/v1/admin/ai/operations", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.actionRequired = !staleAiThreadsCleared || !staleAiToolsCleared || !staleAiProposalsCleared || !staleAiApprovedProposalsCleared;
    body.risk.staleRunningThreadCount = staleAiThreadsCleared ? 0 : 1;
    body.risk.recentStaleRunningThreads = staleAiThreadsCleared
      ? []
      : [{ id: "thr_admin_stale_browser", campaignId: "cmp_bootstrap", title: "Admin stale thread", provider: "local-echo", startedAt: new Date(Date.now() - 120_000).toISOString(), ageMs: 120_000 }];
    body.risk.staleStartedToolCallCount = staleAiToolsCleared ? 0 : 1;
    body.risk.recentStaleStartedToolCalls = staleAiToolsCleared
      ? []
      : [{ id: "tool_admin_stale_browser", threadId: "thr_admin_stale_browser", campaignId: "cmp_bootstrap", provider: "local-echo", toolName: "read_compendium", status: "started", createdAt: new Date(Date.now() - 120_000).toISOString(), ageMs: 120_000 }];
    body.proposalReview.stalePendingCount = staleAiProposalsCleared ? 0 : 1;
    body.proposalReview.stalePending = staleAiProposalsCleared
      ? []
      : [{ id: "prop_admin_stale_browser", campaignId: "cmp_bootstrap", campaignName: "Bootstrap E2E Campaign", title: "Admin stale proposal", status: "pending", changeCount: 1, entities: ["journal"], createdAt: new Date(Date.now() - 172_800_000).toISOString(), updatedAt: new Date(Date.now() - 172_800_000).toISOString() }];
    body.proposalReview.staleApprovedCount = staleAiApprovedProposalsCleared ? 0 : 1;
    body.proposalReview.staleApproved = staleAiApprovedProposalsCleared
      ? []
      : [{ id: "prop_admin_stale_approved_browser", campaignId: "cmp_bootstrap", campaignName: "Bootstrap E2E Campaign", title: "Admin stale approved proposal", status: "approved", changeCount: 1, entities: ["journal"], createdAt: new Date(Date.now() - 172_800_000).toISOString(), updatedAt: new Date(Date.now() - 172_800_000).toISOString() }];
    await route.fulfill({ response, json: body });
  });
  await page.route("**/api/v1/admin/ai/threads/stale/fail", async (route) => {
    const requestBody = route.request().postDataJSON() as { dryRun?: boolean };
    if (!requestBody.dryRun) {
      staleAiThreadRecoveryRequests += 1;
      staleAiThreadsCleared = true;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ targetSetHash: staleAiTargetSetHash, matched: 1, updated: requestBody.dryRun ? 0 : 1 }) });
  });
  await page.route("**/api/v1/admin/ai/tool-calls/stale/fail", async (route) => {
    const requestBody = route.request().postDataJSON() as { dryRun?: boolean };
    if (!requestBody.dryRun) {
      staleAiToolRecoveryRequests += 1;
      staleAiToolsCleared = true;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ targetSetHash: staleAiTargetSetHash, matched: 1, updated: requestBody.dryRun ? 0 : 1 }) });
  });
  await page.route("**/api/v1/admin/ai/proposals/stale/reject", async (route) => {
    const requestBody = route.request().postDataJSON() as { dryRun: boolean; status: string; expectedTargetSetHash?: string };
    expect(requestBody).not.toHaveProperty("includeApproved");
    expect(["approved", "pending"]).toContain(requestBody.status);
    const targetSetHash = requestBody.status === "approved" ? staleAiTargetSetHash : `sha256:${"b".repeat(64)}`;
    if (!requestBody.dryRun) {
      expect(requestBody.expectedTargetSetHash).toBe(targetSetHash);
      if (requestBody.status === "approved") {
        staleAiApprovedProposalRecoveryRequests += 1;
        staleAiApprovedProposalsCleared = true;
      } else {
        staleAiProposalRecoveryRequests += 1;
        staleAiProposalsCleared = true;
      }
    }
    await route.fulfill({ json: { status: requestBody.status, targetSetHash, matched: 1, updated: requestBody.dryRun ? 0 : 1 } });
  });
  let pluginRegistrySyncRequests = 0;
  await page.route("**/api/v1/admin/plugins/operations", async (route) => {
    try {
      const response = await route.fetch();
      const body = await response.json();
      body.registryOperations.configuredRegistryCount = 1;
      body.registryOperations.actionRequired = pluginRegistrySyncRequests === 0;
      body.registryOperations.actionReasons = pluginRegistrySyncRequests === 0 ? ["stale_plugin_registry"] : [];
      await route.fulfill({ response, json: body });
    } catch (error) {
      if (String(error).includes("has been closed")) return;
      throw error;
    }
  });
  await page.route("**/api/v1/admin/plugins/registry/sync", async (route) => {
    pluginRegistrySyncRequests += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ registries: [{ url: "https://registry.e2e.test/plugins.json" }], plugins: [{ id: "plugin_registry_e2e" }] })
    });
  });
  let jobAlertDeliveryRequests = 0;
  await page.route("**/api/v1/admin/jobs/operations", async (route) => {
    try {
      const response = await route.fetch();
      const body = await response.json();
      body.actionRequired = true;
      body.actionReasons = ["failed_jobs"];
      body.totals = {
        ...(body.totals ?? {}),
        failedCount: Math.max(body.totals?.failedCount ?? 0, 1),
        retryableCount: Math.max(body.totals?.retryableCount ?? 0, 1)
      };
      body.failures = {
        ...(body.failures ?? {}),
        failedCount: Math.max(body.failures?.failedCount ?? 0, 1),
        retryableCount: Math.max(body.failures?.retryableCount ?? 0, 1)
      };
      body.remediationQueue = body.remediationQueue?.length
        ? body.remediationQueue
        : [{ code: "retry_or_inspect_failed_jobs", severity: "warning", action: "Inspect retryable failed jobs.", affectedCount: 1 }];
      await route.fulfill({ response, json: body });
    } catch (error) {
      if (String(error).includes("has been closed")) return;
      throw error;
    }
  });
  await page.route("**/api/v1/admin/jobs/alerts", async (route) => {
    const requestBody = route.request().postDataJSON() as { dryRun?: boolean; reason?: string };
    if (!requestBody.dryRun) jobAlertDeliveryRequests += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: requestBody.dryRun ? "dry_run" : "delivered",
        configured: true,
        webhookStatus: requestBody.dryRun ? undefined : 202,
        actionRequired: true,
        remediationCount: 1,
        deliveredAt: requestBody.dryRun ? undefined : new Date().toISOString(),
        reason: requestBody.reason ?? (requestBody.dryRun ? "admin_ui_dry_run" : "admin_ui_delivery")
      })
    });
  });

  managePanel = await openManageCategory(page, "Server Admin");
  await expect(managePanel.locator(".section-title", { hasText: /^Server Admin$/ })).toBeVisible();
  // A request counter advances before the write and the diagnostic refresh finish.
  // Wait for the panel to publish the result before inspecting the updated rows.
  const adminStatus = managePanel.locator(".admin-panel > .admin-status");
  const expectAdminUpdate = (message: string | RegExp) => expect(adminStatus).toHaveText(message, { timeout: 15_000 });
  await expect(adminStatus).toBeVisible();
  await expectAdminUpdate("Admin operations synced");
  const area = (name: string) => managePanel.getByRole("navigation", { name: "Server areas" }).getByRole("button", { name: new RegExp("^" + name) }).click();
  await area("People & sign-in");
  const workspaceDefaults = page.getByRole("region", { name: "Organization workspace defaults" });
  await expect(workspaceDefaults).toBeVisible();
  const defaultScene = workspaceDefaults.getByRole("textbox", { name: "Workspace default scene name" });
  await defaultScene.fill("Workspace Opening");
  await workspaceDefaults.getByRole("combobox", { name: "Workspace default permission template" }).selectOption("player_authoring");
  const saveDefaults = workspaceDefaults.getByRole("button", { name: "Save workspace defaults" });
  const defaultsUrl = apiBaseUrl + "/api/v1/organization/workspace-defaults";
  let releaseDefaults!: () => void;
  const heldDefaults = new Promise<void>((resolve) => { releaseDefaults = resolve; });
  await routeOnce(page, defaultsUrl, async (route) => {
    await heldDefaults;
    await route.continue();
  });
  const submittedDefaults = page.waitForRequest((request) => request.url() === defaultsUrl && request.method() === "PATCH");
  try {
    await saveDefaults.click();
    expect((await submittedDefaults).postDataJSON().defaultSceneName).toBe("Workspace Opening");
    await expect(saveDefaults).toBeDisabled();
    await defaultScene.fill("Next opening");
  } finally {
    releaseDefaults();
  }
  await expect(workspaceDefaults).toContainText("Workspace defaults saved. Your latest edits are unsaved.");
  await expect(defaultScene).toHaveValue("Next opening");
  await defaultScene.fill("Workspace Opening");
  await expect(saveDefaults).toBeDisabled();
  managePanel = await openManageCategory(page, "Campaign");
  await openCreateDrawer(managePanel, "New campaign");
  await managePanel.getByRole("button", { name: "2. Scene & map" }).click();
  await expect(managePanel.getByRole("textbox", { name: "Setup initial scene name" })).toHaveValue("Workspace Opening");
  await managePanel.getByRole("button", { name: "3. Invitation" }).click();
  await managePanel.getByText("Advanced permission settings", { exact: true }).click();
  await expect(managePanel.getByLabel("Setup campaign permission template")).toHaveValue("player_authoring");
  managePanel = await openManageCategory(page, "Server Admin");
  await area("People & sign-in");
  const organizationMembers = page.getByRole("region", { name: "Organization members" });
  await expect(organizationMembers).toBeVisible();
  await expect(organizationMembers).toContainText("Bootstrap Owner");
  await expect(organizationMembers).toContainText("owner");
  await organizationMembers.getByRole("textbox", { name: "Organization member email" }).fill("org-member.e2e@example.test");
  await organizationMembers.getByRole("combobox", { name: "Organization member role" }).selectOption("admin");
  await organizationMembers.getByRole("button", { name: "Add organization member" }).click();
  await expect(organizationMembers).toContainText("Organization member org-member.e2e@example.test saved as admin");
  const orgMemberCard = organizationMembers.getByRole("article").filter({ hasText: "Org Member" });
  await expect(orgMemberCard).toContainText("admin");
  managePanel = await openManageCategory(page, "Account");
  workspaceSelector = managePanel.getByLabel("Active organization workspace");
  await workspaceSelector.selectOption({ label: "Side Workspace" });
  await expect(managePanel.locator(".status", { hasText: "Workspace switched to Side Workspace" })).toBeVisible();
  await expectCurrentCampaign(page, "Side Workspace Campaign");
  managePanel = await openManageCategory(page, "Server Admin");
  await area("People & sign-in");
  await expect(orgMemberCard).toHaveCount(0);
  await organizationMembers.getByRole("textbox", { name: "Organization member email" }).fill("side-member.e2e@example.test");
  await organizationMembers.getByRole("combobox", { name: "Organization member role" }).selectOption("member");
  await organizationMembers.getByRole("button", { name: "Add organization member" }).click();
  await expect(organizationMembers).toContainText("Organization member side-member.e2e@example.test saved as member");
  const sideMemberCard = organizationMembers.getByRole("article").filter({ hasText: "Side Member" });
  await expect(sideMemberCard).toContainText("member");
  managePanel = await openManageCategory(page, "Account");
  workspaceSelector = managePanel.getByLabel("Active organization workspace");
  await workspaceSelector.selectOption({ label: "Bootstrap Owner's Workspace" });
  await expect(managePanel.locator(".status", { hasText: "Workspace switched to Bootstrap Owner's Workspace" })).toBeVisible();
  await expectCurrentCampaign(page, "Bootstrap E2E Campaign");
  managePanel = await openManageCategory(page, "Server Admin");
  await area("People & sign-in");
  await expect(sideMemberCard).toHaveCount(0);
  await expect(orgMemberCard).toBeVisible();
  await organizationMembers.getByRole("combobox", { name: "Organization member role for Org Member" }).selectOption("member");
  await expect(organizationMembers).toContainText("Organization member Org Member saved as member");
  await organizationMembers.getByRole("button", { name: "Remove member" }).click();
  await expect(organizationMembers).toContainText("Organization member Org Member removed");
  await expect(organizationMembers).not.toContainText("org-member.e2e@example.test");
  await area("Server health");
  const health = page.getByRole("region", { name: "Server health" });
  await expect(health.getByRole("heading", { level: 3 })).toContainText("need attention");
  const missingBackup = health.getByRole("listitem").filter({ hasText: "There is no backup yet" });
  await expect(missingBackup).toContainText("Create a backup now");
  // Every finding reads as a sentence, never as a code.
  await expect(health).not.toContainText(/[a-z]+_[a-z]+/);
  await missingBackup.getByRole("button", { name: "Storage & backups" }).click();
  const storageOps = page.getByRole("region", { name: "SQLite storage operations" });
  await expect(storageOps).toBeVisible();
  await expect(storageOps).toContainText("Backups & campaign data");
  await expect(storageOps.getByRole("button", { name: "Create Backup" })).toBeVisible();
  await expect(storageOps.getByRole("button", { name: "Run Restore Drill" })).toBeVisible();
  // Seed a prior recovery point so the next creation proves the UI never
  // drills stale props while its admin snapshot refresh is still in flight.
  await storageOps.getByRole("button", { name: "Create Backup" }).click();
  await expect(storageOps).toContainText(/Paired recovery point created: opentabletop-.*\.sqlite/);
  await expect(storageOps).toContainText("Paired asset snapshot");

  let releaseStorageRefresh!: () => void;
  const heldStorageRefresh = new Promise<void>((resolve) => {
    releaseStorageRefresh = resolve;
  });
  let markStorageRefreshStarted!: () => void;
  const storageRefreshStarted = new Promise<void>((resolve) => {
    markStorageRefreshStarted = resolve;
  });
  let holdNextStorageRefresh = true;
  await page.route("**/api/v1/admin/storage/operations", async (route) => {
    if (!holdNextStorageRefresh || route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    holdNextStorageRefresh = false;
    markStorageRefreshStarted();
    await heldStorageRefresh;
    await route.continue();
  });
  const createdBackupResponse = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/v1/admin/storage/backup") && response.status() === 200);
  await storageOps.getByRole("button", { name: "Create Backup" }).click();
  const createdBackup = await (await createdBackupResponse).json() as {
    fileName: string;
    recoveryPoint: { manifest?: { assetSnapshot?: { provider: string; snapshotId: string; createdAt: string } } };
  };
  await storageRefreshStarted;
  try {
    await expect(storageOps).not.toContainText(`Paired recovery point created: ${createdBackup.fileName}`);
    await expect(storageOps.getByRole("button", { name: "Run Restore Drill" })).toBeDisabled();
  } finally {
    releaseStorageRefresh();
  }
  await expect(storageOps).toContainText(`Paired recovery point created: ${createdBackup.fileName}`);
  await page.unroute("**/api/v1/admin/storage/operations");

  await expect(storageOps.getByRole("button", { name: "Run Restore Drill" })).toBeEnabled();
  const restoreDrillRequest = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/v1/admin/storage/restore-drill"));
  await storageOps.getByRole("button", { name: "Run Restore Drill" }).click();
  const restoreDrillPayload = (await restoreDrillRequest).postDataJSON() as { backupFileName?: string; expectedAssetSnapshot?: unknown };
  expect(restoreDrillPayload.backupFileName).toBe(createdBackup.fileName);
  expect(restoreDrillPayload.expectedAssetSnapshot).toEqual(createdBackup.recoveryPoint.manifest?.assetSnapshot);
  await expect(storageOps).toContainText("Restore drill passed");
  const latestBackupName = (await storageOps.getByLabel("Confirm storage restore backup filename").getAttribute("placeholder")) ?? "";
  expect(latestBackupName).toMatch(/^opentabletop-.*\.sqlite$/);
  await expect(storageOps.getByRole("button", { name: "Restore Backup" })).toBeDisabled();
  await storageOps.getByLabel("Confirm storage restore backup filename").fill(latestBackupName);
  await storageOps.getByRole("button", { name: "Restore Backup" }).click();
  await expect(storageOps).toContainText("Backup restored");
  await expect(storageOps.getByRole("button", { name: "Queue Backup Job" })).toBeEnabled();
  await storageOps.getByRole("button", { name: "Queue Backup Job" }).click();
  await expect(storageOps).toContainText("storage.backup queued");
  const jobLedger = page.getByRole("region", { name: "Job ledger" });
  await area("Background work");
  await expect(jobLedger).toBeVisible();
  await expect(jobLedger).toContainText("storage.backup");
  const storageBackupJob = jobLedger.getByRole("article").filter({ hasText: "storage.backup" }).first();
  await expect(storageBackupJob).toContainText("queued");
  await storageBackupJob.getByRole("button", { name: "Cancel" }).click();
  await expect(jobLedger).toContainText("storage.backup cancelled");
  await expect(storageBackupJob).toContainText("cancelled");
  await storageBackupJob.getByRole("button", { name: "Retry" }).click();
  await expect(jobLedger).toContainText("storage.backup requeued");
  await expect(storageBackupJob).toContainText("queued");
  await area("Storage & backups");
  await storageOps.getByRole("button", { name: "Queue Drill Job" }).click();
  await expect(storageOps).toContainText("storage.restoreDrill queued");
  await area("Background work");
  await expect(jobLedger).toContainText("storage.restoreDrill");
  const restoreDrillJob = jobLedger.getByRole("article").filter({ hasText: "storage.restoreDrill" }).first();
  await expect(restoreDrillJob).toContainText("queued");
  await expect(jobLedger.getByLabel("Job alert delivery")).toContainText("ready to send - Some background work failed");
  await expect(jobLedger.getByRole("button", { name: "Dry Run Alert" })).toBeEnabled();
  await jobLedger.getByRole("button", { name: "Dry Run Alert" }).click();
  await expect(jobLedger).toContainText("dry_run: 1 remediations - webhook configured");
  await expect(jobLedger.getByRole("button", { name: "Send Alert" })).toBeEnabled();
  await jobLedger.getByRole("button", { name: "Send Alert" }).click();
  await expect.poll(() => jobAlertDeliveryRequests).toBe(1);
  await expect(jobLedger).toContainText("delivered: 1 remediations - webhook 202");
  const assetStorage = page.getByRole("region", { name: "Asset storage operations" });
  await area("Storage & backups");
  await expect(assetStorage).toBeVisible();
  await expect(assetStorage).toContainText("Migration E2E Asset");
  await expect(assetStorage.getByRole("button", { name: "Migrate assets" })).toBeEnabled();
  await assetStorage.getByRole("button", { name: "Migrate assets" }).click();
  await expect.poll(() => assetStorageMigrationRequests).toBe(1);
  await expect(assetStorage.getByRole("button", { name: "Migrate assets" })).toBeDisabled();
  await expect(assetStorage).toContainText("Cleanup E2E Asset");
  await expect(assetStorage.getByRole("button", { name: "Run cleanup" })).toBeEnabled();
  await assetStorage.getByRole("button", { name: "Run cleanup" }).click();
  await expect.poll(() => assetStorageCleanupRequests).toBe(1);
  await expect(assetStorage.getByRole("button", { name: "Run cleanup" })).toBeDisabled();
  const assetIntegrity = page.getByRole("region", { name: "Asset integrity operations" });
  await expect(assetIntegrity).toBeVisible();
  await expect(assetIntegrity).toContainText("Missing E2E Asset");
  await expect(assetIntegrity).toContainText("Some files are missing from storage");
  await expect(assetIntegrity.getByRole("button", { name: "Purge CDN" }).first()).toBeEnabled();
  await assetIntegrity.getByRole("button", { name: "Purge CDN" }).first().click();
  await expect.poll(() => assetCdnPurgeRequests).toBe(1);
  await expect(assetIntegrity.getByRole("button", { name: "Archive broken assets" })).toBeEnabled();
  await assetIntegrity.getByRole("button", { name: "Archive broken assets" }).click();
  await expect.poll(() => quarantineRequests).toBe(1);
  await expectAdminUpdate("Archived 1 broken asset, skipped 0, failed 0");
  await expect(assetIntegrity).toContainText("0 actionable");
  await expect(assetIntegrity.getByRole("button", { name: "Archive broken assets" })).toBeDisabled();
  const authOperations = page.getByRole("region", { name: "Auth operations" });
  await area("People & sign-in");
  await expect(authOperations).toBeVisible();
  await expect(authOperations).toContainText("Risk Session User");
  await expect(authOperations.getByRole("button", { name: "Revoke risk sessions" })).toBeEnabled();
  await authOperations.getByRole("button", { name: "Revoke risk sessions" }).click();
  await expect.poll(() => riskSessionCleanupPreviewRequests).toBe(1);
  await expect.poll(() => riskSessionCleanupRequests).toBe(1);
  await expect(authOperations.getByRole("button", { name: "Revoke risk sessions" })).toBeDisabled();
  await expect(authOperations.getByRole("button", { name: "Prune expired resets" })).toBeEnabled();
  await authOperations.getByRole("button", { name: "Prune expired resets" }).click();
  await expect.poll(() => expiredPasswordResetPrunePreviewRequests).toBe(1);
  await expect.poll(() => expiredPasswordResetPruneRequests).toBe(1);
  await expect(authOperations.getByRole("button", { name: "Prune expired resets" })).toBeDisabled();
  const emailOutbox = page.getByRole("region", { name: "Email outbox" });
  await expect(emailOutbox).toBeVisible();
  await expect(emailOutbox).toContainText("failed");
  await expect(emailOutbox).toContainText("owner.e2e@example.test");
  const failedDeliveryAttempts = emailWebhookDeliveries;
  emailWebhookShouldSucceed = true;
  await emailOutbox.getByRole("button", { name: "Retry all" }).click();
  await expect.poll(() => emailWebhookDeliveries).toBeGreaterThan(failedDeliveryAttempts);
  await expect(emailOutbox).toContainText("delivered");
  const authSetup = page.getByRole("region", { name: "Auth setup" });
  await expect(authSetup).toBeVisible();
  await expect(authSetup.getByText("Single sign-on", { exact: true })).toBeVisible();
  await expect(authSetup.getByText("Directory provisioning", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Identity provider setup guides")).toContainText("Okta");
  await expect(page.getByLabel("Identity provider setup guides")).toContainText("Microsoft Entra ID");
  await expect(page.getByLabel("Identity provider setup guides")).toContainText("Google Workspace");
  const organizationAccess = page.getByRole("region", { name: "Organization access" });
  await expect(organizationAccess).toBeVisible();
  await organizationAccess.getByRole("textbox", { name: "SCIM group identifier" }).fill("Bootstrap Players");
  await organizationAccess.getByRole("button", { name: "Add mapping" }).click();
  const scimMapping = organizationAccess.getByRole("article").filter({ hasText: "Bootstrap Players" });
  await expect(scimMapping).toBeVisible();
  await expect(scimMapping).toContainText("pending");
  await expect(scimMapping).toContainText("player");
  await expect(scimMapping).toContainText("display name Bootstrap Players");
  await scimMapping.getByRole("button", { name: "Delete mapping" }).click();
  await expect(organizationAccess).toContainText("No SCIM group role mappings");
  await page.getByRole("button", { name: "Test OIDC" }).click();
  await expect(page.getByText("OIDC blocked")).toBeVisible();
  await page.getByRole("button", { name: "Test SCIM" }).click();
  await expect(page.getByText("SCIM blocked")).toBeVisible();
  const adminUsers = page.getByRole("region", { name: "Admin users" });
  await expect(adminUsers).toBeVisible();
  const sideUserCard = adminUsers.getByRole("article").filter({ hasText: "Side Member" });
  await expect(sideUserCard).toContainText("active");
  await sideUserCard.getByRole("button", { name: "Require new password" }).click();
  await expectAdminUpdate("Side Member must reset password");
  await expect(sideUserCard).toContainText("reset required");
  await sideUserCard.getByRole("button", { name: "Send reset email" }).click();
  await expect.poll(() => adminPasswordResetRequests).toBe(1);
  await expectAdminUpdate(/^Queued \w+ reset email for side-member\.e2e@example\.test$/);
  await sideUserCard.getByRole("button", { name: "Sign out everywhere" }).click();
  await expectAdminUpdate(/^Revoked 1 sessions? for Side Member$/);
  await expect(sideUserCard).toContainText("0 sessions");
  await sideUserCard.getByRole("button", { name: "Disable" }).click();
  await expectAdminUpdate("Side Member disabled");
  await expect(sideUserCard).toContainText("disabled");
  await sideUserCard.getByRole("button", { name: "Enable" }).click();
  await expectAdminUpdate("Side Member enabled");
  await expect(sideUserCard).toContainText("active");
  const activeSessions = page.getByRole("region", { name: "Active sessions" });
  await expect(activeSessions).toBeVisible();
  const orgMemberSession = activeSessions.getByRole("article").filter({ hasText: "Org Member" }).first();
  await expect(orgMemberSession).toBeVisible();
  await orgMemberSession.getByRole("button", { name: "Revoke session" }).click();
  await expectAdminUpdate("Revoked session for Org Member");
  await expect(orgMemberSession).toHaveCount(0);
  const adminAiOperations = page.getByRole("region", { name: "Admin AI operations" });
  await area("AI");
  await expect(adminAiOperations).toBeVisible();
  await expect(adminAiOperations.getByRole("button", { name: "Fail stale threads" })).toBeEnabled();
  await adminAiOperations.getByRole("button", { name: "Fail stale threads" }).click();
  await expect.poll(() => staleAiThreadRecoveryRequests).toBe(1);
  await expect(adminAiOperations.getByRole("button", { name: "Fail stale threads" })).toBeDisabled();
  await expect(adminAiOperations.getByRole("button", { name: "Fail stale tools" })).toBeEnabled();
  await adminAiOperations.getByRole("button", { name: "Fail stale tools" }).click();
  await expect.poll(() => staleAiToolRecoveryRequests).toBe(1);
  await expect(adminAiOperations.getByRole("button", { name: "Fail stale tools" })).toBeDisabled();
  await expect(adminAiOperations.getByRole("button", { name: "Reject stale approved" })).toBeEnabled();
  await adminAiOperations.getByRole("button", { name: "Reject stale approved" }).click();
  await expect.poll(() => staleAiApprovedProposalRecoveryRequests).toBe(1);
  await expect(adminAiOperations.getByRole("button", { name: "Reject stale approved" })).toBeDisabled();
  expect(staleAiProposalRecoveryRequests).toBe(0);
  await expect(adminAiOperations.getByRole("button", { name: "Reject stale pending" })).toBeEnabled();
  await adminAiOperations.getByRole("button", { name: "Reject stale pending" }).click();
  await expect.poll(() => staleAiProposalRecoveryRequests).toBe(1);
  await expect(adminAiOperations.getByRole("button", { name: "Reject stale pending" })).toBeDisabled();
  const pluginOperations = page.getByRole("region", { name: "Plugin operations" });
  await area("Plugins");
  await expect(pluginOperations).toBeVisible();
  await expect(pluginOperations.getByRole("button", { name: "Sync registries" })).toBeEnabled();
  await pluginOperations.getByRole("button", { name: "Sync registries" }).click();
  await expect.poll(() => pluginRegistrySyncRequests).toBe(1);
  await expectAdminUpdate(/^Synced 1 registr(?:y|ies) and imported 1 plugin packages?$/);
  const pluginReviews = page.getByRole("region", { name: "Plugin marketplace reviews" });
  await expect(pluginReviews).toBeVisible();
  await expect(pluginReviews).toContainText("Plugin reviews");
  const reviewCard = pluginReviews.getByRole("article").filter({ hasText: "Example Macro Plugin" });
  await expect(reviewCard).toContainText("permissions");
  for (const [action, status] of [["Approve", "approved"], ["Reject", "rejected"], ["Reset", "pending"]] as const) {
    await reviewCard.getByRole("button", { name: action, exact: true }).click();
    await expectAdminUpdate("Example Macro Plugin " + status);
    await expect(reviewCard.getByText(status, { exact: true })).toBeVisible();
  }
  const auditLog = page.getByRole("region", { name: "Audit log" });
  await area("Activity log");
  await expect(auditLog).toBeVisible();
  const auditAction = auditLog.getByRole("textbox", { name: "Audit action filter" });
  await auditAction.focus();
  await expect(auditAction).toBeFocused();
  await auditAction.fill("admin.storage.backup");
  await expect(auditAction).toHaveValue("admin.storage.backup");
  const auditActor = auditLog.getByRole("combobox", { name: "Audit actor filter" });
  await auditActor.focus();
  await expect(auditActor).toBeFocused();
  await auditActor.selectOption("user");
  await expect(auditActor).toHaveValue("user");
  await auditLog.getByRole("button", { name: "Export Redacted JSON" }).click();
  await expect(auditLog).toContainText("Exported");
  await expect(auditLog).toContainText("redacted audit rows");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
