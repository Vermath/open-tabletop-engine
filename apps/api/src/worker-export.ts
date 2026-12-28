import { createHash } from "node:crypto";
import { createTimestamped, type CampaignArchive, type MapAsset, type WorkerJobRecord } from "@open-tabletop/core";
import type { AssetStorage } from "./asset-storage.js";
import type { StateStore } from "./store.js";

const exportLifetimeMs = 24 * 60 * 60 * 1000;

function checksum(data: Buffer) {
  return createHash("sha256").update(data).digest("hex");
}

// Only server-generated references are authoritative. Neither the worker's
// output nor a campaign's asset catalogue grants access to these files.
export async function saveWorkerExport(
  store: StateStore,
  storage: AssetStorage,
  jobId: string,
  leaseRevision: number,
  archive: CampaignArchive,
  commit: <T>(operation: () => T) => Promise<T>,
) {
  const campaignId = archive.manifest.campaignId;
  const bytes = Buffer.from(JSON.stringify(archive));
  const asset: MapAsset = createTimestamped("export", {
    campaignId, name: "campaign.ottx", mimeType: "application/json",
    sizeBytes: bytes.length, url: "", checksum: checksum(bytes),
  });
  const expiresAt = new Date(Date.now() + exportLifetimeMs).toISOString();
  asset.storage = await storage.put(asset, bytes);
  let saved = false;
  try {
    saved = await commit(() => {
      const job = store.state.jobs.find(entry => entry.id === jobId);
      if (!job || job.type !== "campaign.export" || job.status !== "running" ||
          job.leaseRevision !== leaseRevision || !job.leaseExpiresAt || !(Date.parse(job.leaseExpiresAt) > Date.now()) ||
          !store.state.campaigns.some(campaign => campaign.id === campaignId)) return false;
      (job.exportArtifacts ??= []).push({ asset, leaseRevision, expiresAt });
      store.save();
      store.flush?.();
      return true;
    });
    if (!saved) return;
    return {
      format: archive.format, sizeBytes: bytes.length, expiresAt,
      downloadPath: `/api/v1/campaigns/${encodeURIComponent(campaignId)}/export?jobId=${encodeURIComponent(jobId)}`,
    };
  } finally {
    if (!saved) await storage.delete(asset);
  }
}

export async function readWorkerExport(
  store: StateStore,
  storage: AssetStorage,
  jobId: string,
  campaignId: string,
  userId: string,
): Promise<CampaignArchive | undefined> {
  const job = store.state.jobs.find(entry => entry.id === jobId);
  if (job?.type !== "campaign.export" || job.status !== "succeeded" || job.createdByUserId !== userId) return;
  const file = job.exportArtifacts?.find(entry => entry.leaseRevision === job.leaseRevision &&
    entry.asset.campaignId === campaignId && Date.parse(entry.expiresAt) > Date.now());
  if (!file || file.asset.storage?.provider !== storage.provider) return;
  const bytes = await storage.read(file.asset);
  // A remote read may outlast the receipt or a change to the job.
  if (!bytes || !store.state.jobs.includes(job) || job.status !== "succeeded" || job.createdByUserId !== userId ||
      file.leaseRevision !== job.leaseRevision || !job.exportArtifacts?.includes(file) ||
      Date.parse(file.expiresAt) <= Date.now() || checksum(bytes) !== file.asset.checksum) return;
  const archive: CampaignArchive = JSON.parse(bytes.toString("utf8"));
  if (archive.manifest.campaignId === campaignId) return archive;
}

/** Select at most eight expired files under the lease request's write lock.
 * The returned task does storage I/O after the response. Only its final
 * reference removal needs the lock again, against the latest state. */
export function workerExportCleanup(storage: AssetStorage) {
  let nextCleanup = 0;
  let resumeAfter: string | undefined;
  let running = false;
  return (jobs: WorkerJobRecord[], now = Date.now()) => {
    if (running || now < nextCleanup) return;
    nextCleanup = now + 60_000;
    const batch: MapAsset[] = [];
    let skipThrough = resumeAfter;
    resumeAfter = undefined;
    outer: for (const job of jobs) {
      for (const file of job.exportArtifacts ?? []) {
        if (skipThrough) {
          if (file.asset.id === skipThrough) skipThrough = undefined;
          continue;
        }
        if (Date.parse(file.expiresAt) > now || file.asset.storage?.provider !== storage.provider) continue;
        batch.push(structuredClone(file.asset));
        if (batch.length === 8) break outer;
      }
    }
    if (!batch.length) return;
    return async (commit: (remove: (jobs: WorkerJobRecord[]) => boolean) => Promise<void>) => {
      if (running) return;
      running = true;
      try {
        const removed = new Map<string, MapAsset>();
        for (const asset of batch) {
          try {
            await storage.delete(asset);
            removed.set(asset.id, asset);
          } catch {
            // Move past a blocked batch on the next poll, then wrap and retry.
            resumeAfter = asset.id;
          }
        }
        if (batch.length < 8) resumeAfter = undefined;
        if (!removed.size) return;
        await commit((current) => {
          let changed = false;
          for (const job of current) {
            if (!job.exportArtifacts) continue;
            const keep = job.exportArtifacts.filter(({ asset, expiresAt }) => {
              const target = removed.get(asset.id);
              return !target || Date.parse(expiresAt) > now || asset.storage?.provider !== storage.provider ||
                asset.storage?.key !== target.storage?.key || asset.campaignId !== target.campaignId;
            });
            if (keep.length === job.exportArtifacts.length) continue;
            if (keep.length) job.exportArtifacts = keep;
            else delete job.exportArtifacts;
            changed = true;
          }
          return changed;
        });
      } finally {
        running = false;
      }
    };
  };
}
