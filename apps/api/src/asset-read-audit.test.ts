import { createTimestamped, type MapAsset } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { createAssetReadAudit } from "./asset-read-audit.js";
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
    expect(added).toHaveLength(64);
    expect(added[0]).toMatchObject({
      action: "asset.delivery", targetId: map.id, after: { ...served, provider: "local", lifecycleStatus: "active" },
    });
    expect(JSON.stringify(added)).not.toContain("private-");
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
