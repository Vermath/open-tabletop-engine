import { browserUuid } from "./browser-uuid.js";

/** Only the random key and replay flag go to the API, both as headers. */
export interface CollectionCreation {
  draftKey: string;
  idempotencyKey: string;
  replayOnly: boolean;
}

export function newCreationKey(): string {
  return "create:" + browserUuid();
}

export function validCreationKey(value: unknown): value is string {
  return typeof value === "string" && /^create:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
}
