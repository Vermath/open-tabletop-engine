import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalAssetStorage } from "./asset-storage.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { createPairedBackup } from "./storage-backup.js";
import { restorePairedBackup } from "./storage-restore.js";

describe("standalone SQLite recovery points", () => {
  let directory: string;
  let store: SqliteStateStore;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "otte-sqlite-snapshot-"));
    store = new SqliteStateStore(join(directory, "live.sqlite"), { seedDemo: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function backedUpCampaignName(fileName: string) {
    // Copy only the managed backup file. Uncheckpointed sidecars and the live
    // connection must never be needed to read a recovery point.
    const path = join(directory, fileName);
    copyFileSync(join(directory, "backups", fileName), path);
    const copy = new SqliteStateStore(path, { seedDemo: false });
    try {
      return copy.state.campaigns.find((campaign) => campaign.id === "camp_demo")?.name;
    } finally {
      copy.close();
    }
  }

  it("includes committed changes that are still in the write-ahead log", () => {
    store.db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;");
    store.state.campaigns[0]!.name = "Renamed at the table";
    store.save();
    store.flush();
    expect(existsSync(join(directory, "live.sqlite-wal"))).toBe(true);
    const backup = store.createBackup();

    expect(store.runRestoreDrill({ backupFileName: backup.fileName }).status).toBe("passed");
    expect(backedUpCampaignName(backup.fileName)).toBe("Renamed at the table");
    if (process.platform !== "win32") {
      for (const name of [backup.fileName, backup.recoveryPoint.manifestFileName]) {
        expect(statSync(join(directory, "backups", name)).mode & 0o077).toBe(0);
      }
    }
  });

  it("does not publish incomplete recovery pairs on capture failure", () => {
    const directory = store.backupArtifactDirectory();
    const first = store.createBackup();
    const files = readdirSync(directory).sort();
    store.db.exec("BEGIN");
    try {
      expect(() => store.createBackup()).toThrow(/transaction/i);
    } finally {
      store.db.exec("ROLLBACK");
    }
    expect(readdirSync(directory).sort()).toEqual(files);
    expect(store.runRestoreDrill({ backupFileName: first.fileName }).status).toBe("passed");
  });

  it("checks an existing backup path before capture and leaves a missing directory for the first backup", () => {
    const path = store.backupArtifactDirectory();
    expect(store.backupStateRevision()).toBe(store.storageOperations().restoreStateRevision);
    expect(existsSync(path)).toBe(false);
    writeFileSync(path, "not a directory");
    expect(() => store.backupStateRevision()).toThrow(expect.objectContaining({ code: "ENOTDIR", syscall: "scandir" }));
  });

  it.skipIf(process.platform === "win32" || process.geteuid?.() === 0)(
    "does not publish a backup when the directory permits writes but cannot be listed for retention", async () => {
      const path = store.backupArtifactDirectory();
      const coordinator = { async runExclusive<T>(operation: () => T | Promise<T>) { return operation(); } };
      const assetStorage = new LocalAssetStorage(join(directory, "uploads"));
      const published = vi.fn();
      mkdirSync(path, { mode: 0o300 });
      try {
        await expect(createPairedBackup({ store, assetStorage, coordinator }, published))
          .rejects.toMatchObject({ code: "EACCES", syscall: "scandir" });
      } finally {
        chmodSync(path, 0o700);
      }
      expect(published).not.toHaveBeenCalled();
      expect(readdirSync(path)).toEqual([]);
    },
  );

  it("rechecks the flushed revision in both critical sections without loading the status inventory", async () => {
    const fullStatus = vi.spyOn(SqliteStateStore.prototype, "storageOperations");
    const revision = vi.spyOn(store, "backupStateRevision");
    const coordinator = { async runExclusive<T>(operation: () => T | Promise<T>) { return operation(); } };
    const assetStorage = new LocalAssetStorage(join(directory, "uploads"));
    store.state.campaigns[0]!.name = "Pending save";
    store.save();
    const { backup } = await createPairedBackup({ store, assetStorage, coordinator }, () => {});
    expect(revision).toHaveBeenCalledTimes(2);
    expect(fullStatus).not.toHaveBeenCalled();
    expect(revision.mock.results.map(({ value }) => value)).toEqual([
      store.storageOperations().restoreStateRevision, store.storageOperations().restoreStateRevision,
    ]);
    expect(backedUpCampaignName(backup.fileName)).toBe("Pending save");
  });

  it.each([
    { fence: 1, table: "schema_migrations", column: "applied_at" },
    { fence: 2, table: "engine_records", column: "collection" },
  ])("keeps the last good recovery point when $table is unreadable at fence $fence", async ({ fence, table, column }) => {
    store.close();
    store = new SqliteStateStore(join(directory, "live.sqlite"), { backupRetentionCount: 1 });
    const first = store.createBackup();
    const assetStorage = new LocalAssetStorage(join(directory, "uploads"));
    const published = vi.fn();
    let calls = 0;
    const coordinator = {
      async runExclusive<T>(operation: () => T | Promise<T>) {
        if (++calls === fence) store.db.exec(`ALTER TABLE ${table} RENAME COLUMN ${column} TO old_column`);
        return operation();
      },
    };
    await expect(createPairedBackup({ store, assetStorage, coordinator }, published))
      .rejects.toThrow(`no such column: ${column}`);
    expect(calls).toBe(fence);
    expect(published).not.toHaveBeenCalled();
    expect(store.runRestoreDrill({ backupFileName: first.fileName }).status).toBe("passed");
  });

  it("honors an embedded store's custom revision across both capture fences", async () => {
    let version = "a";
    class EmbeddedStore extends SqliteStateStore {
      override storageOperations() {
        return { ...super.storageOperations(), restoreStateRevision: "sha256:" + version.repeat(64) };
      }
    }
    store.close();
    store = new EmbeddedStore(join(directory, "live.sqlite"));
    const assetStorage = new LocalAssetStorage(join(directory, "uploads"));
    const published = vi.fn();
    const coordinator = {
      async runExclusive<T>(operation: () => T | Promise<T>) {
        const result = await operation();
        version = "b";
        return result;
      },
    };
    await expect(createPairedBackup({ store, assetStorage, coordinator }, published))
      .rejects.toMatchObject({ kind: "state_changed" });
    expect(published).not.toHaveBeenCalled();
  });

  it("preserves both recovery points when backups start in the same millisecond", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T10:00:00.000Z"));
    const initial = store.state.campaigns[0]!.name;
    const first = store.createBackup();
    store.state.campaigns[0]!.name = "After the encounter";
    store.save();
    const second = store.createBackup();

    expect(second.fileName).not.toBe(first.fileName);
    expect(backedUpCampaignName(first.fileName)).toBe(initial);
    expect(backedUpCampaignName(second.fileName)).toBe("After the encounter");
    expect(store.runRestoreDrill({ backupFileName: first.fileName }).status).toBe("passed");
    expect(store.runRestoreDrill({ backupFileName: second.fileName }).status).toBe("passed");
  });

  it("keeps a selected restore point while capturing the rollback pair at retention one", async () => {
    store.close();
    store = new SqliteStateStore(join(directory, "live.sqlite"), { backupRetentionCount: 1 });
    const uploadDir = join(directory, "maps");
    const assetStorage = new LocalAssetStorage(uploadDir);
    const coordinator = { async runExclusive<T>(operation: () => T | Promise<T>) { return operation(); } };
    const original = store.state.campaigns[0]!;
    const initial = original.name;
    const { backup, snapshot } = await createPairedBackup({ store, assetStorage, coordinator }, () => {});
    original.name = "Before restoring";
    store.save();
    const restored = await restorePairedBackup(store, assetStorage, {
      uploadDir, adminUserId: original.ownerUserId, backupFileName: backup.fileName,
      target: snapshot, expectedStateRevision: store.storageOperations().restoreStateRevision
    });

    expect(restored).toMatchObject({ status: "passed" });
    if (restored.status !== "passed") throw new Error(restored.error);
    const rollbackName = restored.rollbackRecoveryPoint.backupFileName;
    expect(store.state.campaigns[0]!.name).toBe(initial);
    expect(backedUpCampaignName(backup.fileName)).toBe(initial);
    expect(backedUpCampaignName(rollbackName)).toBe("Before restoring");
    const next = store.createBackup();
    expect(next.prunedFileNames?.sort()).toEqual([backup.fileName, rollbackName].sort());
    expect(store.storageOperations().backups.count).toBe(1);
  });
});
