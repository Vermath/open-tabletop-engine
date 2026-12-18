import { browserUuid } from "./browser-uuid.js";
import type { Campaign } from "@open-tabletop/core";
import { Download } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { apiGet, apiPost, getSessionToken, getSessionTransportEpoch, type Snapshot } from "./api.js";
import type { ArchiveImportOperationSummary, ArchiveImportRollbackPreview, ArchiveImportRollbackResult } from "./content-import-data.js";
import { ArchiveImportRecovery, recoverDeletedArchiveImportWorkspace } from "./archive-import-recovery.js";
import { downloadCampaignArchiveStream, isArchiveTransferAbort } from "./archive-stream-client.js";
import { useArchiveImport } from "./use-archive-import.js";
import { ArchiveTransferProgress, archiveTransferIsBusy, type ArchiveTransferState } from "./archive-transfer-progress.js";
import type { ArchiveExportCollection, ArchiveExportScope } from "./archive-export-estimate.js";
import { type WorldAtlasWorld } from "./world-atlas-panel.js";
import { type HandoutLibraryItem } from "./handout-library-panel.js";
import { DeferredPanel, LazyArchiveExportWizard, LazyArchiveImportWizard } from "./deferred-panels.js";
import { downloadJson } from "./sheet-format.js";
import type { ArchiveExportVersion, ArchiveRedactionMode } from "./workspace-types.js";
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
  openFirstMap(): void;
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
  const firstCampaign = !selectedCampaign && snapshotRef.current.campaigns.length === 0;
  const { userId } = realtimeSelectionRef.current;
  const organization = snapshotRef.current.session?.organization?.id;
  const epoch = getSessionTransportEpoch();
  const workspace = useMemo(() => ({}), [campaignId, userId, organization, epoch, firstCampaign, blankCanvasDemoOpen, canManageArchives, snapshotReady]);
  const activeWorkspace = useRef<object | undefined>(undefined);
  const rollbackIntent = useRef<{ operationId: string; revision: string; key: string } | undefined>(undefined);
  const loadSequence = useRef(0);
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
  const [archiveTransfer, setArchiveTransfer] = useState<ArchiveTransferState>();
  const archiveTransferAbortRef = useRef<AbortController | null>(null);
  const [jsonBusy, setJsonBusy] = useState(false);
  const active = () => activeWorkspace.current === workspace && snapshotReady && !blankCanvasDemoOpen && (canManageArchives || firstCampaign) &&
    realtimeSelectionRef.current.userId === userId && realtimeSelectionRef.current.campaignId === campaignId &&
    getSessionTransportEpoch() === epoch && snapshotRef.current.session?.organization?.id === organization;
  const importer = useArchiveImport({
    workspace, firstCampaign, selectedName: selectedCampaign?.name, selectedId: campaignId, active, controller: archiveTransferAbortRef,
    transfer: setArchiveTransfer, setStatus,
    async committed(result, reviewedTarget) {
      const destination = result.importedCampaignIds[0] ?? reviewedTarget ?? campaignId;
      if (destination !== campaignId) {
        selectWorkspaceContext(destination);
        // Selecting the new campaign closes the old import view. Report the
        // result in the destination only if this seat is still looking at it.
        const stillHere = () => realtimeSelectionRef.current.campaignId === destination &&
          realtimeSelectionRef.current.userId === userId && getSessionTransportEpoch() === epoch;
        try {
          await refresh(destination, "", { syncStatus: false });
          if (firstCampaign && stillHere() && snapshotRef.current.scenes.some(scene => scene.campaignId === destination)) {
            options.openFirstMap();
          }
        } catch {
          if (stillHere()) setStatus("Campaign imported. The new table could not load. Refresh to open it.");
        }
        return;
      }
      await refresh(destination, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      if (!active()) return;
      await loadArchiveImportOperations();
      if (active() && result.operation) setSelectedArchiveImportOperationId(result.operation.id);
    },
  });
  const archiveTransferBusy = archiveTransferIsBusy(archiveTransfer) || importer.importing || archiveImportRecoveryBusy || jsonBusy;

  useLayoutEffect(() => {
    activeWorkspace.current = workspace;
    setArchiveTransfer(undefined);
    setJsonBusy(false);
    setArchiveExportStatus("No archive exported this session");
    setArchiveExportWorldId("");
    setArchiveImportOperations([]);
    setSelectedArchiveImportOperationId("");
    setArchiveImportRollbackPreview(undefined);
    setArchiveImportRecoveryBusy(false);
    rollbackIntent.current = undefined;
    return () => {
      activeWorkspace.current = undefined;
      archiveTransferAbortRef.current?.abort();
      archiveTransferAbortRef.current = null;
    };
  }, [workspace]);

  useEffect(() => {
    if (!snapshotReady || blankCanvasDemoOpen || !campaignId || !canManageArchives) return;
    void loadArchiveImportOperations().catch(() => {
      if (active()) setStatus("Archive rollback history could not be loaded.");
    });
  }, [workspace]);

  function updateArchiveExportCollection(collection: ArchiveExportCollection, checked: boolean) {
    setArchiveExportCollections((current) => {
      const next = checked ? [...new Set([...current, collection])] : current.filter((item) => item !== collection);
      return next.length > 0 ? next : current;
    });
  }

  async function loadArchiveImportOperations() {
    if (!active() || !campaignId || !canManageArchives) return;
    const sequence = ++loadSequence.current;
    const result = await apiGet<{ items: ArchiveImportOperationSummary[] }>(`/api/v1/campaigns/${campaignId}/archive-import-operations`);
    if (!active() || sequence !== loadSequence.current) return;
    setArchiveImportOperations(result.items);
    setSelectedArchiveImportOperationId((current) => result.items.some((operation) => operation.id === current) ? current : (result.items[0]?.id ?? ""));
  }

  async function previewArchiveImportRollback(operationId: string) {
    const campaign = snapshotRef.current.campaigns.find((candidate) => candidate.id === campaignId);
    if (!active() || !campaign || !operationId || archiveTransferBusy) return;
    rollbackIntent.current = undefined;
    setArchiveImportRollbackPreview(undefined);
    setArchiveImportRecoveryBusy(true);
    try {
      const preview = await apiGet<ArchiveImportRollbackPreview>(`/api/v1/campaigns/${campaignId}/archive-import-operations/${operationId}/preview`);
      if (!active() || preview.id !== operationId) return;
      rollbackIntent.current = { operationId, revision: campaign.updatedAt, key: `archive-import-rollback:${operationId}:${browserUuid()}` };
      setArchiveImportRollbackPreview(preview);
      setStatus(preview.conflicts.length > 0 ? `Rollback review preserves ${preview.conflicts.length} changed records` : "Archive rollback review ready");
    } finally {
      if (active()) setArchiveImportRecoveryBusy(false);
    }
  }

  async function rollbackArchiveImport(operationId: string) {
    const intent = rollbackIntent.current;
    if (!active() || archiveTransferBusy || !intent || intent.operationId !== operationId) return;
    const fallbackCampaignId = snapshotRef.current.campaigns.find((candidate) => candidate.id !== campaignId)?.id;
    setArchiveImportRecoveryBusy(true);
    try {
      const result = await apiPost<ArchiveImportRollbackResult>(
        `/api/v1/campaigns/${campaignId}/archive-import-operations/${operationId}/rollback`,
        { expectedUpdatedAt: intent.revision, confirmOperationId: operationId },
        { idempotencyKey: intent.key }
      );
      if (!active()) return;
      rollbackIntent.current = undefined;
      setArchiveImportRollbackPreview(undefined);
      setStatus(result.conflicts.length > 0 ? `Rollback preserved ${result.conflicts.length} changed records` : "Archive import rolled back");
      if (result.campaignUpdatedAt) {
        await refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
        await loadArchiveImportOperations();
      } else {
        await recoverDeletedArchiveImportWorkspace({ fallbackCampaignId, clearRecoveryState: () => { setArchiveImportOperations([]); setSelectedArchiveImportOperationId(""); }, selectWorkspaceContext, refreshWorkspace: (targetCampaignId, targetSceneId) => refresh(targetCampaignId, targetSceneId, { syncStatus: false }) });
      }
    } finally {
      if (active()) setArchiveImportRecoveryBusy(false);
    }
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
    if (!active() || archiveTransferBusy || archiveTransferAbortRef.current) return;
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
        onProgress: (progress) => active() && !controller.signal.aborted && setArchiveTransfer({
          direction: "export",
          phase: "transferring",
          fileName,
          loadedBytes: progress.loadedBytes,
          totalBytes: progress.totalBytes
        })
      });
      if (!active()) return;
      setArchiveTransfer({ direction: "export", phase: "complete", fileName, loadedBytes: result.bytesWritten, totalBytes: result.bytesWritten });
      setArchiveExportStatus(`${scopeLabel} archive streamed directly to disk as ${archiveExportVersion}`);
    } catch (error) {
      if (!active()) return;
      const cancelled = isArchiveTransferAbort(error);
      const message = error instanceof Error ? error.message : String(error);
      setArchiveTransfer({ direction: "export", phase: cancelled ? "cancelled" : "failed", fileName, loadedBytes: 0, ...(!cancelled ? { error: message } : {}) });
      setArchiveExportStatus(cancelled ? "Archive export cancelled" : message);
    } finally {
      if (archiveTransferAbortRef.current === controller) archiveTransferAbortRef.current = null;
    }
  }

  async function exportJson(report = false) {
    if (archiveTransferBusy || archiveTransferAbortRef.current || !active()) return;
    const controller = new AbortController();
    archiveTransferAbortRef.current = controller;
    setJsonBusy(true);
    setArchiveTransfer(undefined);
    setArchiveExportStatus(report ? "Preparing issue report" : "Preparing small JSON archive export");
    try {
      const endpoint = report ? "dogfood-report-bundle" : "export?" + archiveExportParams().toString();
      const data = await apiGet<object>(`/api/v1/campaigns/${campaignId}/${endpoint}`, { signal: controller.signal });
      if (!active() || controller.signal.aborted) return;
      const label = archiveExportScopeLabel();
      const suffix = report ? "dogfood-report-bundle.json" : label + ".ottx.json";
      downloadJson((selectedCampaign?.name ?? "campaign") + "-" + suffix, data);
      setArchiveExportStatus(report ? "Dogfood report bundle exported" : `${label} archive exported as legacy JSON ${archiveExportVersion}`);
      if (report) setStatus("Dogfood report bundle exported");
    } finally {
      if (archiveTransferAbortRef.current === controller) archiveTransferAbortRef.current = null;
      if (active()) setJsonBusy(false);
    }
  }

  function renderFirstArchiveImport() {
    if (!firstCampaign || blankCanvasDemoOpen) return null;
    return <DeferredPanel label="first campaign archive">
      <div className="first-campaign-import">
        <ArchiveTransferProgress state={archiveTransfer} onCancel={cancelArchiveTransfer} />
        <LazyArchiveImportWizard {...importer} transferBusy={archiveTransferBusy}>{null}</LazyArchiveImportWizard>
      </div>
    </DeferredPanel>;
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
          onStreamExport={() => void exportCampaignStream().catch((error) => { if (active()) reportError(error); })}
          onJsonExport={() => void exportJson().catch((error) => { if (active()) setArchiveExportStatus(error instanceof Error ? error.message : String(error)); })}
        />
        <button className="ghost-button" disabled={archiveTransferBusy} onClick={() => exportJson(true).catch((error) => { if (active()) reportError(error); })} title="Download a redacted issue report bundle">
          <Download size={16} /> Report Bundle
        </button>
        <ArchiveTransferProgress state={archiveTransfer} onCancel={cancelArchiveTransfer} />
        <LazyArchiveImportWizard {...importer} transferBusy={archiveTransferBusy}>
          <ArchiveImportRecovery
            operations={archiveImportOperations}
            selectedOperationId={selectedArchiveImportOperationId}
            preview={archiveImportRollbackPreview}
            busy={archiveTransferBusy}
            onSelect={(operationId) => {
              rollbackIntent.current = undefined;
              setSelectedArchiveImportOperationId(operationId);
              setArchiveImportRollbackPreview(undefined);
            }}
            onPreview={(operationId) => void previewArchiveImportRollback(operationId).catch((error) => { if (active()) reportError(error); })}
            onRollback={(operationId) => void rollbackArchiveImport(operationId).catch((error) => { if (active()) reportError(error); })}
          />
        </LazyArchiveImportWizard>
      </DeferredPanel>
    );
  }

  return { renderArchivesPanel, renderFirstArchiveImport, archiveReportReady: Boolean(importer.report || importer.review) };
}
