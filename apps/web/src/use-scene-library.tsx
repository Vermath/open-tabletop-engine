import { browserUuid } from "./browser-uuid.js";
import type { MapAsset, PermissionName, Scene, SceneCreationReceipt, SceneDuplicationPlan, SceneDuplicationRequest, SceneDuplicationResult } from "@open-tabletop/core";
import { Upload } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { apiPatch, apiPost } from "./api.js";
import { SceneManagerTabs } from "./scene-manager-tabs.js";
import { worldFilterMatchesScene, type WorldAtlasFilter } from "./world-scene-filter.js";
import { formatNumber } from "./sheet-format.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { WorkspaceMode } from "./workspace-types.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests } from "./use-workspace-requests.js";

interface SceneLibraryOptions {
  campaignId: string;
  sceneId: string;
  selectedScene?: Scene;
  orderedScenes: Scene[];
  accessibleScenes: Scene[];
  workspaceMode: WorkspaceMode;
  selectedWorldId: WorldAtlasFilter;
  snapshotRef: SnapshotUpdates["snapshotRef"];
  requests: Pick<WorkspaceRequests, "runWorkspaceBoundAction" | "workspaceBoundRequestIsCurrent" | "currentWorkspaceRequestIdentity">;
  refresh: RefreshWorkspace;
  hasPermission(permission: PermissionName): boolean;
  setStatus(message: string): void;
  setSceneId(id: string): void;
  selectCreatedScene(scene: SceneCreationReceipt): boolean;
}

type SceneFilterOptions = {
  sceneEditDirty: boolean;
  reportError(error: unknown): void;
} & (
  | { mode: "prep" }
  | { mode: "manage"; assets: MapAsset[]; canSelectPrepScenes: boolean; selectScene(id: string): void; importMap?(): void }
);

export type SceneLibrary = ReturnType<typeof useSceneLibrary>;

/** Prep and Manage share filters, selection and the same atomic copy preview. */
export function useSceneLibrary(options: SceneLibraryOptions) {
  const {
    campaignId, sceneId, selectedScene, accessibleScenes, workspaceMode, selectedWorldId,
    snapshotRef, requests, refresh, hasPermission, setStatus, setSceneId, selectCreatedScene
  } = options;
  const { runWorkspaceBoundAction, workspaceBoundRequestIsCurrent, currentWorkspaceRequestIdentity } = requests;
  const { userId } = currentWorkspaceRequestIdentity();
  const [sceneFolderFilter, setSceneFolderFilter] = useState("all");
  const [sceneSearch, setSceneSearch] = useState("");
  const [bulkSceneFolder, setBulkSceneFolder] = useState("");
  const [selectedPrepSceneIds, setSelectedPrepSceneIds] = useState<string[]>([]);
  const [sceneDuplicationReview, setSceneDuplicationReview] = useState<{ request: SceneDuplicationRequest; plan: SceneDuplicationPlan }>();
  const [pendingDuplication, setPendingDuplication] = useState<SceneDuplicationRequest>();
  const sceneDuplicationBusy = !!pendingDuplication;

  const sceneFolderOptions = useMemo(() => [...new Set(accessibleScenes.map((scene) => scene.folder?.trim()).filter((folder): folder is string => Boolean(folder)))].sort((left, right) => left.localeCompare(right)), [accessibleScenes]);
  const sceneFolderCounts = useMemo(() => accessibleScenes.reduce<Record<string, number>>((counts, scene) => {
    const folder = scene.folder?.trim() || "Unfiled";
    counts[folder] = (counts[folder] ?? 0) + 1;
    return counts;
  }, {}), [accessibleScenes]);
  const normalizedSceneSearch = sceneSearch.trim().toLocaleLowerCase();
  // Live has no library filter controls. Keep Prep's draft filters for the
  // next visit without letting them hide the live board or a shared scene.
  const visibleScenes = useMemo(() => workspaceMode === "live" ? accessibleScenes : accessibleScenes
    .filter((scene) => workspaceMode !== "prep" || worldFilterMatchesScene(scene, selectedWorldId))
    .filter((scene) => sceneFolderFilter === "all" || scene.folder === sceneFolderFilter)
    .filter((scene) => !normalizedSceneSearch || [scene.name, scene.folder ?? "", scene.id].some((value) => value.toLocaleLowerCase().includes(normalizedSceneSearch))),
  [accessibleScenes, workspaceMode, selectedWorldId, sceneFolderFilter, normalizedSceneSearch]);
  const selectedPrepScenes = useMemo(() => {
    const selected = new Set(selectedPrepSceneIds);
    return visibleScenes.filter((scene) => selected.has(scene.id));
  }, [visibleScenes, selectedPrepSceneIds]);

  useEffect(() => {
    setSceneFolderFilter("all");
    setSceneSearch("");
    setSelectedPrepSceneIds([]);
    setBulkSceneFolder("");
    setSceneDuplicationReview(undefined);
    setPendingDuplication(undefined);
  }, [campaignId, userId]);

  useEffect(() => {
    if (sceneFolderFilter === "all") return;
    if (!sceneFolderOptions.includes(sceneFolderFilter)) setSceneFolderFilter("all");
  }, [sceneFolderFilter, sceneFolderOptions]);

  function resetSceneFilters() {
    setSceneFolderFilter("all");
    setSceneSearch("");
  }

  function removeFromSelection(sceneId: string) {
    setSelectedPrepSceneIds((current) => current.filter((id) => id !== sceneId));
  }

  function togglePrepSceneSelection(sceneIdToToggle: string, checked: boolean) {
    setSceneDuplicationReview(undefined);
    setSelectedPrepSceneIds((current) => {
      if (checked) return current.includes(sceneIdToToggle) ? current : [...current, sceneIdToToggle];
      return current.filter((id) => id !== sceneIdToToggle);
    });
  }

  function selectVisiblePrepScenes() {
    const nextIds = visibleScenes.map((scene) => scene.id);
    setSceneDuplicationReview(undefined);
    setSelectedPrepSceneIds(nextIds);
    setStatus(`Selected ${nextIds.length} visible scenes`);
  }

  function clearPrepSceneSelection() {
    setSceneDuplicationReview(undefined);
    setSelectedPrepSceneIds([]);
    setStatus("Cleared scene selection");
  }

  async function moveScenesToFolder(scope: "visible" | "selected", sceneEditDirty: boolean) {
    if (sceneEditDirty) {
      setStatus("Save or discard scene changes before moving scenes");
      return;
    }
    const scenes = scope === "visible" ? visibleScenes : selectedPrepScenes;
    if (scenes.length === 0) {
      setStatus(`No ${scope} scenes to move`);
      return;
    }
    const folder = bulkSceneFolder.trim();
    const nextSceneId = selectedScene?.id ?? scenes[0]?.id ?? "";
    await runWorkspaceBoundAction(async (request) => {
      for (const scene of scenes) {
        if (!workspaceBoundRequestIsCurrent(request)) return;
        const payload = { folder: folder || null, expectedUpdatedAt: scene.updatedAt };
        await apiPatch<Scene>(`/api/v1/scenes/${scene.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`scene:folder:${scene.id}`, scene.updatedAt, payload) });
      }
    }, async () => {
      setSceneFolderFilter(folder || "all");
      setSceneSearch("");
      if (scope === "selected") setSelectedPrepSceneIds(scenes.map((scene) => scene.id));
      setStatus(`Moved ${scenes.length} ${scope} scenes to ${folder || "Unfiled"}`);
      await refresh(campaignId, nextSceneId, { syncStatus: false });
    });
  }

  async function runSceneDuplication(
    request: SceneDuplicationRequest,
    submit: (signal: AbortSignal) => Promise<SceneDuplicationResult>,
    onCurrentResult: (result: SceneDuplicationResult) => void | Promise<void>
  ) {
    setPendingDuplication(request);
    try {
      await runWorkspaceBoundAction(({ controller }) => submit(controller.signal), onCurrentResult);
    } finally {
      setPendingDuplication((current) => current === request ? undefined : current);
    }
  }

  async function duplicateSelectedPrepScenes(sceneEditDirty: boolean) {
    if (sceneEditDirty) {
      setStatus("Save or discard scene changes before duplicating scenes");
      return;
    }
    if (selectedPrepScenes.length === 0) {
      setStatus("No selected scenes to duplicate");
      return;
    }
    const targetCampaign = snapshotRef.current.campaigns.find((campaign) => campaign.id === campaignId);
    if (!targetCampaign) throw new Error("Campaign is unavailable. Refresh and try again.");
    const currentSources = selectedPrepScenes.map((scene) => snapshotRef.current.scenes.find((candidate) => candidate.id === scene.id && candidate.campaignId === campaignId));
    if (currentSources.some((scene) => !scene)) throw new Error("A selected scene is unavailable. Refresh and try again.");
    const operationId = `scene-duplication:${browserUuid()}`;
    const request: SceneDuplicationRequest = {
      operationId,
      expectedUpdatedAt: targetCampaign.updatedAt,
      sources: currentSources.map((scene) => ({ sceneId: scene!.id, expectedUpdatedAt: scene!.updatedAt })),
    };
    await runSceneDuplication(request,
      (signal) => apiPost<SceneDuplicationResult>(`/api/v1/campaigns/${campaignId}/scene-duplications`, { ...request, dryRun: true }, { signal, idempotencyKey: `${operationId}:preview` }),
      (result) => {
        setSceneDuplicationReview({ request, plan: result.plan });
        setStatus(`Reviewed ${result.plan.counts.scenes} scene copies and ${result.plan.skippedReferences.length} skipped references`);
      }
    );
  }

  async function confirmSelectedPrepSceneDuplication() {
    if (!sceneDuplicationReview || sceneDuplicationBusy) return;
    const { request } = sceneDuplicationReview;
    await runSceneDuplication(request,
      (signal) => apiPost<SceneDuplicationResult>(`/api/v1/campaigns/${campaignId}/scene-duplications`, { ...request, dryRun: false }, { signal, idempotencyKey: `${request.operationId}:commit` }),
      async (result) => {
        const nextScene = result.scenes.at(-1);
        if (nextScene && !selectCreatedScene({ ...nextScene, campaignUpdatedAt: result.campaign?.updatedAt })) return;
        resetSceneFilters();
        setSelectedPrepSceneIds(result.scenes.map((scene) => scene.id));
        setSceneDuplicationReview(undefined);
        setStatus(`Duplicated ${result.plan.counts.scenes} scenes, ${result.plan.counts.tokens} tokens, and ${result.plan.counts.actors} actors atomically`);
        await refresh(campaignId, nextScene?.id ?? selectedScene?.id ?? sceneId, { syncStatus: false });
      }
    );
  }

  function renderSceneDuplicationReview(reportError: (error: unknown) => void) {
    if (!sceneDuplicationReview) return null;
    const sceneCopies = sceneDuplicationReview.plan.copies.filter((copy) => copy.collection === "scenes");
    return (
      <section className="asset-pressure-list" aria-label="Scene duplication review">
        <div className="operator-row tool-call-row">
          <span>Atomic copy plan</span>
          <strong>{formatNumber(sceneDuplicationReview.plan.counts.scenes)} scenes / {formatNumber(sceneDuplicationReview.plan.counts.tokens)} tokens / {formatNumber(sceneDuplicationReview.plan.counts.actors)} actors</strong>
        </div>
        <ul aria-label="Planned scene copies">
          {sceneCopies.map((copy) => <li key={copy.targetId}>{copy.sourceName ?? copy.sourceId} to {copy.targetName ?? copy.targetId}</li>)}
        </ul>
        {sceneDuplicationReview.plan.skippedReferences.length > 0 && (
          <>
            <p className="account-summary">Skipped references are left unchanged:</p>
            <ul aria-label="Skipped scene duplication references">
              {sceneDuplicationReview.plan.skippedReferences.map((reference) => <li key={`${reference.collection}:${reference.id}`}>{reference.collection} {reference.id}: {reference.reason.replaceAll("_", " ")}</li>)}
            </ul>
          </>
        )}
        <div className="button-row">
          <button className="ghost-button" type="button" disabled={sceneDuplicationBusy} onClick={() => confirmSelectedPrepSceneDuplication().catch((error) => reportError(error))}>
            Confirm duplicate selected scenes
          </button>
          <button className="ghost-button" type="button" disabled={sceneDuplicationBusy} onClick={() => setSceneDuplicationReview(undefined)}>
            Cancel duplication
          </button>
        </div>
      </section>
    );
  }

  function renderSceneFilters(options: SceneFilterOptions) {
    const { sceneEditDirty, reportError } = options;
    const managing = options.mode === "manage";
    const selectScene = managing ? options.selectScene : setSceneId;
    return (
      <div
        id={managing ? undefined : "scene-management-tools"}
        className={managing ? "scene-filter-panel manage-scene-filter-panel" : "scene-filter-panel workspace-scene-filter-panel"}
        aria-label="Scene prep filters"
      >
        {managing && options.importMap && hasPermission("scene.create") && <button className="ghost-button" type="button" disabled={sceneEditDirty} onClick={options.importMap}><Upload size={14} aria-hidden="true" /> Import map</button>}
        <select
          aria-label="Scene folder filter"
          value={sceneFolderFilter}
          onChange={(event) => {
            if (managing && sceneEditDirty) {
              setStatus("Save or discard scene changes before changing scene filters");
              return;
            }
            const nextFolder = event.target.value;
            setSceneFolderFilter(nextFolder);
            const nextScene = nextFolder === "all" ? accessibleScenes[0] : accessibleScenes.find((scene) => scene.folder === nextFolder);
            if (nextScene && (nextFolder !== "all" || !selectedScene)) selectScene(nextScene.id);
          }}
        >
          <option value="all">All scenes ({formatNumber(accessibleScenes.length)})</option>
          {sceneFolderOptions.map((folder) => (
            <option key={folder} value={folder}>
              {folder} ({formatNumber(sceneFolderCounts[folder] ?? 0)})
            </option>
          ))}
        </select>
        <input aria-label="Scene search" value={sceneSearch} placeholder="Search scenes" onChange={(event) => setSceneSearch(event.target.value)} />
        <span role="status" aria-label="Scene filter summary">{formatNumber(visibleScenes.length)} of {formatNumber(accessibleScenes.length)} scenes</span>
        <span role="status" aria-label="Scene selection summary">{formatNumber(selectedPrepScenes.length)} selected</span>
        {managing && workspaceMode === "manage" && <SceneManagerTabs assets={options.assets} canSelectScenes={options.canSelectPrepScenes} scenes={visibleScenes} selectedSceneId={sceneId} selectedSceneIds={selectedPrepSceneIds} onSelectScene={selectScene} onToggleSceneSelection={togglePrepSceneSelection} />}
        {(hasPermission("scene.update") || hasPermission("scene.create")) && (
          <div className="button-row">
            {hasPermission("scene.update") && <input aria-label="Bulk scene folder" value={bulkSceneFolder} placeholder="Move visible to folder" onChange={(event) => setBulkSceneFolder(event.target.value)} />}
            {hasPermission("scene.update") && <button className="ghost-button" type="button" disabled={(managing && sceneEditDirty) || visibleScenes.length === 0} onClick={() => moveScenesToFolder("visible", sceneEditDirty).catch((error) => reportError(error))}>
              Move visible scenes
            </button>}
            <button className="ghost-button" type="button" disabled={visibleScenes.length === 0} onClick={selectVisiblePrepScenes}>
              Select visible scenes
            </button>
            <button className="ghost-button" type="button" disabled={selectedPrepScenes.length === 0} onClick={clearPrepSceneSelection}>
              Clear selected scenes
            </button>
            {hasPermission("scene.update") && <button className="ghost-button" type="button" disabled={sceneEditDirty || selectedPrepScenes.length === 0} onClick={() => moveScenesToFolder("selected", sceneEditDirty).catch((error) => reportError(error))}>
              Move selected scenes
            </button>}
            {hasPermission("scene.create") && <button className="ghost-button" type="button" disabled={sceneEditDirty || sceneDuplicationBusy || selectedPrepScenes.length === 0} onClick={() => duplicateSelectedPrepScenes(sceneEditDirty).catch((error) => reportError(error))}>
              Duplicate selected scenes
            </button>}
          </div>
        )}
        {renderSceneDuplicationReview(reportError)}
      </div>
    );
  }

  return {
    visibleScenes, selectedPrepScenes, selectedPrepSceneIds, togglePrepSceneSelection,
    resetSceneFilters, renderSceneFilters, removeFromSelection, sceneDuplicationBusy, runSceneDuplication, selectCreatedScene
  };
}
