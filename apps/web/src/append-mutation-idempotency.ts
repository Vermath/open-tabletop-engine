export interface AppendMutationAttempt {
  fingerprint: string;
  idempotencyKey: string;
}

export function appendMutationFingerprint(value: unknown): string {
  return JSON.stringify(value);
}

export function appendMutationAttemptForIntent(
  current: AppendMutationAttempt | undefined,
  fingerprint: string,
  createKey: () => string,
): AppendMutationAttempt {
  if (current?.fingerprint === fingerprint) return current;
  // The registry keeps the scope locally. Resource paths can exceed the API's
  // header limit, and account IDs and file names don't belong in retry keys.
  return { fingerprint, idempotencyKey: "append:" + createKey() };
}
