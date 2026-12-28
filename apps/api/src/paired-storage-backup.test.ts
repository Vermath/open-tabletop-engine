import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { makeArchive, type AssetStorageRef, type MapAsset } from "@open-tabletop/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { createStorageBackupScheduler } from "./storage-backup-scheduler.js";
import { createPairedBackup } from "./storage-backup.js";
import { restorePairedBackup } from "./storage-restore.js";
import { assetStorageKey, LocalAssetStorage, type AssetStorage } from "./asset-storage.js";
import {
  assertManagedAssetSnapshotPublishable,
  createManagedAssetSnapshot,
  managedAssetSnapshotLimits,
  managedAssetSnapshotRoot,
  pruneUnreferencedManagedAssetSnapshots,
  restoreManagedAssetSnapshot,
  verifyManagedAssetSnapshot,
} from "./paired-storage-backup.js";
import { SqliteStateStore, type AssetSnapshotIdentity } from "./sqlite-store.js";

const temporaryRoots: string[] = [];

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("paired storage backup", () => {
  it("restores the private map bytes needed to undo an archive import, then retires them after rollback", async () => {
    const root = temporaryRoot();
    const uploadDir = join(root, "maps");
    const store = new SqliteStateStore(join(root, "table.sqlite"), { seedDemo: true });
    const assetStorage = new LocalAssetStorage(uploadDir);
    const before = Buffer.from("original map");
    const after = Buffer.from("imported map");
    const asset = mapAsset(before, "camp_demo");
    asset.storage = await assetStorage.put(asset, before);
    store.state.assets.push(asset);
    store.save();
    store.flush();
    const app = await buildApp({ store, assetStorage, uploadDir });
    const capture = () => createPairedBackup({
      store, assetStorage, uploadDir, coordinator: { runExclusive: async (operation) => operation() }
    }, () => {});
    const headers = (key: string) => ({ "x-user-id": "usr_demo_gm", "idempotency-key": key });
    const revision = () => store.state.campaigns.find((campaign) => campaign.id === asset.campaignId)!.updatedAt;
    try {
      const archive = makeArchive(store.state, asset.campaignId);
      archive.data.assets = [mapAsset(after, asset.campaignId)];
      archive.files = [{
        assetId: asset.id, name: asset.name, mimeType: asset.mimeType, sizeBytes: after.length,
        checksum: checksum(after), encoding: "base64", data: after.toString("base64")
      }];
      archive.manifest.assetFileCount = 1;
      const imported = await app.inject({
        method: "POST", url: "/api/v1/import/campaign", headers: headers("map-import"),
        payload: { archive, mode: "upsert", scope: "all", expectedUpdatedAt: revision() }
      });
      expect(imported.statusCode, imported.body).toBe(200);
      const operationId = imported.json().operation.id;
      const inverse = store.state.campaignArchiveImportOperations.find((entry) => entry.id === operationId)!.assetSteps[0]!.inverseAsset!;
      const rollback = async (key: string) => {
        const response = await app.inject({
          method: "POST", url: `/api/v1/campaigns/${asset.campaignId}/archive-import-operations/${operationId}/rollback`,
          headers: headers(key), payload: { expectedUpdatedAt: revision(), confirmOperationId: operationId }
        });
        expect(response.statusCode, response.body).toBe(200);
        expect(response.json()).toMatchObject({ rolledBackAssetFiles: 1, conflicts: [] });
        expect(await assetStorage.read(asset)).toEqual(before);
        expect(await assetStorage.read(inverse)).toBeUndefined();
      };
      const { backup, snapshot } = await capture();
      await rollback("map-rollback");
      expect((await capture()).snapshot).toMatchObject({ assetCount: 1, storedObjectCount: 1 });

      const restored = await restorePairedBackup(store, assetStorage, {
        uploadDir, adminUserId: "usr_demo_gm", backupFileName: backup.fileName,
        target: snapshot, expectedStateRevision: store.storageOperations().restoreStateRevision
      });
      expect(restored).toMatchObject({ status: "passed" });
      expect(await assetStorage.read(asset)).toEqual(after);
      expect(await assetStorage.read(inverse)).toEqual(before);
      expect(snapshot).toMatchObject({ assetCount: 2, storedObjectCount: 2 });
      expect(JSON.stringify(makeArchive(store.state, asset.campaignId))).not.toContain(inverse.id);
      expect(store.state.assets.map((entry) => entry.id)).toEqual([asset.id]);
      await rollback("map-rollback-post-restore");
    } finally {
      await app.close();
      store.close();
    }
  });

  it("keeps a published recovery pair usable after the request audit flush fails", async () => {
    const root = temporaryRoot();
    const store = new SqliteStateStore(join(root, "table.sqlite"), { seedDemo: true });
    const assetStorage = new LocalAssetStorage(join(root, "maps"));
    const admin = store.state.users.find((user) => user.id === "usr_demo_gm")!;
    admin.serverAdmin = true;
    const body = Buffer.from("backed up before the audit");
    const asset = mapAsset(body, store.state.campaigns[0]!.id);
    asset.storage = await assetStorage.put(asset, body);
    store.state.assets.push(asset);
    store.save();
    store.flush();

    const app = await buildApp({ store, assetStorage });
    const flush = store.flush.bind(store);
    let failed = false;
    store.flush = () => {
      if (!failed && store.state.auditLogs.some((entry) => entry.action === "admin.storage.backup")) {
        failed = true;
        throw new Error("Simulated audit flush failure");
      }
      flush();
    };
    try {
      const response = await app.inject({
        method: "POST", url: "/api/v1/admin/storage/backup",
        headers: { "x-user-id": admin.id, "idempotency-key": "paired-flush-failure" },
        payload: { reason: "manual restore point" }
      });
      expect(failed).toBe(true);
      expect(response.statusCode).toBeGreaterThanOrEqual(500);
      const backup = store.storageOperations().backups.latest!;
      const identity = backup.recoveryPoint.manifest!.assetSnapshot!;
      const verified = verifyManagedAssetSnapshot(store.backupArtifactDirectory(), identity);
      expect(verified).toMatchObject({ storedObjectCount: 1, sizeBytes: body.length });
      expect(store.runRestoreDrill({
        backupFileName: backup.fileName, requireAssetSnapshot: true, expectedAssetSnapshot: identity,
        expectedAssetInventory: verified.manifest.assetInventory
      })).toMatchObject({ status: "passed", actionRequired: false });
    } finally {
      store.flush = flush;
      await app.close();
      store.close();
    }
  });

  it("only cleans up snapshots created by the rejected operation when the live state changes", async () => {
    const root = temporaryRoot();
    const store = new SqliteStateStore(join(root, "table.sqlite"), { seedDemo: true });
    const assetStorage = new LocalAssetStorage(join(root, "maps"));
    const directory = store.backupArtifactDirectory();
    let locks = 0;
    const coordinator = {
      async runExclusive<T>(operation: () => T | Promise<T>) {
        if (++locks % 2 === 0) {
          store.state.campaigns[0]!.name = "Changed during snapshot " + locks;
          store.save();
          store.flush();
        }
        return await operation();
      }
    };
    try {
      const request = { store, assetStorage, coordinator };
      const rejectPublish = () => { throw new Error("Unexpected publication"); };
      await expect(createPairedBackup(request, rejectPublish)).rejects.toMatchObject({ kind: "state_changed" });
      expect(readdirSync(managedAssetSnapshotRoot(directory))).toEqual([]);
      const existing = await createManagedAssetSnapshot(store.state.assets, assetStorage, directory);
      await expect(createPairedBackup({ ...request, assetSnapshot: existing.identity }, rejectPublish))
        .rejects.toMatchObject({ kind: "state_changed" });
      expect(verifyManagedAssetSnapshot(directory, existing.identity)).toMatchObject({ assetCount: 0 });
      expect(store.storageOperations().backups.count).toBe(0);
    } finally {
      store.close();
    }
  });

  it("rejects a pending backup when another retention run prunes its snapshot before publication", async () => {
    const root = temporaryRoot();
    const store = new SqliteStateStore(join(root, "table.sqlite"), { seedDemo: true });
    const assetStorage = new LocalAssetStorage(join(root, "maps"));
    let locks = 0;
    const coordinator = {
      async runExclusive<T>(operation: () => T | Promise<T>) {
        if (++locks === 2) expect(pruneUnreferencedManagedAssetSnapshots(store.backupArtifactDirectory())).toHaveLength(1);
        return await operation();
      }
    };
    try {
      await expect(createPairedBackup({ store, assetStorage, coordinator }, () => {}))
        .rejects.toMatchObject({ kind: "state_changed" });
      expect(store.storageOperations().backups.count).toBe(0);
    } finally {
      store.close();
    }
  });

  it("checks for an already published sidecar after a late SQLite backup error", async () => {
    const root = temporaryRoot();
    const store = new SqliteStateStore(join(root, "table.sqlite"), { seedDemo: true });
    const assetStorage = new LocalAssetStorage(join(root, "maps"));
    const createBackup = store.createBackup.bind(store);
    store.createBackup = (options) => {
      createBackup(options);
      throw new Error("SQLite retention failed");
    };
    try {
      await expect(createPairedBackup({
        store, assetStorage, coordinator: { runExclusive: async (operation) => operation() }
      }, () => {})).rejects.toThrow("SQLite retention failed");
      const backup = store.storageOperations().backups.latest!;
      const identity = backup.recoveryPoint.manifest!.assetSnapshot!;
      expect(verifyManagedAssetSnapshot(store.backupArtifactDirectory(), identity)).toMatchObject({ assetCount: 0 });
    } finally {
      store.close();
    }
  });

  it.each([false, true])("rolls back the database and reports asset rollback failure=%s after a failed swap", async (failRollback) => {
    const root = temporaryRoot();
    const store = new SqliteStateStore(join(root, "table.sqlite"), { seedDemo: true });
    const uploadDir = join(root, "maps");
    const storage = new LocalAssetStorage(uploadDir);
    const campaign = store.state.campaigns[0]!;
    const put = storage.put.bind(storage);
    const updateMap = async (name: string) => {
      campaign.name = name;
      const bytes = Buffer.from(name);
      const asset = mapAsset(bytes, campaign.id);
      asset.storage = await put(asset, bytes);
      store.state.assets = [asset];
      store.save();
      store.flush();
    };
    try {
      await updateMap("old map");
      const directory = store.backupArtifactDirectory();
      const snapshot = await createManagedAssetSnapshot(store.state.assets, storage, directory);
      const backup = store.createBackup({ assetProvider: "local", requireAssetSnapshot: true, assetSnapshot: snapshot.identity });
      await updateMap("live map");
      storage.put = async (asset, bytes) => {
        const ref = await put(asset, bytes);
        if (bytes.toString() === "old map" || failRollback) throw new Error("Write acknowledgement failed");
        return ref;
      };
      const result = await restorePairedBackup(store, storage, {
        uploadDir, adminUserId: campaign.ownerUserId, backupFileName: backup.fileName,
        target: verifyManagedAssetSnapshot(directory, snapshot.identity),
        expectedStateRevision: store.storageOperations().restoreStateRevision
      });
      expect(result).toMatchObject({
        status: "failed", error: "Write acknowledgement failed", actionRequired: failRollback,
        actionReasons: [failRollback ? "paired_restore_rollback_failed" : "paired_restore_failed_and_rolled_back"],
        rollback: failRollback
          ? { status: "failed", errors: ["Managed-asset rollback failed: Write acknowledgement failed"] }
          : { status: "succeeded", errors: [] }
      });
      expect(store.state.campaigns[0]!.name).toBe("live map");
      expect(await storage.read(store.state.assets[0]!)).toEqual(Buffer.from("live map"));
    } finally {
      store.close();
    }
  });

  it.each([1, 3])("retries a scheduled pair after %i concurrent edits with bounded attempts", async (busyAttempts) => {
    const root = temporaryRoot();
    const store = new SqliteStateStore(join(root, "table.sqlite"), { seedDemo: true });
    const storage = new LocalAssetStorage(join(root, "uploads"));
    let locks = 0;
    const scheduler = createStorageBackupScheduler(store, storage, {
      async runExclusive<T>(operation: () => T | Promise<T>) {
        if (++locks % 2 === 0 && locks <= busyAttempts * 2) {
          store.state.campaigns[0]!.name = "Busy " + locks;
          store.save();
          store.flush();
        }
        return await operation();
      }
    });
    try {
      await scheduler.runNow("startup");
      const success = busyAttempts === 1;
      expect(scheduler.status().lastRun?.status).toBe(success ? "succeeded" : "failed");
      expect(scheduler.status().running).toBe(false);
      expect(locks).toBe(success ? 4 : 7); // A terminal failure takes one final audit lock.
      expect(store.storageOperations().backups.count).toBe(success ? 1 : 0);
      expect(store.state.auditLogs.filter(log => log.action === "system.storage.backupScheduled")).toHaveLength(1);
      expect(readdirSync(managedAssetSnapshotRoot(store.backupArtifactDirectory()))).toHaveLength(success ? 1 : 0);
    } finally {
      store.close();
    }
  });

  it("schedules a checksum-proven SQLite and asset pair and restores it into isolated volumes", async () => {
    const root = temporaryRoot();
    const databasePath = join(root, "source", "opentabletop.sqlite");
    const sourceUploads = join(root, "source", "uploads");
    const sourceStore = new SqliteStateStore(databasePath, { seedDemo: true });
    const sourceStorage = new LocalAssetStorage(sourceUploads);
    const body = Buffer.from("paired-map-bytes");
    const campaign = sourceStore.state.campaigns[0]!;
    const asset = mapAsset(body, campaign.id);
    asset.storage = await sourceStorage.put(asset, body);
    sourceStore.state.assets.push(asset);
    sourceStore.save();
    sourceStore.flush();

    const scheduler = createStorageBackupScheduler(
      sourceStore,
      sourceStorage,
      { runExclusive: async (operation) => await operation() },
    );
    await scheduler.runNow("startup");

    const status = scheduler.status();
    expect(status.lastRun).toMatchObject({
      status: "succeeded",
      trigger: "startup",
      paired: true,
      assetObjectCount: 1,
      assetSizeBytes: body.byteLength,
      restoreDrillStatus: "passed",
    });
    const backupFileName = status.lastRun!.fileName!;
    const backupDirectory = sourceStore.backupArtifactDirectory();
    const recoveryEnvelope = JSON.parse(readFileSync(join(backupDirectory, `${backupFileName}.recovery.json`), "utf8")) as {
      recoveryPoint: { assetSnapshot: AssetSnapshotIdentity };
    };
    const identity = recoveryEnvelope.recoveryPoint.assetSnapshot;
    expect(identity.snapshotId).toBe(status.lastRun!.assetSnapshotId);
    expect(verifyManagedAssetSnapshot(backupDirectory, identity)).toMatchObject({
      storedObjectCount: 1,
      sizeBytes: body.byteLength,
    });

    // An isolated restore starts from only the selected SQLite backup and an
    // empty asset volume, then opens with the current schema (the upgrade step).
    const isolatedDatabase = join(root, "isolated", "opentabletop.sqlite");
    mkdirSync(join(root, "isolated"), { recursive: true });
    copyFileSync(join(backupDirectory, backupFileName), isolatedDatabase);
    const isolatedStore = new SqliteStateStore(isolatedDatabase, { seedDemo: false });
    const isolatedStorage = new LocalAssetStorage(join(root, "isolated", "uploads"));
    await restoreManagedAssetSnapshot(backupDirectory, identity, isolatedStore.state.assets, isolatedStorage);
    expect(isolatedStore.state.campaigns.some((item) => item.id === campaign.id)).toBe(true);
    expect(isolatedStore.state.scenes.some((item) => item.campaignId === campaign.id)).toBe(true);
    expect(isolatedStore.state.members.some((item) => item.campaignId === campaign.id)).toBe(true);
    expect(await isolatedStorage.read(isolatedStore.state.assets.find((item) => item.id === asset.id)!)).toEqual(body);
    expect(isolatedStore.storageOperations()).toMatchObject({
      integrity: { ok: true },
      migrations: { missingVersions: [] },
    });
    isolatedStore.close();

    const reopened = new SqliteStateStore(isolatedDatabase, { seedDemo: false });
    expect(reopened.state.assets.some((item) => item.id === asset.id)).toBe(true);
    expect(await isolatedStorage.read(reopened.state.assets.find((item) => item.id === asset.id)!)).toEqual(body);
    reopened.close();
    sourceStore.close();
  });

  it("fails verification when a captured asset object changes", async () => {
    const root = temporaryRoot();
    const store = new SqliteStateStore(join(root, "opentabletop.sqlite"), { seedDemo: false });
    const storage = new LocalAssetStorage(join(root, "uploads"));
    const body = Buffer.from("checksum-source");
    const asset = mapAsset(body);
    asset.storage = await storage.put(asset, body);
    store.state.assets.push(asset);
    store.save();
    store.flush();
    const scheduler = createStorageBackupScheduler(store, storage, { runExclusive: async (operation) => await operation() });
    await scheduler.runNow();
    const lastRun = scheduler.status().lastRun!;
    const envelope = JSON.parse(readFileSync(join(store.backupArtifactDirectory(), `${lastRun.fileName}.recovery.json`), "utf8")) as {
      recoveryPoint: { assetSnapshot: AssetSnapshotIdentity };
    };
    const verified = verifyManagedAssetSnapshot(store.backupArtifactDirectory(), envelope.recoveryPoint.assetSnapshot);
    writeFileSync(join(verified.directory, "objects", "00000000.bin"), "tampered");
    expect(() => verifyManagedAssetSnapshot(store.backupArtifactDirectory(), envelope.recoveryPoint.assetSnapshot)).toThrow(/checksum is invalid/);
    store.close();
  });

  it("creates and drills a checksum-bound local recovery pair with an empty asset inventory", async () => {
    const root = temporaryRoot();
    const store = new SqliteStateStore(join(root, "opentabletop.sqlite"), { seedDemo: false });
    const storage = new LocalAssetStorage(join(root, "uploads"));
    const snapshot = await createManagedAssetSnapshot([], storage, store.backupArtifactDirectory());
    const verified = verifyManagedAssetSnapshot(store.backupArtifactDirectory(), snapshot.identity);

    expect(verified.manifest).toMatchObject({
      provider: "local",
      assetCount: 0,
      objectCount: 0,
      storedObjectCount: 0,
      assetInventory: {
        provider: "local",
        assetCount: 0,
        objectCount: 0,
        sizeBytes: 0,
        digestAlgorithm: "sha256",
        digest: createHash("sha256").update("[]").digest("hex"),
      },
      entries: [],
    });

    const backup = store.createBackup({ assetProvider: "local", requireAssetSnapshot: true, assetSnapshot: snapshot.identity });
    expect(store.runRestoreDrill({
      backupFileName: backup.fileName,
      requireAssetSnapshot: true,
      expectedAssetSnapshot: snapshot.identity,
      expectedAssetInventory: verified.manifest.assetInventory,
    })).toMatchObject({ status: "passed", actionRequired: false, actionReasons: [] });
    store.close();
  });

  it("backs up mixed-provider renditions and restores an exact object inventory", async () => {
    const root = temporaryRoot();
    const sourceS3 = new MemoryAssetStorage("s3", "paired-assets");
    const sourceLocal = new MemoryAssetStorage("local");
    const primary = Buffer.from("primary-on-s3");
    const thumbnail = Buffer.from("thumbnail-on-local");
    const asset = mapAsset(primary);
    asset.storage = await sourceS3.put(asset, primary);
    const renditionAsset = renditionView(asset, "thumbnail", thumbnail);
    const renditionStorage = await sourceLocal.put(renditionAsset, thumbnail);
    renditionAsset.storage = renditionStorage;
    asset.renditions = [{
      kind: "thumbnail",
      mimeType: "image/webp",
      sizeBytes: thumbnail.byteLength,
      checksum: checksum(thumbnail),
      width: 64,
      height: 64,
      storage: renditionStorage,
      createdAt: "2026-07-17T00:00:00.000Z",
    }];

    const snapshot = await createManagedAssetSnapshot([asset], sourceS3, root, {
      storageByProvider: { local: sourceLocal },
    });
    expect(verifyManagedAssetSnapshot(root, snapshot.identity)).toMatchObject({ storedObjectCount: 2 });

    const targetS3 = new MemoryAssetStorage("s3", "paired-assets");
    const targetLocal = new MemoryAssetStorage("local");
    const extra = mapAsset(Buffer.from("extra"));
    extra.id = "asset-extra";
    extra.storage = await targetS3.put(extra, Buffer.from("extra"));
    await restoreManagedAssetSnapshot(root, snapshot.identity, [asset], targetS3, {
      storageByProvider: { local: targetLocal },
      removeAssets: [extra],
    });

    expect(await targetS3.read(asset)).toEqual(primary);
    expect(await targetLocal.read(renditionAsset)).toEqual(thumbnail);
    expect(await targetS3.read(extra)).toBeUndefined();
  });

  it("rejects a snapshot whose inventory no longer matches restored SQLite metadata before writing bytes", async () => {
    const root = temporaryRoot();
    const source = new MemoryAssetStorage("local");
    const body = Buffer.from("inventory-bound");
    const asset = mapAsset(body);
    asset.storage = await source.put(asset, body);
    const snapshot = await createManagedAssetSnapshot([asset], source, root);
    const staleAsset = structuredClone(asset);
    staleAsset.url = "/api/v1/assets/different/blob";
    const target = new MemoryAssetStorage("local");

    await expect(restoreManagedAssetSnapshot(root, snapshot.identity, [staleAsset], target)).rejects.toThrow(/inventory does not match/i);
    expect(target.objects.size).toBe(0);
  });

  it("enforces creation limits before publishing a snapshot manifest", () => {
    expect(() => assertManagedAssetSnapshotPublishable(managedAssetSnapshotLimits.maxManifestEntries + 1)).toThrow(/entry limit/);
    expect(() => assertManagedAssetSnapshotPublishable(0, managedAssetSnapshotLimits.maxManifestBytes + 1)).toThrow(/byte limit/);
  });
});

function temporaryRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "otte-paired-backup-"));
  temporaryRoots.push(root);
  return root;
}

function mapAsset(body: Buffer, campaignId = "campaign-paired"): MapAsset {
  const timestamp = "2026-07-17T00:00:00.000Z";
  return {
    id: "asset-paired-map",
    campaignId,
    name: "Paired map.png",
    url: "/api/v1/assets/asset-paired-map/blob",
    mimeType: "image/png",
    sizeBytes: body.byteLength,
    checksum: `sha256:${createHash("sha256").update(body).digest("hex")}`,
    lifecycle: { status: "active" },
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function renditionView(asset: MapAsset, kind: "thumbnail" | "optimized", body: Buffer): MapAsset {
  return {
    ...asset,
    id: `${asset.id}_${kind}`,
    name: `${asset.name} (${kind})`,
    mimeType: "image/webp",
    sizeBytes: body.byteLength,
    checksum: checksum(body),
    storage: undefined,
    renditions: undefined,
  };
}

function checksum(body: Buffer): string {
  return `sha256:${createHash("sha256").update(body).digest("hex")}`;
}

class MemoryAssetStorage implements AssetStorage {
  readonly objects = new Map<string, Buffer>();

  constructor(readonly provider: AssetStorageRef["provider"], private readonly bucket?: string) {}

  async put(asset: MapAsset, body: Buffer): Promise<AssetStorageRef> {
    const ref = asset.storage?.provider === this.provider
      ? asset.storage
      : { provider: this.provider, key: assetStorageKey(asset), ...(this.provider === "s3" && this.bucket ? { bucket: this.bucket } : {}) };
    if (ref.provider === "s3" && ref.bucket !== this.bucket) throw new Error("bucket mismatch");
    this.objects.set(ref.key, Buffer.from(body));
    return { ...ref };
  }

  async read(asset: MapAsset): Promise<Buffer | undefined> {
    if (asset.storage?.provider !== this.provider) return undefined;
    if (this.provider === "s3" && asset.storage.bucket !== this.bucket) return undefined;
    const body = this.objects.get(asset.storage.key);
    return body ? Buffer.from(body) : undefined;
  }

  async delete(asset: MapAsset): Promise<boolean> {
    if (asset.storage?.provider !== this.provider) return false;
    return this.objects.delete(asset.storage.key);
  }
}
