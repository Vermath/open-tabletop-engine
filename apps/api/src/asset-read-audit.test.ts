import { createTimestamped, type MapAsset } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { assetDeliveryRuntimeOperationsSummary } from "./asset-operations.js";
import { assetDeliveryAudit, createAssetReadAudit } from "./asset-read-audit.js";
import { removeCampaignRecords } from "./campaign-records.js";
import { createUserSession } from "./request-access.js";
import { MemoryStateStore } from "./store.js";

function asset(): MapAsset {
  return createTimestamped("asset", {
    campaignId: "camp_demo", name: "Map", mimeType: "image/png", sizeBytes: 32,
    url: "https://example.invalid/private-map", storage: { provider: "local" as const, key: "private-key" },
  });
}

const served = { status: "served", accessMode: "session", bytes: 32 } as const;

describe("asset delivery read audit", () => {
  it("snapshots a burst without retaining URLs or touching live state before the write gate", async () => {
    const store = new MemoryStateStore();
    const originalCount = store.state.auditLogs.length;
    const save = vi.spyOn(store, "save");
    let allowWrite!: () => void;
    const gate = new Promise<void>((resolve) => { allowWrite = resolve; });
    const audit = createAssetReadAudit(store, {
      runExclusive: async (operation) => { await gate; operation(); },
    }, (error) => { throw error; });
    const map = asset();
    for (let i = 0; i < 64; i++) audit.record(map, served);
    const flushed = audit.flush();
    map.lifecycle = { status: "deleted" };
    await Promise.resolve();
    expect(store.state.auditLogs).toHaveLength(originalCount);
    allowWrite();
    await flushed;
    expect(save).toHaveBeenCalledTimes(1);
    store.restoreDurableState();
    const added = store.state.auditLogs.slice(originalCount);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      action: "asset.delivery", targetId: map.id, after: { ...served, deliveryCount: 64, totalBytes: 2048, provider: "local", lifecycleStatus: "active" },
    });
    expect(JSON.stringify(added)).not.toContain("private-");
  });

  it("counts across batches and store reloads while keeping legacy reads, renditions, access modes and failures distinct", async () => {
    const store = new MemoryStateStore();
    const map = asset();
    const legacy = assetDeliveryAudit(map, served);
    legacy.after = { ...served };
    store.state.auditLogs.push(legacy);
    const audit = createAssetReadAudit(store, { runExclusive: async operation => operation() }, error => { throw error; });
    for (let i = 0; i < 200; i++) audit.record(map, served);
    await audit.flush();
    store.restoreDurableState();
    audit.record(map, { ...served, bytes: 12 });
    audit.record(map, { ...served, accessMode: "signed" });
    audit.record(map, { ...served, variant: "optimized" });
    for (let i = 0; i < 3; i++) audit.record(map, { status: "denied", accessMode: "session" });
    await audit.flush();
    const records = store.state.auditLogs.filter(row => row.targetId === map.id);
    expect(records).toHaveLength(7);
    expect(records[0]).toEqual(legacy);
    expect(records[1]?.after).toMatchObject({ deliveryCount: 201, bytes: 12, totalBytes: 6412 });
    expect(assetDeliveryRuntimeOperationsSummary(store)).toMatchObject({
      totalCount: 207, servedCount: 204, deniedCount: 3, servedBytes: 6508,
      statusCounts: { served: 204, denied: 3 }, accessModeCounts: { signed: 1, session: 206 },
    });
  });

  it("cannot restore a deleted campaign's audit rows from a queued delivery batch", async () => {
    const store = new MemoryStateStore();
    const retained = { ...store.state.campaigns[0]!, id: "retained" };
    store.state.campaigns.push(retained);
    const audit = createAssetReadAudit(store, { runExclusive: async operation => operation() }, error => { throw error; });
    const map = asset();
    audit.record(map, served);
    audit.record(map, { status: "denied", accessMode: "session" });
    audit.record({ ...asset(), campaignId: retained.id }, served);
    const flushing = audit.flush();
    removeCampaignRecords(store, map.campaignId);
    store.save();
    store.flush();
    await flushing;
    store.restoreDurableState();
    const deliveries = store.state.auditLogs.filter(row => row.action === "asset.delivery");
    expect(deliveries.map(row => row.campaignId)).toEqual([retained.id]);
  });

  it("rolls back the aggregate and new rows on a failed flush", async () => {
    const store = new MemoryStateStore();
    const map = asset();
    const report = vi.fn();
    const audit = createAssetReadAudit(store, { runExclusive: async operation => operation() }, report);
    audit.record(map, served);
    await audit.flush();
    vi.spyOn(store, "flush").mockImplementationOnce(() => { throw new Error("Offline"); });
    audit.record(map, served);
    audit.record(map, { status: "denied", accessMode: "session" });
    await audit.flush();
    expect(report).toHaveBeenCalledOnce();
    audit.record(map, served);
    await audit.flush();
    store.restoreDurableState();
    expect(assetDeliveryRuntimeOperationsSummary(store)).toMatchObject({ totalCount: 2, servedBytes: 64, deniedCount: 0 });
  });

  it("bounds batches, flushes quiet periods and continues after a failed write gate", async () => {
    vi.useFakeTimers();
    try {
      const store = new MemoryStateStore();
      const originalCount = store.state.auditLogs.length;
      const report = vi.fn();
      const gate = vi.fn(async (operation: () => void) => operation());
      gate.mockRejectedValueOnce(new Error("storage offline"));
      const audit = createAssetReadAudit(store, { runExclusive: gate }, report);
      const map = asset();
      for (let i = 0; i < 129; i++) audit.record(map, served);
      await vi.advanceTimersByTimeAsync(1);
      expect(report).toHaveBeenCalledOnce();
      expect(gate).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(50);
      expect(gate).toHaveBeenCalledTimes(2);
      await audit.flush();
      store.restoreDurableState();
      expect(store.state.auditLogs).toHaveLength(originalCount + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["audit-logs", "assets/storage"])("drains pending reads while refreshing an idle admin session for %s", async (path) => {
    const store = new MemoryStateStore();
    const map = asset();
    store.state.assets.push(map);
    const gm = store.state.users.find((user) => user.id === "usr_demo_gm")!;
    gm.serverAdmin = true;
    const { token, session } = createUserSession(store, gm.id);
    const before = new Date(Date.now() - 90_000).toISOString();
    session.lastSeenAt = before;
    store.save();
    store.flush();
    const app = await buildApp({ store });
    try {
      const headers = { authorization: "Bearer " + token };
      expect((await app.inject({ url: "/api/v1/assets/" + map.id + "/blob" })).statusCode).toBe(401);
      const response = await app.inject({ url: "/api/v1/admin/" + path, headers });
      expect(response.statusCode, response.body.slice(0, 100)).toBe(200);
      expect(store.state.auditLogs.some((log) => log.targetId === map.id && log.action === "asset.delivery")).toBe(true);
      expect(session.lastSeenAt).not.toBe(before);
      const write = await app.inject({ method: "POST", url: "/api/v1/campaigns/camp_demo/scenes",
        headers: { ...headers, "idempotency-key": "after-session-refresh" },
        payload: { name: "Ready", expectedUpdatedAt: store.state.campaigns[0]!.updatedAt } });
      expect(write.statusCode).toBe(200);
    } finally { await app.close(); }
  });

  it("makes pending reads visible to audit exports and drains the last requests on close", async () => {
    const store = new MemoryStateStore();
    const map = asset();
    delete map.storage;
    store.state.assets.push(map);
    store.state.users.find((user) => user.id === "usr_demo_gm")!.serverAdmin = true;
    const app = await buildApp({ store });
    const url = "/api/v1/assets/" + map.id + "/blob";
    const headers = { "x-user-id": "usr_demo_gm" };
    try {
      expect((await app.inject({ url })).statusCode).toBe(401);
      const exported = await app.inject({ url: "/api/v1/admin/audit-logs?action=asset.delivery", headers });
      expect(exported.statusCode).toBe(200);
      expect(exported.json().auditLogs).toContainEqual(expect.objectContaining({
        targetId: map.id, after: expect.objectContaining({ status: "denied" }),
      }));
      expect((await app.inject({ url, headers })).statusCode).toBe(404);
    } finally {
      await app.close();
    }
    store.restoreDurableState();
    expect(store.state.auditLogs.filter((entry) => entry.targetId === map.id).map((entry) => entry.after)).toEqual([
      expect.objectContaining({ status: "denied", reason: "missing_session" }),
      expect.objectContaining({ status: "missing_bytes", reason: "asset_storage_reference_missing" }),
    ]);
  });
});
