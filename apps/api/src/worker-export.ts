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
  if (!file) return;
  const bytes = await storage.read(file.asset);
  if (!bytes || checksum(bytes) !== file.asset.checksum) return;
  const archive: CampaignArchive = JSON.parse(bytes.toString("utf8"));
  if (archive.manifest.campaignId === campaignId) return archive;
}

// A normal worker poll periodically reaps a bounded batch, including files
// from cancelled and expired leases. Failed deletes stay eligible for retry.
export async function reapWorkerExports(jobs: WorkerJobRecord[], storage: AssetStorage, now: number) {
  let changed = false;
  let remaining = 8;
  for (const job of jobs) {
    if (!job.exportArtifacts) continue;
    for (const file of job.exportArtifacts) {
      if (Date.parse(file.expiresAt) > now || file.asset.storage?.provider !== storage.provider) continue;
      try {
        await storage.delete(file.asset);
        job.exportArtifacts = job.exportArtifacts?.filter(entry => entry !== file);
        if (!job.exportArtifacts?.length) delete job.exportArtifacts;
        changed = true;
      } catch {
        // A temporary provider failure must not stop other jobs being leased.
      }
      if (--remaining === 0) return changed;
    }
  }
  return changed;
}
