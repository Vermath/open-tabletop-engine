import type { JournalCanonStatus, JournalEntry, Visibility } from "@open-tabletop/core";
import { useMemo } from "react";
import { apiPost, type Snapshot } from "./api.js";
import { upsertNewestPrependedRealtimeRecord } from "./realtime-snapshot-delta.js";
import { deleteJournalEntry, journalDraftPayload, journalWriterAccess, updateJournalEntry, type JournalCreateOptions, type JournalDraft, type JournalLinkTargetOption } from "./journal-commands.js";
import { activeTableSeat } from "./table-seat.js";
import type { HandoutLibraryItem } from "./handout-library-panel.js";
import { sessionRecapJournalPayload } from "./session-recap.js";
import { mutationReceipt } from "./shared-mutation.js";
import type { WorkspaceRequestIdentity } from "./workspace-bound-action.js";
import type { SnapshotUpdates, WorkspaceRequests } from "./use-workspace-requests.js";

interface JournalOptions extends SnapshotUpdates {
  snapshot: Snapshot;
  handouts: HandoutLibraryItem[];
  requests: Pick<WorkspaceRequests, "currentWorkspaceRequestIdentity" | "workspaceIdentityIsCurrent">;
  onRefreshSharedState(): Promise<void>;
  invalidateInFlightRefreshes(): void;
  setStatus(message: string): void;
}

/** Match the journal projection when a target or a parent leaves this seat's list. */
function withoutJournal(rows: JournalEntry[], id: string) {
  return rows.filter((row) => row.id !== id).map((row) => {
    const links = row.links?.filter((link) => link.targetType !== "journal" || link.targetId !== id);
    if (row.parentId !== id && links?.length === row.links?.length) return row;
    return { ...row, parentId: row.parentId === id ? undefined : row.parentId, links };
  });
}

/** Write responses acknowledge the save even when the next list excludes
 * the writer. Use the receiving seat and never undo a newer socket change. */
function savedJournalView(current: Snapshot, request: WorkspaceRequestIdentity, journal: JournalEntry, editing: boolean): {
  journals: JournalEntry[];
  notice?: string;
} {
  const { journals } = current;
  const seat = activeTableSeat(current, request.campaignId, request.userId);
  const prior = journals.find((row) => row.id === journal.id);
  if (!seat || (prior && prior.updatedAt > journal.updatedAt)) {
    return { journals, notice: "Journal save confirmed. Check the current journal." };
  }
  const access = journalWriterAccess(journal, seat, current.actors);
  if (access === "readable") {
    if (editing && !prior) return { journals, notice: "Journal save confirmed. Check the current journal." };
    return { journals: upsertNewestPrependedRealtimeRecord(journals, journal) };
  }
  const saved = access === "gm_only" ? "Saved for GMs." : access === "specific_players" ? "Saved for the selected players."
    : access === "specific_characters" ? "Saved for the selected characters’ owners." : "Journal record saved.";
  return {
    journals: prior ? withoutJournal(journals, journal.id) : journals,
    notice: saved + " This record won’t appear in your journal.",
  };
}

export function useJournalActions(options: JournalOptions) {
  const { snapshot, handouts, setSnapshot, requests, invalidateInFlightRefreshes, setStatus } = options;
  const { currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent } = requests;
  const journalLinkTargets = useMemo<JournalLinkTargetOption[]>(() => [
    ...snapshot.actors.map((actor) => ({ type: "actor" as const, id: actor.id, label: actor.name })),
    ...snapshot.scenes.map((scene) => ({ type: "scene" as const, id: scene.id, label: scene.name })),
    ...snapshot.items.map((item) => ({ type: "item" as const, id: item.id, label: item.name })),
    ...snapshot.journals.map((journal) => ({ type: "journal" as const, id: journal.id, label: journal.title })),
    ...handouts.map((handout) => ({ type: "handout" as const, id: handout.id, label: handout.title })),
    ...snapshot.encounters.map((encounter) => ({ type: "encounter" as const, id: encounter.id, label: encounter.name })),
  ], [handouts, snapshot.actors, snapshot.encounters, snapshot.items, snapshot.journals, snapshot.scenes]);

  const editorIdentity = currentWorkspaceRequestIdentity();

  function applyJournalToSnapshot(journal: JournalEntry) {
    confirmJournal(editorIdentity, journal);
  }

  function confirmJournal(request: WorkspaceRequestIdentity, journal: JournalEntry, message?: string, editing = false) {
    if (!workspaceIdentityIsCurrent(request) || journal.campaignId !== request.campaignId) return;
    const before = options.snapshotRef.current;
    const result = savedJournalView(before, request, journal, editing);
    if (result.journals !== before.journals) invalidateInFlightRefreshes();
    setSnapshot((current) => {
      const { journals } = current === before ? result : savedJournalView(current, request, journal, editing);
      return journals === current.journals ? current : { ...current, journals };
    });
    if (message) setStatus(result.notice ?? message);
    return result.notice;
  }

  async function postJournal(request: WorkspaceRequestIdentity, path: string, payload: unknown, idempotencyKey: string,
    message: (journal: JournalEntry) => string) {
    const { value: journal, replayed } = await mutationReceipt((onReplay) =>
      apiPost<JournalEntry>(path, payload, { idempotencyKey, onReplay }));
    if (!workspaceIdentityIsCurrent(request) || journal.campaignId !== request.campaignId) return;
    if (!replayed) return confirmJournal(request, journal, message(journal));
    let notice = "Journal save confirmed. Check the current journal.";
    try { await options.onRefreshSharedState(); }
    catch {
      notice = "Journal save confirmed. Refresh the campaign for the latest entries.";
    }
    if (!workspaceIdentityIsCurrent(request)) return;
    setStatus(notice);
    return notice;
  }

  async function createJournal(options: JournalCreateOptions, onNotice?: (message: string) => void) {
    const request = currentWorkspaceRequestIdentity();
    // Resolve character ownership on the server every time the entry is read.
    const payload = journalDraftPayload(options);
    const notice = await postJournal(request, `/api/v1/campaigns/${request.campaignId}/journal`,
      { ...payload, title: payload.title || "New Journal Entry" }, options.idempotencyKey, () => "Journal entry created");
    if (notice) onNotice?.(notice);
  }

  async function updateJournal(journal: JournalEntry, input: JournalDraft, onNotice?: (message: string) => void) {
    const request = currentWorkspaceRequestIdentity();
    const updated = await updateJournalEntry(journal.id, input);
    const notice = confirmJournal(request, updated, `${updated.title} updated`, true);
    if (notice) onNotice?.(notice);
  }

  async function deleteJournal(journal: JournalEntry, idempotencyKey: string) {
    const request = currentWorkspaceRequestIdentity();
    await deleteJournalEntry(journal.id, journal.updatedAt, idempotencyKey);
    if (!workspaceIdentityIsCurrent(request)) return;
    invalidateInFlightRefreshes();
    setSnapshot((current) => ({ ...current, journals: withoutJournal(current.journals, journal.id) }));
    setStatus(`${journal.title} deleted`);
  }

  async function reviewJournalCanon(journal: JournalEntry, canonStatus: JournalCanonStatus, note: string, idempotencyKey: string) {
    const request = currentWorkspaceRequestIdentity();
    await postJournal(request, `/api/v1/journal/${journal.id}/canon-review`, {
      status: canonStatus,
      note: note.trim() || undefined,
      expectedUpdatedAt: journal.updatedAt,
    }, idempotencyKey, (reviewed) => `${reviewed.title} canon review: ${(reviewed.canonStatus ?? "draft").replace("_", " ")}`);
  }

  async function generateSessionRecap(visibility: Visibility, idempotencyKey: string, sessionId?: string) {
    const request = currentWorkspaceRequestIdentity();
    await postJournal(request, `/api/v1/campaigns/${request.campaignId}/journal`,
      sessionRecapJournalPayload(snapshot, visibility, new Date(), sessionId), idempotencyKey, () => "Session recap added to the journal");
  }

  return { journalLinkTargets, applyJournalToSnapshot, createJournal, updateJournal, deleteJournal, reviewJournalCanon, generateSessionRecap };
}
