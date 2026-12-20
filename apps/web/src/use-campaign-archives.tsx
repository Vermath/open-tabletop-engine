import type { Campaign } from "@open-tabletop/core";
import { Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiGet, apiPost, getSessionToken, type Snapshot } from "./api.js";
import { campaignArchiveTargetId, summarizeImport, type ArchiveImportCollection, type ArchiveImportOperationSummary, type ArchiveImportRollbackPreview, type ArchiveImportRollbackResult, type ArchiveImportScope, type CampaignImportResult } from "./content-import-data.js";
import { ArchiveImportRecovery, recoverDeletedArchiveImportWorkspace } from "./archive-import-recovery.js";
import { downloadCampaignArchiveStream, isArchiveTransferAbort, isCampaignArchiveStreamFile, readCampaignArchiveStreamMetadata, uploadCampaignArchiveStream } from "./archive-stream-client.js";
import { ArchiveTransferProgress, archiveTransferIsBusy, type ArchiveTransferState } from "./archive-transfer-progress.js";
import type { ArchiveExportCollection, ArchiveExportScope } from "./archive-export-estimate.js";
import { type WorldAtlasWorld } from "./world-atlas-panel.js";
import { type HandoutLibraryItem } from "./handout-library-panel.js";
import { DeferredPanel, LazyArchiveExportWizard, LazyArchiveImportWizard } from "./deferred-panels.js";
import { downloadJson } from "./sheet-format.js";
import { type ArchiveExportVersion, type ArchiveImportAttempt, type ArchiveImportMode, type ArchiveRedactionMode, type FailedArchiveImport } from "./workspace-types.js";
import type { RefObject } from "react";
import { baseUrl as apiBase } from "./api.js";
import type { RefreshWorkspace, SelectWorkspace, WorkspaceSelection } from "./use-workspace-requests.js";

interface CampaignArchiveOptions {
  snapshotRef: RefObject<Snapshot>;
  snapshotReady: boolean;
  campaignId: string;
  selectedCampaign?: Campaign;
  worlds: WorldAtlasWorld[];
  canManageArchives: boolean;
  blankCanvasDemoOpen: boolean;
  setStatus(text: string): void;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  refresh: RefreshWorkspace;
  selectWorkspaceContext: SelectWorkspace;
}

interface ArchivePanelData {
  snapshot: Snapshot;
  handouts: HandoutLibraryItem[];
  reportError(error: unknown): void;
}

/** Transfers, retries and rollback reviews survive leaving the Archives tab. */
export function useCampaignArchives(options: CampaignArchiveOptions) {
  const {
    snapshotRef, snapshotReady, campaignId, selectedCampaign, canManageArchives,
    worlds, blankCanvasDemoOpen, setStatus, realtimeSelectionRef, refresh, selectWorkspaceContext
  } = options;
  const [importStatus, setImportStatus] = useState("No archive imported this session");
  const [archiveImportMode, setArchiveImportMode] = useState<ArchiveImportMode>("upsert");
  const [archiveImportScope, setArchiveImportScope] = useState<ArchiveImportScope>("all");
  const [archiveImportCollections, setArchiveImportCollections] = useState<ArchiveImportCollection[]>(["assets"]);
  const archiveImportModeRef = useRef<ArchiveImportMode>("upsert");
  const archiveImportScopeRef = useRef<ArchiveImportScope>("all");
  const archiveImportCollectionsRef = useRef<ArchiveImportCollection[]>(["assets"]);
  const [archiveImportReport, setArchiveImportReport] = useState<CampaignImportResult>();
  const [archiveImportReportFileName, setArchiveImportReportFileName] = useState("");
  const [archiveImportOperations, setArchiveImportOperations] = useState<ArchiveImportOperationSummary[]>([]);
  const [selectedArchiveImportOperationId, setSelectedArchiveImportOperationId] = useState("");
  const [archiveImportRollbackPreview, setArchiveImportRollbackPreview] = useState<ArchiveImportRollbackPreview>();
  const [archiveImportRecoveryBusy, setArchiveImportRecoveryBusy] = useState(false);
  const [archiveExportScope, setArchiveExportScope] = useState<ArchiveExportScope>("campaign");
  const [archiveExportWorldId, setArchiveExportWorldId] = useState("");
  const [archiveExportCollections, setArchiveExportCollections] = useState<ArchiveExportCollection[]>(["actors", "items", "journals", "handouts"]);
  const [archiveExportVersion, setArchiveExportVersion] = useState<ArchiveExportVersion>("0.2.0");
  const [archiveRedactionMode, setArchiveRedactionMode] = useState<ArchiveRedactionMode>("portable");
  const [archiveExportStatus, setArchiveExportStatus] = useState("No archive exported this session");
  const [isImportingArchive, setIsImportingArchive] = useState(false);
  const [failedArchiveImport, setFailedArchiveImport] = useState<FailedArchiveImport | undefined>();
  const [archiveTransfer, setArchiveTransfer] = useState<ArchiveTransferState>();
  const archiveTransferAbortRef = useRef<AbortController | null>(null);
  const archiveTransferBusy = archiveTransferIsBusy(archiveTransfer);

  useEffect(() => {
    setArchiveImportRollbackPreview(undefined);
    if (!snapshotReady || blankCanvasDemoOpen || !campaignId || !canManageArchives) {
      setArchiveImportOperations([]);
      setSelectedArchiveImportOperationId("");
      return;
    }
    void loadArchiveImportOperations(campaignId).catch(() => {
      if (realtimeSelectionRef.current.campaignId !== campaignId) return;
      setArchiveImportOperations([]);
      setSelectedArchiveImportOperationId("");
    });
  }, [blankCanvasDemoOpen, campaignId, canManageArchives, snapshotReady]);

  function updateArchiveImportMode(value: ArchiveImportMode) {
    archiveImportModeRef.current = value;
    setArchiveImportMode(value);
  }

  function updateArchiveImportScope(value: ArchiveImportScope) {
    archiveImportScopeRef.current = value;
    setArchiveImportScope(value);
  }

  function updateArchiveImportCollection(collection: ArchiveImportCollection, checked: boolean) {
    const current = archiveImportCollectionsRef.current;
    const next = checked ? [...new Set([...current, collection])] : current.filter((item) => item !== collection);
    const safeNext = next.length > 0 ? next : current;
    archiveImportCollectionsRef.current = safeNext;
    setArchiveImportCollections(safeNext);
  }

  function updateArchiveExportCollection(collection: ArchiveExportCollection, checked: boolean) {
    setArchiveExportCollections((current) => {
      const next = checked ? [...new Set([...current, collection])] : current.filter((item) => item !== collection);
      return next.length > 0 ? next : current;
    });
  }

  async function loadArchiveImportOperations(targetCampaignId = campaignId) {
    if (!targetCampaignId || blankCanvasDemoOpen) return;
    const result = await apiGet<{ items: ArchiveImportOperationSummary[] }>(`/api/v1/campaigns/${targetCampaignId}/archive-import-operations`);
    if (realtimeSelectionRef.current.campaignId !== targetCampaignId) return;
    setArchiveImportOperations(result.items);
    setSelectedArchiveImportOperationId((current) => result.items.some((operation) => operation.id === current) ? current : (result.items[0]?.id ?? ""));
  }

  async function previewArchiveImportRollback(operationId: string) {
    if (!campaignId || !operationId) return;
    setArchiveImportRecoveryBusy(true);
    try {
      const preview = await apiGet<ArchiveImportRollbackPreview>(`/api/v1/campaigns/${campaignId}/archive-import-operations/${operationId}/preview`);
      setArchiveImportRollbackPreview(preview);
      setStatus(preview.conflicts.length > 0 ? `Rollback review preserves ${preview.conflicts.length} changed records` : "Archive rollback review ready");
    } finally {
      setArchiveImportRecoveryBusy(false);
    }
  }

  async function rollbackArchiveImport(operationId: string) {
    const campaign = snapshotRef.current.campaigns.find((candidate) => candidate.id === campaignId);
    if (!campaign) throw new Error("Campaign is no longer available for rollback");
    const fallbackCampaignId = snapshotRef.current.campaigns.find((candidate) => candidate.id !== campaign.id)?.id;
    setArchiveImportRecoveryBusy(true);
    try {
      const result = await apiPost<ArchiveImportRollbackResult>(
        `/api/v1/campaigns/${campaign.id}/archive-import-operations/${operationId}/rollback`,
        { expectedUpdatedAt: campaign.updatedAt, confirmOperationId: operationId },
        { idempotencyKey: `archive-import-rollback:${operationId}:${window.crypto.randomUUID()}` }
      );
      setArchiveImportRollbackPreview(undefined);
      setStatus(result.conflicts.length > 0 ? `Rollback preserved ${result.conflicts.length} changed records` : "Archive import rolled back");
      if (result.campaignUpdatedAt) {
        await refresh(campaign.id);
        await loadArchiveImportOperations(campaign.id);
      } else {
        await recoverDeletedArchiveImportWorkspace({ fallbackCampaignId, clearRecoveryState: () => { setArchiveImportOperations([]); setSelectedArchiveImportOperationId(""); }, selectWorkspaceContext, refreshWorkspace: (targetCampaignId, targetSceneId) => refresh(targetCampaignId, targetSceneId, { syncStatus: false }) });
      }
    } finally {
      setArchiveImportRecoveryBusy(false);
    }
  }

  async function importCampaignArchive(file: File, input?: HTMLInputElement, retryAttempt?: ArchiveImportAttempt) {
    setIsImportingArchive(true);
    setImportStatus(`Importing ${file.name}`);
    setStatus("Importing archive");
    const attempt: ArchiveImportAttempt = retryAttempt ?? {
      idempotencyKey: `archive-import:${window.crypto.randomUUID()}`,
      mode: archiveImportModeRef.current,
      scope: archiveImportScopeRef.current,
      collections: [...archiveImportCollectionsRef.current],
      transport: isCampaignArchiveStreamFile(file) ? "stream" : "json"
    };
    let controller: AbortController | undefined;
    let serverAccepted = false;
    if (attempt.transport === "stream") {
      setArchiveTransfer({ direction: "import", phase: "preparing", fileName: file.name, loadedBytes: 0, totalBytes: file.size });
    } else {
      setArchiveTransfer(undefined);
    }
    try {
      const currentImportMode = attempt.mode;
      const currentImportScope = attempt.scope;
      const currentImportCollections = attempt.collections;
      let result: CampaignImportResult;
      if (attempt.transport === "stream") {
        const metadata = await readCampaignArchiveStreamMetadata(file);
        const archiveCampaignId = campaignArchiveTargetId(metadata);
        const existingCampaign = archiveCampaignId
          ? snapshotRef.current.campaigns.find((candidate) => candidate.id === archiveCampaignId)
          : undefined;
        const params = new URLSearchParams({ mode: currentImportMode, scope: currentImportScope });
        if (currentImportScope === "selected_collections") params.set("collections", currentImportCollections.join(","));
        if (existingCampaign) params.set("expectedUpdatedAt", existingCampaign.updatedAt);
        controller = new AbortController();
        archiveTransferAbortRef.current = controller;
        setArchiveTransfer({ direction: "import", phase: "transferring", fileName: file.name, loadedBytes: 0, totalBytes: file.size });
        result = await uploadCampaignArchiveStream<CampaignImportResult>({
          url: `${apiBase}/api/v1/import/campaign/stream?${params.toString()}`,
          file,
          token: getSessionToken(),
          idempotencyKey: attempt.idempotencyKey,
          signal: controller.signal,
          onProgress: (progress) => setArchiveTransfer({
            direction: "import",
            phase: progress.phase,
            fileName: file.name,
            loadedBytes: progress.loadedBytes,
            totalBytes: progress.totalBytes ?? file.size
          })
        });
      } else {
        const archive = JSON.parse(await file.text()) as unknown;
        const archiveCampaignId = campaignArchiveTargetId(archive);
        const existingCampaign = archiveCampaignId
          ? snapshotRef.current.campaigns.find((candidate) => candidate.id === archiveCampaignId)
          : undefined;
        result = await apiPost<CampaignImportResult>(
          "/api/v1/import/campaign",
          currentImportMode === "upsert" && currentImportScope === "all" && !existingCampaign
            ? archive
            : {
                archive,
                mode: currentImportMode,
                scope: currentImportScope,
                collections: currentImportScope === "selected_collections" ? currentImportCollections : undefined,
                ...(existingCampaign ? { expectedUpdatedAt: existingCampaign.updatedAt } : {})
              },
          { idempotencyKey: attempt.idempotencyKey }
        );
      }
      serverAccepted = true;
      if (attempt.transport === "stream") {
        setArchiveTransfer({ direction: "import", phase: "complete", fileName: file.name, loadedBytes: file.size, totalBytes: file.size });
      }
      setArchiveImportReport(result);
      setArchiveImportReportFileName(file.name);
      if (result.dryRun) {
        setFailedArchiveImport(undefined);
        setImportStatus(`${file.name}: dry run ${summarizeImport(result)}; ${result.conflicts.length} conflicts`);
        setStatus(result.conflicts.length > 0 ? `Archive dry run found ${result.conflicts.length} conflicts` : "Archive dry run passed");
        return;
      }
      const nextCampaignId = result.importedCampaignIds[0] ?? campaignId;
      setFailedArchiveImport(undefined);
      const skippedConflicts = result.skippedConflicts?.length ?? 0;
      const importOutcome = skippedConflicts > 0 ? `Imported non-conflicting records; skipped ${skippedConflicts} conflicts` : result.conflicts.length > 0 ? `Imported with ${result.conflicts.length} conflicts` : "Archive imported";
      setImportStatus(`${file.name}: ${summarizeImport(result)}; ${importOutcome}`);
      setStatus(importOutcome);
      await refresh(nextCampaignId);
      await loadArchiveImportOperations(nextCampaignId);
      if (result.operation) setSelectedArchiveImportOperationId(result.operation.id);
    } catch (error) {
      const cancelled = attempt.transport === "stream" && isArchiveTransferAbort(error);
      const detail = error instanceof Error ? error.message : String(error);
      const message = cancelled
        ? "Import cancelled before the atomic response commit"
        : serverAccepted
          ? `Import committed, but the workspace refresh failed: ${detail}`
          : detail;
      if (serverAccepted) {
        setFailedArchiveImport(undefined);
        setImportStatus(`${file.name}: ${message}`);
        setStatus("Archive imported; refresh the workspace to load the committed state");
      } else {
        setFailedArchiveImport({ file, message, attempt });
        setImportStatus(`${file.name}: ${message}`);
        setStatus(cancelled ? "Archive import cancelled" : "Archive import failed");
      }
      if (attempt.transport === "stream") {
        setArchiveTransfer({
          direction: "import",
          phase: cancelled ? "cancelled" : serverAccepted ? "complete" : "failed",
          fileName: file.name,
          loadedBytes: serverAccepted ? file.size : archiveTransfer?.loadedBytes ?? 0,
          totalBytes: file.size,
          ...(!cancelled && !serverAccepted ? { error: detail } : {})
        });
      }
    } finally {
      if (archiveTransferAbortRef.current === controller) archiveTransferAbortRef.current = null;
      setIsImportingArchive(false);
      if (input) input.value = "";
    }
  }

  async function retryArchiveImport() {
    if (!failedArchiveImport) return;
    await importCampaignArchive(failedArchiveImport.file, undefined, failedArchiveImport.attempt);
  }

  function dismissArchiveImportFailure() {
    setFailedArchiveImport(undefined);
    setImportStatus("Archive import failure dismissed");
  }

  function cancelArchiveTransfer() {
    if (!archiveTransfer || (archiveTransfer.phase !== "transferring" && archiveTransfer.phase !== "validating")) return;
    archiveTransferAbortRef.current?.abort();
  }

  function archiveExportScopeLabel() {
    return archiveExportScope === "world"
      ? worlds.find((world) => world.id === archiveExportWorldId)?.name ?? "world"
      : archiveExportScope === "selected_collections"
        ? "selected-records"
        : "campaign";
  }

  function archiveExportParams() {
    const params = new URLSearchParams({
      scope: archiveExportScope,
      version: archiveExportVersion,
      redaction: archiveRedactionMode
    });
    if (archiveExportScope === "world") params.set("scopeId", archiveExportWorldId);
    if (archiveExportScope === "selected_collections") params.set("collections", archiveExportCollections.join(","));
    return params;
  }

  async function exportCampaignStream() {
    if (archiveTransferBusy) return;
    const params = archiveExportParams();
    const scopeLabel = archiveExportScopeLabel();
    const safeCampaignName = (selectedCampaign?.name ?? "campaign").replace(/[<>:"/\\|?*]/g, "-").trim() || "campaign";
    const fileName = `${safeCampaignName}-${scopeLabel}.ottx`;
    const controller = new AbortController();
    archiveTransferAbortRef.current = controller;
    setArchiveExportStatus("Choose where to save the large archive");
    setArchiveTransfer({ direction: "export", phase: "choosing", fileName, loadedBytes: 0 });
    try {
      const result = await downloadCampaignArchiveStream({
        url: `${apiBase}/api/v1/campaigns/${campaignId}/export/stream?${params.toString()}`,
        fileName,
        token: getSessionToken(),
        signal: controller.signal,
        onProgress: (progress) => setArchiveTransfer({
          direction: "export",
          phase: "transferring",
          fileName,
          loadedBytes: progress.loadedBytes,
          totalBytes: progress.totalBytes
        })
      });
      setArchiveTransfer({ direction: "export", phase: "complete", fileName, loadedBytes: result.bytesWritten, totalBytes: result.bytesWritten });
      setArchiveExportStatus(`${scopeLabel} archive streamed directly to disk as ${archiveExportVersion}`);
    } catch (error) {
      const cancelled = isArchiveTransferAbort(error);
      const message = error instanceof Error ? error.message : String(error);
      setArchiveTransfer({ direction: "export", phase: cancelled ? "cancelled" : "failed", fileName, loadedBytes: 0, ...(!cancelled ? { error: message } : {}) });
      setArchiveExportStatus(cancelled ? "Archive export cancelled" : message);
    } finally {
      if (archiveTransferAbortRef.current === controller) archiveTransferAbortRef.current = null;
    }
  }

  async function exportCampaignJson() {
    setArchiveTransfer(undefined);
    setArchiveExportStatus("Preparing small JSON archive export");
    const params = archiveExportParams();
    const archive = await apiGet<object>(`/api/v1/campaigns/${campaignId}/export?${params.toString()}`);
    const scopeLabel = archiveExportScopeLabel();
    downloadJson(`${selectedCampaign?.name ?? "campaign"}-${scopeLabel}.ottx.json`, archive);
    setArchiveExportStatus(`${scopeLabel} archive exported as legacy JSON ${archiveExportVersion}`);
  }

  async function exportDogfoodReportBundle() {
    const report = await apiGet<object>(`/api/v1/campaigns/${campaignId}/dogfood-report-bundle`);
    downloadJson(`${selectedCampaign?.name ?? "campaign"}-dogfood-report-bundle.json`, report);
    setStatus("Dogfood report bundle exported");
  }

  function renderArchivesPanel({ snapshot, handouts, reportError }: ArchivePanelData) {
    return (
      <DeferredPanel label="campaign archives">
        <LazyArchiveExportWizard
          campaignId={campaignId}
          snapshot={snapshot}
          worlds={worlds}
          handouts={handouts}
          scope={archiveExportScope}
          worldId={archiveExportWorldId}
          collections={archiveExportCollections}
          version={archiveExportVersion}
          redaction={archiveRedactionMode}
          status={archiveExportStatus}
          busy={archiveTransferBusy}
          onScopeChange={setArchiveExportScope}
          onWorldChange={setArchiveExportWorldId}
          onCollectionChange={updateArchiveExportCollection}
          onVersionChange={setArchiveExportVersion}
          onRedactionChange={setArchiveRedactionMode}
          onStreamExport={() => void exportCampaignStream().catch((error) => setArchiveExportStatus(error instanceof Error ? error.message : String(error)))}
          onJsonExport={() => void exportCampaignJson().catch((error) => setArchiveExportStatus(error instanceof Error ? error.message : String(error)))}
        />
        <button className="ghost-button" onClick={() => exportDogfoodReportBundle().catch((error) => reportError(error))} title="Download a redacted issue report bundle">
          <Download size={16} /> Report Bundle
        </button>
        <ArchiveTransferProgress state={archiveTransfer} onCancel={cancelArchiveTransfer} />
        <LazyArchiveImportWizard
          mode={archiveImportMode}
          scope={archiveImportScope}
          collections={archiveImportCollections}
          importing={isImportingArchive}
          transferBusy={archiveTransferBusy}
          report={archiveImportReport}
          reportFileName={archiveImportReportFileName}
          status={importStatus}
          failure={failedArchiveImport}
          onModeChange={updateArchiveImportMode}
          onScopeChange={updateArchiveImportScope}
          onCollectionChange={updateArchiveImportCollection}
          onImport={importCampaignArchive}
          onRetry={() => void retryArchiveImport().catch(reportError)}
          onDismissFailure={dismissArchiveImportFailure}
        >
          <ArchiveImportRecovery
            operations={archiveImportOperations}
            selectedOperationId={selectedArchiveImportOperationId}
            preview={archiveImportRollbackPreview}
            busy={archiveImportRecoveryBusy}
            onSelect={(operationId) => {
              setSelectedArchiveImportOperationId(operationId);
              setArchiveImportRollbackPreview(undefined);
            }}
            onPreview={(operationId) => void previewArchiveImportRollback(operationId).catch((error) => reportError(error))}
            onRollback={(operationId) => void rollbackArchiveImport(operationId).catch((error) => reportError(error))}
          />
        </LazyArchiveImportWizard>
      </DeferredPanel>
    );
  }

  return { renderArchivesPanel, archiveReportReady: Boolean(archiveImportReport) };
}
