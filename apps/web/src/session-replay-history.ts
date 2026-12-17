import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import { apiGet } from "./api.js";
import { realtimeHistoryLimit } from "./realtime-snapshot-delta.js";
import type { SessionRecapSnapshot } from "./session-recap.js";

interface Page<T> {
  items: T[];
  pagination: { offset: number; totalCount: number; nextCursor?: string };
}

interface Earlier<T> {
  records: T[];
  more: boolean;
  cursor?: string;
}

export interface ReplayHistory {
  chat: Earlier<ChatMessage>;
  rolls: Earlier<DiceRoll>;
}

export function initialReplayHistory(source: SessionRecapSnapshot): ReplayHistory {
  // A realtime append can evict the oldest row without updating snapshot metadata.
  return {
    chat: { records: [], more: source.chat.length >= realtimeHistoryLimit || !!source.history?.collections.chat?.truncated },
    rolls: { records: [], more: source.rolls.length >= realtimeHistoryLimit || !!source.history?.collections.rolls?.truncated },
  };
}

/** History pages preserve storage order. They may overlap the latest-by-time snapshot. */
async function loadPages<T extends ChatMessage | DiceRoll>(
  path: string, campaignId: string, current: Earlier<T>, recent: T[], signal: AbortSignal,
): Promise<Earlier<T>> {
  if (!current.more) return current;
  const recentIds = new Set(recent.map((row) => row.id));
  const found = new Map(current.records.map((row) => [row.id, row]));
  let cursor = current.cursor;
  // One click reads at most 1,000 records per stream, even for very large campaigns.
  for (let index = 0; index < 5; index++) {
    const url = path + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
    const page = await apiGet<Page<T>>(url, { signal });
    if (signal.aborted) throw signal.reason;
    if (!Array.isArray(page.items) || !page.pagination || page.items.some((row) => row.campaignId !== campaignId)) {
      throw new Error("History does not match this campaign. Reopen the recap to try again.");
    }
    for (const row of page.items) {
      if (!recentIds.has(row.id)) found.set(row.id, row);
    }
    const next = page.pagination.nextCursor;
    if (next && (cursor === next || !page.items.length)) throw new Error("History stopped loading. Try again.");
    cursor = next;
    if (!cursor) break;
  }
  return { records: [...found.values()], more: !!cursor, cursor };
}

export async function loadReplayHistory(
  campaignId: string, current: ReplayHistory, recent: SessionRecapSnapshot, signal: AbortSignal,
): Promise<ReplayHistory> {
  const id = encodeURIComponent(campaignId);
  const [chat, rolls] = await Promise.all([
    loadPages("/api/v1/chat/messages?campaignId=" + id + "&limit=200", campaignId, current.chat, recent.chat, signal),
    loadPages("/api/v1/campaigns/" + id + "/rolls?limit=200", campaignId, current.rolls, recent.rolls, signal),
  ]);
  return { chat, rolls };
}

function merge<T extends { id: string }>(earlier: Earlier<T>, recent: T[]): T[] {
  if (!earlier.records.length) return recent;
  const byId = new Map(earlier.records.map((record) => [record.id, record]));
  for (const row of recent) byId.set(row.id, row);
  return [...byId.values()];
}

export function withReplayHistory(source: SessionRecapSnapshot, earlier: ReplayHistory): SessionRecapSnapshot {
  const chat = merge(earlier.chat, source.chat);
  const rolls = merge(earlier.rolls, source.rolls);
  const history = { limit: source.history?.limit ?? realtimeHistoryLimit, collections: { ...source.history?.collections } };
  for (const stream of ["chat", "rolls"] as const) {
    const returned = stream === "chat" ? chat.length : rolls.length;
    const total = history.collections[stream]?.total ?? returned;
    history.collections[stream] = { total, returned, truncated: earlier[stream].more };
  }
  return { ...source, chat, rolls, history };
}
