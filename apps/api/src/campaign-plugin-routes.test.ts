import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTimestamped, makeArchive, type CampaignPluginCommand, type CampaignPluginReview, type PermissionGrant, type Proposal } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { secureArchiveIdentityForImport } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { installationIsCurrent, pluginEventRecipients, pluginProposalDataProblem, pluginStorageChangeProblem } from "./plugin-installation-guards.js";
import { loadPluginRegistry } from "./plugin-runtime.js";
import { ensurePluginReview, pluginReviewForDisplay } from "./plugin-catalog.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore, type StateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const pluginId = "example-macro-plugin";
const campaignId = "camp_demo";
const campaign = "/api/v1/campaigns/" + campaignId;
const path = campaign + "/plugins/" + pluginId;
const reviewPath = campaign + "/plugins/manage";
const secret = "PRIVATE CONFIGURATION";
const secretKey = "private-settings";
const keyPath = path + "/storage/" + secretKey;
const command = { command: "/spark" };
const belongs = (row: { campaignId: string; pluginId: string }) => row.pluginId === pluginId && row.campaignId === campaignId;
const installed = (grant: PermissionGrant) => grant.campaignId === campaignId && grant.subjectType === "plugin" && grant.subjectId === pluginId;

class TestStore extends MemoryStateStore {
  fail = false;
  override flush() {
    if (this.fail) { this.fail = false; throw new Error("Simulated write failure"); }
    super.flush();
  }
}

async function harness(store: StateStore = new TestStore()) {
  const registry = loadPluginRegistry({ trustPolicy: { policy: "allow_unsigned" } });
  const find = registry.find.bind(registry);
  const policy = { missing: false, blocked: false, drift: false };
  vi.spyOn(registry, "find").mockImplementation((id, version) => {
    const plugin = find(id, version);
    if (!plugin || plugin.id !== pluginId) return plugin;
    if (policy.missing) return;
    return {
      ...plugin,
      permissions: [...plugin.permissions, "plugin.configure"],
      trust: { ...plugin.trust, installable: !policy.blocked },
      ...(policy.drift && { source: { ...plugin.source, checksum: "changed" } }),
    };
  });
  const run = vi.spyOn(registry, "executeChatCommandAsync").mockResolvedValue({ body: "Private plugin proposal", visibility: "gm_only" });
  const app = await buildApp({ store, pluginRegistry: registry, rateLimit: { enabled: false } });
  const get = (url = reviewPath, user = gm) => app.inject({ method: "GET", url, headers: user ? { "x-user-id": user } : {} });
  const send = (url: string, payload: object, user = gm, key: string = randomUUID(), method: "POST" | "PUT" | "DELETE" = "POST") =>
    app.inject({ method, url, payload, headers: { "x-user-id": user, ...(key && { "idempotency-key": "manage-" + key }) } });
  const post = (payload: object, user?: string, key?: string) => send(path + "/manage", payload, user, key);
  const current = () => store.state.campaigns.find((row) => row.id === campaignId)!;
  const grant = () => store.state.permissionGrants.find(installed)!;
  const entry = () => store.state.pluginStorage.find((row) => belongs(row) && row.key === secretKey)!;
  const install = () => send(path + "/install", {
    expectedUpdatedAt: current().updatedAt, version: "0.1.0", permissions: ["chat.write", "plugin.configure"],
  });
  const put = (value = secret) => send(keyPath, { value, ...(entry() ? { expectedUpdatedAt: entry().updatedAt } :
    { expectedCampaignUpdatedAt: current().updatedAt }) }, gm, randomUUID(), "PUT");
  async function review(user = gm) {
    const response = await get(reviewPath, user);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.body).not.toMatch(/private-settings|PRIVATE CONFIGURATION|Private plugin proposal/);
    return response.json<CampaignPluginReview>();
  }
  async function input(action: CampaignPluginCommand["action"] = "uninstall", keepRecovery = true, user = gm): Promise<CampaignPluginCommand> {
    const result = await review(user);
    const row = result.items.find((item) => item.pluginId === pluginId && !!item.recovery === (action !== "uninstall"))!;
    const base = {
      confirmPluginId: pluginId, expectedUpdatedAt: result.campaignUpdatedAt, expectedRevision: row.revision, expectedUserId: user,
    };
    return action === "uninstall" ? { ...base, action, keepRecovery } : { ...base, action, recoveryId: row.recovery!.id };
  }
  const act = async (action: CampaignPluginCommand["action"] = "uninstall", keepRecovery = true) =>
    post(await input(action, keepRecovery));
  async function propose(key?: string) {
    const response = await send(path + "/chat-command", command, gm, key);
    expect(response.statusCode, response.body).toBe(200);
    return response.json<{ proposal: Proposal }>().proposal;
  }
  const proposalAction = (id: string, action: string) => send("/api/v1/proposals/" + id + "/" + action, {
    expectedUpdatedAt: store.state.proposals.find((row) => row.id === id)?.updatedAt,
  });
  const installedResponse = await install();
  expect(installedResponse.statusCode, installedResponse.body).toBe(200);
  return { app, store, run, policy, get, send, post, current, grant, entry, install, put, review, input, act, propose, proposalAction };
}

describe("campaign plugin management", () => {
  it("displays the first matching review without updating it or reusing approval after a package change", () => {
    const store = new MemoryStateStore();
    const plugin = loadPluginRegistry({ trustPolicy: { policy: "allow_unsigned" } }).find(pluginId)!;
    const review = ensurePluginReview(store, plugin);
    review.status = "approved";
    review.registryUrl = "https://example.test/old";
    const duplicate = { ...review, id: "duplicate", status: "rejected" as const };
    store.state.pluginReviews = [{ ...review, reviewKey: "different" }, review, duplicate];
    const first = pluginReviewForDisplay(store, plugin);
    expect(first).toMatchObject({ id: review.id, status: "approved" });
    expect(first.registryUrl).toBe(plugin.source.registryUrl);
    expect(review.registryUrl).toBe("https://example.test/old");
    store.state.pluginReviews.reverse();
    expect(pluginReviewForDisplay(store, plugin).status).toBe("rejected");
    const changed = { ...plugin, source: { ...plugin.source, checksum: "changed" } };
    expect(pluginReviewForDisplay(store, changed).status).toBe("pending");
    expect(store.state.pluginReviews).toHaveLength(3);
  });

  it("requires a current account, explicit confirmation, permission for every live effect and exact review", async () => {
    const { app, store, get, post, input, put, propose, review, entry, grant, current, proposalAction } = await harness();
    try {
      expect((await get(reviewPath, "")).statusCode).toBe(401);
      expect((await get(reviewPath, player)).statusCode).toBe(403);
      expect((await put()).statusCode).toBe(200);
      const draft = await input();
      expect((await post(draft, gm, "")).statusCode).toBe(400);
      expect((await post({ ...draft, confirmPluginId: "different" })).statusCode).toBe(400);
      expect((await post({ ...draft, overwrite: true })).statusCode).toBe(400);
      expect((await post({ ...draft, keepRecovery: "true" })).statusCode).toBe(400);
      expect((await post({ ...draft, expectedUserId: player })).statusCode).toBe(403);
      expect((await post({ ...draft, expectedRevision: "a".repeat(64) })).statusCode).toBe(409);
      expect((await post({ ...draft, expectedUpdatedAt: "2020-01-01T00:00:00.000Z" })).statusCode).toBe(409);
      expect((await post(draft, player)).statusCode).toBe(403);
      expect((await put("changed")).statusCode).toBe(200);
      expect(current().updatedAt).toBe(draft.expectedUpdatedAt);
      expect((await post(draft)).statusCode).toBe(409);
      const before = await input();
      const proposal = await propose();
      expect((await post(before)).statusCode).toBe(409);
      const beforeApproval = await input();
      expect((await proposalAction(proposal.id, "approve")).statusCode).toBe(200);
      expect((await post(beforeApproval)).statusCode).toBe(409);
      const delegate: PermissionGrant = createTimestamped("grant", {
        campaignId, subjectType: "user" as const, subjectId: player, permissions: ["plugin.install" as const],
      });
      store.state.permissionGrants.push(delegate);
      const restricted = (await review(player)).items.find((item) => item.pluginId === pluginId)!;
      expect(restricted.storage).toBeUndefined();
      expect(restricted.blocked).toContain("plugin.configure");
      expect((await post(await input("uninstall", true, player), player)).statusCode).toBe(403);
      store.state.permissionGrants.find((row) => row.id === delegate.id)!.permissions.push("plugin.configure");
      expect((await review(player)).items.find((item) => item.pluginId === pluginId)!.blocked).toContain("ai.applyChanges");
      expect((await post(await input("uninstall", false, player), player)).statusCode).toBe(403);
      expect(grant()).toBeDefined();
      expect(entry().value).toBe("changed");
      expect(store.state.proposals.find((row) => row.id === proposal.id)?.status).toBe("approved");
    } finally { await app.close(); }
  });

  it("closes pending and approved proposals exactly once, even for missing packages, and restores only the reviewed grant", async () => {
    const { app, store, policy, get, post, send, current, grant, entry, install, review, input, act, propose, proposalAction } = await harness();
    try {
      const write = { value: secret, expectedCampaignUpdatedAt: current().updatedAt };
      const stored = await send(keyPath, write, gm, "stored", "PUT");
      expect(stored.statusCode, stored.body).toBe(200);
      const first = entry();
      const firstGrant = grant();
      const approved = await propose("command");
      const approve = () => send("/api/v1/proposals/" + approved.id + "/approve", { expectedUpdatedAt: approved.updatedAt }, gm, "approval");
      expect((await approve()).statusCode).toBe(200);
      expect((await approve()).statusCode).toBe(200);
      const pending = await propose();
      const recipients = pluginEventRecipients(store, campaignId, new Set());
      expect(recipients.has(pluginId)).toBe(true);
      store.state.pluginStorage.push({ ...first, campaignId: "other-campaign", id: "other-scope" }, { ...first, pluginId: "unrelated", id: "other-plugin" });
      store.state.permissionGrants.push({ ...firstGrant, campaignId: "other-campaign", id: "elsewhere" },
        { ...firstGrant, subjectType: "user", id: "same-name" });
      const reviewsBefore = structuredClone(store.state.pluginReviews);
      policy.missing = true;
      expect((await review()).items.find((item) => item.pluginId === pluginId)).toMatchObject({
        grantCount: 1, pending: 1, approved: 1, storage: { entries: 1, bytes: Buffer.byteLength(JSON.stringify(secret)) },
        warning: expect.stringContaining("missing"), permissions: ["chat.write", "plugin.configure"],
      });
      const remove = await input();
      const response = await post(remove, gm, "remove");
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toMatchObject({ closedProposals: 2, storageEntries: 1, grantCount: 1, recoveryId: expect.any(String) });
      expect(response.body).not.toMatch(/private-settings|PRIVATE CONFIGURATION|Private plugin proposal/);
      expect((await post(remove, gm, "remove")).body).toBe(response.body);
      expect((await post({ ...remove, keepRecovery: false }, gm, "remove")).statusCode).toBe(409);
      expect((await post(remove)).statusCode).toBe(409);
      expect(store.state.auditLogs.filter((row) => row.action === "plugin.uninstall")).toHaveLength(1);
      expect(store.state.pluginRecoveries).toHaveLength(1);
      expect(grant()).toBeUndefined();
      expect(entry()).toBeUndefined();
      expect(store.state.pluginStorage.map((row) => row.id)).toEqual(["other-scope", "other-plugin"]);
      expect(store.state.permissionGrants.map((row) => row.id)).toEqual(expect.arrayContaining(["elsewhere", "same-name"]));
      for (const id of [approved.id, pending.id]) {
        const proposal = store.state.proposals.find((row) => row.id === id)!;
        expect(proposal.status).toBe("rejected");
        expect(proposal.history?.at(-1)?.auditAction).toBe("plugin.uninstall");
      }
      expect((await send(keyPath, write, gm, "stored", "PUT")).statusCode).toBe(409);
      expect((await send(path + "/chat-command", command, gm, "command")).statusCode).toBe(409);
      expect((await approve()).statusCode).toBe(409);
      expect((await act("restore")).statusCode).toBe(409);
      policy.missing = false;
      expect((await install()).statusCode).toBe(409);
      expect((await get(keyPath)).statusCode).toBe(403);
      policy.blocked = true;
      expect((await act("restore")).statusCode).toBe(409);
      policy.blocked = false;
      policy.drift = true;
      expect((await act("restore")).statusCode).toBe(409);
      policy.drift = false;
      expect(store.state.pluginReviews).toEqual(reviewsBefore);
      const undo = await input("restore");
      const result = await post(undo, gm, "undo");
      expect(result.statusCode, result.body).toBe(200);
      expect((await post(undo, gm, "undo")).body).toBe(result.body);
      expect(store.state.pluginRecoveries).toEqual([]);
      expect(grant().permissions).toEqual(firstGrant.permissions);
      expect(grant().id).not.toBe(firstGrant.id);
      expect(entry().id).not.toBe(first.id);
      expect(entry().updatedAt).not.toBe(first.updatedAt);
      expect(entry().value).toBe(secret);
      expect(installationIsCurrent(store, campaignId, pluginId, recipients.get(pluginId)!)).toBe(false);
      expect((await proposalAction(pending.id, "approve")).statusCode).toBe(409);
      expect((await approve()).statusCode).toBe(409);
      expect((await proposalAction(approved.id, "apply")).statusCode).toBe(409);
      expect((await send(keyPath, write, gm, "stored", "PUT")).statusCode).toBe(409);
      expect((await send(keyPath, { expectedUpdatedAt: first.updatedAt, value: "stale" }, gm, randomUUID(), "PUT")).statusCode).toBe(409);
      expect(entry().value).toBe(secret);
    } finally { await app.close(); }
  });

  it("blocks stale storage proposals and inverses and rejects cross-scope plugin writes", async () => {
    const { app, store, run, put, entry, propose, proposalAction, act, install } = await harness();
    try {
      run.mockResolvedValue({ body: "Update", visibility: "gm_only", storage: { set: { [secretKey]: secret } } });
      const proposal = await propose();
      expect((await proposalAction(proposal.id, "approve")).statusCode).toBe(200);
      const applied = await proposalAction(proposal.id, "apply");
      expect(applied.statusCode, applied.body).toBe(200);
      expect(entry().value).toBe(secret);
      expect(pluginStorageChangeProblem(store, campaignId, pluginId, [{
        entity: "pluginStorage", action: "create", data: { campaignId, pluginId: "another", key: "db", value: "forbidden" },
      }])).toContain("owned");
      expect(pluginStorageChangeProblem(store, campaignId, pluginId, [{
        entity: "pluginStorage", action: "update", id: entry().id, data: { campaignId: "another", value: "forbidden" },
      }])).toContain("owned");
      expect(pluginStorageChangeProblem(store, campaignId, pluginId, [{
        entity: "pluginStorage", action: "delete", id: "unknown", data: {},
      }])).toContain("owned");
      const stale = await propose();
      expect(pluginProposalDataProblem(store, stale, stale.changesJson)).toBeUndefined();
      expect((await put("newer")).statusCode).toBe(200);
      expect(pluginProposalDataProblem(store, stale, stale.changesJson)).toContain("stored data changed");
      expect((await proposalAction(stale.id, "approve")).statusCode).toBe(409);
      const old = await propose();
      expect((await install()).statusCode).toBe(200);
      expect(pluginProposalDataProblem(store, old, old.changesJson)).toContain("earlier plugin installation");
      expect((await proposalAction(old.id, "approve")).statusCode).toBe(409);
      expect((await act()).statusCode).toBe(200);
      expect((await act("restore")).statusCode).toBe(200);
      expect((await proposalAction(proposal.id, "revert")).statusCode).toBe(409);
      expect(entry().value).toBe("newer");
    } finally { await app.close(); }
  });

  it("bounds undo, supports permanent removal of expired or duplicate grants and never silently evicts a recovery", async () => {
    const { app, store, put, grant, entry, install, review, input, post, act } = await harness();
    try {
      await put();
      expect((await act()).statusCode).toBe(200);
      const record = store.state.pluginRecoveries[0]!;
      expect(Date.parse(record.expiresAt) - Date.parse(record.createdAt)).toBeCloseTo(7 * 86_400_000, -2);
      const undo = await input("restore");
      record.expiresAt = "2020-01-01T00:00:00.000Z";
      expect((await review()).items).toEqual([]);
      expect(store.state.pluginRecoveries).toHaveLength(1);
      expect((await post(undo)).statusCode).toBe(409);
      expect((await install()).statusCode).toBe(200);
      expect(store.state.pluginRecoveries).toEqual([]);
      expect(entry()).toBeUndefined();
      for (let i = 0; i < 12; i++) store.state.pluginRecoveries.push({
        ...record, id: "old-" + i, pluginId: "old-plugin-" + i, expiresAt: "2099-01-01T00:00:00.000Z",
      });
      expect((await act()).statusCode).toBe(409);
      expect((await review()).items.find((item) => item.pluginId === pluginId)?.recoveryBlocked).toContain("full");
      expect((await act("uninstall", false)).statusCode).toBe(200);
      expect(store.state.pluginRecoveries).toHaveLength(12);
      store.state.pluginRecoveries = [];
      expect((await install()).statusCode).toBe(200);
      await put();
      entry().value = "x".repeat(1_048_576);
      expect((await act()).statusCode).toBe(409);
      expect((await review()).items[0]?.recoveryBlocked).toContain("1 MiB");
      grant().expiresAt = "2020-01-01T00:00:00.000Z";
      expect((await review()).items[0]?.warning).toContain("expired");
      store.state.permissionGrants.push({ ...grant(), id: "duplicate" });
      expect((await act()).statusCode).toBe(409);
      expect((await act("uninstall", false)).statusCode).toBe(200);
      expect(grant()).toBeUndefined();
      expect(entry()).toBeUndefined();
      expect(store.state.pluginRecoveries).toEqual([]);
    } finally { await app.close(); }
  });

  it("keeps recovery out of campaign archives, rejects injected records and drops recovery on campaign deletion", async () => {
    const { app, store, act, put, send, review, current } = await harness();
    try {
      await put();
      await act();
      const backup = store.state.pluginRecoveries[0]!;
      const archive = makeArchive(store.state, campaignId);
      expect(archive.data.pluginRecoveries).toEqual([]);
      expect(JSON.stringify(archive)).not.toContain(secret);
      archive.data.pluginRecoveries = [backup];
      expect(validateCampaignArchiveShape(archive, { maxAssetBytes: 1024 * 1024 })).toMatchObject({ ok: false, error: expect.stringContaining("original campaign") });
      const created = current().createdAt;
      current().createdAt = "2020-01-01T00:00:00.000Z";
      expect((await review()).items).toEqual([]);
      current().createdAt = created;
      const removed = await send(campaign + "?expectedUpdatedAt=" + encodeURIComponent(current().updatedAt),
        { expectedUpdatedAt: current().updatedAt }, gm, randomUUID(), "DELETE");
      expect(removed.statusCode, removed.body).toBe(200);
      expect(store.state.pluginRecoveries).toEqual([]);
    } finally { await app.close(); }
  });

  it("fences stale plugin rows in an existing campaign import and preserves its original recovery", async () => {
    const { app, store, put, act, send, grant, entry, propose, current } = await harness();
    try {
      await put();
      const proposal = await propose();
      const archive = structuredClone(makeArchive(store.state, campaignId));
      const secure = (userId: string) => secureArchiveIdentityForImport(store.state, archive, { userId, organizationId: "org_demo" });
      const same = secure(gm);
      expect(same.data.pluginStorage).toHaveLength(1);
      expect(same.data.pluginStorage[0]?.updatedAt).not.toBe(entry().updatedAt);
      expect(same.data.permissionGrants.some(installed)).toBe(false);
      expect(same.data.proposals.some((row) => row.id === proposal.id)).toBe(true);
      expect(secure(player).data.pluginStorage).toEqual([]);
      expect(secure(player).data.proposals.some((row) => row.id === proposal.id)).toBe(false);
      const original = current().createdAt;
      expect((await act()).statusCode).toBe(200);
      archive.data.campaigns[0]!.createdAt = "2020-01-01T00:00:00.000Z";
      const old = secure(gm);
      expect(old.data.pluginStorage).toHaveLength(0);
      expect(old.data.campaigns[0]?.createdAt).toBe(original);
      expect(old.data.proposals.some((row) => row.id === proposal.id)).toBe(false);
      const dry = await send("/api/v1/import/campaign", { archive, mode: "dry_run" });
      expect(dry.statusCode, dry.body.slice(0, 160)).toBe(200);
      expect(dry.json()).toMatchObject({
        counts: { pluginStorage: 0, pluginRecoveries: 0 }, importWarnings: [expect.stringContaining("Skipped plugin data")],
      });
      expect(grant()).toBeUndefined();
      expect((await act("restore")).statusCode).toBe(200);
      expect(entry().value).toBe(secret);
      expect(secure(gm).data.pluginStorage).toHaveLength(0);
      expect(store.state.proposals.find((row) => row.id === proposal.id)?.status).toBe("rejected");
    } finally { await app.close(); }
  });

  it("rolls back the grant, data, proposals, receipt and audit together when persistence fails", async () => {
    const store = new TestStore();
    const { app, propose, input, post, put, entry, grant } = await harness(store);
    try {
      await put();
      const proposal = await propose();
      const remove = await input();
      store.fail = true;
      const failed = await post(remove, gm, "retry");
      expect(failed.statusCode).toBeGreaterThanOrEqual(500);
      expect(grant()).toBeDefined();
      expect(entry().value).toBe(secret);
      expect(store.state.proposals.find((item) => item.id === proposal.id)?.status).toBe("pending");
      expect(store.state.pluginRecoveries).toEqual([]);
      expect(store.state.auditLogs.some((row) => row.action === "plugin.uninstall")).toBe(false);
      expect(store.state.idempotencyRecords.some((row) => row.key === "manage-retry")).toBe(false);
      expect((await post(remove, gm, "retry")).statusCode).toBe(200);
    } finally { await app.close(); }
  });

  it("does not re-open a removed grant, discarded recovery or pending work during SQLite restore", async () => {
    const directory = mkdtempSync(join(tmpdir(), "otte-plugin-removal-"));
    const store = new SqliteStateStore(join(directory, "store.sqlite"), { seedDemo: true });
    const { app, put, act, entry, grant, propose, install } = await harness(store);
    const restore = (backupFileName: string) => store.restoreBackup({ backupFileName, recoveryAdminUserId: gm });
    try {
      await put();
      const proposal = await propose();
      const active = store.createBackup({ reason: "active" });
      expect((await act()).statusCode).toBe(200);
      const removed = store.createBackup({ reason: "removed" });
      expect(restore(active.fileName).status).toBe("passed");
      expect(grant()).toBeUndefined();
      expect(entry()).toBeUndefined();
      expect(store.state.pluginRecoveries).toHaveLength(1);
      expect(store.state.proposals.some((item) => item.id === proposal.id && item.status === "pending")).toBe(false);
      expect((await act("discard")).statusCode).toBe(200);
      expect(restore(removed.fileName).status).toBe("passed");
      expect(store.state.pluginRecoveries).toHaveLength(0);
      expect((await install()).statusCode).toBe(200);
      expect((await put("replacement")).statusCode).toBe(200);
      expect(restore(active.fileName).status).toBe("passed");
      expect(entry().value).toBe("replacement");
    } finally {
      await app.close();
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
