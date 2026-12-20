import type { SetStateAction } from "react";
import { ApiError } from "./api.js";

export type RecoverableCreate<T> = T & { pendingCampaignRevision?: string };
export interface LoreCreateAttempt {
  readonly retry: boolean;
  send<Result>(request: (revision: string, onReplay: () => void) => Promise<Result>): Promise<Result>;
  confirm(): void;
}

export function validCreateRevision(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const revision = (value as { pendingCampaignRevision?: unknown }).pendingCampaignRevision;
  return revision === undefined || (typeof revision === "string" && revision.length <= 64 && Number.isFinite(Date.parse(revision)));
}

/** These create routes derive their request key from the payload and campaign
 * revision. Pin both in the existing device draft before dispatch. A realtime
 * campaign update, reload or lost response must not silently start a new save. */
export function loreCreateAttempt<T extends object>(
  local: RecoverableCreate<T> | undefined,
  initial: T,
  write: (action: SetStateAction<RecoverableCreate<T> | undefined>) => void,
  enabled: boolean,
  busy: boolean,
) {
  const pending = enabled && !!local?.pendingCampaignRevision;
  function unlock(submitted: RecoverableCreate<T>) {
    write((current) => current === submitted ? { ...submitted, pendingCampaignRevision: undefined } : current);
  }
  function begin(campaignRevision: string): LoreCreateAttempt | undefined {
    const revision = local?.pendingCampaignRevision ?? campaignRevision;
    if (!enabled || busy || !revision) return;
    const submitted = pending && local ? local : { ...(local ?? initial), pendingCampaignRevision: revision };
    if (!pending) write(submitted);
    // Another tab may already have committed this same intent. The host
    // receipt is authoritative even if this editor has never sent it before.
    let retry = pending;
    return {
      get retry() { return retry; },
      async send(request) {
        try { return await request(revision, () => { retry = true; }); }
        catch (error) {
          // A rejected first submission is editable. A rejected retry cannot
          // rule out a previous success, e.g. after a new login or expired receipt.
          if (!pending && error instanceof ApiError && [400, 403, 404, 409, 413, 422].includes(error.status)) unlock(submitted);
          throw error;
        }
      },
      // The writer is bound to the submitting seat and compares the copy on
      // disk. A later edit in this tab must survive the response as well.
      confirm: () => write((current) => current === submitted ? undefined : current),
    };
  }
  function editAsNew() {
    if (pending && local && !busy) unlock(local);
  }
  const notice = pending && !busy && <div className="lore-load-state error editor-conflict" role="alert">
    <p>Save unconfirmed. Retry uses the original request. Check the table before editing as new to avoid creating a duplicate.</p>
    <button className="ghost-button small" type="button" onClick={editAsNew}>Edit as new</button>
  </div>;
  return { pending, begin, notice };
}
