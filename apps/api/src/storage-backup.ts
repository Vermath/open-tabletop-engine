import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AssetStorage } from "./asset-storage.js";
import {
  createManagedAssetSnapshot,
  removeManagedAssetSnapshot,
  sameAssetInventory,
  verifyManagedAssetSnapshot,
  type ManagedAssetSnapshotVerification
} from "./paired-storage-backup.js";
import { errorMessage } from "./route-errors.js";
import {
  assetMetadataInventory,
  assetMetadataInventoryForAssets,
  recoveryAssets,
  type AssetSnapshotIdentity,
  type SqliteBackupResult,
  type SqliteStateStore
} from "./sqlite-store.js";
import type { StateStore } from "./store.js";

export interface ExclusiveMutationCoordinator {
  runExclusive<T>(operation: () => Promise<T> | T): Promise<T>;
}

type BackupStore = StateStore & Pick<SqliteStateStore, "storageOperations" | "backupArtifactDirectory" | "createBackup" | "runRestoreDrill">
  & Partial<Pick<SqliteStateStore, "backupStateRevision">>;
export type RecoveryStore = BackupStore & Pick<SqliteStateStore, "restoreBackup">;

/** The scheduler needs backup and drill support. Destructive recovery also requires restoreBackup. */
export function asBackupStore(store: StateStore): BackupStore | undefined {
  const candidate = store as Partial<BackupStore>;
  if (typeof candidate.storageOperations !== "function" || typeof candidate.backupArtifactDirectory !== "function"
    || typeof candidate.createBackup !== "function" || typeof candidate.runRestoreDrill !== "function") return undefined;
  return candidate as BackupStore;
}

export function asRecoveryStore(store: StateStore): RecoveryStore | undefined {
  const candidate = asBackupStore(store);
  if (candidate && "restoreBackup" in candidate && typeof candidate.restoreBackup === "function") {
    return candidate as RecoveryStore;
  }
}

function restoreRevision(store: BackupStore): string {
  const revision = typeof store.backupStateRevision === "function"
    ? store.backupStateRevision()
    : store.storageOperations().restoreStateRevision;
  if (typeof revision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(revision)) {
    throw new Error("SQLite storage restore-state revision is unavailable");
  }
  return revision;
}

export class BackupPreconditionError extends Error {
  constructor(readonly kind: "invalid_snapshot" | "inventory_mismatch" | "state_changed", message: string) {
    super(message);
  }
}

interface BackupRequest {
  store: BackupStore;
  coordinator: ExclusiveMutationCoordinator;
  assetStorage: AssetStorage;
  uploadDir?: string;
  reason?: string;
  assetSnapshot?: AssetSnapshotIdentity;
}

interface PublishedBackup {
  backup: SqliteBackupResult;
  snapshot: ManagedAssetSnapshotVerification;
  backupDirectory: string;
}

/**
 * Capture a consistent inventory, release the mutation lock for potentially remote reads,
 * then verify the live state again under the lock before binding the SQLite recovery point.
 * Callers record their own drill and audit results in that same final critical section.
 */
export async function createPairedBackup(
  { store, coordinator, assetStorage, uploadDir, reason, assetSnapshot }: BackupRequest,
  onPublished: (result: PublishedBackup) => void
): Promise<PublishedBackup> {
  const { backupDirectory, revision, assets } = await coordinator.runExclusive(() => ({
    backupDirectory: store.backupArtifactDirectory(),
    revision: restoreRevision(store),
    assets: structuredClone(recoveryAssets(store.state))
  }));
  const identity = assetSnapshot ?? (await createManagedAssetSnapshot(assets, assetStorage, backupDirectory, { uploadDir })).identity;
  let published = false;
  try {
    let snapshot: ManagedAssetSnapshotVerification;
    try {
      snapshot = verifyManagedAssetSnapshot(backupDirectory, identity);
    } catch (error) {
      if (!assetSnapshot) throw error;
      throw new BackupPreconditionError("invalid_snapshot", `assetSnapshot must identify a verified app-managed snapshot: ${errorMessage(error)}`);
    }
    const inventory = snapshot.manifest.assetInventory;
    if (!sameAssetInventory(assetMetadataInventoryForAssets(assets, assetStorage.provider), inventory)) {
      throw new BackupPreconditionError("inventory_mismatch", "Managed asset snapshot inventory does not match the current SQLite asset inventory");
    }
    return await coordinator.runExclusive(() => {
      // A concurrent retention pass can remove an as-yet unbound snapshot while
      // this request waits to reacquire the mutation lock.
      if (restoreRevision(store) !== revision || !existsSync(join(snapshot.directory, snapshot.manifestFileName))) {
        throw new BackupPreconditionError("state_changed", "Storage changed while the paired asset snapshot was being created; retry backup");
      }
      if (!sameAssetInventory(assetMetadataInventory(store.state, assetStorage.provider), inventory)) {
        throw new BackupPreconditionError("state_changed", "Managed asset snapshot inventory no longer matches the SQLite asset inventory");
      }
      const backup = store.createBackup({
        reason, assetProvider: assetStorage.provider, assetSnapshot: identity, requireAssetSnapshot: true
      });
      published = true;
      const result = { backup, snapshot, backupDirectory };
      onPublished(result);
      return result;
    });
  } finally {
    // Caller-owned snapshots and published pairs must outlive failed audit writes or drills.
    if (!assetSnapshot && !published) removeManagedAssetSnapshot(backupDirectory, identity.snapshotId);
  }
}
