import type { AdminRouteDependencies } from "./admin-route-types.js";
import { type WorkerJobExecution, appendWorkerAuditLog, authorizeWorkerDispatchRoute } from "./worker-route-access.js";
import { isRecord, opaqueHeaderText } from "./route-input.js";
import { basename } from "node:path";
import { nowIso } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AssetStorage } from "./asset-storage.js";
import {
  pruneUnreferencedManagedAssetSnapshots,
  verifyManagedAssetSnapshot
} from "./paired-storage-backup.js";
import type { StateStore } from "./store.js";
import type { AssetSnapshotIdentity, AssetSnapshotProvider, SqliteAssetMetadataInventory } from "./sqlite-store.js";
import { workerAuthorizationRequested } from "./worker-identity.js";
import type { StorageBackupSchedulerStatus, StorageBackupScheduler } from "./storage-backup-scheduler.js";
import type { OperationsObservability } from "./operations-observability.js";
import { asRecoveryStore, BackupPreconditionError, createPairedBackup, type ExclusiveMutationCoordinator } from "./storage-backup.js";
import { restorePairedBackup } from "./storage-restore.js";
import { badRequest, conflict, errorMessage, storageRecoveryBusy } from "./route-errors.js";

interface StorageRoutes extends AdminRouteDependencies {
  assetStorage: AssetStorage;
  uploadDir: string;
  durableMutations: ExclusiveMutationCoordinator;
  operationsObservability: Pick<OperationsObservability, "snapshot" | "recordRecovery">;
  storageBackupScheduler: Pick<StorageBackupScheduler, "status">;
  beginRecovery(): (() => void) | undefined;
  persistPhase(request: FastifyRequest): void;
}

type StorageActor =
  | { ok: true; adminUserId: string; execution?: never }
  | { ok: true; execution: WorkerJobExecution; adminUserId?: never }
  | { ok: false; response: FastifyReply };

export function registerAdminStorageRoutes(app: FastifyInstance, dependencies: StorageRoutes) {
  const {
    store, requireServerAdmin, appendAudit, appendReadAudit, assetStorage, uploadDir,
    durableMutations, operationsObservability, storageBackupScheduler, beginRecovery, persistPhase
  } = dependencies;

  async function authorizeOperation(request: FastifyRequest, reply: FastifyReply): Promise<StorageActor> {
    if (workerAuthorizationRequested(request.headers)) {
      return durableMutations.runExclusive(() => {
        const access = authorizeWorkerDispatchRoute(store, reply, request.headers, {
          method: "POST", path: request.url, body: request.body ?? {}
        });
        if (access.ok) persistPhase(request);
        return access;
      });
    }
    const adminUserId = requireServerAdmin(reply, request.headers);
    return typeof adminUserId === "string" ? { ok: true, adminUserId } : { ok: false, response: adminUserId };
  }

  function recordOperation(
    request: FastifyRequest, actor: Extract<StorageActor, { ok: true }>, audit: Parameters<typeof appendWorkerAuditLog>[2]
  ) {
    if (actor.execution) appendWorkerAuditLog(store, actor.execution, audit);
    else appendAudit(actor.adminUserId, audit);
    store.save();
    persistPhase(request);
  }

  app.get("/api/v1/admin/storage/operations", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const operations = storageOperationsForStore(store, storageBackupScheduler.status());
    appendReadAudit(adminUserId, { action: "admin.storage.inspect", targetType: "storage", after: { provider: operations.provider, supported: operations.supported, actionRequired: operations.actionRequired, actionReasons: operations.actionReasons } });
    return operations;
  });

  app.get("/api/v1/admin/operations/metrics", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const metrics = operationsObservability.snapshot();
    appendReadAudit(adminUserId, { action: "admin.operationsMetrics.inspect", targetType: "operations_metrics", after: { enabled: metrics.enabled, requests: metrics.http.requests, errorResponses: metrics.http.errorResponses, staleWriteConflicts: metrics.http.staleWriteConflicts, activeRealtimeConnections: metrics.realtime.activeConnections, persistenceFailures: metrics.persistence.failed, recoveryFailures: Object.values(metrics.recovery).reduce((total, operation) => total + operation.failed, 0) } });
    return metrics;
  });

  app.post<{ Body: AdminStorageBackupBody }>("/api/v1/admin/storage/backup", async (request, reply) => {
    const actor = await authorizeOperation(request, reply);
    if (!actor.ok) return actor.response;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Storage backup creation requires an Idempotency-Key header");
    const storageStore = asRecoveryStore(store);
    if (!storageStore) return badRequest(reply, "SQLite storage backup is not available for the active store");
    const reason = normalizeAdminStorageReason(request.body?.reason);
    if (!reason.ok) return badRequest(reply, reason.error);
    const snapshot = snapshotOptions(request.body?.requireAssetSnapshot, request.body?.assetSnapshot, assetStorage.provider);
    if (!snapshot.ok) return badRequest(reply, snapshot.error);
    const backupStartedAt = Date.now();
    try {
      const { backup, backupDirectory } = await createPairedBackup({
        store: storageStore, coordinator: durableMutations, assetStorage, uploadDir,
        reason: reason.value, assetSnapshot: snapshot.identity
      }, ({ backup }) => {
        const { status, fileName, sizeBytes, reason, recoveryPoint } = backup;
        recordOperation(request, actor, {
          action: "admin.storage.backup", targetType: "storage_backup", targetId: fileName,
          after: { status, fileName, sizeBytes, reason, recoveryPoint }
        });
      });
      try {
        pruneUnreferencedManagedAssetSnapshots(backupDirectory);
      } catch (error) {
        request.log.warn({ error: errorMessage(error) }, "Managed asset snapshot retention cleanup failed after a successful paired backup");
      }
      operationsObservability.recordRecovery("backup", "succeeded", Date.now() - backupStartedAt);
      return backup;
    } catch (error) {
      operationsObservability.recordRecovery("backup", "failed", Date.now() - backupStartedAt);
      if (!(error instanceof BackupPreconditionError)) throw error;
      if (error.kind === "invalid_snapshot") return badRequest(reply, error.message);
      return conflict(reply, error.kind === "state_changed"
        ? "Storage changed while the paired asset snapshot was being created; retry backup" : error.message);
    }
  });

  app.post<{ Body: AdminStorageRestoreDrillBody }>("/api/v1/admin/storage/restore-drill", async (request, reply) => {
    const actor = await authorizeOperation(request, reply);
    if (!actor.ok) return actor.response;
    const storageStore = asRecoveryStore(store);
    if (!storageStore) return badRequest(reply, "SQLite restore drills are not available for the active store");
    const backupFileName = normalizeOptionalBackupFileName(request.body?.backupFileName);
    if (!backupFileName.ok) return badRequest(reply, backupFileName.error);
    const snapshot = snapshotOptions(request.body?.requireAssetSnapshot, request.body?.expectedAssetSnapshot, assetStorage.provider);
    if (!snapshot.ok) return badRequest(reply, snapshot.error);
    let expectedAssetInventory: SqliteAssetMetadataInventory | undefined;
    if (snapshot.identity) {
      try {
        expectedAssetInventory = verifyManagedAssetSnapshot(storageStore.backupArtifactDirectory(), snapshot.identity).manifest.assetInventory;
      } catch (error) {
        return snapshotVerificationFailure(reply, error);
      }
    }
    const drillStartedAt = Date.now();
    try {
      const drill = await durableMutations.runExclusive(() => {
        const result = storageStore.runRestoreDrill({
          backupFileName: backupFileName.value, requireAssetSnapshot: snapshot.required,
          expectedAssetSnapshot: snapshot.identity, expectedAssetInventory
        });
        const { status, backup, recoveryPoint, actionRequired, actionReasons, error } = result;
        recordOperation(request, actor, {
          action: "admin.storage.restoreDrill", targetType: "storage_backup",
          after: { status, backup, recoveryPoint, actionRequired, actionReasons, error }
        });
        return result;
      });
      operationsObservability.recordRecovery("restore_drill", drill.status === "failed" ? "failed" : "succeeded", Date.now() - drillStartedAt);
      return drill.status === "failed" ? reply.code(409).send(drill) : drill;
    } catch (error) {
      operationsObservability.recordRecovery("restore_drill", "failed", Date.now() - drillStartedAt);
      throw error;
    }
  });

  app.post<{ Body: AdminStorageRestoreBody }>("/api/v1/admin/storage/restore", async (request, reply) => {
    const adminUserId = requireServerAdmin(reply, request.headers);
    if (typeof adminUserId !== "string") return adminUserId;
    const storageStore = asRecoveryStore(store);
    if (!storageStore) return badRequest(reply, "SQLite destructive restore is not available for the active store");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Destructive storage restore requires an Idempotency-Key header");
    const normalizedBackupFileName = normalizeOptionalBackupFileName(request.body?.backupFileName);
    if (!normalizedBackupFileName.ok) return badRequest(reply, normalizedBackupFileName.error);
    const backupFileName = normalizedBackupFileName.value;
    if (!backupFileName) return badRequest(reply, "backupFileName is required for destructive restore");
    if (request.body?.confirmFileName !== backupFileName) return badRequest(reply, "confirmFileName must exactly match backupFileName");
    const reason = normalizeAdminStorageReason(request.body?.reason);
    if (!reason.ok) return badRequest(reply, reason.error);
    const expectedStateRevision = normalizeRestoreStateRevision(request.body?.expectedStateRevision);
    if (!expectedStateRevision.ok) return badRequest(reply, expectedStateRevision.error);
    const snapshot = snapshotOptions(request.body?.requireAssetSnapshot, request.body?.expectedAssetSnapshot, assetStorage.provider);
    if (!snapshot.ok) return badRequest(reply, snapshot.error);
    if (!snapshot.required || !snapshot.identity) {
      return badRequest(reply, "Destructive storage restore requires the exact paired managed-asset snapshot identity");
    }
    const restoreStartedAt = Date.now();
    let target: ReturnType<typeof verifyManagedAssetSnapshot>;
    try {
      target = verifyManagedAssetSnapshot(storageStore.backupArtifactDirectory(), snapshot.identity);
    } catch (error) {
      operationsObservability.recordRecovery("restore", "failed", Date.now() - restoreStartedAt);
      return snapshotVerificationFailure(reply, error);
    }
    const release = beginRecovery();
    if (!release) return storageRecoveryBusy(reply);
    try {
      const result = await restorePairedBackup(storageStore, assetStorage, {
        backupFileName, target, uploadDir, adminUserId, reason: reason.value, expectedStateRevision: expectedStateRevision.value
      });
      const { status, backup, recoveryPoint, actionRequired, actionReasons, restoredAt, error } = result;
      operationsObservability.recordRecovery("restore", status === "failed" ? "failed" : "succeeded", Date.now() - restoreStartedAt);
      appendAudit(adminUserId, {
        action: "admin.storage.restore", targetType: "storage_backup", targetId: backupFileName,
        after: status === "failed" ? result : { status, backup, recoveryPoint, actionRequired, actionReasons, restoredAt, reason: result.reason, error }
      });
      store.save();
      if (status === "failed") return reply.code(result.rollback?.status === "failed" ? 500 : 409).send(result);
      return result;
    } finally {
      release();
    }
  });
}

function snapshotVerificationFailure(reply: FastifyReply, error: unknown) {
  return reply.code(409).send({
    status: "failed", checkedAt: nowIso(), error: `Paired managed-asset snapshot verification failed: ${errorMessage(error)}`,
    actionRequired: true, actionReasons: ["asset_snapshot_verification_failed"]
  });
}

interface AdminStorageBackupBody {
  reason?: unknown;
  requireAssetSnapshot?: unknown;
  assetSnapshot?: unknown;
}

interface AdminStorageRestoreDrillBody {
  backupFileName?: unknown;
  requireAssetSnapshot?: unknown;
  expectedAssetSnapshot?: unknown;
}

interface AdminStorageRestoreBody extends AdminStorageRestoreDrillBody {
  confirmFileName?: unknown;
  reason?: unknown;
  expectedStateRevision?: unknown;
}

function normalizeAdminStorageReason(value: unknown): { ok: true; value?: string } | { ok: false; error: string } {
  if (value === undefined) return { ok: true };
  if (typeof value !== "string") return { ok: false, error: "reason must be a string" };
  const reason = value.trim();
  if (reason.length > 160) return { ok: false, error: "reason must be at most 160 characters" };
  return { ok: true, ...(reason ? { value: reason } : {}) };
}

function normalizeOptionalBackupFileName(value: unknown): { ok: true; value?: string } | { ok: false; error: string } {
  if (value === undefined) return { ok: true };
  if (typeof value !== "string") return { ok: false, error: "backupFileName must be a string" };
  const fileName = value.trim();
  if (!fileName || fileName.length > 255 || basename(fileName) !== fileName || !fileName.endsWith(".sqlite")) {
    return { ok: false, error: "backupFileName must be a plain .sqlite filename no longer than 255 characters" };
  }
  return { ok: true, value: fileName };
}

function normalizeRestoreStateRevision(value: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value)) {
    return { ok: false, error: "expectedStateRevision must be the exact sha256 revision returned by storage operations" };
  }
  return { ok: true, value };
}

function snapshotOptions(
  required: unknown, value: unknown, activeProvider: AssetSnapshotProvider
): { ok: true; required: boolean; identity?: AssetSnapshotIdentity } | { ok: false; error: string } {
  if (required !== undefined && typeof required !== "boolean") return { ok: false, error: "requireAssetSnapshot must be a boolean" };
  if (value === undefined) return { ok: true, required: required === true };
  if (!isRecord(value)) return { ok: false, error: "Asset snapshot identity must be an object" };
  const keys = Object.keys(value);
  if (keys.some((key) => key !== "provider" && key !== "snapshotId" && key !== "createdAt")) {
    return { ok: false, error: "Asset snapshot identity contains unsupported fields" };
  }
  if (value.provider !== "local" && value.provider !== "s3") return { ok: false, error: "Asset snapshot provider must be local or s3" };
  if (value.provider !== activeProvider) return { ok: false, error: "Asset snapshot provider must exactly match the active asset provider" };
  if (typeof value.snapshotId !== "string" || value.snapshotId !== value.snapshotId.trim() || value.snapshotId.length < 1 || value.snapshotId.length > 200 || /[\u0000-\u001f\u007f]/.test(value.snapshotId)) {
    return { ok: false, error: "Asset snapshot ID must be 1 to 200 visible characters without surrounding whitespace" };
  }
  if (typeof value.createdAt !== "string" || value.createdAt.length > 40) return { ok: false, error: "Asset snapshot createdAt must be a canonical ISO timestamp" };
  const timestamp = Date.parse(value.createdAt);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== value.createdAt) {
    return { ok: false, error: "Asset snapshot createdAt must be a canonical ISO timestamp" };
  }
  return { ok: true, required: required === true, identity: { provider: value.provider, snapshotId: value.snapshotId, createdAt: value.createdAt } };
}

function storageOperationsForStore(store: StateStore, scheduledBackups?: StorageBackupSchedulerStatus) {
  const storageStore = asRecoveryStore(store);
  if (storageStore) {
    return { ...storageStore.storageOperations(), ...(scheduledBackups ? { scheduledBackups } : {}) };
  }
  return { provider: "non-sqlite-state-store", supported: false, actionRequired: true, actionReasons: ["sqlite_store_required"], ...(scheduledBackups ? { scheduledBackups } : {}), remediation: "Use the SQLite-backed state store for v1 storage operations, backups, and restore drills." };
}
