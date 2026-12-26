import { browserUuid } from "./browser-uuid.js";
import { useRef } from "react";
import { appendMutationAttemptForIntent, appendMutationFingerprint, type AppendMutationAttempt } from "./append-mutation-idempotency.js";

/** Reuse a key only for retries of the same intent. Each owner has a separate lifetime. */
export function useAppendMutations() {
  const appendMutationAttemptsRef = useRef(new Map<string, AppendMutationAttempt>());

  function beginAppendMutation(scope: string, intent: unknown): AppendMutationAttempt {
    const attempt = appendMutationAttemptForIntent(appendMutationAttemptsRef.current.get(scope), appendMutationFingerprint(intent), browserUuid);
    appendMutationAttemptsRef.current.set(scope, attempt);
    return attempt;
  }

  function completeAppendMutation(scope: string, attempt: AppendMutationAttempt) {
    if (appendMutationAttemptsRef.current.get(scope)?.idempotencyKey === attempt.idempotencyKey) appendMutationAttemptsRef.current.delete(scope);
  }

  // A canceled credential form must also release its in-memory retry fingerprint.
  function discardAppendMutation(scope: string) {
    appendMutationAttemptsRef.current.delete(scope);
  }

  return { beginAppendMutation, completeAppendMutation, discardAppendMutation };
}
