import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { IdempotencyRecord } from "@open-tabletop/core";

type ReceiptBody = Pick<IdempotencyRecord, "responseBody" | "responseEncoding">;

/** Sheets repeat most of their keys. A stored combat receipt shrinks to about a sixth. */
const packAbove = 4_096;

export function packReceiptBody(body: string): ReceiptBody {
  if (body.length < packAbove) return { responseBody: body };
  return { responseBody: deflateRawSync(body, { level: 1 }).toString("base64"), responseEncoding: "deflate" };
}

/** The exact bytes of the first response. Always read stored receipts through this. */
export function receiptBody({ responseBody, responseEncoding }: ReceiptBody): string {
  return responseEncoding === "deflate" ? inflateRawSync(Buffer.from(responseBody, "base64")).toString("utf8") : responseBody;
}
