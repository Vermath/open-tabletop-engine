import { createHash } from "node:crypto";

/** Match JSON transport semantics with stable, code-unit key ordering. */
export function stableJson(value: unknown): string {
  return stableJsonValue(value) ?? "null";
}

function stableJsonValue(value: unknown): string | undefined {
  if (Array.isArray(value)) return `[${value.map((entry) => stableJsonValue(entry) ?? "null").join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const fields: string[] = [];
  for (const key of Object.keys(value).sort()) {
    const entry = stableJsonValue((value as Record<string, unknown>)[key]);
    if (entry !== undefined) fields.push(`${JSON.stringify(key)}:${entry}`);
  }
  return `{${fields.join(",")}}`;
}

export function hashStableJson(value: unknown): string {
  return createHash("sha256").update(stableJson(value)).digest("hex");
}

/** SCIM validators and operator target sets historically use locale ordering.
 * Keep their wire representation separate from storage and ordinary JSON. */
export function protocolJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(protocolJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, nested]) => nested !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, nested]) => `${JSON.stringify(key)}:${protocolJson(nested)}`)
    .join(",")}}`;
}

/** Preserve JSON transport semantics, including omission of undefined object keys. */
export function cloneRecord(value: Record<string, unknown>): Record<string, unknown> {
  return cloneJsonValue(value) as Record<string, unknown>;
}

export function cloneJsonValue(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}
