import type { ChatMessage } from "@open-tabletop/core";
import { useState } from "react";
import { errorMessage } from "./browser-output.js";

export type EditChatMessage = (message: ChatMessage, body: string) => Promise<ChatMessage | void>;

interface Edit {
  original: ChatMessage;
  body: string;
  saving?: boolean;
  status?: string;
}

export function sameEditTarget(a: ChatMessage, b: ChatMessage) {
  return a.id === b.id && a.userId === b.userId && a.campaignId === b.campaignId && a.visibility === b.visibility
    && Array.isArray(a.recipientUserIds) && a.recipientUserIds.length === b.recipientUserIds.length
    && a.recipientUserIds.every((id, i) => id === b.recipientUserIds[i]);
}

export function sameEditRevision(a: ChatMessage, b: ChatMessage) {
  return sameEditTarget(a, b) && a.updatedAt === b.updatedAt && a.body === b.body;
}

// Keep edits (including whispers) in this row's memory, separate from the composer and its outbox.
export function useChatMessageEdit(message: ChatMessage, submit?: EditChatMessage) {
  const [draft, setDraft] = useState<Edit>();
  const stale = !!draft && !draft.saving && !sameEditRevision(draft.original, message);
  const canReview = stale && sameEditTarget(draft.original, message);
  const body = draft?.body.trim();
  const canSave = Boolean(submit && body && !draft?.saving && !stale && body !== message.body);

  async function save() {
    if (!canSave || !draft || !submit || !body) return;
    setDraft({ ...draft, saving: true, status: "Saving…" });
    try {
      const saved = await submit(draft.original, body);
      setDraft((current) => {
        if (!current?.saving || current.original !== draft.original) return current;
        if (current.body === draft.body) return undefined;
        return { original: saved || current.original, body: current.body, status: "Earlier text saved. Your latest changes are still unsaved." };
      });
    } catch (error) {
      const status = "Save failed: " + errorMessage(error) + " Your edit is still here.";
      setDraft((current) => current?.saving && current.original === draft.original ? { ...current, saving: false, status } : current);
    }
  }

  return {
    draft, stale, canReview, canSave, save,
    open: () => setDraft({ original: message, body: message.body }),
    change: (next: string) => setDraft((current) => current && { ...current, body: next }),
    cancel: () => setDraft((current) => current?.saving ? current : undefined),
    keep: () => {
      if (!canReview) return;
      const status = body === message.body ? "Your text matches the saved message." : "Save to replace the latest message with your text.";
      setDraft({ original: message, body: draft.body, status });
    }
  };
}
