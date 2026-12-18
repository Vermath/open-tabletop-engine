import { isChatSpeaker, type ChatMessage, type ChatSpeaker, type DiceMacroReview, type DiceRoll } from "@open-tabletop/core";
import { tableStorageKey } from "./table-path.js";

export type OutboundAction =
  | { kind: "chat"; data: Pick<ChatMessage, "campaignId" | "visibility" | "body" | "type" | "recipientUserIds" | "replyToMessageId"> & { inlineRoll?: true; speakAs?: ChatSpeaker } }
  | { kind: "roll"; data: Pick<DiceRoll, "campaignId" | "visibility" | "formula" | "label"> & { macro?: DiceMacroReview } };
export type PendingPost = OutboundAction & { idempotencyKey: string; userId: string; queuedAt: number };

const prefix = tableStorageKey("otte:outbox:1:");
export const outboxLimit = 50;
export const outboxMaxAge = 24 * 60 * 60 * 1000;
const key = (campaignId: string, userId: string) => prefix + JSON.stringify([campaignId, userId]);

/** Only user-authored, unsent commands. No credentials or server snapshots. */
function validPost(value: unknown, campaignId: string, userId: string): value is PendingPost {
  if (!value || typeof value !== "object") return false;
  const entry = value as PendingPost;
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

export function loadOutbox(campaignId: string, userId: string): PendingPost[] {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(key(campaignId, userId)) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, outboxLimit).filter((item): item is PendingPost => validPost(item, campaignId, userId));
  } catch { return []; }
}

export function storeOutbox(campaignId: string, userId: string, posts: PendingPost[]) {
  try {
    if (posts.length) sessionStorage.setItem(key(campaignId, userId), JSON.stringify(posts));
    else sessionStorage.removeItem(key(campaignId, userId));
    return true;
  } catch { return false; }
}

export function clearOutboxes() {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; --i) {
      const name = sessionStorage.key(i);
      if (name?.startsWith(prefix)) sessionStorage.removeItem(name);
    }
  } catch { /* A browser can disable session storage. */ }
}
