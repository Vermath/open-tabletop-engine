import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import { followsSequence } from "./realtime-sequence.js";
import type { Snapshot } from "./api.js";
import { realtimeHistoryLimit, removeRealtimeRecord, sameSnapshotValue, upsertBoundedRealtimeRecord } from "./realtime-snapshot-delta.js";
import { activeTableSeat, seatStorageScope } from "./table-seat.js";

export type HistoryChange =
  | { kind: "message"; message: ChatMessage; edit?: boolean }
  | { kind: "delete"; id: string; rollId?: string }
  | { kind: "roll"; roll: DiceRoll };

export function historyChange(
  { type, targetId, payload }: { type?: string; targetId?: string; payload?: Record<string, unknown> },
  campaignId: string
): HistoryChange | undefined {
  if (payload?.redacted || (payload?.campaignId && payload.campaignId !== campaignId)) return;
  if (type === "chat.message.deleted") {
    const id = typeof payload?.id === "string" ? payload.id : targetId;
    if (id) return { kind: "delete", id, rollId: typeof payload?.rollId === "string" ? payload.rollId : undefined };
  }
  if (!payload || typeof payload.id !== "string" || payload.campaignId !== campaignId) return;
  if (type === "chat.message.created" || type === "chat.message.updated") {
    return { kind: "message", message: payload as unknown as ChatMessage, edit: type === "chat.message.updated" };
  }
  if (type === "dice.roll.created") return { kind: "roll", roll: payload as unknown as DiceRoll };
}

/** Recaps and catch-up must know when older rows have fallen out of view.
 * In particular, losing a chat link doesn't make its roll public. */
function withHistory<K extends "chat" | "rolls">(current: Snapshot, key: K, rows: Snapshot[K], delta: number): Snapshot {
  const history = current.history ?? { limit: realtimeHistoryLimit, collections: {} };
  const previous = history.collections[key]?.total ?? current[key].length;
  const total = Math.max(rows.length, previous + delta);
  const collection = { total, returned: rows.length, truncated: total > rows.length };
  return { ...current, [key]: rows, history: { ...history, collections: { ...history.collections, [key]: collection } } };
}

/** The socket and an in-flight campaign read use identical update rules. */
export function applyHistoryChange(current: Snapshot, change: HistoryChange): Snapshot {
  const limit = current.history?.limit;
  if (change.kind === "roll") {
    const known = current.rolls.some(roll => roll.id === change.roll.id);
    return withHistory(current, "rolls", upsertBoundedRealtimeRecord(current.rolls, change.roll, limit), known ? 0 : 1);
  }
  if (change.kind === "message") {
    const known = current.chat.some(message => message.id === change.message.id);
    if (change.edit && !known) return current;
    return withHistory(current, "chat", upsertBoundedRealtimeRecord(current.chat, change.message, limit), known ? 0 : 1);
  }
  // A whisper may be the only reason its recipient can see the linked roll.
  // Hide it immediately. The server will restore it if access still holds.
  const next = withHistory(current, "chat", removeRealtimeRecord(current.chat, change.id), -1);
  if (!change.rollId) return next;
  const rolls = removeRealtimeRecord(current.rolls, change.rollId);
  return withHistory(next, "rolls", rolls, rolls.length - current.rolls.length);
}

function sameReader(previous: Snapshot, next: Snapshot) {
  const scope = previous.membershipScope;
  if (!scope) return false;
  const { campaignId, userId, sessionEpoch } = scope;
  const before = activeTableSeat(previous, campaignId, userId, sessionEpoch);
  const after = activeTableSeat(next, campaignId, userId, sessionEpoch);
  return before && after && after.permissions.includes("chat.read") && before.updatedAt === after.updatedAt &&
    sameSnapshotValue(seatStorageScope(before), seatStorageScope(after)) && sameSnapshotValue(before.permissions, after.permissions);
}

export type HistoryEvent = { sequence: number; filteredFrom?: unknown; change: HistoryChange };

/** Only replay the fully observed, authorized suffix after the server's cursor.
 * Never copy old history into a fresh projection or skip an unknown event. */
export function replayHistory(previous: Snapshot, next: Snapshot, latest: number, events: HistoryEvent[]): Snapshot | undefined {
  if (!events.length || next.eventSequence >= latest) return next;
  if (!sameReader(previous, next)) return;
  let sequence = next.eventSequence;
  for (const event of events) {
    if (event.sequence <= next.eventSequence) continue;
    if (!followsSequence(sequence, event.sequence, event.filteredFrom)) return;
    sequence = event.sequence;
    next = applyHistoryChange(next, event.change);
  }
  return sequence === latest ? { ...next, eventSequence: sequence } : undefined;
}
