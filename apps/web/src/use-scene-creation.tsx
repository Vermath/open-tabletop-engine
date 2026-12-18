import type { MapAsset, Scene } from "@open-tabletop/core";
import { Plus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { apiPost, type CampaignMemberInfo } from "./api.js";
import { isMapBackground } from "./map-media.js";
import { creationDraftKey, newSceneDraft, validNewSceneDraft } from "./scene-settings-draft.js";
import { activeTableSeat } from "./table-seat.js";
import { useDraftDiscard } from "./editor-draft-discard.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { normalizeSceneSizeValue, normalizeSceneGridSize, sceneDimensionsFromCells, type SceneSizePreset } from "./scene-size.js";
import { readSceneMapDimensions, sceneMapNativeDimensions } from "./scene-map-preparation.js";
import { SceneGridFields, SceneVisibilityField } from "./scene-grid-fields.js";
import { SceneBackgroundOptions, SceneSizePresets } from "./scene-manager-fields.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests } from "./use-workspace-requests.js";

export type DemoSceneInput = Pick<Scene, "name" | "width" | "height" | "gridType" | "gridSize" | "active" | "metadata"> & Partial<Pick<Scene, "worldId" | "folder" | "backgroundAssetId" | "sortOrder" | "gridOrigin">>;

interface SceneCreationOptions {
  seat?: CampaignMemberInfo;
  selectedCampaignId?: string;
  sceneId: string;
  orderedScenes: Scene[];
  snapshotRef: SnapshotUpdates["snapshotRef"];
  sceneEditDirty: boolean;
  requests: Pick<WorkspaceRequests, "currentWorkspaceRequestIdentity" | "workspaceIdentityIsCurrent" | "runSharedMutation">;
  refresh: RefreshWorkspace;
  blankCanvasDemoOpen: boolean;
  createDemoScene(input: DemoSceneInput): Scene;
  onCreated(scene: Scene): void;
  setStatus(message: string): void;
}

/** Prep reuses settings edited in this tab. A recovered draft stays in the drawer until reviewed. */
export function useSceneCreation(options: SceneCreationOptions) {
  const {
    selectedCampaignId, sceneId, orderedScenes, snapshotRef, sceneEditDirty, requests, refresh,
    blankCanvasDemoOpen, createDemoScene, onCreated, setStatus
  } = options;
  const { currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent, runSharedMutation } = requests;
  const draftKey = blankCanvasDemoOpen ? undefined : creationDraftKey(selectedCampaignId, options.seat);
  const [draft, setDraft, device] = useDeviceDraft(draftKey, newSceneDraft, validNewSceneDraft);
  const removal = useDraftDiscard(device, draft, newSceneDraft());
  const [newSceneActive, setNewSceneActive] = useState(false);
  const [pending, setPending] = useState(false);
  const { width: newSceneWidth, height: newSceneHeight, gridSize: newSceneGridSize,
    gridType: newSceneGridType, backgroundAssetId: newSceneBackgroundAssetId } = draft;
  const edit = (patch: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...patch }));

  useEffect(() => {
    setNewSceneActive(false);
  }, [selectedCampaignId, draftKey]);

  function applyNewSceneSizePreset(preset: SceneSizePreset): void {
    const gridSize = normalizeSceneGridSize(newSceneGridSize, 50);
    const dimensions = sceneDimensionsFromCells(preset, gridSize);
    edit({ ...dimensions, customSize: true });
  }

  async function createScene(options: { insertBeforeScene?: Scene; active?: boolean; source?: "form" | "prep" } = {}) {
    if (sceneEditDirty) {
      setStatus("Save or discard scene changes before creating another scene");
      return;
    }
    const request = currentWorkspaceRequestIdentity();
    const current = () => workspaceIdentityIsCurrent(request) && (blankCanvasDemoOpen ||
      (!!draftKey && draftKey === creationDraftKey(request.campaignId, activeTableSeat(snapshotRef.current, request.campaignId, request.userId))));
    if (!current()) return;
    const useDraft = options.source === "form" || (options.source === "prep" && !device.restored && device.status !== "conflict");
    const input = useDraft ? draft : newSceneDraft();
    const gridSize = normalizeSceneGridSize(input.gridSize, 50);
    const backgroundAsset = snapshotRef.current.assets.find((asset) => asset.id === input.backgroundAssetId &&
      asset.campaignId === request.campaignId && isMapBackground(asset));
    if (input.backgroundAssetId && !backgroundAsset) throw new Error("Choose another background or select No background.");
    const imageDimensions = backgroundAsset && !input.customSize ? await readSceneMapDimensions(backgroundAsset) : undefined;
    if (!current()) return;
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
      name: input.name.trim() || `Scene ${orderedScenes.length + 1}`,
      folder: input.folder.trim() || undefined,
      width: imageDimensions?.width ?? Math.max(backgroundAsset ? 1 : 200, normalizeSceneSizeValue(input.width, 1200)),
      height: imageDimensions?.height ?? Math.max(backgroundAsset ? 1 : 200, normalizeSceneSizeValue(input.height, 800)),
      gridType: input.gridType,
      visibilityMode: input.visibilityMode,
      ...(input.gridType !== "gridless" ? { gridSize } : {}),
      backgroundAssetId: backgroundAsset?.id,
      active: (options.source === "form" ? newSceneActive : options.active === true) || orderedScenes.length === 0,
      sortOrder,
      expectedUpdatedAt: targetCampaign.updatedAt
    };
    const scene = blankCanvasDemoOpen
      ? createDemoScene({ ...payload, gridSize, metadata: { gridOverlayVisible: true, mapCalibrationComplete: input.gridType === "gridless" && Boolean(backgroundAsset), mapCalibrationCompletedAt: null } })
      : await runSharedMutation(() => apiPost<Scene>(`/api/v1/campaigns/${request.campaignId}/scenes`, payload, { idempotencyKey: sharedMutationIdempotencyKey(`scene:create:${request.campaignId}`, targetCampaign.updatedAt, payload) }), request.campaignId, sceneId);
    if (!current()) return;
    onCreated(scene);
    if (useDraft) {
      device.reset({ ...input, name: "", backgroundAssetId: "" });
      setNewSceneActive(false);
    }
    setStatus(`${scene.name} created`);
    await refresh(request.campaignId, scene.id);
  }

  function renderSceneCreation(campaignMapAssets: MapAsset[], reportError: (error: unknown) => void, builder?: ReactNode) {
    const missing = Boolean(newSceneBackgroundAssetId && !campaignMapAssets.some(({ id }) => id === newSceneBackgroundAssetId));
    return (
      <details className="account-box create-drawer">
        <summary><Plus size={15} /> New scene</summary>
        {builder}
        <form
          className="create-drawer-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (pending || missing) return;
            setPending(true);
            createScene({ source: "form" }).catch(reportError).finally(() => setPending(false));
          }}
        >
          <div className="section-title">Scene Setup</div>
          {removal.notice ?? <DeviceDraftNotice status={device.status} />}
          <div className="admin-form-grid scene-field-grid">
            <label className="span-full">
              <span>Name</span>
              <input aria-label="Scene name" value={draft.name} placeholder="Scene name" onChange={(event) => edit({ name: event.target.value })} />
            </label>
            <label>
              <span>Folder</span>
              <input aria-label="Scene folder" value={draft.folder} placeholder="prep" onChange={(event) => edit({ folder: event.target.value })} />
            </label>
            <label>
              <span>Width</span>
              <input aria-label="Scene width" type="number" min={newSceneBackgroundAssetId ? 1 : 200} value={newSceneWidth} onChange={(event) => edit({ width: Number(event.target.value), customSize: true })} />
            </label>
            <label>
              <span>Height</span>
              <input aria-label="Scene height" type="number" min={newSceneBackgroundAssetId ? 1 : 200} value={newSceneHeight} onChange={(event) => edit({ height: Number(event.target.value), customSize: true })} />
            </label>
            <SceneGridFields mode="create" gridType={newSceneGridType} gridSize={newSceneGridSize}
              onGridTypeChange={(gridType) => edit({ gridType })} onGridSizeChange={(gridSize) => edit({ gridSize })} />
            <SceneVisibilityField mode="create" value={draft.visibilityMode} onChange={(visibilityMode) => edit({ visibilityMode })} />
            <label className="span-full">
              <span>Background</span>
              <select aria-label="Scene background asset" value={newSceneBackgroundAssetId} onChange={(event) => {
                const asset = campaignMapAssets.find((candidate) => candidate.id === event.target.value);
                const dimensions = asset ? sceneMapNativeDimensions(asset) : undefined;
                edit({ ...dimensions, backgroundAssetId: event.target.value, customSize: false });
              }}>
                {missing && <option disabled value={newSceneBackgroundAssetId}>Unavailable background</option>}
                <SceneBackgroundOptions campaignMapAssets={campaignMapAssets} />
              </select>
              {missing && <small role="alert">Choose another background or select No background.</small>}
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
          <button className="ghost-button wide" type="submit" disabled={pending || missing}>
            <Plus size={16} /> Add Scene
          </button>
          {device.status !== "idle" && <button className="ghost-button" type="button" disabled={pending}
            onClick={() => { if (removal.discard()) setNewSceneActive(false); }}>Discard new scene draft</button>}
        </form>
      </details>
    );
  }

  return { createScene, renderSceneCreation };
}
