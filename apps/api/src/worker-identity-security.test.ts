import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiProvider } from "@open-tabletop/ai-core";
import { createTimestamped, makeArchive } from "@open-tabletop/core";
import { buildApp } from "./app.js";
import { restoreStateRevision, SqliteStateStore } from "./sqlite-store.js";
import { LocalAssetStorage } from "./asset-storage.js";
import { readWorkerExport, saveWorkerExport, workerExportCleanup } from "./worker-export.js";
import { MemoryStateStore } from "./store.js";
import {
  activeWorkerLeaseError,
  authenticateWorkerPrincipal,
  expectedWorkerDispatch,
  workerDispatchMatches,
  workerIdentityRuntimePosture,
  workerIdempotencyAuthorizationHash,
  workerLeaseRevisionFromHeaders,
  type WorkerPrincipal,
} from "./worker-identity.js";
import type { WorkerJobRecord } from "@open-tabletop/core";

const envKeys = [
  "NODE_ENV",
  "OTTE_ADMIN_USER_IDS",
  "OTTE_WORKER_PROFILE_ENABLED",
  "OTTE_WORKER_TOKEN_HASHES",
  "OTTE_ASSET_URL_SIGNING_SECRET",
] as const;
const originalEnv = Object.fromEntries(
  envKeys.map((key) => [key, process.env[key]]),
) as Record<(typeof envKeys)[number], string | undefined>;

afterEach(() => {
  for (const key of envKeys) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function workerHash(token: string): string {
  return `sha256:${createHash("sha256").update(token).digest("hex")}`;
}

function configureWorker(token = "worker-secret", workerId = "worker-a"): void {
  process.env.OTTE_ADMIN_USER_IDS = "usr_demo_gm";
  process.env.OTTE_WORKER_PROFILE_ENABLED = "true";
  process.env.OTTE_WORKER_TOKEN_HASHES = `${workerId}=${workerHash(token)}`;
}

function workerHeaders(
  token = "worker-secret",
  workerId = "worker-a",
  jobId?: string,
): Record<string, string> {
  return {
    authorization: `Worker ${token}`,
    "x-otte-worker-id": workerId,
    ...(jobId
      ? {
          "x-otte-worker-job-id": jobId,
          "x-otte-worker-lease-revision": "1",
          "idempotency-key": `worker-${jobId}`,
        }
      : {}),
  };
}

function job(overrides: Partial<WorkerJobRecord> = {}): WorkerJobRecord {
  const now = new Date().toISOString();
  return {
    id: "job-a",
    type: "campaign.export",
    status: "running",
    payload: { campaignId: "camp_demo" },
    attempts: 1,
    maxAttempts: 3,
    queuedAt: now,
    startedAt: now,
    leasedBy: "worker-a",
    leaseRequestId: "lease-request-a",
    leaseRequestHash: "lease-request-hash-a",
    leaseRevision: 1,
    leaseExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    lastHeartbeatAt: now,
    createdByUserId: "usr_demo_gm",
    logs: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function testStorageBackupSummary(fileName: string) {
  return {
    fileName,
    sizeBytes: 128,
    createdAt: new Date().toISOString(),
    recoveryPoint: {
      manifestFileName: `${fileName}.recovery.json`,
      manifestStatus: "present" as const,
      paired: true,
      actionRequired: false,
      actionReasons: [] as string[],
    },
  };
}

class WorkerSecurityTestStore extends MemoryStateStore {
  private backupDirectory?: string;

  backupArtifactDirectory() {
    this.backupDirectory ??= mkdtempSync(
      join(tmpdir(), "otte-worker-security-backup-"),
    );
    return this.backupDirectory;
  }

  cleanupBackupDirectory() {
    if (!this.backupDirectory) return;
    rmSync(this.backupDirectory, { recursive: true, force: true });
    this.backupDirectory = undefined;
  }

  readiness() {
    return { ok: true };
  }

  storageOperations() {
    return {
      provider: "test-sqlite",
      supported: true,
      actionRequired: false,
      actionReasons: [] as string[],
      restoreStateRevision: restoreStateRevision(this.state),
    };
  }

  createBackup(options?: { reason?: string }) {
    const backup = testStorageBackupSummary("worker-test.sqlite");
    return {
      status: "created",
      ...backup,
      reason: options?.reason,
    };
  }

  runRestoreDrill(options?: { backupFileName?: string }) {
    return {
      status: "passed",
      checkedAt: new Date().toISOString(),
      backup: testStorageBackupSummary(
        options?.backupFileName ?? "worker-test.sqlite",
      ),
      actionRequired: false,
      actionReasons: [] as string[],
    };
  }

  restoreBackup(options: { backupFileName: string; reason?: string }) {
    return {
      status: "passed",
      checkedAt: new Date().toISOString(),
      restoredAt: new Date().toISOString(),
      backup: testStorageBackupSummary(options.backupFileName),
      reason: options.reason,
      actionRequired: false,
      actionReasons: [] as string[],
    };
  }
}

const workerTestAiProvider: AiProvider = {
  id: "worker-test-ai",
  label: "Worker security test provider",
  async *stream() {
    yield {
      type: "message.completed" as const,
      content: JSON.stringify({
        playerRecap: "The party secured the vault.",
        gmRecap: "The vault remains unstable.",
        timelineEvents: [],
        unresolvedHooks: [],
        prepSuggestions: [],
      }),
    };
  },
};

describe("scoped worker identity", () => {
  it("supports safe rotation with multiple hashes for one stable identity and rejects identity confusion", () => {
    process.env.OTTE_WORKER_TOKEN_HASHES = [
      `worker-a=${workerHash("new-secret")}`,
      `worker-a=${workerHash("old-secret")}`,
      `worker-b=${workerHash("other-secret")}`,
    ].join(",");

    expect(authenticateWorkerPrincipal(workerHeaders("new-secret"))).toEqual({
      ok: true,
      principal: { workerId: "worker-a" },
    });
    expect(authenticateWorkerPrincipal(workerHeaders("old-secret"))).toEqual({
      ok: true,
      principal: { workerId: "worker-a" },
    });
    expect(
      authenticateWorkerPrincipal(workerHeaders("new-secret", "worker-b")),
    ).toMatchObject({ ok: false, statusCode: 403 });
    expect(
      authenticateWorkerPrincipal(workerHeaders("unknown-secret")),
    ).toMatchObject({ ok: false, statusCode: 403 });
    expect(JSON.stringify(workerIdentityRuntimePosture())).not.toMatch(
      /new-secret|old-secret|other-secret|sha256:[a-f0-9]{64}/,
    );
  });

  it("requires an active exact lease and exact operation/resource binding", () => {
    configureWorker();
    const principal: WorkerPrincipal = { workerId: "worker-a" };
    const active = job();
    expect(
      activeWorkerLeaseError(active, principal, active.id, 1),
    ).toBeUndefined();
    expect(activeWorkerLeaseError(active, principal, undefined)).toBeDefined();
    expect(
      activeWorkerLeaseError(active, principal, active.id, undefined),
    ).toBeDefined();
    expect(
      activeWorkerLeaseError(active, principal, active.id, 2),
    ).toBeDefined();
    expect(
      activeWorkerLeaseError(active, { workerId: "worker-b" }, active.id, 1),
    ).toBeDefined();
    expect(
      activeWorkerLeaseError(
        { ...active, leaseExpiresAt: new Date(Date.now() - 1).toISOString() },
        principal,
        active.id,
        1,
      ),
    ).toBeDefined();
    expect(
      activeWorkerLeaseError(
        { ...active, status: "cancelled" },
        principal,
        active.id,
        1,
      ),
    ).toBeDefined();
    expect(
      workerLeaseRevisionFromHeaders({ "x-otte-worker-lease-revision": "1" }),
    ).toBe(1);
    expect(
      workerLeaseRevisionFromHeaders({ "x-otte-worker-lease-revision": "1.5" }),
    ).toBeUndefined();
    expect(
      workerIdempotencyAuthorizationHash(
        workerHeaders("worker-secret", "worker-a"),
      ),
    ).toMatchObject({
      workerId: "worker-a",
      authorizationHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(
      workerDispatchMatches(active, {
        method: "GET",
        path: "/api/v1/campaigns/camp_demo/export",
      }),
    ).toBe(true);
    expect(
      workerDispatchMatches(active, {
        method: "GET",
        path: "/api/v1/campaigns/camp_other/export",
      }),
    ).toBe(false);
    expect(
      workerDispatchMatches(active, {
        method: "POST",
        path: "/api/v1/campaigns/camp_demo/export",
        body: {},
      }),
    ).toBe(false);
  });

  it("defines an exact request for every supported dispatch class", () => {
    const importRevision = "2026-07-14T12:00:00.000Z";
    const jobs = [
      job({
        id: "export",
        type: "campaign.export",
        payload: { campaignId: "camp_demo" },
      }),
      job({
        id: "import",
        type: "campaign.import",
        payload: {
          archive: { format: "ottx" },
          mode: "upsert",
          expectedUpdatedAt: importRevision,
        },
      }),
      job({
        id: "migrate",
        type: "asset.storage.migrate",
        payload: {
          campaignId: "camp_demo",
          dryRun: false,
          expectedTargetSetHash: `sha256:${"a".repeat(64)}`,
        },
      }),
      job({
        id: "cleanup",
        type: "asset.storage.cleanup",
        payload: {
          campaignId: "camp_demo",
          dryRun: false,
          expectedTargetSetHash: `sha256:${"b".repeat(64)}`,
          includeExpired: true,
        },
      }),
      job({
        id: "backup",
        type: "storage.backup",
        payload: { reason: "scheduled" },
      }),
      job({
        id: "drill",
        type: "storage.restoreDrill",
        payload: { backupFileName: "backup.sqlite" },
      }),
      job({
        id: "memory",
        type: "ai.memory.extract",
        payload: {
          campaignId: "camp_demo",
          sourceText: "Fact",
          expectedUpdatedAt: importRevision,
        },
      }),
      job({
        id: "recap",
        type: "ai.session.recap",
        payload: {
          campaignId: "camp_demo",
          transcript: "Transcript",
          expectedUpdatedAt: importRevision,
        },
      }),
      job({
        id: "report",
        type: "report.bundle",
        payload: { campaignId: "camp_demo" },
      }),
    ];
    expect(jobs.map(expectedWorkerDispatch)).toEqual([
      { method: "GET", path: "/api/v1/campaigns/camp_demo/export" },
      {
        method: "POST",
        path: "/api/v1/import/campaign",
        body: {
          archive: { format: "ottx" },
          mode: "upsert",
          expectedUpdatedAt: importRevision,
        },
      },
      {
        method: "POST",
        path: "/api/v1/admin/assets/migrate",
        body: {
          campaignId: "camp_demo",
          dryRun: false,
          expectedTargetSetHash: `sha256:${"a".repeat(64)}`,
        },
      },
      {
        method: "POST",
        path: "/api/v1/admin/assets/cleanup",
        body: {
          campaignId: "camp_demo",
          dryRun: false,
          expectedTargetSetHash: `sha256:${"b".repeat(64)}`,
          includeExpired: true,
        },
      },
      {
        method: "POST",
        path: "/api/v1/admin/storage/backup",
        body: { reason: "scheduled" },
      },
      {
        method: "POST",
        path: "/api/v1/admin/storage/restore-drill",
        body: { backupFileName: "backup.sqlite" },
      },
      {
        method: "POST",
        path: "/api/v1/campaigns/camp_demo/ai/memory/extract",
        body: { sourceText: "Fact", expectedUpdatedAt: importRevision },
      },
      {
        method: "POST",
        path: "/api/v1/campaigns/camp_demo/ai/session-recap",
        body: { transcript: "Transcript", expectedUpdatedAt: importRevision },
      },
      {
        method: "GET",
        path: "/api/v1/campaigns/camp_demo/dogfood-report-bundle",
      },
    ]);
    expect(
      expectedWorkerDispatch(
        job({
          id: "invalid-asset-plan",
          type: "asset.storage.cleanup",
          payload: { dryRun: false, expectedTargetSetHash: "invalid" },
        }),
      ),
    ).toBeUndefined();
    expect(
      expectedWorkerDispatch(
        job({
          id: "missing-import-revision",
          type: "campaign.import",
          payload: { archive: { format: "ottx" }, mode: "upsert" },
        }),
      ),
    ).toBeUndefined();
    expect(
      expectedWorkerDispatch(
        job({
          id: "invalid-import-revision",
          type: "campaign.import",
          payload: {
            archive: { format: "ottx" },
            mode: "upsert",
            expectedUpdatedAt: "not-a-date",
          },
        }),
      ),
    ).toBeUndefined();
  });

  it("accepts each supported dispatch handler only under its matching active lease", async () => {
    configureWorker();
    const store = new WorkerSecurityTestStore();
    const archive = makeArchive(store.state, "camp_demo");
    const importRevision = store.state.campaigns.find(
      (campaign) => campaign.id === "camp_demo",
    )!.updatedAt;
    const jobs = [
      job({
        id: "dispatch-export",
        type: "campaign.export",
        payload: { campaignId: "camp_demo" },
      }),
      job({
        id: "dispatch-import",
        type: "campaign.import",
        payload: {
          archive,
          mode: "upsert",
          expectedUpdatedAt: importRevision,
        },
      }),
      job({
        id: "dispatch-migrate",
        type: "asset.storage.migrate",
        payload: { campaignId: "camp_demo", dryRun: true },
      }),
      job({
        id: "dispatch-cleanup",
        type: "asset.storage.cleanup",
        payload: { campaignId: "camp_demo", dryRun: true },
      }),
      job({
        id: "dispatch-backup",
        type: "storage.backup",
        payload: { reason: "worker test" },
      }),
      job({
        id: "dispatch-drill",
        type: "storage.restoreDrill",
        payload: { backupFileName: "worker-test.sqlite" },
      }),
      job({
        id: "dispatch-memory",
        type: "ai.memory.extract",
        payload: {
          campaignId: "camp_demo",
          sourceText: "The vault opened.",
          expectedUpdatedAt: importRevision,
        },
      }),
      job({
        id: "dispatch-recap",
        type: "ai.session.recap",
        payload: {
          campaignId: "camp_demo",
          transcript: "The party secured the vault.",
          expectedUpdatedAt: importRevision,
        },
      }),
      job({
        id: "dispatch-report",
        type: "report.bundle",
        payload: { campaignId: "camp_demo" },
      }),
    ];
    store.state.jobs.push(...jobs);
    const app = await buildApp({ store, aiProvider: workerTestAiProvider });
    try {
      // Import deliberately runs last because it advances the campaign revision;
      // the independently queued AI jobs were fenced against the pre-import state.
      const dispatchOrder = [
        ...jobs.filter((workerJob) => workerJob.type !== "campaign.import"),
        ...jobs.filter((workerJob) => workerJob.type === "campaign.import"),
      ];
      for (const workerJob of dispatchOrder) {
        const expected = expectedWorkerDispatch(workerJob)!;
        const response =
          expected.body === undefined
            ? await app.inject({
                method: expected.method,
                url: expected.path,
                headers: workerHeaders(
                  "worker-secret",
                  "worker-a",
                  workerJob.id,
                ),
              })
            : await app.inject({
                method: expected.method,
                url: expected.path,
                headers: workerHeaders(
                  "worker-secret",
                  "worker-a",
                  workerJob.id,
                ),
                payload: expected.body as Record<string, unknown>,
              });
        expect(
          response.statusCode,
          `${workerJob.type}: ${response.body}`,
        ).toBeLessThan(400);
      }
      expect(
        jobs.every((workerJob) =>
          Boolean(
            store.state.jobs.find((candidate) => candidate.id === workerJob.id)
              ?.dispatchStartedAt,
          ),
        ),
      ).toBe(true);
    } finally {
      await app.close();
      store.cleanupBackupDirectory();
    }
  });

  it("rejects campaign import jobs that cannot carry an exact revision fence", async () => {
    configureWorker();
    const store = new WorkerSecurityTestStore();
    const app = await buildApp({ store });
    const archive = makeArchive(store.state, "camp_demo");
    try {
      for (const [idempotencyKey, payload, expectedMessage] of [
        ["missing-import-job-revision", { archive, mode: "upsert" }, "expectedUpdatedAt"],
        [
          "invalid-import-job-revision",
          { archive, mode: "upsert", expectedUpdatedAt: "not-a-date" },
          "expectedUpdatedAt",
        ],
        [
          "inexact-import-job-payload",
          {
            archive,
            mode: "upsert",
            expectedUpdatedAt: store.state.campaigns[0]!.updatedAt,
            ignoredRevision: "must-not-be-silently-dropped",
          },
          "additional properties",
        ],
      ] as const) {
        const response = await app.inject({
          method: "POST",
          url: "/api/v1/admin/jobs",
          headers: {
            "x-user-id": "usr_demo_gm",
            "idempotency-key": idempotencyKey,
          },
          payload: { type: "campaign.import", payload },
        });
        expect(response.statusCode, response.body).toBe(400);
        expect(response.json().message).toContain(expectedMessage);
      }

      const expectedUpdatedAt = store.state.campaigns[0]!.updatedAt;
      const accepted = await app.inject({
        method: "POST",
        url: "/api/v1/admin/jobs",
        headers: {
          "x-user-id": "usr_demo_gm",
          "idempotency-key": "valid-import-job-revision",
        },
        payload: {
          type: "campaign.import",
          payload: { archive, mode: "upsert", expectedUpdatedAt },
        },
      });
      expect(accepted.statusCode, accepted.body).toBe(201);
      expect(store.state.jobs.at(-1)?.payload).toEqual({
        archive,
        mode: "upsert",
        expectedUpdatedAt,
      });
    } finally {
      await app.close();
    }
  });

  it("cannot use a worker token as a user, plugin operator, server admin, or arbitrary campaign reader", async () => {
    configureWorker();
    const app = await buildApp({ store: new MemoryStateStore() });
    try {
      for (const url of [
        "/api/v1/admin/users",
        "/api/v1/admin/plugins/operations",
        "/api/v1/campaigns/camp_demo/snapshot",
        "/api/v1/admin/jobs",
      ]) {
        const response = await app.inject({
          method: "GET",
          url,
          headers: workerHeaders(),
        });
        expect(response.statusCode, url).toBeGreaterThanOrEqual(401);
      }
    } finally {
      await app.close();
    }
  });

  it("leases, heartbeats, dispatches, and completes one job without exposing the token", async () => {
    const secret = "worker-secret-that-must-never-be-logged";
    configureWorker(secret);
    const logLines: string[] = [];
    const store = new MemoryStateStore();
    const app = await buildApp({
      store,
      requestLogStream: {
        write(message) {
          logLines.push(message);
        },
      },
    });
    try {
      const created = await app.inject({
        method: "POST",
        url: "/api/v1/admin/jobs",
        headers: {
          "x-user-id": "usr_demo_gm",
          "idempotency-key": "worker-security-create",
        },
        payload: {
          type: "campaign.export",
          payload: { campaignId: "camp_demo" },
        },
      });
      expect(created.statusCode).toBe(201);
      const jobId = created.json().id as string;

      const leased = await app.inject({
        method: "POST",
        url: "/api/v1/admin/jobs/lease",
        headers: {
          ...workerHeaders(secret),
          "idempotency-key": "worker-security-lease",
        },
        payload: {
          workerId: "worker-a",
          leaseSeconds: 30,
          leaseRequestId: "worker-security-lease",
        },
      });
      expect(leased.statusCode).toBe(200);
      expect(leased.json()).toMatchObject({
        id: jobId,
        leasedBy: "worker-a",
        status: "running",
      });
      const leaseRevision = leased.json().leaseRevision as number;

      const heartbeat = await app.inject({
        method: "POST",
        url: `/api/v1/admin/jobs/${jobId}/heartbeat`,
        headers: {
          ...workerHeaders(secret, "worker-a", jobId),
          "x-otte-worker-lease-revision": String(leaseRevision),
          "idempotency-key": "worker-security-heartbeat",
        },
        payload: {
          workerId: "worker-a",
          leaseRevision,
          leaseSeconds: 30,
          progress: { percent: 10 },
        },
      });
      expect(heartbeat.statusCode).toBe(200);

      const dispatched = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_demo/export",
        headers: {
          ...workerHeaders(secret, "worker-a", jobId),
          "x-otte-worker-lease-revision": String(leaseRevision),
        },
      });
      expect(dispatched.statusCode).toBe(200);
      expect(
        store.state.jobs.find((candidate) => candidate.id === jobId)
          ?.dispatchStartedAt,
      ).toBeDefined();

      const completed = await app.inject({
        method: "PATCH",
        url: `/api/v1/admin/jobs/${jobId}`,
        headers: {
          ...workerHeaders(secret, "worker-a", jobId),
          "x-otte-worker-lease-revision": String(leaseRevision),
          "idempotency-key": "worker-security-settle",
        },
        payload: {
          leaseRevision,
          status: "succeeded",
          output: { format: "ottx" },
        },
      });
      expect(completed.statusCode).toBe(200);
      expect(completed.json()).toMatchObject({
        id: jobId,
        status: "succeeded",
      });

      const serializedState = JSON.stringify(store.state);
      expect(serializedState).not.toContain(secret);
      expect(logLines.join("\n")).not.toContain(secret);
      expect(
        store.state.auditLogs.filter(
          (audit) => audit.actorType === "system" && audit.targetId === jobId,
        ).length,
      ).toBeGreaterThanOrEqual(4);
    } finally {
      await app.close();
    }
  });

  it("can reopen an export after restart and refuses a receipt that expires during a read", async () => {
    const root = mkdtempSync(join(tmpdir(), "export-restart-"));
    const path = join(root, "table.sqlite");
    const storage = new LocalAssetStorage(join(root, "assets"));
    let store = new SqliteStateStore(path, { seedDemo: true });
    try {
      const current = job();
      store.state.jobs.push(current);
      const archive = makeArchive(store.state, "camp_demo");
      const saved = await saveWorkerExport(store, storage, current.id, 1, archive, async (operation) => operation());
      expect(saved).toMatchObject({ format: "ottx" });
      current.status = "succeeded";
      store.save();
      store.flush();
      store.close();
      store = new SqliteStateStore(path, { seedDemo: false });
      const load = () => readWorkerExport(store, storage, current.id, "camp_demo", "usr_demo_gm");
      expect(await load()).toEqual(JSON.parse(JSON.stringify(archive)));
      const read = storage.read.bind(storage);
      vi.spyOn(storage, "read").mockImplementationOnce(async asset => {
        const bytes = await read(asset);
        store.state.jobs.find(entry => entry.id === current.id)!.exportArtifacts![0]!.expiresAt = new Date(0).toISOString();
        return bytes;
      });
      expect(await load()).toBeUndefined();
    } finally {
      store.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each(["migrate", "cleanup"] as const)("keeps %s ownership per asset while a worker and other tables write", async (kind) => {
    configureWorker();
    const store = new MemoryStateStore();
    const now = new Date(0).toISOString();
    const map = createTimestamped("asset", {
      id: "test_painting", campaignId: "camp_demo", name: "Painting", url: "/api/v1/assets/test_painting/blob",
      mimeType: "image/png", storage: { provider: "local" as const, key: "original" }, sizeBytes: 3,
      ...(kind === "cleanup" && { lifecycle: { status: "deleted" as const, updatedAt: now } }),
    });
    store.state.assets.push(map);
    function deferred() {
      let resolve!: () => void;
      const promise = new Promise<void>((done) => { resolve = done; });
      return { promise, resolve };
    }
    const entered = deferred();
    const wait = deferred();
    const assetStorage = new LocalAssetStorage(tmpdir());
    vi.spyOn(assetStorage, "read").mockResolvedValue(Buffer.from("png"));
    const put = vi.spyOn(assetStorage, "put").mockImplementation(async () => {
      entered.resolve(); await wait.promise;
      return { provider: "local", key: "migrated" };
    });
    const remove = vi.spyOn(assetStorage, "delete").mockImplementation(async () => {
      entered.resolve(); await wait.promise; return true;
    });
    const app = await buildApp({ store, assetStorage });
    const url = "/api/v1/admin/assets/" + kind;
    const gm = (key: string) => ({ "x-user-id": "usr_demo_gm", "idempotency-key": key });
    const options = { assetIds: [map.id], ...(kind === "migrate" && { overwrite: true }) };
    try {
      const preview = await app.inject({ method: "POST", url, headers: gm("preview-plan"), payload: { ...options, dryRun: true } });
      expect(preview.statusCode, preview.body).toBe(200);
      const payload = { ...options, dryRun: false, expectedTargetSetHash: preview.json().targetSetHash };
      const item = job({ type: kind === "migrate" ? "asset.storage.migrate" : "asset.storage.cleanup", payload });
      store.state.jobs.push(item);
      store.save();
      store.flush();
      const headers = workerHeaders("worker-secret", "worker-a", item.id);
      const task = app.inject({ method: "POST", url, headers, payload }).then((response) => response);
      await Promise.race([entered.promise, task.then((response) => { throw new Error(response.body.slice(0, 250)); })]);
      expect(store.state.assets[0]?.storage?.key).toBe("original");
      const beat = await app.inject({ method: "POST", url: "/api/v1/admin/jobs/" + item.id + "/heartbeat",
        headers: { ...headers, "idempotency-key": "heartbeat-during-storage" },
        payload: { workerId: "worker-a", leaseRevision: 1, leaseSeconds: 30 } });
      expect(beat.statusCode, beat.body).toBe(200);
      const edit = await app.inject({ method: "PATCH", url: "/api/v1/assets/" + map.id + "/lifecycle",
        headers: gm("restore-while-busy"), payload: { status: "active", expectedUpdatedAt: map.updatedAt } });
      expect(edit.statusCode, edit.body).toBe(409);
      const scene = store.state.scenes[0]!;
      const write = await app.inject({ method: "PATCH", url: "/api/v1/scenes/" + scene.id, headers: gm("while-busy"),
        payload: { name: "Other edit", expectedUpdatedAt: scene.updatedAt } });
      expect(write.statusCode, write.body.slice(0, 100)).toBe(200);
      wait.resolve();
      const result = await task;
      expect(result.statusCode, result.body).toBe(200);
      store.restoreDurableState();
      expect(store.state.scenes[0]?.name).toBe("Other edit");
      if (kind === "migrate") expect(store.state.assets[0]?.storage?.key).toBe("migrated");
      else expect(store.state.assets[0]?.lifecycle?.storageDeletedAt).toBeTruthy();
      expect(kind === "migrate" ? put : remove).toHaveBeenCalledTimes(1);
    } finally { wait.resolve(); await app.close(); }
  });

  it.each(["worker", "admin"] as const)("stops a migration if %s authorization lapses during verification", async (caller) => {
    configureWorker();
    const store = new MemoryStateStore();
    const map = createTimestamped("asset", {
      id: "test_map", campaignId: "camp_demo", name: "Painting", url: "/api/v1/assets/test_map/blob",
      mimeType: "image/png", storage: { provider: "local" as const, key: "original" }, sizeBytes: 3,
    });
    store.state.assets.push(map);
    const assetStorage = new LocalAssetStorage(tmpdir());
    const read = vi.spyOn(assetStorage, "read").mockResolvedValue(Buffer.from("png"));
    const put = vi.spyOn(assetStorage, "put").mockResolvedValue({ provider: "local", key: "unpublished" });
    const app = await buildApp({ store, assetStorage });
    const url = "/api/v1/admin/assets/migrate";
    const gm = { "x-user-id": "usr_demo_gm", "idempotency-key": "preview-migration" };
    try {
      const preview = await app.inject({ method: "POST", url, headers: gm, payload: { overwrite: true, dryRun: true } });
      const payload = { overwrite: true, dryRun: false, expectedTargetSetHash: preview.json().targetSetHash };
      const item = job({ type: "asset.storage.migrate", payload });
      store.state.jobs.push(item);
      store.save();
      store.flush();
      read.mockImplementationOnce(async () => {
        if (caller === "worker") item.leaseExpiresAt = new Date(0).toISOString();
        else process.env.OTTE_ADMIN_USER_IDS = "someone_else";
        return Buffer.from("png");
      });
      const headers = caller === "worker" ? workerHeaders("worker-secret", "worker-a", item.id) : { ...gm, "idempotency-key": "migration" };
      const result = await app.inject({ method: "POST", url, headers, payload });
      expect(result.statusCode, result.body).toBe(403);
      expect(put).not.toHaveBeenCalled();
      expect(store.state.assets[0]?.storage?.key).toBe("original");
    } finally { await app.close(); }
  });

  it("rolls back a failed export reference commit and removes the unowned file", async () => {
    configureWorker();
    const store = new MemoryStateStore();
    store.state.jobs.push(job());
    store.save();
    store.flush();
    const assetStorage = new LocalAssetStorage(tmpdir());
    vi.spyOn(assetStorage, "put").mockResolvedValue({ provider: "local", key: "test-receipt" });
    const remove = vi.spyOn(assetStorage, "delete").mockResolvedValue(true);
    const app = await buildApp({ store, assetStorage });
    try {
      const flush = store.flush.bind(store);
      vi.spyOn(store, "flush").mockImplementation(() => {
        if (store.state.jobs[0]?.exportArtifacts?.length) throw new Error("cannot persist export");
        flush();
      });
      const response = await app.inject({
        method: "GET", url: "/api/v1/campaigns/camp_demo/export",
        headers: { ...workerHeaders("worker-secret", "worker-a", "job-a"), "x-otte-export-delivery": "artifact" },
      });
      expect(response.statusCode).toBeGreaterThanOrEqual(500);
      expect(store.state.jobs[0]?.exportArtifacts).toBeUndefined();
      expect(remove).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });

  it("allows writes while cleanup waits on storage and updates the latest jobs after rollback", async () => {
    configureWorker();
    const store = new MemoryStateStore();
    store.state.jobs.push(job({ status: "succeeded", exportArtifacts: [{
      leaseRevision: 1, expiresAt: new Date(0).toISOString(),
      asset: createTimestamped("export", {
        campaignId: "camp_demo", name: "expired", sizeBytes: 1, url: "",
        mimeType: "application/json", storage: { provider: "local" as const, key: "test-expired" },
      }),
    }] }));
    store.save();
    store.flush();
    const assetStorage = new LocalAssetStorage(tmpdir());
    let release!: () => void;
    const stalled = new Promise<void>((resolve) => { release = resolve; });
    const remove = vi.spyOn(assetStorage, "delete").mockImplementation(async () => { await stalled; return true; });
    const app = await buildApp({ store, assetStorage });
    const poll = (id: string) => app.inject({
      method: "POST", url: "/api/v1/admin/jobs/lease",
      headers: { ...workerHeaders(), "idempotency-key": id },
      payload: { workerId: "worker-a", leaseSeconds: 30, leaseRequestId: id },
    });
    try {
      expect((await poll("first")).statusCode).toBe(204);
      await vi.waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
      expect((await poll("second")).statusCode).toBe(204);
      store.restoreDurableState();
      expect(store.state.jobs[0]?.exportArtifacts).toHaveLength(1);
      release();
      await vi.waitFor(() => expect(store.state.jobs[0]?.exportArtifacts).toBeUndefined());
      store.restoreDurableState();
      expect(store.state.jobs[0]?.exportArtifacts).toBeUndefined();
    } finally {
      release();
      await app.close();
    }
  });

  it("continues expired export cleanup after eight failed deletes, then retries them", async () => {
    const storage = new LocalAssetStorage(tmpdir());
    const remove = vi.spyOn(storage, "delete").mockImplementation(async asset => {
      if (asset.name === "blocked") throw new Error("Storage unavailable");
      return true;
    });
    const jobs = Array.from({ length: 9 }, (_, index) => job({
      id: "job-" + index, status: "succeeded", exportArtifacts: [{
        leaseRevision: 1, expiresAt: new Date(0).toISOString(),
        asset: createTimestamped("export", {
          campaignId: "camp_demo", name: index < 8 ? "blocked" : "ready", sizeBytes: 1, url: "",
          mimeType: "application/json", storage: { provider: "local" as const, key: "file-" + index },
        }),
      }],
    }));
    const select = workerExportCleanup(storage);
    const cleanup = async (current: WorkerJobRecord[], now: number) => {
      let changed = false;
      await select(current, now)?.(async (remove) => { changed = remove(current); });
      return changed;
    };
    expect(await cleanup(jobs, 1)).toBe(false);
    expect(await cleanup(jobs, 2)).toBe(false);
    expect(remove).toHaveBeenCalledTimes(8);
    expect(await cleanup(jobs, 60_001)).toBe(true);
    expect(jobs[8]!.exportArtifacts).toBeUndefined();
    expect(jobs.filter(entry => entry.exportArtifacts)).toHaveLength(8);
    remove.mockResolvedValue(true);
    expect(await cleanup(jobs, 120_001)).toBe(true);
    expect(jobs.some(entry => entry.exportArtifacts)).toBe(false);
  });

  it.each([4, 400_000])("delivers a private, expiring export receipt for %i multibyte characters", async count => {
    configureWorker();
    const store = new MemoryStateStore();
    const uploadDir = mkdtempSync(join(tmpdir(), "worker-export-"));
    const description = "🎲".repeat(count);
    const campaign = store.state.campaigns.find(entry => entry.id === "camp_demo")!;
    campaign.description = description;
    store.state.jobs.push(job());
    const app = await buildApp({ store, uploadDir });
    const headers = workerHeaders("worker-secret", "worker-a", "job-a");
    const download = (url: string, user = "usr_demo_gm") =>
      app.inject({ method: "GET", url, headers: { "x-user-id": user } });
    try {
      const dispatch = await app.inject({
        method: "GET", url: "/api/v1/campaigns/camp_demo/export",
        headers: { ...headers, "x-otte-export-delivery": "artifact" },
      });
      expect(dispatch.statusCode).toBe(200);
      const receipt = dispatch.json();
      expect(receipt).toMatchObject({ format: "ottx", downloadPath: "/api/v1/campaigns/camp_demo/export?jobId=job-a" });
      expect(dispatch.rawPayload.length).toBeLessThan(512);
      expect((await download(receipt.downloadPath)).statusCode).toBe(404);
      const settle = () => app.inject({
        method: "PATCH", url: "/api/v1/admin/jobs/job-a",
        headers: { ...headers, "idempotency-key": "settle-export-a" },
        payload: { status: "succeeded", leaseRevision: 1, output: receipt },
      });
      const settled = await settle();
      expect(settled.statusCode).toBe(200);
      expect(settled.json()).not.toHaveProperty("exportArtifacts");
      expect((await settle()).statusCode).toBe(200);
      const completed = store.state.jobs.find(entry => entry.id === "job-a")!;
      expect(completed.exportArtifacts).toHaveLength(1);
      const asset = completed.exportArtifacts![0]!.asset;
      expect(store.state.assets.some(entry => entry.id === asset.id)).toBe(false);
      campaign.description = "Later changes";
      const opened = await download(receipt.downloadPath);
      expect(opened.statusCode).toBe(200);
      expect(opened.rawPayload.length).toBe(receipt.sizeBytes);
      expect(opened.json().data.campaigns[0].description).toBe(description);
      expect((await download(receipt.downloadPath, "usr_demo_player")).statusCode).not.toBe(200);
      completed.createdByUserId = "another-admin";
      expect((await download(receipt.downloadPath)).statusCode).toBe(404);
      completed.createdByUserId = "usr_demo_gm";
      completed.exportArtifacts![0]!.expiresAt = new Date(0).toISOString();
      expect((await download(receipt.downloadPath)).statusCode).toBe(404);
      await app.inject({
        method: "POST", url: "/api/v1/admin/jobs/lease",
        headers: { ...workerHeaders(), "idempotency-key": "cleanup-export" },
        payload: { workerId: "worker-a", leaseSeconds: 30, leaseRequestId: "cleanup-export" },
      });
      await vi.waitFor(() => expect(completed.exportArtifacts).toBeUndefined());
    } finally {
      await app.close();
      rmSync(uploadDir, { recursive: true, force: true });
    }
  });

  it("rejects missing, mismatched, expired, cancelled, replayed, cross-job, and cross-campaign execution", async () => {
    configureWorker();
    const store = new MemoryStateStore();
    store.state.jobs.push(
      job(),
      job({ id: "job-b", payload: { campaignId: "camp_other" } }),
    );
    const app = await buildApp({ store });
    try {
      const missingJob = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_demo/export",
        headers: workerHeaders(),
      });
      expect(missingJob.statusCode).toBe(403);

      const mismatchedWorker = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_demo/export",
        headers: workerHeaders("worker-secret", "worker-b", "job-a"),
      });
      expect(mismatchedWorker.statusCode).toBe(403);

      const crossJob = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_demo/export",
        headers: workerHeaders("worker-secret", "worker-a", "job-b"),
      });
      expect(crossJob.statusCode).toBe(403);

      const crossCampaign = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_other/export",
        headers: workerHeaders("worker-secret", "worker-a", "job-a"),
      });
      expect(crossCampaign.statusCode).toBe(403);

      store.state.jobs[0]!.leaseExpiresAt = new Date(
        Date.now() - 1000,
      ).toISOString();
      const expired = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_demo/export",
        headers: workerHeaders("worker-secret", "worker-a", "job-a"),
      });
      expect(expired.statusCode).toBe(403);

      store.state.jobs[0]!.leaseExpiresAt = new Date(
        Date.now() + 60_000,
      ).toISOString();
      store.state.jobs[0]!.status = "cancelled";
      const cancelled = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_demo/export",
        headers: workerHeaders("worker-secret", "worker-a", "job-a"),
      });
      expect(cancelled.statusCode).toBe(403);

      store.state.jobs[0]!.status = "running";
      const first = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_demo/export",
        headers: workerHeaders("worker-secret", "worker-a", "job-a"),
      });
      expect(first.statusCode).toBe(200);
      const replay = await app.inject({
        method: "GET",
        url: "/api/v1/campaigns/camp_demo/export",
        headers: workerHeaders("worker-secret", "worker-a", "job-a"),
      });
      expect(replay.statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });

  it("fails production readiness when the worker profile lacks valid principal hashes", async () => {
    process.env.NODE_ENV = "production";
    process.env.OTTE_WORKER_PROFILE_ENABLED = "true";
    process.env.OTTE_ASSET_URL_SIGNING_SECRET = "worker-readiness-test-secret";
    delete process.env.OTTE_WORKER_TOKEN_HASHES;
    let app: Awaited<ReturnType<typeof buildApp>> | undefined = await buildApp({
      store: new WorkerSecurityTestStore(),
    });
    try {
      const missing = await app.inject({
        method: "GET",
        url: "/api/v1/health",
      });
      expect(missing.statusCode).toBe(503);
      expect(missing.json()).toMatchObject({
        ok: false,
        error: "worker_principal_configuration_invalid",
      });

      process.env.OTTE_WORKER_TOKEN_HASHES =
        "worker-a=plaintext-is-not-accepted";
      const invalid = await app.inject({
        method: "GET",
        url: "/api/v1/health",
      });
      expect(invalid.statusCode).toBe(503);
      expect(invalid.json().workerPrincipals).toMatchObject({
        invalidEntryCount: 1,
        invalidInProduction: true,
      });

      process.env.OTTE_WORKER_TOKEN_HASHES = `worker-a=${workerHash("ready-secret")}`;
      await app.close();
      app = await buildApp({ store: new WorkerSecurityTestStore() });
      const ready = await app.inject({ method: "GET", url: "/api/v1/health" });
      expect(ready.statusCode).toBe(200);
      expect(ready.json()).toMatchObject({ ok: true });
    } finally {
      await app?.close();
    }
  });

  it("surfaces missing production worker principals in auth operations without secret material", async () => {
    process.env.NODE_ENV = "production";
    process.env.OTTE_ADMIN_USER_IDS = "usr_demo_gm";
    process.env.OTTE_WORKER_PROFILE_ENABLED = "true";
    delete process.env.OTTE_WORKER_TOKEN_HASHES;
    const adminToken = "admin-session-for-worker-posture-test";
    const now = new Date().toISOString();
    const store = new MemoryStateStore();
    store.state.sessions.push({
      id: "sess-worker-posture",
      userId: "usr_demo_gm",
      tokenHash: workerHash(adminToken),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    });
    const app = await buildApp({ store });
    try {
      const response = await app.inject({
        method: "GET",
        url: "/api/v1/admin/auth/operations",
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        actionRequired: true,
        runtime: {
          workerPrincipals: {
            profileEnabled: true,
            configured: false,
            missingInProduction: true,
          },
        },
      });
      expect(response.json().actionReasons).toContain(
        "worker_principal_unconfigured_in_production",
      );
      expect(response.json().remediationQueue).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "configure_worker_principals" }),
        ]),
      );
      expect(response.body).not.toContain(adminToken);
    } finally {
      await app.close();
    }
  });
});
