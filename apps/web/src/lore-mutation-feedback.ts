import { errorMessage } from "./sheet-format.js";
import { isStaleWriteError, staleDraftPreservedMessage } from "./shared-mutation.js";

interface LoreWorkspace {
  onRefreshSharedState(): Promise<void>;
  onStatus(message: string): void;
}

/** The write result is authoritative. Losing the refresh must never turn a
 * confirmed create into a retryable draft or claim a conflict was resolved. */
export function loreMutationFeedback(workspace: LoreWorkspace, current = () => true) {
  function report(message: string) {
    if (current()) workspace.onStatus(message);
  }

  async function refreshAfterSave(recovery: string) {
    if (!current()) return;
    try { await workspace.onRefreshSharedState(); }
    catch { report(recovery); }
  }

  async function handleMutationError(prefix: string, error: unknown) {
    if (!current()) return;
    if (!isStaleWriteError(error)) {
      report(prefix + ". " + errorMessage(error));
      return;
    }
    try { await workspace.onRefreshSharedState(); }
    catch {
      report(prefix + ". The record changed elsewhere. Your draft is preserved. Refresh to review it.");
      return;
    }
    report(prefix + ". " + staleDraftPreservedMessage);
  }

  return { refreshAfterSave, handleMutationError };
}
