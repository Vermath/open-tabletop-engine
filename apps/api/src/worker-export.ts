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
) {
  const campaignId = archive.manifest.campaignId;
  const bytes = Buffer.from(JSON.stringify(archive));
  const asset: MapAsset = createTimestamped("export", {
    campaignId, name: "campaign.ottx", mimeType: "application/json",
    sizeBytes: bytes.length, url: "", checksum: checksum(bytes),
  });
  const expiresAt = new Date(Date.now() + exportLifetimeMs).toISOString();
  asset.storage = await storage.put(asset, bytes);
  const job = store.state.jobs.find(entry => entry.id === jobId);
  if (!job || job.type !== "campaign.export" || job.status !== "running" ||
      job.leaseRevision !== leaseRevision || !job.leaseExpiresAt || Date.parse(job.leaseExpiresAt) <= Date.now()) {
    await storage.delete(asset);
    return undefined;
  }
  (job.exportArtifacts ??= []).push({ asset, leaseRevision, expiresAt });
  store.save();
  return {
    format: archive.format, sizeBytes: bytes.length, expiresAt,
    downloadPath: `/api/v1/campaigns/${encodeURIComponent(campaignId)}/export?jobId=${encodeURIComponent(job.id)}`,
  };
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

/** Reap at most eight expired files per minute, including cancelled and
 * expired leases. Resume after a failed deletion so a provider error on one
 * batch cannot starve the rest. A complete pass wraps back to the start. */
export function workerExportCleanup(storage: AssetStorage) {
  let nextCleanup = 0;
  let resumeAfter: string | undefined;
  return async (jobs: WorkerJobRecord[], now = Date.now()) => {
    if (now < nextCleanup) return false;
    nextCleanup = now + 60_000;
    let changed = false;
    let remaining = 8;
    let skipThrough = resumeAfter;
    resumeAfter = undefined;
    for (const job of jobs) {
      if (!job.exportArtifacts) continue;
      for (const file of job.exportArtifacts) {
        if (skipThrough) {
          if (file.asset.id === skipThrough) skipThrough = undefined;
          continue;
        }
        if (Date.parse(file.expiresAt) > now || file.asset.storage?.provider !== storage.provider) continue;
        try {
          await storage.delete(file.asset);
          job.exportArtifacts = job.exportArtifacts?.filter(entry => entry !== file);
          if (!job.exportArtifacts?.length) delete job.exportArtifacts;
          changed = true;
        } catch {
          resumeAfter = file.asset.id;
        }
        if (--remaining === 0) return changed;
      }
    }
    resumeAfter = undefined;
    return changed;
  };
}
