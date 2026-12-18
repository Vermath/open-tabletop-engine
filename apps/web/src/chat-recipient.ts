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

export type ChatAudience = Pick<ChatMessage, "visibility" | "recipientUserIds"> | { error: string };

/** Resolve once for the private composer preview and the queued post. IDs from
 * the parent stay unambiguous even when two participants have the same name. */
export function chatAudience(
  command: ParsedChatCommand | undefined, members: Snapshot["members"], campaignId: string, userId: string, parent?: ChatMessage,
): ChatAudience {
  const privateReply = parent && parent.visibility !== "public";
  if (privateReply && (command?.kind === "roll" || command?.kind === "macro")) {
    return { error: "Clear the private reply before rolling or opening a macro." };
  }
  if (privateReply && command?.kind === "error") return { error: "Use plain text or a chat command for a private reply." };
  const explicit = command?.kind === "chat" && command.visibility !== "public" ? command : undefined;
  if (!explicit && !privateReply) return { visibility: "public", recipientUserIds: [] };
  const membersHere = members.filter((seat) => seat.campaignId === campaignId && seat.user.id !== userId);
  const visibility = explicit?.visibility ?? (parent?.visibility === "gm_only" && parent.userId === userId ? "gm_only" : "whisper");
  let recipientUserIds: string[] = [];
  if (explicit?.visibility === "whisper") {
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
    const available = new Set(membersHere.filter((seat) => seat.active && seat.permissions.includes("chat.read")).map((seat) => seat.user.id));
    if (recipientUserIds.some((id) => !available.has(id))) return { error: "A whisper recipient no longer has chat access. Check the audience." };
  }
  return { visibility, recipientUserIds };
}
