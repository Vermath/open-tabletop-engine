import type { ContentImportBatch } from "@open-tabletop/core";
import { useState, type ComponentProps, type RefObject } from "react";
import { apiAnalyzePdfContentImport, apiDelete, apiPost, getSessionTransportEpoch, type CampaignMemberInfo } from "./api.js";
import { contentImportEntityData, type ContentImportDraftEntity, type ContentImportPreviewSource } from "./content-import-data.js";
import type { AiSignIn } from "./ai-sign-in.js";
import { errorMessage } from "./browser-output.js";
import { ContentImportPanel } from "./content-import-panel.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { activeTableSeat, localDraftKeyForSeat } from "./table-seat.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

type Context = Pick<SnapshotUpdates, "snapshotRef"> & {
  campaignId: string;
  currentUserId: string;
  sessionTransportEpoch: number;
  seat?: CampaignMemberInfo;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests, "workspaceRequestIsCurrent" | "beginAppendMutation" | "completeAppendMutation">;
  refresh: RefreshWorkspace;
  setStatus(message: string): void;
  aiSignIn: Pick<AiSignIn, "handle">;
};
type Panel = ComponentProps<typeof ContentImportPanel>;
type Props = Omit<Panel, "onPreview" | "onAnalyzePdf" | "onApply" | "onRollback" | "onDelete" | "status" | "draftKey"> & {
  context: Context;
};

export function contentImportActions(context: Context, report: (message: string) => void) {
  const { campaignId, currentUserId, sessionTransportEpoch: epoch, snapshotRef, requests, refresh, setStatus } = context;
  const key = localDraftKeyForSeat("content-import", context.seat);
  function current() {
    return epoch === getSessionTransportEpoch() && requests.workspaceRequestIsCurrent(campaignId, currentUserId) &&
      key === localDraftKeyForSeat("content-import", activeTableSeat(snapshotRef.current, campaignId, currentUserId, epoch));
  }
  function assertCurrent() {
    if (!current()) throw new Error("The campaign or seat changed. Reopen Assets.");
  }

  // A confirmed write has already happened. A failed follow-up read must not
  // turn Preview into a second submission or navigate back to an old scene.
  async function confirmed(message: string, status: string, onAccepted?: () => void) {
    assertCurrent();
    onAccepted?.();
    report(message);
    setStatus(status);
    try { await refresh(campaignId, context.realtimeSelectionRef.current.sceneId, { syncStatus: false }); }
    catch {
      if (current()) {
        const notice = message + ". Reconnect and refresh to see the saved result.";
        report(notice);
        setStatus(notice);
      }
    }
  }

  async function onPreview(entities: ContentImportDraftEntity[], source: ContentImportPreviewSource, onAccepted?: () => void) {
    assertCurrent();
    const payload = {
      source,
      entities: entities.filter((row) => row.name.trim()).map((row) => ({
        kind: row.kind, name: row.name.trim(), selectedByDefault: true, data: row.data ?? contentImportEntityData(row.kind, row.body)
      })),
    };
    if (!payload.entities.length) throw new Error("Name at least one record to preview.");
    const scope = `content-import:preview:${campaignId}`;
    const attempt = requests.beginAppendMutation(scope, payload);
    const batch = await apiPost<ContentImportBatch>(`/api/v1/campaigns/${campaignId}/content-imports/preview`, payload, { idempotencyKey: attempt.idempotencyKey });
    requests.completeAppendMutation(scope, attempt);
    await confirmed(`Previewed ${recordCount(batch.entities)}`, "Content import previewed", onAccepted);
  }

  async function onAnalyzePdf(file: File) {
    assertCurrent();
    report(`Analyzing ${file.name || "PDF"} with Codex PDF import`);
    const scope = `content-import:pdf:${campaignId}`;
    const attempt = requests.beginAppendMutation(scope, { name: file.name, type: file.type, size: file.size, lastModified: file.lastModified });
    const expectedUpdatedAt = snapshotRef.current.campaigns.find((candidate) => candidate.id === campaignId)?.updatedAt;
    if (!expectedUpdatedAt) throw new Error("Reload the campaign before analyzing a PDF.");
    let batch: ContentImportBatch;
    try {
      batch = await apiAnalyzePdfContentImport({ campaignId, file, expectedUpdatedAt }, { idempotencyKey: attempt.idempotencyKey });
    } catch (error) {
      if (!context.aiSignIn.handle(error, () => void onAnalyzePdf(file).catch((failure) => report(errorMessage(failure))))) throw error;
      // Nothing was imported, and the same key would replay this answer after signing in.
      requests.completeAppendMutation(scope, attempt);
      report("Sign in to OpenAI to analyze this PDF");
      return;
    }
    requests.completeAppendMutation(scope, attempt);
    await confirmed(`Previewed ${recordCount(batch.entities, "PDF ")}`, "PDF content import previewed");
  }

  function reviewed(batch: ContentImportBatch) {
    assertCurrent();
    const latest = snapshotRef.current.contentImports.find((item) => item.id === batch.id && item.campaignId === campaignId);
    if (batch.campaignId !== campaignId || !latest || latest.updatedAt !== batch.updatedAt) {
      throw new Error("This batch changed. Review the current records before continuing.");
    }
    return batch.updatedAt;
  }

  async function onApply(batch: ContentImportBatch, selected?: string[]) {
    const selectedEntityIds = selected ?? (batch.selectedEntityIds.length ? batch.selectedEntityIds : batch.entities.filter((item) => item.selectedByDefault).map((item) => item.id));
    const payload = { selectedEntityIds, expectedUpdatedAt: reviewed(batch) };
    const updated = await apiPost<ContentImportBatch>(`/api/v1/content-imports/${batch.id}/apply`, payload, {
      idempotencyKey: sharedMutationIdempotencyKey(`content-import:apply:${batch.id}`, batch.updatedAt, payload)
    });
    await confirmed(`Applied ${recordCount(updated.appliedRecords)}`, "Content import applied");
  }

  async function onRollback(batch: ContentImportBatch) {
    const payload = { expectedUpdatedAt: reviewed(batch) };
    await apiPost<ContentImportBatch>(`/api/v1/content-imports/${batch.id}/rollback`, payload, {
      idempotencyKey: sharedMutationIdempotencyKey(`content-import:rollback:${batch.id}`, batch.updatedAt, payload)
    });
    await confirmed(`Rolled back ${batch.source.sourceName}`, "Content import rolled back");
  }

  async function onDelete(batch: ContentImportBatch) {
    const updatedAt = reviewed(batch);
    await apiDelete<ContentImportBatch>(`/api/v1/content-imports/${batch.id}?expectedUpdatedAt=${encodeURIComponent(updatedAt)}`, {
      idempotencyKey: sharedMutationIdempotencyKey(`content-import:delete:${batch.id}`, updatedAt, {})
    });
    await confirmed(`Deleted ${batch.source.sourceName}`, "Content import deleted");
  }

  return { onPreview, onAnalyzePdf, onApply, onRollback, onDelete };
}

function recordCount(rows: unknown[], prefix = "") {
  return `${rows.length} ${prefix}${rows.length === 1 ? "record" : "records"}`;
}

export function ContentImportWorkspace({ context, ...props }: Props) {
  const [status, report] = useState("No content import previewed this session");
  const draftKey = props.canManage ? localDraftKeyForSeat("content-import", context.seat) : undefined;
  return <ContentImportPanel {...props} {...contentImportActions(context, report)} draftKey={draftKey} status={status} />;
}
