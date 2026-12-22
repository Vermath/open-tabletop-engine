import { receiptBody } from "./receipt-body.js";
import type { FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";

import { isRecord } from "./route-input.js";

type Headers = FastifyRequest["headers"];

// A review may involve a private saving throw or another character's equipment.
// The onSend hook stores that proof separately from the replayable public body.
export const privateActorReviews = new WeakMap<FastifyRequest, string>();

interface PreparedRequest {
  key: string;
  path: string;
  userId: string;
}

type PreviewResult = { value: unknown } | { reason: "unavailable or expired" | "invalid" };
export type PreparedPreviewReader = (store: StateStore, headers: Headers, request: PreparedRequest) => PreviewResult;

/**
 * Every confirm command must locate the original POST for the same user, path
 * and current authorization. Callers validate the resulting action and revisions.
 */
export function createPreparedPreviewReader(
  authorizationFor: (store: StateStore, headers: Headers, userId: string) => string | undefined,
): PreparedPreviewReader {
  return (store, headers, { key, path, userId }) => {
    const record = store.state.idempotencyRecords.find(
      (candidate) => candidate.key === key && candidate.method === "POST" && candidate.userId === userId && candidate.path === path,
    );
    const currentAuthorization = authorizationFor(store, headers, userId);
    if (!record || !currentAuthorization || record.authorizationHash !== currentAuthorization) {
      return { reason: "unavailable or expired" };
    }
    try {
      const value: unknown = JSON.parse(receiptBody(record));
      if (record.actorReview !== undefined && isRecord(value)) {
        value.preparation = JSON.parse(record.actorReview) as unknown;
      }
      return { value };
    } catch {
      return { reason: "invalid" };
    }
  };
}
