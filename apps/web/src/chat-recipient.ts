import { searchKey } from "./player-text.js";
import { allowsChatReply, chatReplyParticipants, type ChatMessage } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";
import type { ParsedChatCommand } from "./chat-command.js";

interface ChatRecipientOption {
  user: { id: string; displayName: string; email?: string | null };
}

/**
 * Resolve a whisper recipient typed by the sender. An exact id, name or email
 * match wins; otherwise a partial match is used only when exactly one member
 * matches, so an ambiguous name never sends a private message to the wrong person.
 */
export function resolveChatRecipientId(options: readonly ChatRecipientOption[], query?: string): string | undefined {
  const normalized = query?.trim().toLocaleLowerCase();
  if (!normalized) return undefined;
  const names = (option: ChatRecipientOption) => [option.user.id, option.user.displayName, option.user.email ?? ""].map((value) => value.toLocaleLowerCase());
  const exact = options.filter((option) => names(option).includes(normalized));
  if (exact.length > 0) return exact.length === 1 ? exact[0]!.user.id : undefined;
  const partial = options.filter((option) => names(option).some((value) => value.includes(normalized)));
  return partial.length === 1 ? partial[0]!.user.id : undefined;
}

export const chatAudienceLabels = { public: "Public", whisper: "Whisper", gm_only: "GM only" } satisfies Record<ChatMessage["visibility"], string>;

export type ChatAudience = Pick<ChatMessage, "visibility" | "recipientUserIds"> | { error: string };

export function canReceiveWhisper(member: Snapshot["members"][number], campaignId: string, userId: string) {
  return member.campaignId === campaignId && member.user.id === member.userId && member.userId !== userId &&
    member.active && member.permissions.includes("chat.read");
}

/** The picker, audience preview and history must distinguish namesakes without exposing email addresses. */
export function chatMemberNames(members: Snapshot["members"], campaignId: string) {
  const names = new Map<string, string>();
  const seen = new Set<string>(), duplicates = new Set<string>();
  for (const { user, campaignId: campaign } of members) {
    if (campaign !== campaignId) continue;
    const key = searchKey(user.displayName.trim());
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
    names.set(user.id, user.displayName);
  }
  if (duplicates.size) for (const [id, name] of names) {
    if (duplicates.has(searchKey(name.trim()))) names.set(id, name + " (" + id + ")");
  }
  return names;
}

export function whisperNames(ids: readonly string[], names: ReadonlyMap<string, string>) {
  return ids.map((id) => names.get(id) ?? id).join(", ");
}

/** Resolve once for the private composer preview and the queued post. IDs from
 * the parent stay unambiguous even when two participants have the same name. */
export function chatAudience(
  command: ParsedChatCommand | undefined, members: Snapshot["members"], campaignId: string, userId: string, parent?: ChatMessage,
  selected?: readonly string[],
): ChatAudience {
  if (selected && command && (command.kind !== "chat" || command.visibility !== "public")) {
    return { error: "End the group whisper before using another audience, roll command or macro. Use [[1d20]] to roll here." };
  }
  if (selected && !selected.length) return { error: "Choose at least one whisper recipient." };
  const privateReply = parent && parent.visibility !== "public";
  if (privateReply && (command?.kind === "roll" || command?.kind === "macro")) {
    return { error: "Clear the private reply before rolling or opening a macro." };
  }
  if (privateReply && command?.kind === "error") return { error: "Use plain text or a chat command for a private reply." };
  const explicit = command?.kind === "chat" && command.visibility !== "public" ? command : undefined;
  if (!selected && !explicit && !privateReply) return { visibility: "public", recipientUserIds: [] };
  const visibility = selected ? "whisper" : explicit?.visibility ?? (parent?.visibility === "gm_only" && parent.userId === userId ? "gm_only" : "whisper");
  let recipientUserIds: string[] = [];
  if (selected) {
    recipientUserIds = [...new Set(selected)];
  } else if (explicit?.visibility === "whisper") {
    const membersHere = members.filter((seat) => seat.campaignId === campaignId && seat.user.id !== userId);
    const recipient = resolveChatRecipientId(membersHere, explicit.recipientQuery);
    if (!recipient) return { error: explicit.recipientQuery ? `No whisper recipient matched "${explicit.recipientQuery}"` : "Use /w name message to whisper" };
    recipientUserIds = [recipient];
  } else if (visibility === "whisper" && parent) {
    const original = chatReplyParticipants(parent);
    original.delete(userId);
    recipientUserIds = [...original];
  }
  if (parent && !allowsChatReply(parent, visibility, recipientUserIds)) {
    return { error: "A private reply cannot add readers. Clear the reply to change the audience." };
  }
  if (recipientUserIds.length) {
    const available = new Set(members.filter((seat) => canReceiveWhisper(seat, campaignId, userId)).map((seat) => seat.user.id));
    if (recipientUserIds.some((id) => !available.has(id))) return { error: "A whisper recipient no longer has chat access. Check the audience." };
  }
  return { visibility, recipientUserIds };
}
