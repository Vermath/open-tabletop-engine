/** Small parsing, formatting and environment helpers used across the API. */
import { type AuditLog, createTimestamped, type Visibility, type VisionPoint } from "@open-tabletop/core";
import type { RulesSaveOutcome } from "@open-tabletop/system-sdk";
import { createHash, timingSafeEqual } from "node:crypto";
import { basename } from "node:path";
import { safeDecodeURIComponent } from "./asset-operations.js";
import { isRecord } from "./route-input.js";
import type { ServerAuditLogInput } from "./server-audit.js";
import { stableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

export function normalizedEnvValue(value: string | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized ? normalized : undefined;
}

export function trimmedEnvValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function isRailwayRuntime(): boolean {
  return Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID || process.env.RAILWAY_SERVICE_ID);
}

export function integerFromUnknown(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const integer = Math.floor(value);
  if (integer < min || integer > max) return undefined;
  return integer;
}

export function elapsedMs(startedAtMs: number): number {
  return Math.max(0, Date.now() - startedAtMs);
}

export function sortTimestampsAsc(left: { createdAt: string }, right: { createdAt: string }): number {
  return left.createdAt.localeCompare(right.createdAt);
}

export function ageMs(timestamp: string | undefined): number {
  if (!timestamp) return 0;
  const parsed = Date.parse(timestamp);
  if (Number.isNaN(parsed)) return 0;
  return Math.max(0, Date.now() - parsed);
}

export function percentile(sortedValues: number[], percentileValue: number): number {
  if (sortedValues.length === 0) return 0;
  const index = Math.max(0, Math.min(sortedValues.length - 1, Math.ceil(sortedValues.length * percentileValue) - 1));
  return sortedValues[index]!;
}

export function sumNumbers(values: Array<number | undefined>): number {
  let total = 0;
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) total += value;
  }
  return total;
}

export function jsonCharacterLength(value: unknown): number {
  try {
    return JSON.stringify(value).length;
  } catch {
    return 0;
  }
}

export function aiRuntimeNumberEnv(name: string): { name: string; configured: boolean; value?: number } {
  const rawValue = process.env[name]?.trim();
  if (!rawValue) return { name, configured: false };
  const value = Number(rawValue);
  return Number.isFinite(value) && value >= 0 ? { name, configured: true, value } : { name, configured: true };
}

export function roundCurrency(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value !== "object" || value === null) return value;
  if (seen.has(value)) return value;
  seen.add(value);
  for (const child of Object.values(value)) deepFreeze(child, seen);
  return Object.freeze(value);
}

export function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export function recordFromRecord(record: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
  const value = record[key];
  return isRecord(value) ? value : undefined;
}

export function saveOutcomesFromRecord(record: Record<string, unknown>, key: string): Record<string, RulesSaveOutcome> | undefined {
  const value = recordFromRecord(record, key);
  if (!value) return undefined;
  const outcomes: Record<string, RulesSaveOutcome> = {};
  for (const [actorId, outcome] of Object.entries(value)) {
    if (!actorId.trim()) continue;
    if (outcome === "success" || outcome === "failure") outcomes[actorId] = outcome;
  }
  return Object.keys(outcomes).length > 0 ? outcomes : undefined;
}

export function enumStringFromRecord<T extends string>(record: Record<string, unknown>, key: string, allowed: readonly T[]): T | undefined {
  const value = record[key];
  return typeof value === "string" && allowed.includes(value as T) ? (value as T) : undefined;
}

export function visibilityFromRecord(record: Record<string, unknown>, key: string, fallback: Visibility): Visibility {
  const value = record[key];
  return value === "public" || value === "gm_only" ? value : fallback;
}

export function rollVisibilityFromRecord(record: Record<string, unknown>, key: string, fallback: "public" | "gm_only" | "whisper"): "public" | "gm_only" | "whisper" {
  const value = record[key];
  return value === "public" || value === "gm_only" || value === "whisper" ? value : fallback;
}

export function stringArrayFromRecord(record: Record<string, unknown>, key: string): string[] {
  const value = record[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

export function changedRecordRoots(current: Record<string, unknown>, next: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(current), ...Object.keys(next)])].filter((key) => stableJson(current[key]) !== stableJson(next[key])).sort();
}

export function responsePayloadErrorCode(payload: unknown): string | undefined {
  let value = payload;
  if (typeof value === "string" && value.length <= 64 * 1024) {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return undefined;
    }
  }
  return isRecord(value) && typeof value.code === "string" ? value.code : undefined;
}

export function decodePathPart(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function lineSegmentsIntersect(a: VisionPoint, b: VisionPoint, c: VisionPoint, d: VisionPoint): boolean {
  return Boolean(lineSegmentIntersection(a, b, c, d));
}

export function lineSegmentIntersection(a: VisionPoint, b: VisionPoint, c: VisionPoint, d: VisionPoint): VisionPoint | undefined {
  const ab = { x: b.x - a.x, y: b.y - a.y };
  const cd = { x: d.x - c.x, y: d.y - c.y };
  const denominator = ab.x * cd.y - ab.y * cd.x;
  if (Math.abs(denominator) < 0.000001) return undefined;
  const ac = { x: c.x - a.x, y: c.y - a.y };
  const t = (ac.x * cd.y - ac.y * cd.x) / denominator;
  const u = (ac.x * ab.y - ac.y * ab.x) / denominator;
  if (t <= 0.000001 || t >= 0.999999 || u <= 0.000001 || u >= 0.999999) return undefined;
  return { x: a.x + ab.x * t, y: a.y + ab.y * t };
}

export function roundVisionPoint(point: VisionPoint): VisionPoint {
  return { x: Math.round(point.x * 1000) / 1000, y: Math.round(point.y * 1000) / 1000 };
}

export function roundDistance(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function positiveInteger(value: unknown): number | undefined {
  const numberValue = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(numberValue) || numberValue <= 0) return undefined;
  return Math.round(numberValue);
}

export function base64Url(input: Buffer): string {
  return input.toString("base64url");
}

export function safeStringEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

export function equalOpaqueTokens(left: string, right: string): boolean {
  return safeStringEqual(hashSessionToken(left), hashSessionToken(right));
}

export function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === "string";
}

export function appendSystemAuditLog(store: StateStore, input: Omit<ServerAuditLogInput, "campaignId"> & { campaignId?: string }): AuditLog {
  const log = createTimestamped("audit", { campaignId: input.campaignId, actorType: "system" as const, action: input.action, targetType: input.targetType, targetId: input.targetId, before: input.before, after: input.after }) satisfies AuditLog;
  store.state.auditLogs.push(log);
  return log;
}

export function normalizeExportLimit(value: string | number | undefined, fallback: number): number {
  if (value === undefined || (typeof value === "string" && value.trim() === "")) return fallback;
  const limit = Number(value);
  return Number.isInteger(limit) && limit > 0 && limit <= 10_000 ? limit : fallback;
}

export function hashSessionToken(token: string): string {
  return `sha256:${createHash("sha256").update(token).digest("hex")}`;
}

export function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseFirstJsonObject(value: string): unknown {
  const unfenced = value
    .replace(/^\s*```(?:json)?/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(unfenced.slice(start, end + 1)) as unknown;
  } catch {
    return undefined;
  }
}

export function boundedString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text ? text.slice(0, maxLength) : undefined;
}

export function boundedStringArray(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => boundedString(item, maxLength)).filter((item): item is string => Boolean(item)))].slice(0, maxItems);
}

export function finiteNumberFromUnknown(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function nestedValueContainsExactString(value: unknown, expected: string, seen = new Set<object>()): boolean {
  if (value === expected) return true;
  if (!value || typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  return (Array.isArray(value) ? value : Object.values(value as Record<string, unknown>))
    .some((entry) => nestedValueContainsExactString(entry, expected, seen));
}

export function runtimeNumberEnv(name: string): { name: string; configured: boolean; value?: number } {
  const rawValue = process.env[name]?.trim();
  if (!rawValue) return { name, configured: false };
  const value = Number(rawValue);
  return Number.isFinite(value) && value >= 0 ? { name, configured: true, value } : { name, configured: true };
}

export function timestampAgeSeconds(value: string, nowMs: number) {
  const timestampMs = Date.parse(value);
  return Number.isFinite(timestampMs) ? Math.max(0, Math.floor((nowMs - timestampMs) / 1000)) : undefined;
}

export function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function truthyQuery(value: string | undefined): boolean {
  return value === "1" || value === "true" || value === "yes";
}

export function displayNameFromHeader(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return undefined;
  const decoded = safeDecodeURIComponent(raw);
  return basename(decoded).trim() || undefined;
}

export function headerText(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw ? safeDecodeURIComponent(raw).trim() : undefined;
}

export function countOptionalBy<T>(items: T[], keyFor: (item: T) => string | undefined): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = keyFor(item);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function recordKeys(value: unknown): string[] {
  return isRecord(value) ? Object.keys(value).sort() : [];
}

export function flushStore(store: StateStore): void {
  store.flush?.();
}

export function recordFromUnknown(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}
