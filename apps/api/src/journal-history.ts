import { normalizeJournalEntry, type JournalEntry, type JournalEntryRevision } from "@open-tabletop/core";
import { hashStableJson } from "./stable-json.js";

const revisionLimit = 50;
const historyBytes = 1024 * 1024;
// Prior revisions are immutable. A store reload or rollback gives them new identities.
const sizes = new WeakMap<JournalEntryRevision, number>();

export function journalRevisionSnapshot(journal: JournalEntry, changedBy: string): JournalEntryRevision {
  const revision = journal.revision ?? 1;
  return {
    id: `jrev_${journal.id}_${revision}`, revision, kind: journal.kind ?? "entry",
    parentId: journal.parentId, title: journal.title, body: journal.body, visibility: journal.visibility,
    visibleToUserIds: [...journal.visibleToUserIds], visibleToActorIds: [...journal.visibleToActorIds],
    tags: [...journal.tags], links: (journal.links ?? []).map((link) => ({ ...link })),
    canonStatus: journal.canonStatus ?? "draft", changedBy, createdAt: journal.updatedAt
  };
}

/** Retain a contiguous window of the newest revisions. Always keep the
 * immediate predecessor, including one oversized legacy revision. */
export function nextJournalHistory(entry: JournalEntry, changedBy: string): JournalEntryRevision[] {
  const previous = entry.revisions ?? [];
  const newest = journalRevisionSnapshot(entry, changedBy);
  const kept: JournalEntryRevision[] = [];
  let bytes = 2;
  for (let i = previous.length; i >= 0 && kept.length < revisionLimit; i--) {
    const revision = i === previous.length ? newest : previous[i]!;
    const size = sizes.get(revision) ?? Buffer.byteLength(JSON.stringify(revision));
    sizes.set(revision, size);
    bytes += size + (kept.length ? 1 : 0);
    if (kept.length && bytes > historyBytes) break;
    kept.push(revision);
  }
  return kept.reverse();
}

/** The restricted history endpoint holds the content. An audit record only
 * needs to identify the change and who could read the revision. */
export function journalAuditSnapshot(entry: JournalEntry) {
  const { revisions: _history, ...snapshot } = normalizeJournalEntry({ ...entry, revisions: undefined });
  return {
    id: entry.id, kind: snapshot.kind, parentId: entry.parentId, revision: snapshot.revision,
    updatedAt: entry.updatedAt, visibility: entry.visibility, canonStatus: snapshot.canonStatus,
    visibleToUserIds: snapshot.visibleToUserIds, visibleToActorIds: snapshot.visibleToActorIds,
    bodyBytes: Buffer.byteLength(snapshot.body), contentHash: hashStableJson(snapshot),
  };
}
