import { createHash } from "node:crypto";
import { hashStableJson } from "./stable-json.js";

export const idempotencyContextSymbol = Symbol("otte.idempotencyContext");

export interface IdempotencyContext {
  key: string;
  method: string;
  path: string;
  userId?: string;
  requestHash: string;
  authorizationHash: string;
}

/** A raw upload is one binary value. Enumerating its keys as JSON can turn
 * a single map into millions of objects and block all active tables. */
export function requestBodyHash(body: unknown): string {
  return Buffer.isBuffer(body)
    ? "bytes:sha256:" + createHash("sha256").update(body).digest("hex")
    : hashStableJson(body);
}

export function matchesStoredBody(stored: string, current: string, body: unknown): boolean {
  if (stored === current) return true;
  if (!Buffer.isBuffer(body) || !/^[a-f0-9]{64}$/.test(stored)) return false;

  // Some hosts have outstanding retries from before raw-body hashing. Rebuild
  // the old JSON digest only for those records. Visiting decimal prefixes in
  // order gives "0", "1", "10", "100", … without allocating and sorting keys.
  const bytes = body;
  const hash = createHash("sha256");
  let chunk = "{";
  function visit(index: number) {
    chunk += `${index ? "," : ""}"${index}":${bytes[index]}`;
    if (chunk.length >= 65_536) {
      hash.update(chunk);
      chunk = "";
    }
    if (index === 0) return;
    const limit = Math.min(bytes.length, index * 10 + 10);
    for (let child = index * 10; child < limit; child++) visit(child);
  }
  for (let index = 0; index < Math.min(10, bytes.length); index++) visit(index);
  return stored === hash.update(chunk + "}").digest("hex");
}
