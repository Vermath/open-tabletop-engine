import type { JournalEntityLink, JournalEntityType, JournalEntry, Visibility } from "@open-tabletop/core";
import { apiDelete, apiPatch } from "./api.js";

export interface JournalLinkTargetOption {
  type: JournalEntityType;
  id: string;
  label: string;
}

export interface JournalDraft {
  expectedUpdatedAt?: string;
  kind: "folder" | "entry";
  parentId?: string;
  title: string;
  body: string;
  visibility: Visibility;
  visibleToUserIds: string[];
  visibleToActorIds: string[];
  tags: string;
  links: JournalEntityLink[];
}

export type JournalCreateOptions = Omit<JournalDraft, "expectedUpdatedAt"> & { idempotencyKey: string };

export function journalDraftPayload(input: JournalDraft) {
  return {
    ...(input.expectedUpdatedAt ? { expectedUpdatedAt: input.expectedUpdatedAt } : {}),
    kind: input.kind,
    parentId: input.parentId ?? null,
    title: input.title.trim(),
    body: input.body.trim(),
    visibility: input.visibility,
    visibleToUserIds: input.visibility === "specific_players" ? [...new Set(input.visibleToUserIds)] : [],
    visibleToActorIds: input.visibility === "specific_characters" ? [...new Set(input.visibleToActorIds)] : [],
    tags: [...new Set(input.tags.split(",").map((tag) => tag.trim()).filter(Boolean))],
    links: input.links.map((link) => ({ ...link })),
  };
}

function opaqueJournalPayloadFingerprint(value: unknown): string {
  const text = JSON.stringify(value);
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ (code + index), 0x85ebca6b) >>> 0;
  }
  return `${first.toString(16).padStart(8, "0")}${second.toString(16).padStart(8, "0")}`;
}

export function journalUpdateIdempotencyKey(entryId: string, input: JournalDraft): string {
  const expectedUpdatedAt = input.expectedUpdatedAt;
  if (!expectedUpdatedAt) throw new Error("Reload the journal entry before saving changes.");
  return `journal-update:${entryId}:${expectedUpdatedAt}:${opaqueJournalPayloadFingerprint(journalDraftPayload(input))}`;
}

export function updateJournalEntry(entryId: string, input: JournalDraft): Promise<JournalEntry> {
  const expectedUpdatedAt = input.expectedUpdatedAt;
  if (!expectedUpdatedAt) return Promise.reject(new Error("Reload the journal entry before saving changes."));
  return apiPatch<JournalEntry>(`/api/v1/journal/${entryId}`, journalDraftPayload(input), {
    idempotencyKey: journalUpdateIdempotencyKey(entryId, input),
  });
}

export function deleteJournalEntry(entryId: string, expectedUpdatedAt: string, idempotencyKey: string): Promise<JournalEntry> {
  return apiDelete<JournalEntry>(`/api/v1/journal/${entryId}?expectedUpdatedAt=${encodeURIComponent(expectedUpdatedAt)}`, { idempotencyKey });
}
