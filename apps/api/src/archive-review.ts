import { createHash } from "node:crypto";
import type { CampaignArchiveApplyMode, CampaignArchiveReviewOptions } from "@open-tabletop/api-contracts";
import type { CampaignArchive, EngineState } from "@open-tabletop/core";

type Input = {
  mode: CampaignArchiveApplyMode | "dry_run";
  scope: string;
  collections: readonly string[];
  regenerateIds: boolean;
  userId: string;
  organizationId: string;
  options: CampaignArchiveReviewOptions;
  source: CampaignArchive;
  streamDigest?: string;
  incoming: CampaignArchive;
  protectedCampaignIds: Set<string>;
  conflicts: Array<{ collection: keyof EngineState; id: string }>;
};

/** Use the original upload, before regenerated IDs and timestamps. Embedded
 * files are fed individually to avoid concatenating a second archive string. */
function jsonDigest(archive: CampaignArchive) {
  const hash = createHash("sha256").update(JSON.stringify({ ...archive, files: undefined }));
  for (const file of archive.files ?? []) {
    hash.update(JSON.stringify({ ...file, data: undefined }));
    hash.update(createHash("sha256").update(file.data).digest());
  }
  return hash.digest("hex");
}

/** A moved token or edited sheet can leave campaign.updatedAt unchanged.
 * Bind the reviewed action to the actual records that would be replaced. */
export function checkArchiveReview(state: EngineState, input: Input) {
  const { options, incoming, mode, scope, regenerateIds } = input;
  const { reviewFor, expectedReviewFingerprint } = options;
  const invalid = (error: string) => ({ status: 400, error } as const);
  const stale = (error: string) => ({ status: 409, error } as const);
  if (options.copyName !== undefined) {
    if (typeof options.copyName !== "string" || !options.copyName.trim() || options.copyName.length > 160) {
      return invalid("Choose a campaign name between 1 and 160 characters.");
    }
    if (!regenerateIds || scope !== "all" || (input.source.manifest.exportScope ?? "campaign") !== "campaign" ||
        incoming.data.campaigns.length !== 1 || input.source.data.campaigns?.[0]?.id !== input.source.manifest.campaignId) {
      return invalid("A named independent copy requires one full campaign and fresh IDs.");
    }
    if (input.protectedCampaignIds.size || input.conflicts.length) return stale("This copy would touch existing records. Review the source archive.");
    incoming.data.campaigns[0]!.name = options.copyName.trim();
    incoming.manifest.name = options.copyName.trim();
  }
  if (reviewFor === undefined && expectedReviewFingerprint === undefined) return { status: 200, review: undefined } as const;
  if (reviewFor !== undefined && (mode !== "dry_run" || !["upsert", "skip_conflicts", "reject_conflicts"].includes(reviewFor))) {
    return invalid("Use reviewFor only in a dry run with a supported import mode.");
  }
  if (expectedReviewFingerprint !== undefined && (mode === "dry_run" || typeof expectedReviewFingerprint !== "string" ||
      !/^[a-f0-9]{64}$/.test(expectedReviewFingerprint))) {
    return invalid("Provide the fingerprint from the latest dry run when applying an archive.");
  }
  const targets = state.campaigns.filter((row) => input.protectedCampaignIds.has(row.id))
    .map(({ id, name, updatedAt }) => ({ id, name, updatedAt })).sort((a, b) => a.id.localeCompare(b.id));
  const hash = createHash("sha256").update(JSON.stringify([
    "ottx-review-v1", input.userId, input.organizationId, input.streamDigest ?? jsonDigest(input.source),
    reviewFor ?? mode, scope, input.collections, regenerateIds, options.copyName?.trim(), targets,
  ]));
  const affected = new Map<keyof EngineState, Set<string>>();
  for (const { collection, id } of input.conflicts) {
    const rows = affected.get(collection) ?? new Set();
    rows.add(id);
    affected.set(collection, rows);
  }
  for (const [collection, ids] of affected) {
    const rows = (state[collection] as Array<{ id: string }>).filter((row) => ids.has(row.id));
    rows.sort((a, b) => a.id.localeCompare(b.id));
    hash.update(JSON.stringify(collection));
    for (const row of rows) hash.update(JSON.stringify(row));
  }
  const fingerprint = hash.digest("hex");
  if (expectedReviewFingerprint !== undefined && fingerprint !== expectedReviewFingerprint) {
    return stale("The archive, options or destination changed. Review the import again.");
  }
  return { status: 200, review: { fingerprint, targets, mode: reviewFor ?? mode } } as const;
}
