import type { GridType, MapAsset, Scene, SceneCreationReceipt } from "@open-tabletop/core";
import { Plus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { apiPost } from "./api.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { normalizeSceneSizeValue, normalizeSceneGridSize, sceneDimensionsFromCells, type SceneSizePreset } from "./scene-size.js";
import { readSceneMapDimensions, sceneMapNativeDimensions } from "./scene-map-preparation.js";
import { SceneGridFields, SceneVisibilityField } from "./scene-grid-fields.js";
import { SceneBackgroundOptions, SceneSizePresets } from "./scene-manager-fields.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests } from "./use-workspace-requests.js";

export type DemoSceneInput = Pick<Scene, "name" | "width" | "height" | "gridType" | "gridSize" | "active" | "metadata"> & Partial<Pick<Scene, "worldId" | "folder" | "backgroundAssetId" | "sortOrder" | "gridOrigin">>;

interface SceneCreationOptions {
  selectedCampaignId?: string;
  sceneId: string;
  orderedScenes: Scene[];
  snapshotRef: SnapshotUpdates["snapshotRef"];
  sceneEditDirty: boolean;
  requests: Pick<WorkspaceRequests, "currentWorkspaceRequestIdentity" | "workspaceIdentityIsCurrent" | "runSharedMutation">;
  refresh: RefreshWorkspace;
  blankCanvasDemoOpen: boolean;
  createDemoScene(input: DemoSceneInput): Scene;
  onCreated(scene: SceneCreationReceipt): void;
  setStatus(message: string): void;
}

/** Share the same draft and revision guards across the drawer, prep tabs and empty board. */
export function useSceneCreation(options: SceneCreationOptions) {
  const {
    selectedCampaignId, sceneId, orderedScenes, snapshotRef, sceneEditDirty, requests, refresh,
    blankCanvasDemoOpen, createDemoScene, onCreated, setStatus
  } = options;
  const { currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent, runSharedMutation } = requests;
  const [newSceneName, setNewSceneName] = useState("");
  const [newSceneFolder, setNewSceneFolder] = useState("prep");
  const [newSceneWidth, setNewSceneWidth] = useState(1200);
  const [newSceneHeight, setNewSceneHeight] = useState(800);
  const [newSceneGridType, setNewSceneGridType] = useState<GridType>("square");
  const [newSceneGridSize, setNewSceneGridSize] = useState(50);
  const [newSceneVisibilityMode, setNewSceneVisibilityMode] = useState<NonNullable<Scene["visibilityMode"]>>("fog");
  const [newSceneActive, setNewSceneActive] = useState(false);
  const [pending, setPending] = useState(false);
  const [newSceneBackgroundAssetId, setNewSceneBackgroundAssetId] = useState("");
  const [newSceneSizeCustomized, setNewSceneSizeCustomized] = useState(false);

  useEffect(() => {
    setNewSceneActive(false);
    setNewSceneGridType("square");
    setNewSceneVisibilityMode("fog");
  }, [selectedCampaignId]);

  function applyNewSceneSizePreset(preset: SceneSizePreset): void {
    const gridSize = normalizeSceneGridSize(newSceneGridSize, 50);
    const dimensions = sceneDimensionsFromCells(preset, gridSize);
    setNewSceneWidth(dimensions.width);
    setNewSceneHeight(dimensions.height);
    setNewSceneSizeCustomized(true);
  }

  async function createScene(options: { insertBeforeScene?: Scene; active?: boolean } = {}) {
    if (sceneEditDirty) {
      setStatus("Save or discard scene changes before creating another scene");
      return;
    }
    const request = currentWorkspaceRequestIdentity();
    const submittedName = newSceneName;
    const name = submittedName.trim();
    const gridSize = normalizeSceneGridSize(newSceneGridSize, 50);
    const backgroundAsset = snapshotRef.current.assets.find((asset) => asset.id === newSceneBackgroundAssetId);
    const imageDimensions = backgroundAsset && !newSceneSizeCustomized ? await readSceneMapDimensions(backgroundAsset) : undefined;
    if (!workspaceIdentityIsCurrent(request)) return;
    const insertBeforeScene = options.insertBeforeScene;
    const insertBeforeIndex = insertBeforeScene ? orderedScenes.findIndex((scene) => scene.id === insertBeforeScene.id) : -1;
    const previousScene = insertBeforeIndex > 0 ? orderedScenes[insertBeforeIndex - 1] : undefined;
    const sortOrder = insertBeforeScene && insertBeforeIndex >= 0
      ? previousScene && previousScene.sortOrder < insertBeforeScene.sortOrder
        ? previousScene.sortOrder + (insertBeforeScene.sortOrder - previousScene.sortOrder) / 2
        : insertBeforeScene.sortOrder - 1
      : (orderedScenes.at(-1)?.sortOrder ?? 0) + 1;
    const targetCampaign = snapshotRef.current.campaigns.find((campaign) => campaign.id === request.campaignId);
    if (!targetCampaign) throw new Error("Campaign is unavailable. Refresh and try again.");
    const payload = {
      name: name || `Scene ${orderedScenes.length + 1}`,
      folder: newSceneFolder.trim() || undefined,
      width: imageDimensions?.width ?? Math.max(newSceneBackgroundAssetId ? 1 : 200, normalizeSceneSizeValue(newSceneWidth, 1200)),
      height: imageDimensions?.height ?? Math.max(newSceneBackgroundAssetId ? 1 : 200, normalizeSceneSizeValue(newSceneHeight, 800)),
      gridType: newSceneGridType,
      visibilityMode: newSceneVisibilityMode,
      ...(newSceneGridType !== "gridless" ? { gridSize } : {}),
      backgroundAssetId: newSceneBackgroundAssetId || undefined,
      active: (options.active ?? newSceneActive) || orderedScenes.length === 0,
      sortOrder,
      expectedUpdatedAt: targetCampaign.updatedAt
    };
    const scene = blankCanvasDemoOpen
      ? createDemoScene({ ...payload, gridSize, metadata: { gridOverlayVisible: true, mapCalibrationComplete: newSceneGridType === "gridless" && Boolean(newSceneBackgroundAssetId), mapCalibrationCompletedAt: null } })
      : await runSharedMutation(() => apiPost<SceneCreationReceipt>(`/api/v1/campaigns/${request.campaignId}/scenes`, payload, { idempotencyKey: sharedMutationIdempotencyKey(`scene:create:${request.campaignId}`, targetCampaign.updatedAt, payload) }), request.campaignId, sceneId);
    if (!workspaceIdentityIsCurrent(request)) return;
    onCreated(scene);
    setNewSceneName((current) => current === submittedName ? "" : current);
    setNewSceneActive(false);
    setStatus(`${scene.name} created`);
    await refresh(request.campaignId, scene.id);
  }

  function renderSceneCreation(campaignMapAssets: MapAsset[], reportError: (error: unknown) => void, builder?: ReactNode) {
    return (
      <details className="account-box create-drawer">
        <summary><Plus size={15} /> New scene</summary>
        {builder}
        <form
          className="create-drawer-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (pending) return;
            setPending(true);
            createScene().catch(reportError).finally(() => setPending(false));
          }}
        >
          <div className="section-title">Scene Setup</div>
          <div className="admin-form-grid scene-field-grid">
            <label className="span-full">
              <span>Name</span>
              <input aria-label="Scene name" value={newSceneName} placeholder="Scene name" onChange={(event) => setNewSceneName(event.target.value)} />
            </label>
            <label>
              <span>Folder</span>
              <input aria-label="Scene folder" value={newSceneFolder} placeholder="prep" onChange={(event) => setNewSceneFolder(event.target.value)} />
            </label>
            <label>
              <span>Width</span>
              <input aria-label="Scene width" type="number" min={newSceneBackgroundAssetId ? 1 : 200} value={newSceneWidth} onChange={(event) => { setNewSceneSizeCustomized(true); setNewSceneWidth(Number(event.target.value)); }} />
            </label>
            <label>
              <span>Height</span>
              <input aria-label="Scene height" type="number" min={newSceneBackgroundAssetId ? 1 : 200} value={newSceneHeight} onChange={(event) => { setNewSceneSizeCustomized(true); setNewSceneHeight(Number(event.target.value)); }} />
            </label>
            <SceneGridFields mode="create" gridType={newSceneGridType} gridSize={newSceneGridSize} onGridTypeChange={setNewSceneGridType} onGridSizeChange={setNewSceneGridSize} />
            <SceneVisibilityField mode="create" value={newSceneVisibilityMode} onChange={setNewSceneVisibilityMode} />
            <label className="span-full">
              <span>Background</span>
              <select aria-label="Scene background asset" value={newSceneBackgroundAssetId} onChange={(event) => {
                setNewSceneBackgroundAssetId(event.target.value);
                setNewSceneSizeCustomized(false);
                const asset = campaignMapAssets.find((candidate) => candidate.id === event.target.value);
                const dimensions = asset ? sceneMapNativeDimensions(asset) : undefined;
                if (dimensions) { setNewSceneWidth(dimensions.width); setNewSceneHeight(dimensions.height); }
              }}>
                <SceneBackgroundOptions campaignMapAssets={campaignMapAssets} />
              </select>
            </label>
          </div>
          <SceneSizePresets
            mode="create"
            gridType={newSceneGridType}
            gridSize={newSceneGridSize}
            width={newSceneWidth}
            height={newSceneHeight}
            onSelect={applyNewSceneSizePreset}
          />
          <label className="inline-check">
            <input type="checkbox" checked={newSceneActive} disabled={pending} onChange={(event) => setNewSceneActive(event.target.checked)} />
            <span>Activate for players</span>
          </label>
          <button className="ghost-button wide" type="submit" disabled={pending}>
            <Plus size={16} /> Add Scene
          </button>
        </form>
      </details>
    );
  }

  return { createScene, renderSceneCreation };
}
