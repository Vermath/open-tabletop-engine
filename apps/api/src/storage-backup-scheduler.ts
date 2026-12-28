import { setTimeout as delay } from "node:timers/promises";
import { appendServerAuditLog } from "./server-audit.js";
import { nowIso } from "@open-tabletop/core";
import type { AssetStorage } from "./asset-storage.js";
import { pruneUnreferencedManagedAssetSnapshots } from "./paired-storage-backup.js";
import type { StateStore } from "./store.js";
import { envText, envNumber, envBoolean } from "./runtime-settings.js";
import { maintenanceSchedule } from "./maintenance-schedule.js";
import { asBackupStore, BackupPreconditionError, createPairedBackup, type ExclusiveMutationCoordinator } from "./storage-backup.js";
import { errorMessage } from "./route-errors.js";

export type StorageBackupSchedulerTrigger = "startup" | "interval";

export interface StorageBackupSchedulerRun {
  trigger: StorageBackupSchedulerTrigger;
  status: "succeeded" | "failed" | "skipped";
  startedAt: string;
  completedAt: string;
  fileName?: string;
  sizeBytes?: number;
  reason?: string;
  paired?: boolean;
  assetSnapshotId?: string;
  assetObjectCount?: number;
  assetSizeBytes?: number;
  restoreDrillStatus?: "passed" | "failed";
  error?: string;
}

export interface StorageBackupSchedulerStatus {
  enabled: boolean;
  running: boolean;
  runOnStart: boolean;
  reason: string;
  intervalSeconds?: number;
  lastRun?: StorageBackupSchedulerRun;
}

export interface StorageBackupScheduler {
  start(): void;
  stop(): void | Promise<void>;
  runNow(trigger?: StorageBackupSchedulerTrigger): Promise<void>;
  status(): StorageBackupSchedulerStatus;
}

export function sqliteBackupIntervalSeconds(): number | undefined {
  const seconds = envNumber("OTTE_SQLITE_BACKUP_INTERVAL_SECONDS");
  return seconds && seconds > 0 ? seconds : undefined;
}

export function createStorageBackupScheduler(
  store: StateStore,
  assetStorage: AssetStorage,
  coordinator: ExclusiveMutationCoordinator,
  observeRun?: (run: StorageBackupSchedulerRun) => void,
  uploadDir?: string,
): StorageBackupScheduler {
  const intervalSeconds = sqliteBackupIntervalSeconds();
  const runOnStart = envBoolean("OTTE_SQLITE_BACKUP_RUN_ON_START", false);
  const reason = envText("OTTE_SQLITE_BACKUP_REASON") ?? "scheduled-backup";
  const enabled = runOnStart || intervalSeconds !== undefined;
  let running = false;
  let lastRun: StorageBackupSchedulerRun | undefined;

  function audit(after: Record<string, unknown>, targetId?: string) {
    appendServerAuditLog(store, "system_storage_backup", {
      action: "system.storage.backupScheduled", targetType: "storage_backup", targetId, after
    });
    store.save();
    store.flush?.();
  }

  const run = async (trigger: StorageBackupSchedulerTrigger): Promise<void> => {
    const startedAt = nowIso();
    function finish(result: Omit<StorageBackupSchedulerRun, "trigger" | "startedAt" | "completedAt">) {
      lastRun = { trigger, startedAt, completedAt: nowIso(), ...result };
      observeRun?.({ ...lastRun });
    }
    if (running) {
      finish({ status: "skipped", reason, error: "sqlite_backup_already_running" });
      return;
    }
    running = true;
    try {
      const storageStore = asBackupStore(store);
      if (!storageStore) throw new Error("SQLite storage backup is not available for the active store");
      const publish = () => createPairedBackup({
        store: storageStore, assetStorage, coordinator, uploadDir, reason: `${reason}:${trigger}`
      }, ({ backup, snapshot, backupDirectory }) => {
        const drill = storageStore.runRestoreDrill({
          backupFileName: backup.fileName,
          requireAssetSnapshot: true,
          expectedAssetSnapshot: snapshot.identity,
          expectedAssetInventory: snapshot.manifest.assetInventory,
        });
        if (drill.status !== "passed") {
          throw new Error(typeof drill.error === "string" ? drill.error : "Scheduled paired restore drill failed");
        }
        pruneUnreferencedManagedAssetSnapshots(backupDirectory);
        const summary = {
          fileName: backup.fileName, sizeBytes: backup.sizeBytes, reason: backup.reason,
          assetObjectCount: snapshot.storedObjectCount, assetSizeBytes: snapshot.sizeBytes,
          restoreDrillStatus: drill.status
        } as const;
        audit({
          trigger, status: backup.status, ...summary,
          recoveryPoint: backup.recoveryPoint, assetSnapshot: snapshot.identity
        }, backup.fileName);
        finish({ status: "succeeded", ...summary, paired: true, assetSnapshotId: snapshot.identity.snapshotId });
      });
      // A busy table can change while the snapshot is reading remote assets.
      // Capture a fresh pair after releasing both locks. Never retry storage,
      // verification or drill failures, or publish the same pair twice.
      const retryDelays = [100, 400];
      for (let attempt = 0; ; attempt++) {
        try {
          await publish();
          break;
        } catch (error) {
          const wait = retryDelays[attempt];
          if (!(error instanceof BackupPreconditionError) || error.kind !== "state_changed" || wait === undefined) throw error;
          await delay(wait);
        }
      }
    } catch (error) {
      await coordinator.runExclusive(() => {
        const failure = { status: "failed", error: errorMessage(error) } as const;
        audit({ trigger, ...failure });
        finish({ ...failure, reason });
      });
    } finally {
      running = false;
    }
  };

  return {
    ...maintenanceSchedule(run, runOnStart, intervalSeconds),
    runNow(trigger = "interval"): Promise<void> {
      return run(trigger);
    },
    status(): StorageBackupSchedulerStatus {
      const status: StorageBackupSchedulerStatus = {
        enabled,
        running,
        runOnStart,
        reason,
      };
      if (intervalSeconds !== undefined)
        status.intervalSeconds = intervalSeconds;
      if (lastRun) status.lastRun = lastRun;
      return status;
    },
  };
}
