import { isChatSpeaker, type ChatMessage, type ChatSpeaker, type DiceMacroReview, type DiceRoll } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { openDeviceCopy } from "./local-draft-storage.js";
import { tableStorageKey } from "./table-path.js";
import { seatStorageScope } from "./table-seat.js";

export type OutboundAction =
  | { kind: "chat"; data: Pick<ChatMessage, "campaignId" | "visibility" | "body" | "type" | "recipientUserIds" | "replyToMessageId"> & { inlineRoll?: true; speakAs?: ChatSpeaker } }
  | { kind: "roll"; data: Pick<DiceRoll, "campaignId" | "visibility" | "formula" | "label"> & { macro?: DiceMacroReview } };
export type PendingPost = OutboundAction & { idempotencyKey: string; userId: string; queuedAt: number; reviewRequired?: true };

const prefix = tableStorageKey("otte:outbox:1:");
export const outboxLimit = 50;
export const outboxMaxAge = 24 * 60 * 60 * 1000;

export function outboxSeatKey(member?: CampaignMemberInfo): string | undefined {
  if (!member?.active || member.userId !== member.user.id) return;
  const scope = seatStorageScope(member);
  if (scope.every(Boolean)) return JSON.stringify(scope);
}

export function validOutboxSeatKey(value: unknown, campaignId: string, userId: string): value is string {
  if (typeof value !== "string") return false;
  try {
    const scope: unknown = JSON.parse(value);
    return Array.isArray(scope) && scope.length === 5 && scope[0] === campaignId && scope[1] === userId
      && scope.every((part) => typeof part === "string" && part.length > 0) && value === JSON.stringify(scope);
  } catch { return false; }
}

// Only a legacy offline sheet may still enqueue without a seat. Keep the old
// namespace separate so a reissued seat cannot claim another seat's posts.
function openCopy(campaignId: string, userId: string, seatKey?: string) {
  if (seatKey !== undefined && !validOutboxSeatKey(seatKey, campaignId, userId)) return;
  try {
    if (typeof sessionStorage === "undefined") return;
    const key = prefix + (seatKey ?? JSON.stringify([campaignId, userId]));
    return openDeviceCopy(key, sessionStorage);
  } catch { return; }
}

/** Only user-authored, unsent commands. No credentials or server snapshots. */
function validPost(value: unknown, campaignId: string, userId: string): value is PendingPost {
  if (!value || typeof value !== "object") return false;
  const entry = value as PendingPost;
  if (entry.reviewRequired !== undefined && entry.reviewRequired !== true) return false;
  if (typeof entry.idempotencyKey !== "string" || !entry.idempotencyKey.startsWith("append:") ||
      !Number.isFinite(entry.queuedAt) || entry.userId !== userId || entry.data?.campaignId !== campaignId) return false;
  const visibility = entry.data.visibility;
  if (visibility !== "public" && visibility !== "gm_only" && visibility !== "whisper") return false;
  if (entry.kind === "roll") {
    const { macro, formula, label } = entry.data;
    if (macro !== undefined && (!macro || macro.visibility !== visibility || !Array.isArray(macro.inputs)
      || (!macro.macroId && typeof macro.template !== "string"))) return false;
    return typeof formula === "string" && (label === undefined || typeof label === "string");
  }
  if (entry.kind !== "chat") return false;
  if (entry.data.speakAs !== undefined && !isChatSpeaker(entry.data.speakAs)) return false;
  if (entry.data.inlineRoll !== undefined && entry.data.inlineRoll !== true) return false;
  const { body, type, recipientUserIds } = entry.data;
  if (typeof body !== "string" || !["plain", "emote", "gm", "ooc", "whisper"].includes(type) || !Array.isArray(recipientUserIds)) return false;
  // An emote or OOC post can be a group whisper. Never load a contradictory
  // audience and let a retry silently lose the original recipient list.
  if (type === "gm" && visibility !== "gm_only") return false;
  if (visibility !== "whisper") return type !== "whisper" && recipientUserIds.length === 0;
  return recipientUserIds.length > 0 && recipientUserIds.every((id) =>
    typeof id === "string" && id.length > 0 && id === id.trim() && id !== userId);
}

function decode(raw: string | null | undefined, campaignId: string, userId: string): PendingPost[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, outboxLimit).filter((item): item is PendingPost => validPost(item, campaignId, userId));
  } catch { return []; }
}

/** Keep the reviewed copy fixed across a send, including offline page restores. */
export function openOutbox(campaignId: string, userId: string, seatKey?: string) {
  const copy = openCopy(campaignId, userId, seatKey);
  const initial = decode(copy?.initial, campaignId, userId);
  let saved = initial;
  return {
    initial,
    contains: (item: PendingPost) => saved.some((row) => row.idempotencyKey === item.idempotencyKey),
    unchanged: () => copy?.unchanged() ?? false,
    write(posts: PendingPost[]) {
      const status = copy?.change(posts.length ? JSON.stringify(posts) : null);
      if (status !== "saved" && status !== "idle") return false;
      saved = posts;
      return true;
    },
  };
}

export function loadOutbox(campaignId: string, userId: string, seatKey?: string) {
  return openOutbox(campaignId, userId, seatKey).initial;
}

export function storeOutbox(campaignId: string, userId: string, posts: PendingPost[], seatKey?: string) {
  return openOutbox(campaignId, userId, seatKey).write(posts);
}

function clearOutbox(storage: Storage, key: string): boolean {
  let original: string | null | undefined;
  try { original = storage.getItem(key); } catch { /* Still attempt removal. */ }
  try { storage.removeItem(key); } catch { /* Confirm before trying a blank replacement. */ }
  const remaining = storage.getItem(key);
  if (!remaining) return true;
  if (remaining !== original) return false;
  storage.setItem(key, "");
  return !storage.getItem(key);
}

/** Check every queue in this tab and table, even if another one cannot be cleared. */
export function clearOutboxes(): boolean {
  try {
    if (typeof sessionStorage === "undefined") return true;
    const storage = sessionStorage;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    let cleared = true;
    for (const key of keys) {
      try {
        if (!clearOutbox(storage, key)) cleared = false;
      } catch { cleared = false; }
    }
    return cleared;
  } catch { return false; }
}
