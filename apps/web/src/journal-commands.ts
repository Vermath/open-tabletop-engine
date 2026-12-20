import type { Actor, JournalEntityLink, JournalEntityType, JournalEntry, Visibility } from "@open-tabletop/core";
import { apiDelete, apiPatch, type CampaignMemberInfo } from "./api.js";
import { opaqueMutationKey } from "./shared-mutation.js";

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

/** Writing a shared record grants no extra reading rights. Character access
 * follows the current owner, even if the writer used to own the character. */
export function journalWriterAccess(
  entry: Pick<JournalDraft, "visibility" | "visibleToUserIds" | "visibleToActorIds">,
  seat: CampaignMemberInfo | undefined,
  actors: readonly Pick<Actor, "id" | "campaignId" | "ownerUserId">[],
) {
  if (!seat?.active || seat.userId !== seat.user.id || !seat.permissions.includes("journal.read")) return "unavailable";
  if (seat.permissions.includes("journal.readSecret") || entry.visibility === "public") return "readable";
  if (entry.visibility === "specific_players" && entry.visibleToUserIds.includes(seat.userId)) return "readable";
  if (entry.visibility === "specific_characters" && actors.some((actor) => actor.campaignId === seat.campaignId &&
    actor.ownerUserId === seat.userId && entry.visibleToActorIds.includes(actor.id))) return "readable";
  return entry.visibility;
}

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

export function journalUpdateIdempotencyKey(entryId: string, input: JournalDraft): string {
  const expectedUpdatedAt = input.expectedUpdatedAt;
  if (!expectedUpdatedAt) throw new Error("Reload the journal entry before saving changes.");
  return opaqueMutationKey("journal-update", [entryId, journalDraftPayload(input)]);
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
