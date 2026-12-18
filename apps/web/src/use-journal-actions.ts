import type { JournalCanonStatus, JournalEntry, Visibility } from "@open-tabletop/core";
import { useMemo } from "react";
import { apiPost, type Snapshot } from "./api.js";
import { upsertNewestPrependedRealtimeRecord } from "./realtime-snapshot-delta.js";
import { deleteJournalEntry, journalDraftPayload, updateJournalEntry, type JournalCreateOptions, type JournalDraft, type JournalLinkTargetOption } from "./journal-commands.js";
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

  function confirmJournal(request: WorkspaceRequestIdentity, journal: JournalEntry, message?: string) {
    if (!workspaceIdentityIsCurrent(request) || journal.campaignId !== request.campaignId) return;
    invalidateInFlightRefreshes();
    setSnapshot((current) => ({ ...current, journals: upsertNewestPrependedRealtimeRecord(current.journals, journal) }));
    if (message) setStatus(message);
  }

  async function postJournal(request: WorkspaceRequestIdentity, path: string, payload: unknown, idempotencyKey: string,
    message: (journal: JournalEntry) => string) {
    const { value: journal, replayed } = await mutationReceipt((onReplay) =>
      apiPost<JournalEntry>(path, payload, { idempotencyKey, onReplay }));
    if (!workspaceIdentityIsCurrent(request) || journal.campaignId !== request.campaignId) return;
    if (!replayed) return confirmJournal(request, journal, message(journal));
    setStatus("Journal save confirmed. Check the current journal.");
    try { await options.onRefreshSharedState(); }
    catch {
      if (workspaceIdentityIsCurrent(request)) setStatus("Journal save confirmed. Refresh the campaign for the latest entries.");
    }
  }

  async function createJournal(options: JournalCreateOptions) {
    const request = currentWorkspaceRequestIdentity();
    // Resolve character ownership on the server every time the entry is read.
    const payload = journalDraftPayload(options);
    await postJournal(request, `/api/v1/campaigns/${request.campaignId}/journal`,
      { ...payload, title: payload.title || "New Journal Entry" }, options.idempotencyKey, () => "Journal entry created");
  }

  async function updateJournal(journal: JournalEntry, input: JournalDraft) {
    const request = currentWorkspaceRequestIdentity();
    const updated = await updateJournalEntry(journal.id, input);
    confirmJournal(request, updated, `${updated.title} updated`);
  }

  async function deleteJournal(journal: JournalEntry, idempotencyKey: string) {
    const request = currentWorkspaceRequestIdentity();
    await deleteJournalEntry(journal.id, journal.updatedAt, idempotencyKey);
    if (!workspaceIdentityIsCurrent(request)) return;
    invalidateInFlightRefreshes();
    setSnapshot((current) => ({ ...current, journals: current.journals.filter((candidate) => candidate.id !== journal.id) }));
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
