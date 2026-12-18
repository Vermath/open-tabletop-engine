import { nowIso, type MapAsset } from "@open-tabletop/core";
import type { AssetStorage } from "./asset-storage.js";
import {
  createManagedAssetSnapshot,
  removeManagedAssetSnapshot,
  restoreManagedAssetSnapshot,
  verifyManagedAssetSnapshot,
  type ManagedAssetSnapshotVerification
} from "./paired-storage-backup.js";
import { errorMessage } from "./route-errors.js";
import { recoveryAssets, type SqliteRestoreBackupResult } from "./sqlite-store.js";
import type { RecoveryStore } from "./storage-backup.js";

interface RestoreRequest {
  backupFileName: string;
  expectedStateRevision: string;
  target: ManagedAssetSnapshotVerification;
  adminUserId: string;
  uploadDir: string;
  reason?: string;
}

interface FailedRestore extends SqliteRestoreBackupResult {
  status: "failed";
  paired: true;
  rollback?: { status: "succeeded" | "failed"; errors: string[] };
}

function restoreFailure(error: unknown, rollbackErrors?: string[]): FailedRestore {
  const actionRequired = Boolean(rollbackErrors?.length);
  return {
    status: "failed", checkedAt: nowIso(), paired: true, error: errorMessage(error), actionRequired,
    rollback: rollbackErrors ? { status: actionRequired ? "failed" : "succeeded", errors: rollbackErrors } : undefined,
    actionReasons: [actionRequired ? "paired_restore_rollback_failed"
      : rollbackErrors ? "paired_restore_failed_and_rolled_back" : "paired_restore_failed_before_swap"]
  };
}

async function captureRollbackPoint(
  store: RecoveryStore, storage: AssetStorage, assets: MapAsset[], request: RestoreRequest
) {
  const directory = store.backupArtifactDirectory();
  const { identity } = await createManagedAssetSnapshot(assets, storage, directory, { uploadDir: request.uploadDir });
  try {
    const { manifest } = verifyManagedAssetSnapshot(directory, identity);
    const { fileName } = store.createBackup({
      reason: `pre-restore rollback for ${request.backupFileName}`,
      restoreTargetFileName: request.backupFileName,
      assetProvider: storage.provider, requireAssetSnapshot: true, assetSnapshot: identity
    });
    return { fileName, identity, inventory: manifest.assetInventory };
  } catch (error) {
    removeManagedAssetSnapshot(directory, identity.snapshotId);
    throw error;
  }
}

/** Called under the storage maintenance gate. Hold the live pair until both replacements verify. */
export async function restorePairedBackup(store: RecoveryStore, storage: AssetStorage, request: RestoreRequest) {
  const { backupFileName, expectedStateRevision, adminUserId, target, uploadDir, reason } = request;
  const directory = store.backupArtifactDirectory();
  const liveAssets = structuredClone(recoveryAssets(store.state));
  let rollback: Awaited<ReturnType<typeof captureRollbackPoint>>;
  let restored: SqliteRestoreBackupResult;
  try {
    rollback = await captureRollbackPoint(store, storage, liveAssets, request);
    restored = store.restoreBackup({
      backupFileName, reason, expectedStateRevision, recoveryAdminUserId: adminUserId,
      requireAssetSnapshot: true, expectedAssetSnapshot: target.identity,
      expectedAssetInventory: target.manifest.assetInventory
    });
  } catch (error) {
    return restoreFailure(error);
  }
  if (restored.status === "failed") {
    const rejected: FailedRestore = { ...restored, status: "failed", paired: true };
    return rejected;
  }

  let replacedAssets: MapAsset[] = [];
  try {
    replacedAssets = structuredClone(recoveryAssets(store.state));
    const { identity, assetCount, objectCount, storedObjectCount, sizeBytes } = await restoreManagedAssetSnapshot(
      directory, target.identity, replacedAssets, storage, { uploadDir, removeAssets: liveAssets }
    );
    return {
      ...restored, status: "passed" as const, paired: true,
      assetRestore: { identity, assetCount, objectCount, storedObjectCount, sizeBytes },
      rollbackRecoveryPoint: { backupFileName: rollback.fileName, assetSnapshot: rollback.identity }
    };
  } catch (error) {
    const errors: string[] = [];
    // Attempt each rollback even if the other fails, and report both results to the operator.
    try {
      const database = store.restoreBackup({
        backupFileName: rollback.fileName, reason: `automatic rollback after failed restore of ${backupFileName}`,
        recoveryAdminUserId: adminUserId, reconcileSecurityPlane: false,
        requireAssetSnapshot: true, expectedAssetSnapshot: rollback.identity, expectedAssetInventory: rollback.inventory
      });
      if (database.status === "failed") errors.push(database.error || "SQLite rollback failed");
    } catch (rollbackError) {
      errors.push(`SQLite rollback failed: ${errorMessage(rollbackError)}`);
    }
    try {
      await restoreManagedAssetSnapshot(directory, rollback.identity, recoveryAssets(store.state), storage, {
        uploadDir, removeAssets: replacedAssets
      });
    } catch (rollbackError) {
      errors.push(`Managed-asset rollback failed: ${errorMessage(rollbackError)}`);
    }
    return restoreFailure(error, errors);
  }
}
