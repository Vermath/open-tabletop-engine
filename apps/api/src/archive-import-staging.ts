import type { CampaignArchive } from "@open-tabletop/core";
import type { FastifyReply, FastifyRequest } from "fastify";
import {
  ArchiveAssetRestoreError, restoreArchivedAssetFiles, restoreStagedArchivedAssetFiles, type ArchiveAssetRestoreTransaction,
} from "./archive-asset-restore.js";
import { archiveReferenceProtection, existingArchiveCampaignIds } from "./archive-operations.js";
import { archiveDestinationDigest } from "./archive-review.js";
import type { ParsedCampaignArchiveStream } from "./archive-stream.js";
import { checkAssetDestinations, reserveArchiveDestinations } from "./asset-reservations.js";
import type { AssetStorage } from "./asset-storage.js";
import {
  deleteCampaignArchiveImportInverseObjects, prepareCampaignArchiveImportAssetSteps, withCampaignArchiveImportRecoveryCleanup,
} from "./campaign-archive-import-recovery.js";
import { preflightArchiveSystemDependencies } from "./campaign-records.js";
import { normalizedEncounterThreatSelections } from "./encounter-selections.js";
import { isServerAdminUser, workerExecutionUserId } from "./request-access.js";
import {
  archiveImportAbortControllerSymbol, archiveImportAssetRestoreSymbol, mutationAccessCheck, outsideWriter, persistPhasedMutationState,
} from "./request-durability.js";
import { badRequest, conflict, errorMessage, forbidden } from "./route-errors.js";
import { reviewArchiveScenes } from "./scene-payloads.js";
import type { StateStore } from "./store.js";
import { hasSystemRuntimeCapability } from "./system-catalog.js";
import { canRestoreTokenFaces } from "./token-faces.js";
import { authorizeWorkerLeaseRoute, type WorkerJobExecution } from "./worker-route-access.js";

/** JSON and framed imports share object reservations, rollback and live revalidation. */
export async function stageCampaignArchive(
  request: FastifyRequest, reply: FastifyReply, store: StateStore, assetStorage: AssetStorage,
  input: {
    archive: CampaignArchive; scopedArchive: CampaignArchive; archiveToMerge: CampaignArchive;
    protectedCampaignIds: ReadonlySet<string>; userId: string; operationId: string; dryRun: boolean;
    requireResolvedReferences: boolean; workerExecution?: WorkerJobExecution; parsed?: ParsedCampaignArchiveStream;
  },
) {
  const { archive, scopedArchive, archiveToMerge, protectedCampaignIds, userId, workerExecution, dryRun, parsed } = input;
  preflightArchiveSystemDependencies(store.state, archive);
  if (!dryRun) {
    checkAssetDestinations(store, archive.data.assets.map((asset) => asset.id));
    reserveArchiveDestinations(store, request, (archive.files ?? []).map((file) => file.assetId));
  }
  const accessIsCurrent = mutationAccessCheck(request, store);
  const before = archiveDestinationDigest(store.state, scopedArchive, protectedCampaignIds);
  const controller = new AbortController();
  Reflect.set(request, archiveImportAbortControllerSymbol, controller);
  // The dispatch claim is itself a write. Lease renewals must see it.
  if (workerExecution) persistPhasedMutationState(request, store);

  const prepare = async () => {
    const assetInverseSteps = dryRun ? [] : await prepareCampaignArchiveImportAssetSteps(assetStorage, store.state, archiveToMerge, input.operationId);
    const options = {
      dryRun, signal: controller.signal,
      onTransaction(transaction: ArchiveAssetRestoreTransaction) {
        Reflect.set(request, archiveImportAssetRestoreSymbol, withCampaignArchiveImportRecoveryCleanup(transaction, assetStorage, assetInverseSteps));
      },
    };
    try {
      const transaction = parsed
        ? await restoreStagedArchivedAssetFiles(assetStorage, archive, parsed.claimStagedFiles(), options)
        : await restoreArchivedAssetFiles(assetStorage, archive, options);
      const assetRestore = withCampaignArchiveImportRecoveryCleanup(transaction, assetStorage, assetInverseSteps);
      return { assetRestore, assetInverseSteps };
    } catch (error) {
      await deleteCampaignArchiveImportInverseObjects(assetStorage, assetInverseSteps);
      throw error;
    }
  };

  let staged: Awaited<ReturnType<typeof prepare>>;
  try {
    staged = await outsideWriter(request, store, prepare, { stageObjects: !dryRun });
  } catch (error) {
    if (!(error instanceof ArchiveAssetRestoreError)) throw error;
    badRequest(reply, `Archive asset file restore failed: ${errorMessage(error)}`);
    return;
  }
  // A rejection below keeps the file journal live through response rollback.
  // No state snapshot is attached until after the intervening commits.
  if (workerExecution) {
    const live = authorizeWorkerLeaseRoute(store, reply, request.headers, workerExecution.job.id);
    if (!live.ok) return;
    const creator = workerExecutionUserId(store, reply, live.execution);
    if (typeof creator !== "string") return;
    if (creator !== userId) {
      forbidden(reply, "Worker job creator changed during import.");
      return;
    }
  }
  if (!accessIsCurrent() || (archive.data.users.length && !isServerAdminUser(store, userId)) || !canRestoreTokenFaces(store, userId, scopedArchive)) {
    forbidden(reply, "Your access changed during the import. Review the archive again.");
    return;
  }
  const references = archiveReferenceProtection(store.state, scopedArchive, {
    requireResolvedReferences: input.requireResolvedReferences, hasSystemRuntimeCapability, normalizedEncounterThreatSelections,
  });
  if (!references.ok || [...existingArchiveCampaignIds(store.state, scopedArchive), ...references.campaignIds].some((id) => !protectedCampaignIds.has(id))
      || before !== archiveDestinationDigest(store.state, scopedArchive, protectedCampaignIds)) {
    conflict(reply, "The archive destination changed during the import. Review the archive again.");
    return;
  }
  if (reviewArchiveScenes(store, reply, userId, archiveToMerge) !== true) return;
  preflightArchiveSystemDependencies(store.state, archive);
  return staged;
}
