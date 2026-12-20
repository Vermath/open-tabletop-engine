import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import { apiGet } from "./api.js";
import type { ChatCorrection } from "./chat-corrections.js";
import { realtimeHistoryLimit, upsertNewestRealtimeRecords } from "./realtime-snapshot-delta.js";
import type { SessionRecapSnapshot } from "./session-recap.js";

interface Page<T> {
  items: T[];
  pagination: { offset: number; totalCount: number; nextCursor?: string };
}

interface Earlier<T> {
  records: T[];
  more: boolean;
  cursor?: string;
  lastPage?: { total: number; snapshotTotal?: number };
}

export interface ReplayHistory {
  chat: Earlier<ChatMessage>;
  rolls: Earlier<DiceRoll>;
}

/** Never add a row just because someone edited it. A deleted message
 * may have been the only reason its linked roll was visible. */
export function correctReplayHistory(history: ReplayHistory, change: ChatCorrection): ReplayHistory {
  const { chat, rolls } = history;
  if (change.kind === "message") {
    if (!chat.records.some(row => row.id === change.message.id)) return history;
    const records = upsertNewestRealtimeRecords(chat.records, [change.message]);
    return records === chat.records ? history : { ...history, chat: { ...chat, records } };
  }
  const removed = chat.records.find(row => row.id === change.id);
  const rollId = change.rollId ?? removed?.rollId;
  // A deletion followed by an append can return to the same snapshot count
  // with a different tail. Never trust a smaller page count after that.
  function drop<T extends { id: string }>(stream: Earlier<T>, id: string) {
    const records = stream.records.filter(row => row.id !== id);
    if (records.length === stream.records.length && !stream.lastPage) return stream;
    return { ...stream, records, lastPage: undefined };
  }
  const nextChat = drop(chat, change.id);
  const nextRolls = rollId ? drop(rolls, rollId) : rolls;
  return nextChat === chat && nextRolls === rolls ? history : { chat: nextChat, rolls: nextRolls };
}

export function initialReplayHistory(source: SessionRecapSnapshot): ReplayHistory {
  const counts = source.history?.collections;
  return {
    chat: { records: [], more: counts?.chat?.truncated ?? source.chat.length >= realtimeHistoryLimit },
    rolls: { records: [], more: counts?.rolls?.truncated ?? source.rolls.length >= realtimeHistoryLimit },
  };
}

function coverage(earlier: Earlier<unknown>, returned: number, snapshotTotal?: number) {
  // A page can be fresher than the snapshot used to request it. Once the live
  // count changes, check it again: an append may have evicted a recent row.
  const page = earlier.lastPage;
  const expected = page && page.snapshotTotal === snapshotTotal ? page.total : snapshotTotal;
  const total = Math.max(returned, expected ?? 0);
  return { total, returned, truncated: earlier.more || returned < total };
}

/** History pages preserve storage order. They may overlap the latest-by-time snapshot. */
async function loadPages<T extends ChatMessage | DiceRoll>(
  path: string, campaignId: string, current: Earlier<T>, recent: T[], signal: AbortSignal, snapshotTotal?: number,
): Promise<Earlier<T>> {
  if (!current.more) {
    if (!coverage(current, merge(current, recent).length, snapshotTotal).truncated) return current;
    // A deletion can shift offset cursors past a row. Restart only this stream.
    current = { records: [], more: true };
  }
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
    if (!cursor) {
      return { records: [...found.values()], more: false, lastPage: { total: page.pagination.totalCount, snapshotTotal } };
    }
  }
  return { records: [...found.values()], more: true, cursor };
}

export async function loadReplayHistory(
  campaignId: string, current: ReplayHistory, recent: SessionRecapSnapshot, signal: AbortSignal,
): Promise<ReplayHistory> {
  const id = encodeURIComponent(campaignId);
  const counts = recent.history?.collections;
  const [chat, rolls] = await Promise.all([
    loadPages("/api/v1/chat/messages?campaignId=" + id + "&limit=200", campaignId, current.chat, recent.chat, signal, counts?.chat?.total),
    loadPages("/api/v1/campaigns/" + id + "/rolls?limit=200", campaignId, current.rolls, recent.rolls, signal, counts?.rolls?.total),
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
    history.collections[stream] = coverage(earlier[stream], returned, history.collections[stream]?.total);
  }
  return { ...source, chat, rolls, history };
}
