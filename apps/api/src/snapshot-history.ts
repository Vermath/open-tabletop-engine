export const DEFAULT_SNAPSHOT_HISTORY_LIMIT = 200;
export const MAX_SNAPSHOT_HISTORY_LIMIT = 200;

export interface SnapshotHistoryCollectionMeta {
  total: number;
  returned: number;
  truncated: boolean;
}

export interface SnapshotHistoryMeta {
  limit: number;
  collections: Record<string, SnapshotHistoryCollectionMeta>;
}

const TOP_LEVEL_HISTORY_COLLECTIONS = ["partyRollRequests", "campaignSessions", "characterTransfers", "chat", "rolls", "combats", "proposals"] as const;
const BUNDLED_HISTORY_COLLECTIONS = ["contentImports", "aiThreads", "aiToolCalls", "combatAudit"] as const;
const ACTIONABLE_HISTORY_RECORD: Record<string, (record: Record<string, unknown>) => boolean> = {
  campaignSessions: (record) => record.status === "planned" || record.status === "live",
  partyRollRequests: (record) => !record.closedAt && Array.isArray(record.recipients) && record.recipients.some((row) => !row.result && !row.unavailable),
  characterTransfers: (record) => record.status === "pending",
  combats: (record) => record.active === true,
  proposals: (record) => record.status === "draft" || record.status === "pending" || record.status === "approved",
  "bundled.contentImports": (record) => record.status === "previewed" || record.status === "applied",
  "bundled.aiThreads": (record) => record.status === "running",
  "bundled.aiToolCalls": (record) => record.status === "started",
};

export function snapshotHistoryLimit(value: unknown): number {
  if (value === undefined || value === null || value === "") return DEFAULT_SNAPSHOT_HISTORY_LIMIT;
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 1) return DEFAULT_SNAPSHOT_HISTORY_LIMIT;
  return Math.min(parsed, MAX_SNAPSHOT_HISTORY_LIMIT);
}

/**
 * Bounds append-only/history collections while leaving the complete active
 * campaign graph (scenes, actors, tokens, items, journals, assets, and worlds)
 * intact. Selection is by newest creation timestamp and preserves the source
 * order expected by existing clients.
 */
export function boundCampaignSnapshotHistory<T extends object>(snapshot: T, requestedLimit?: unknown): T & { history: SnapshotHistoryMeta } {
  const limit = snapshotHistoryLimit(requestedLimit);
  const collections: Record<string, SnapshotHistoryCollectionMeta> = {};
  const mutable = snapshot as Record<string, unknown>;
  for (const key of TOP_LEVEL_HISTORY_COLLECTIONS) boundCollection(mutable, key, limit, collections);
  const bundled = recordValue(mutable.bundled);
  if (bundled) for (const key of BUNDLED_HISTORY_COLLECTIONS) boundCollection(bundled, key, limit, collections, `bundled.${key}`);
  return Object.assign(snapshot, { history: { limit, collections } });
}

function boundCollection(container: Record<string, unknown>, key: string, limit: number, metadata: Record<string, SnapshotHistoryCollectionMeta>, metadataKey = key): void {
  const value = container[key];
  if (!Array.isArray(value)) return;
  const bounded = latestRecords(value, limit, ACTIONABLE_HISTORY_RECORD[metadataKey]);
  container[key] = bounded;
  metadata[metadataKey] = { total: value.length, returned: bounded.length, truncated: bounded.length < value.length };
}

function latestRecords<T>(records: T[], limit: number, actionable?: (record: Record<string, unknown>) => boolean): T[] {
  if (records.length <= limit) return records;
  // Chat and rolls usually arrive oldest first. A tied timestamp keeps
  // the later insertion. Imports and clock changes can break this order.
  if (!actionable && chronological(records)) return records.slice(-limit);
  const rankRecord = (record: T, index: number): HistoryRank => ({
    index, timestamp: recordTimestamp(record), actionable: actionable?.(recordValue(record) ?? {}) === true,
  });
  // Near the limit a single sort and an original-order pass are cheaper
  // than building a heap and sorting most of the rows again by index.
  if (records.length <= limit * 2) {
    const kept = new Set(records.map(rankRecord).sort((a, b) => compareRank(b, a)).slice(0, limit).map(({ index }) => index));
    return records.filter((_record, index) => kept.has(index));
  }
  // Start at the newer end to reduce heap replacements for both appended
  // and newest-first imports. Always check every row for actionable state.
  const newestFirst = recordTimestamp(records[0]).localeCompare(recordTimestamp(records[records.length - 1])) > 0;
  const selected: HistoryRank[] = [];
  for (let offset = 0; offset < records.length; offset++) {
    const index = newestFirst ? offset : records.length - 1 - offset;
    if (!(index in records)) continue;
    const rank = rankRecord(records[index]!, index);
    if (selected.length < limit) {
      selected.push(rank);
      if (selected.length === limit) selected.sort(compareRank);
    } else if (compareRank(rank, selected[0]!) > 0) {
      replaceLowestRank(selected, rank);
    }
  }
  return selected.sort((left, right) => left.index - right.index).map(({ index }) => records[index]!);
}

interface HistoryRank {
  index: number;
  timestamp: string;
  actionable: boolean;
}

function compareRank(left: HistoryRank, right: HistoryRank): number {
  return Number(left.actionable) - Number(right.actionable) || left.timestamp.localeCompare(right.timestamp) || left.index - right.index;
}

// The initial ascending sort gives a min-heap. Keep its least important
// record at the root so only the best "limit" records need storage.
function replaceLowestRank(heap: HistoryRank[], rank: HistoryRank): void {
  let parent = 0;
  while (parent * 2 + 1 < heap.length) {
    let child = parent * 2 + 1;
    if (child + 1 < heap.length && compareRank(heap[child + 1]!, heap[child]!) < 0) child++;
    if (compareRank(rank, heap[child]!) <= 0) break;
    heap[parent] = heap[child]!;
    parent = child;
  }
  heap[parent] = rank;
}

function chronological(records: unknown[]): boolean {
  let previous = recordTimestamp(records[0]);
  for (let index = 1; index < records.length; index++) {
    const timestamp = recordTimestamp(records[index]);
    if (previous.localeCompare(timestamp) > 0) return false;
    previous = timestamp;
  }
  return true;
}

function recordTimestamp(value: unknown): string {
  const record = recordValue(value);
  return typeof record?.createdAt === "string" ? record.createdAt : typeof record?.updatedAt === "string" ? record.updatedAt : "";
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}
