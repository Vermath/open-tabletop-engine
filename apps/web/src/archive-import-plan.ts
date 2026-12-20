import { browserUuid } from "./browser-uuid.js";
import type { CampaignArchiveApplyMode, CampaignArchiveReview, CampaignArchiveReviewOptions } from "@open-tabletop/api-contracts";
import { blankCanvasDemoCampaignId } from "./blank-canvas-demo.js";
import { campaignArchiveTargetId, type CampaignImportResult } from "./content-import-data.js";
import { isCampaignArchiveStreamFile, readCampaignArchiveStreamMetadata } from "./archive-stream-client.js";
import { recordValue, stringValue } from "./sheet-format.js";
import type { ArchiveImportAttempt, ArchiveImportMode } from "./workspace-types.js";

export interface ArchiveSource {
  campaignId: string;
  name: string;
  version: string;
  systemId?: string;
  exportedAt?: string;
  fullCampaign: boolean;
  demo: boolean;
  dnd: boolean;
  hasInstallations: boolean;
}

export type ReviewedArchive = {
  source: ArchiveSource;
  file: File;
  attempt: ArchiveImportAttempt;
  result: CampaignImportResult & { review: CampaignArchiveReview };
  blocked?: string;
};

// Upper bound accepted by the JSON import server, including non-default limits.
const maxJsonSize = 256 * 1024 * 1024;
export const importKey = () => `archive-import:${browserUuid()}`;

export function describeArchive(input: unknown): ArchiveSource {
  const archive = recordValue(input);
  const manifest = recordValue(archive.manifest);
  const campaignId = campaignArchiveTargetId(archive);
  if (archive.format !== "ottx" || !campaignId) throw new Error("Choose an OTTX campaign archive.");
  const { campaigns: rows, actors, permissionGrants, pluginStorage, proposals } = recordValue(archive.data);
  const first = recordValue(Array.isArray(rows) ? rows[0] : undefined);
  if (manifest.campaignId && manifest.campaignId !== campaignId) {
    throw new Error("The campaign ID does not match the archive manifest. Check the source before importing.");
  }
  return {
    campaignId,
    name: stringValue(first.name) ?? stringValue(manifest.name) ?? campaignId,
    version: stringValue(archive.version) ?? "unknown",
    exportedAt: stringValue(archive.exportedAt),
    systemId: stringValue(first.defaultSystemId),
    fullCampaign: Array.isArray(rows) && rows.length === 1 && (!manifest.exportScope || manifest.exportScope === "campaign"),
    demo: campaignId === blankCanvasDemoCampaignId,
    dnd: first.defaultSystemId === "dnd-5e-srd" || (Array.isArray(actors) && actors.some((actor) => recordValue(actor).systemId === "dnd-5e-srd")),
    hasInstallations: Boolean(Array.isArray(pluginStorage) && pluginStorage.length) ||
      (Array.isArray(permissionGrants) && permissionGrants.some((grant) => recordValue(grant).subjectType === "plugin")) ||
      (Array.isArray(proposals) && proposals.some((row) => recordValue(row).createdByType === "plugin" &&
        ["draft", "pending", "approved"].includes(String(recordValue(row).status)))),
  };
}

export async function prepareArchiveFile(file: File, requested: ArchiveImportAttempt) {
  const stream = isCampaignArchiveStreamFile(file);
  if (!stream && file.size > maxJsonSize) throw new Error("This JSON file exceeds 256 MiB. Use a streamed .ottx archive.");
  if (!file.size) throw new Error("The selected file is empty.");
  const data: unknown = stream ? await readCampaignArchiveStreamMetadata(file) : JSON.parse(await file.text());
  const source = describeArchive(data);
  const copy = requested.mode === "copy" || (source.demo && requested.mode !== "dry_run");
  if (copy && !source.fullCampaign) throw new Error("Choose a full campaign export to create an independent copy.");
  const defaultName = source.demo ? source.name : source.name.slice(0, 155) + " Copy";
  const attempt: ArchiveImportAttempt = copy
    ? { ...requested, mode: "copy", scope: "all", copyName: requested.copyName?.trim() || defaultName.slice(0, 160) }
    : requested;
  return { source, attempt, archive: stream ? undefined : data };
}

function intendedMode(mode: ArchiveImportMode): CampaignArchiveApplyMode | undefined {
  if (mode === "dry_run") return undefined;
  return mode === "copy" ? "reject_conflicts" : mode;
}

/** Confirmation and retries reuse the exact scope and reviewed revisions.
 * A file selection alone can only request a dry run. */
export function archiveImportOptions(attempt: ArchiveImportAttempt): CampaignArchiveReviewOptions & {
  mode: CampaignArchiveApplyMode | "dry_run";
  scope: ArchiveImportAttempt["scope"];
  collections?: ArchiveImportAttempt["collections"];
  regenerateIds?: boolean;
  expectedUpdatedAt?: string;
} {
  const action = intendedMode(attempt.mode);
  const confirmed = Boolean(action && attempt.expectedReviewFingerprint);
  return {
    mode: confirmed && action ? action : "dry_run",
    scope: attempt.scope,
    ...(attempt.scope === "selected_collections" ? { collections: attempt.collections } : {}),
    ...(attempt.mode === "copy" ? { regenerateIds: true, copyName: attempt.copyName } : {}),
    ...(confirmed ? {
      expectedReviewFingerprint: attempt.expectedReviewFingerprint, expectedUpdatedAt: attempt.expectedUpdatedAt,
    } : action ? { reviewFor: action } : {}),
  };
}

export function archiveImportQuery(attempt: ArchiveImportAttempt) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(archiveImportOptions(attempt))) {
    if (value !== undefined) query.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  return query.toString();
}

export function reviewArchive(
  file: File, source: ArchiveSource, attempt: ArchiveImportAttempt, result: CampaignImportResult,
): ReviewedArchive {
  const review = result.review;
  if (!result.dryRun || !review || !/^[a-f0-9]{64}$/.test(review.fingerprint) || review.mode !== intendedMode(attempt.mode)) {
    throw new Error("A current import review is required. Check that the browser and server versions match.");
  }
  let blocked: string | undefined;
  if (review.targets.length > 1 || result.importedCampaignIds.length > 1 ||
      review.targets.some((target) => target.id !== source.campaignId) ||
      (attempt.mode !== "copy" && result.importedCampaignIds.some((id) => id !== source.campaignId))) {
    blocked = "This archive affects another campaign. Export one campaign at a time.";
  } else if (attempt.mode === "copy" && (review.targets.length || result.conflicts.length)) {
    blocked = "An independent copy cannot update existing records.";
  } else if (attempt.mode === "reject_conflicts" && result.conflicts.length) {
    blocked = "This file has conflicts. Choose another mode to continue.";
  } else if (!review.targets.length && (!result.importedCampaignIds.length || attempt.scope !== "all")) {
    blocked = "There is no campaign to receive these records. Import the full campaign first.";
  }
  return { file, source, attempt, result: { ...result, review }, blocked };
}

export function approvedArchiveImport(plan: ReviewedArchive, idempotencyKey: string): ArchiveImportAttempt {
  if (plan.blocked) throw new Error(plan.blocked);
  const { targets, fingerprint } = plan.result.review;
  return { ...plan.attempt, expectedReviewFingerprint: fingerprint, expectedCampaignId: targets[0]?.id, expectedUpdatedAt: targets[0]?.updatedAt, idempotencyKey };
}
