import { ApiError } from "./api.js";

/** A host replay confirms a previous write. Its result can predate a later
 * edit, deletion or audience change, so callers refresh the current view. */
export async function mutationReceipt<T>(send: (onReplay: () => void) => Promise<T>) {
  let replayed = false;
  const value = await send(() => { replayed = true; });
  return { value, replayed };
}

/** Use a short command name. Imported record IDs and the request body belong
 * in the fingerprint, outside the header's 160-character budget. */
export function opaqueMutationKey(command: string, intent: readonly unknown[]): string {
  const text = JSON.stringify(intent);
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ (code + index), 0x85ebca6b) >>> 0;
  }
  return `${command}:${first.toString(16).padStart(8, "0")}${second.toString(16).padStart(8, "0")}`;
}

/** Only for fresh attempts. Retain the returned key for retries. */
export function newMutationAttemptKey(command: string): string {
  const nonce = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${command}:${nonce}`;
}

/**
 * Produces one stable key for one resource revision and intent. Retrying the
 * same draft reuses the key, while reviewing a newer revision produces a new
 * attempt key.
 */
export function sharedMutationIdempotencyKey(scope: string, expectedUpdatedAt: string, payload: unknown): string {
  // Preserve existing keys for short scopes. The prefix, delimiter and hash take 16 characters.
  if (scope.length > 160 - 16) return opaqueMutationKey("shared", [scope, expectedUpdatedAt, payload]);
  const input = `${scope}\u0000${expectedUpdatedAt}\u0000${JSON.stringify(payload)}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `shared:${scope}:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function isStaleWriteError(error: unknown): error is ApiError {
  if (!(error instanceof ApiError) || error.status !== 409 || typeof error.body !== "object" || error.body === null) return false;
  const body = error.body as { code?: unknown; error?: unknown };
  return body.code === "stale_write" || body.error === "stale_write";
}

export const staleDraftPreservedMessage = "This record changed elsewhere. The latest revision is loaded; your draft is preserved. Review and retry.";
