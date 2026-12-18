import { apiGet, apiPost } from "./api.js";
import type { AppendMutationAttempt } from "./append-mutation-idempotency.js";
import { validCreationKey, type CollectionCreation } from "./creation-receipt.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";

interface RecordIdentity {
  id: string;
  campaignId: string;
  updatedAt: string;
  visibility: string;
}

/** Reconcile a creation against this viewer's current collection. The request
 * key stays attached to the editor until the caller confirms a valid result. */
export async function createCollectionRecord<T extends RecordIdentity>(
  { campaignId, controller: { signal } }: WorkspaceBoundRequest, path: string, input: object,
  attempt: CollectionCreation | AppendMutationAttempt, valid: (record: T) => boolean,
) {
  const recovery = "replayOnly" in attempt ? attempt : undefined;
  if (recovery && !validCreationKey(recovery.idempotencyKey)) throw new Error("The saved request key is invalid.");
  function verify(record: T) {
    if (record?.campaignId !== campaignId || typeof record.id !== "string" || !record.id ||
        typeof record.updatedAt !== "string" || !record.updatedAt ||
        (record.visibility !== "public" && record.visibility !== "gm_only") || !valid(record)) {
      throw new Error("Could not verify the save for this seat. Reopen the collection before retrying.");
    }
  }
  let replay = false;
  const receipt = await apiPost<T>(path, input, {
    signal, idempotencyKey: attempt.idempotencyKey, replayOnly: recovery?.replayOnly, onReplay: () => { replay = true; },
  });
  verify(receipt);
  if (recovery?.replayOnly && !replay) throw new Error("Could not confirm the original save. Check the collection.");
  if (!replay) return { id: receipt.id, live: receipt };
  const visible = await apiGet<T[]>(path, { signal });
  const live = Array.isArray(visible) ? visible.find((item) => item?.id === receipt.id) : undefined;
  if (live) verify(live);
  else if (recovery) throw new Error("The original save is no longer available. Check the collection before saving a new copy.");
  return { id: receipt.id, live };
}
