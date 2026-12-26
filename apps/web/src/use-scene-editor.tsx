import { browserUuid } from "./browser-uuid.js";
import { SceneSettingsForm } from "./scene-settings-form.js";
import type { MapAsset, PermissionName, Scene, SceneDuplicationRequest, SceneDuplicationResult } from "@open-tabletop/core";
import { Check, ChevronLeft, ChevronRight, Eye, FileText, Plus, RotateCcw, UserX } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { apiDelete, apiPatch, apiPost, type CampaignMemberInfo, type Snapshot } from "./api.js";
import { normalizeSceneGridSize, normalizeSceneSizeValue, sceneDimensionsFromCells, type SceneSizePreset } from "./scene-size.js";
import { sceneCopyName, sceneDeleteConfirmationMatches } from "./scene-tabs.js";
import { MapThumbnail } from "./animated-map.js";
import { createPreparedSceneMap, newPreparedSceneMapPayload, reviewSceneMapPreparation, type useSceneMapPreparation } from "./scene-map-preparation.js";
import { sceneMapConfigurationChanged, sceneMapConfigurationMetadata } from "./scene-background-calibration.js";
import { normalizeSceneGridType, normalizeSceneVisibilityMode, SceneGridFields, SceneVisibilityField } from "./scene-grid-fields.js";
import { changedSceneSettings, editSettings, sceneSettings, settingsDraftKey, storedSceneEdits, validSettingsDraft, type SceneSettingsDraft } from "./scene-settings-draft.js";
import { useDeviceDraft } from "./use-device-draft.js";
import { listCounts } from "./sheet-format.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { t } from "./i18n.js";
import { resolveSceneBackground, SceneBackgroundField, SceneSizePresets } from "./scene-manager-fields.js";
import { DeferredPanel, LazySceneComparisonPanel } from "./deferred-panels.js";
import type { DemoSceneInput } from "./use-scene-creation.js";
import type { SceneLibrary } from "./use-scene-library.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests } from "./use-workspace-requests.js";

interface SceneEditorOptions {
  selectedScene?: Scene;
  editingSeat?: CampaignMemberInfo;
  campaignId: string;
  sceneId: string;
  orderedScenes: Scene[];
  accessibleScenes: Scene[];
  snapshotRef: SnapshotUpdates["snapshotRef"];
  requests: Pick<WorkspaceRequests, "beginAppendMutation" | "completeAppendMutation" | "runWorkspaceBoundAction" | "workspaceBoundRequestIsCurrent">;
  refresh: RefreshWorkspace;
  library: Pick<SceneLibrary, "removeFromSelection" | "runSceneDuplication" | "sceneDuplicationBusy" | "selectCreatedScene">;
  blankCanvasDemoOpen: boolean;
  sceneMapPreparation: Pick<ReturnType<typeof useSceneMapPreparation>, "review">;
  createDemoScene(input: DemoSceneInput): Scene;
  hasPermission(permission: PermissionName): boolean;
  applySceneToSnapshot(scene: Scene): void;
  finishSceneBackgroundChange(scene: Scene, assetName: string, options: { navigateToPrep: boolean }): void;
  onGridless(): void;
  setSceneId: Dispatch<SetStateAction<string>>;
  setStatus(message: string): void;
}

interface SceneEditorView {
  snapshot: Pick<Snapshot, "tokens" | "chat" | "assets">;
  activeScene?: Scene;
  selectedMapAsset?: MapAsset;
  campaignMapAssets: MapAsset[];
  annotationExpiryNow: number;
  upload?: ReactNode;
  reportError(error: unknown): void;
}

function sceneFormValue(form: HTMLFormElement | undefined, name: string, fallback: string): string {
  const field = form?.elements.namedItem(name) as { value?: unknown } | null;
  if (typeof field?.value === "string") return field.value;
  return fallback;
}

function sceneFormChecked(form: HTMLFormElement | undefined, name: string, fallback: boolean): boolean {
  const field = form?.elements.namedItem(name) as { checked?: unknown } | null;
  if (typeof field?.checked === "boolean") return field.checked;
  return fallback;
}

/** Keep a dirty form intact through snapshot refreshes. The submitted form wins over queued React state. */
export function useSceneEditor(options: SceneEditorOptions) {
  const activationHint = useId();
  const {
    selectedScene, campaignId, sceneId, orderedScenes, accessibleScenes, snapshotRef, requests, refresh,
    library, blankCanvasDemoOpen, sceneMapPreparation, createDemoScene, hasPermission, applySceneToSnapshot,
    finishSceneBackgroundChange, onGridless, setSceneId, setStatus
  } = options;
  const { beginAppendMutation, completeAppendMutation, runWorkspaceBoundAction, workspaceBoundRequestIsCurrent } = requests;
  const { sceneDuplicationBusy, runSceneDuplication, removeFromSelection } = library;
  const draftKey = blankCanvasDemoOpen ? undefined : settingsDraftKey(selectedScene, options.editingSeat);
  const [stored, setChanges, device] = useDeviceDraft<SceneSettingsDraft | null>(draftKey, null,
    (value): value is SceneSettingsDraft => validSettingsDraft(value, selectedScene?.id), storedSceneEdits);
  const pending = stored && stored.sceneId === selectedScene?.id ? stored : null;
  const sceneEditDirty = !!pending;
  const draft = { ...sceneSettings(selectedScene), ...pending?.changes };
  const changed = selectedScene && pending ? changedSceneSettings(selectedScene, pending) : [];
  const [sceneDuplicateName, setSceneDuplicateName] = useState("");
  const [sceneDeleteConfirm, setSceneDeleteConfirm] = useState("");

  function updateDraft(changes: Partial<typeof draft>) {
    if (selectedScene) setChanges((current) => editSettings(selectedScene, changes, current));
  }

  useLayoutEffect(() => {
    if (!selectedScene || sceneEditDirty) return;
    setSceneDuplicateName(sceneCopyName(selectedScene.name));
    if (selectedScene.gridType === "gridless") onGridless();
  }, [sceneEditDirty, selectedScene?.id, selectedScene?.name, selectedScene?.gridType]);

  useEffect(() => {
    setSceneDeleteConfirm("");
    if (!draftKey && stored && stored.sceneId !== selectedScene?.id) device.reset(null);
  }, [selectedScene?.id, draftKey]);

  function applySceneEditSizePreset(preset: SceneSizePreset): void {
    const gridSize = normalizeSceneGridSize(draft.gridSize, selectedScene?.gridSize ?? 50);
    const dimensions = sceneDimensionsFromCells(preset, gridSize);
    updateDraft({ width: dimensions.width, height: dimensions.height });
  }

  async function saveSceneSettings(form?: HTMLFormElement) {
    if (!selectedScene) return;
    if (changed.length) throw new Error("Review the newer scene settings before saving.");
    const targetScene = selectedScene;
    const draftName = sceneFormValue(form, "sceneEditName", draft.name);
    const draftFolder = sceneFormValue(form, "sceneEditFolder", draft.folder);
    const draftWidth = Number(sceneFormValue(form, "sceneEditWidth", String(draft.width)));
    const draftHeight = Number(sceneFormValue(form, "sceneEditHeight", String(draft.height)));
    const draftGridType = normalizeSceneGridType(sceneFormValue(form, "sceneEditGridType", draft.gridType));
    const draftGridSize = Number(sceneFormValue(form, "sceneEditGridSize", String(draft.gridSize)));
    const draftVisibilityMode = normalizeSceneVisibilityMode(sceneFormValue(form, "sceneEditVisibilityMode", draft.visibilityMode));
    const draftBackgroundAssetId = sceneFormValue(form, "sceneEditBackgroundAssetId", draft.backgroundAssetId);
    const asset = resolveSceneBackground(snapshotRef.current.assets, targetScene.campaignId, draftBackgroundAssetId);
    const draftActive = sceneFormChecked(form, "sceneEditActive", draft.active);
    const draftGridOverlayVisible = sceneFormChecked(form, "sceneEditGridOverlayVisible", draft.gridOverlayVisible);
    const normalizedDraftGridSize = normalizeSceneGridSize(draftGridSize, targetScene.gridSize);
    const mapConfiguration = { backgroundAssetId: draftBackgroundAssetId || null, gridType: draftGridType, gridSize: normalizedDraftGridSize, width: Math.max(1, normalizeSceneSizeValue(draftWidth, targetScene.width)), height: Math.max(1, normalizeSceneSizeValue(draftHeight, targetScene.height)) };
    const scope = `scene-settings-map:${targetScene.id}`;
    const attempt = beginAppendMutation(scope, { sceneId: targetScene.id, assetId: draftBackgroundAssetId });
    await runWorkspaceBoundAction(
      async (request) => {
        let gridOrigin: Scene["gridOrigin"];
        if (asset && asset.id !== targetScene.backgroundAssetId) {
          const input = { scene: targetScene, tokens: snapshotRef.current.tokens, asset, canCreateScene: hasPermission("scene.create"), signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey, review: sceneMapPreparation.review };
          const preparation = await reviewSceneMapPreparation(input);
          if (preparation.choice === "cancel") return undefined;
          if (preparation.choice === "new-scene") {
            if (!input.canCreateScene || !preparation.dimensions) throw new Error("Creating a map-sized scene requires scene.create permission and readable map dimensions.");
            const scene = blankCanvasDemoOpen ? createDemoScene(newPreparedSceneMapPayload(targetScene, asset, preparation.dimensions, attempt.idempotencyKey)) : await createPreparedSceneMap({ ...input, dimensions: preparation.dimensions });
            return { scene, created: true };
          }
          const dimensions = preparation.prepared ? targetScene : preparation.dimensions;
          if (dimensions) { mapConfiguration.width = dimensions.width; mapConfiguration.height = dimensions.height; }
          if (!preparation.prepared) gridOrigin = { x: 0, y: 0 };
        }
        const payload = {
          name: draftName.trim() || targetScene.name,
          folder: draftFolder.trim() || null,
          width: mapConfiguration.width,
          height: mapConfiguration.height,
          gridType: draftGridType,
          visibilityMode: draftVisibilityMode,
          ...(draftGridType !== "gridless" ? { gridSize: normalizedDraftGridSize } : {}),
          ...(gridOrigin ? { gridOrigin } : {}),
          backgroundAssetId: draftBackgroundAssetId || null,
          active: draftActive,
          metadata: sceneMapConfigurationMetadata(targetScene, mapConfiguration, draftGridOverlayVisible),
          expectedUpdatedAt: targetScene.updatedAt
        };
        if (blankCanvasDemoOpen) {
          const { expectedUpdatedAt: _revision, ...changes } = payload;
          return { scene: { ...targetScene, ...changes, folder: changes.folder ?? undefined, backgroundAssetId: changes.backgroundAssetId ?? undefined, updatedAt: new Date().toISOString() }, created: false };
        }
        return { scene: await apiPatch<Scene>(`/api/v1/scenes/${targetScene.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`scene:update:${targetScene.id}`, targetScene.updatedAt, payload) }), created: false };
      },
      async (result, request) => {
        completeAppendMutation(scope, attempt);
        if (!result) { setStatus("The map is kept in the library. Scene settings are still unsaved."); return; }
        const scene = result.scene;
        if (result.created) {
          applySceneToSnapshot(scene);
          await refresh(request.campaignId, targetScene.id, { syncStatus: false });
          if (!workspaceBoundRequestIsCurrent(request)) return;
          setStatus(`${scene.name} created at map size. Your existing scene settings are still unsaved.`);
          return;
        }
        applySceneToSnapshot(scene);
        device.reset(null);
        setSceneId((current) => current === sceneId ? scene.id : current);
        if (sceneMapConfigurationChanged(targetScene, mapConfiguration)) finishSceneBackgroundChange(scene, snapshotRef.current.assets.find((asset) => asset.id === scene.backgroundAssetId)?.name ?? "Scene map", { navigateToPrep: false }); else setStatus(`${scene.name} updated`);
        await refresh(request.campaignId, scene.id, { syncStatus: false });
      }
    );
  }

  function discardSceneEdits() {
    if (!selectedScene || !device.discard(null)) return;
    setStatus("Unsaved scene changes discarded");
  }

  async function moveSelectedScene(direction: "up" | "down") {
    if (!selectedScene) return;
    const currentIndex = orderedScenes.findIndex((scene) => scene.id === selectedScene.id);
    const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
    const targetScene = orderedScenes[targetIndex];
    if (currentIndex < 0 || !targetScene) return;
    const targetPayload = { sortOrder: currentIndex + 1, expectedUpdatedAt: targetScene.updatedAt };
    const selectedPayload = { sortOrder: targetIndex + 1, expectedUpdatedAt: selectedScene.updatedAt };
    await runWorkspaceBoundAction(async (request) => {
      const { signal } = request.controller;
      await apiPatch<Scene>(`/api/v1/scenes/${targetScene.id}`, targetPayload, { signal, idempotencyKey: sharedMutationIdempotencyKey(`scene:sort:${targetScene.id}`, targetScene.updatedAt, targetPayload) });
      if (!workspaceBoundRequestIsCurrent(request)) return;
      return apiPatch<Scene>(`/api/v1/scenes/${selectedScene.id}`, selectedPayload, { signal, idempotencyKey: sharedMutationIdempotencyKey(`scene:sort:${selectedScene.id}`, selectedScene.updatedAt, selectedPayload) });
    }, async (scene) => {
      if (!scene) return;
      setStatus(`${scene.name} moved ${direction}`);
      await refresh(campaignId, scene.id, { syncStatus: false });
    });
  }

  async function activateSelectedScene() {
    if (!selectedScene) return;
    const payload = { active: true, expectedUpdatedAt: selectedScene.updatedAt };
    await runWorkspaceBoundAction(
      ({ controller }) => apiPatch<Scene>(`/api/v1/scenes/${selectedScene.id}`, payload, { signal: controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`scene:activate:${selectedScene.id}`, selectedScene.updatedAt, payload) }),
      async (scene) => {
        applySceneToSnapshot(scene);
        setSceneId((current) => current === sceneId ? scene.id : current);
        setStatus(`${scene.name} activated`);
        await refresh(campaignId, scene.id, { syncStatus: false });
      }
    );
  }

  async function duplicateSelectedScene(copyName?: string) {
    if (!selectedScene || sceneDuplicationBusy || !hasPermission("scene.create")) return;
    if (sceneEditDirty) {
      setStatus("Save or discard scene changes before duplicating this scene");
      return;
    }
    const targetCampaign = snapshotRef.current.campaigns.find((campaign) => campaign.id === selectedScene.campaignId);
    if (!targetCampaign) throw new Error("Campaign is unavailable. Refresh and try again.");
    const sourceScene = snapshotRef.current.scenes.find((scene) => scene.id === selectedScene.id) ?? selectedScene;
    const operationId = `scene-duplication:${browserUuid()}`;
    const request: SceneDuplicationRequest = {
      operationId,
      expectedUpdatedAt: targetCampaign.updatedAt,
      sources: [{
        sceneId: sourceScene.id,
        expectedUpdatedAt: sourceScene.updatedAt,
        name: sceneCopyName(sourceScene.name, copyName),
      }],
    };
    await runSceneDuplication(request,
      (signal) => apiPost<SceneDuplicationResult>(`/api/v1/campaigns/${sourceScene.campaignId}/scene-duplications`, request, { signal, idempotencyKey: `${operationId}:commit` }),
      async (result) => {
        const scene = result.scenes[0];
        if (!scene) throw new Error("Scene duplication completed without returning the copied scene.");
        if (!library.selectCreatedScene({ ...scene, campaignUpdatedAt: result.campaign?.updatedAt })) return;
        setSceneDuplicateName(sceneCopyName(scene.name));
        setStatus(`${scene.name} duplicated with its scene graph`);
        await refresh(campaignId, scene.id, { syncStatus: false });
      }
    );
  }

  async function deleteScene(targetScene: Scene) {
    const previousSceneId = sceneId;
    const deletingSelectedScene = targetScene.id === selectedScene?.id || targetScene.id === sceneId;
    const nextScene = accessibleScenes.find((scene) => scene.id !== targetScene.id);
    const nextSceneId = deletingSelectedScene ? nextScene?.id ?? "" : previousSceneId;
    setSceneDeleteConfirm("");
    removeFromSelection(targetScene.id);
    setSceneId(nextSceneId);
    await runWorkspaceBoundAction(async (request) => {
      try {
        await apiDelete<Scene>(`/api/v1/scenes/${targetScene.id}?expectedUpdatedAt=${encodeURIComponent(targetScene.updatedAt)}`, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`scene:delete:${targetScene.id}`, targetScene.updatedAt, {}) });
      } catch (error) {
        if (!workspaceBoundRequestIsCurrent(request)) return;
        setSceneId((current) => current === nextSceneId ? previousSceneId : current);
        await refresh(campaignId, previousSceneId, { syncStatus: false }).catch(() => undefined);
        throw error;
      }
    }, async (_, request) => {
      await refresh(campaignId, nextSceneId, { syncStatus: false });
      if (!workspaceBoundRequestIsCurrent(request)) return;
      setStatus(targetScene.active && nextScene ? `${targetScene.name} deleted; ${nextScene.name} is now live` : `${targetScene.name} deleted; audit logged`);
    });
  }

  function renderSceneEditor(view: SceneEditorView) {
    if (!selectedScene || !hasPermission("scene.update")) return null;
    const { snapshot, activeScene, selectedMapAsset, campaignMapAssets, annotationExpiryNow, reportError } = view;
    const missing = Boolean(draft.backgroundAssetId && !campaignMapAssets.some(({ id }) => id === draft.backgroundAssetId));
    const selectedSceneIndex = orderedScenes.findIndex((scene) => scene.id === selectedScene.id);
    const sceneDeleteImpact = {
      tokens: snapshot.tokens.filter((token) => token.sceneId === selectedScene.id).length,
      sceneChatMessages: snapshot.chat.filter((message) => message.sceneId === selectedScene.id).length,
      fogRegions: selectedScene.fog.length,
      walls: selectedScene.walls.length,
      lights: selectedScene.lights.length
    };
    const sceneDeleteConfirmed = sceneDeleteConfirmationMatches(selectedScene.name, sceneDeleteConfirm);

    return (
      <SceneSettingsForm sceneName={selectedScene.name} onSave={saveSceneSettings} onError={reportError}>
        <div className="scene-settings-cover">
          {selectedMapAsset ? <MapThumbnail asset={selectedMapAsset} /> : <FileText size={24} aria-hidden="true" />}
          <div><h3>{selectedScene.name}</h3></div>
        </div>
        {draftKey && device.notice}
        {changed.length > 0 && pending && <div role="alert" className="panel-stack">
          <p>Scene settings changed elsewhere ({changed.join(", ")}). The fields below show your edits on the latest scene.</p>
          <button type="button" className="ghost-button" onClick={() => setChanges(editSettings(selectedScene, pending.changes))}>
            Keep my edits on the latest scene
          </button>
        </div>}
        <section className="scene-settings-part">
          <h4>{t("Details")}</h4>
          <div className="admin-form-grid scene-field-grid">
            <label className="span-full">
              <span>Name</span>
              <input
                aria-label="Edit scene name"
                name="sceneEditName"
                value={draft.name}
                onChange={(event) => updateDraft({ name: event.target.value })}
              />
            </label>
            <label className="span-full">
              <span>Folder</span>
              <input
                aria-label="Edit scene folder"
                name="sceneEditFolder"
                value={draft.folder}
                placeholder="folder"
                onChange={(event) => updateDraft({ folder: event.target.value })}
              />
            </label>
            <SceneBackgroundField mode="edit" assets={campaignMapAssets} value={draft.backgroundAssetId}
              missing={missing} onChange={(backgroundAssetId) => updateDraft({ backgroundAssetId })} />
          </div>
          {view.upload && <div className="scene-settings-upload">{view.upload}</div>}
        </section>
        <section className="scene-settings-part">
          <h4>{t("Grid and size")}</h4>
          <div className="admin-form-grid scene-field-grid">
            <label>
              <span>Width</span>
              <input
                aria-label="Edit scene width"
                name="sceneEditWidth"
                type="number"
                min={1}
                value={draft.width}
                onChange={(event) => updateDraft({ width: Number(event.target.value) })}
              />
            </label>
            <label>
              <span>Height</span>
              <input
                aria-label="Edit scene height"
                name="sceneEditHeight"
                type="number"
                min={1}
                value={draft.height}
                onChange={(event) => updateDraft({ height: Number(event.target.value) })}
              />
            </label>
            <SceneGridFields mode="edit" gridType={draft.gridType} gridSize={draft.gridSize} overlayVisible={draft.gridOverlayVisible} onGridTypeChange={(gridType) => updateDraft({ gridType })} onGridSizeChange={(gridSize) => updateDraft({ gridSize })} onOverlayVisibleChange={(visible) => updateDraft({ gridOverlayVisible: visible })} />
          </div>
          <SceneSizePresets
            mode="edit"
            gridType={draft.gridType}
            gridSize={draft.gridSize}
            width={draft.width}
            height={draft.height}
            onSelect={applySceneEditSizePreset}
          />
        </section>
        <section className="scene-settings-part">
          <h4>{t("What players see")}</h4>
          <div className="admin-form-grid scene-field-grid">
            <SceneVisibilityField mode="edit" value={draft.visibilityMode} onChange={(mode) => updateDraft({ visibilityMode: mode })} />
          </div>
          <label className="inline-check">
            <input
              type="checkbox"
              name="sceneEditActive"
              aria-describedby={selectedScene.active ? undefined : activationHint}
              checked={draft.active}
              disabled={selectedScene.active}
              onChange={(event) => updateDraft({ active: event.target.checked })}
            />
            <span>{selectedScene.active ? "Active player scene; activate another scene to change" : "Activate for players on save"}</span>
          </label>
          {!selectedScene.active && (
            <small className="mini-form-meta" id={activationHint} aria-live="polite">
              {draft.active ? "Saving will switch the player map to this scene." : "Selected scene is prep-only until activated."}
            </small>
          )}
        </section>
        <details className="scene-settings-more">
          <summary>{t("Compare and history")}</summary>
          <DeferredPanel label="scene comparison">
            <LazySceneComparisonPanel selectedScene={selectedScene} activeScene={activeScene} accessibleScenes={accessibleScenes} snapshot={snapshot} annotationExpiryNow={annotationExpiryNow} />
          </DeferredPanel>
        </details>
        <details className="scene-settings-more">
          <summary>{t("Reorder, copy or delete")}</summary>
          <div className="panel-stack">
          <div className="button-row">
            <button className="ghost-button" type="button" disabled={sceneEditDirty || selectedSceneIndex <= 0} onClick={() => moveSelectedScene("up").catch((error) => reportError(error))}>
              <ChevronLeft size={16} /> Move Up
            </button>
            <button className="ghost-button" type="button" disabled={sceneEditDirty || selectedSceneIndex < 0 || selectedSceneIndex >= orderedScenes.length - 1} onClick={() => moveSelectedScene("down").catch((error) => reportError(error))}>
              <ChevronRight size={16} /> Move Down
            </button>
          </div>
          {hasPermission("scene.create") && (
            <div className="mini-form">
              <input aria-label="Duplicate scene name" maxLength={160} value={sceneDuplicateName} onChange={(event) => setSceneDuplicateName(event.target.value)} />
              <button className="ghost-button wide" type="button" disabled={sceneEditDirty || sceneDuplicationBusy || !sceneDuplicateName.trim()} onClick={() => duplicateSelectedScene(sceneDuplicateName).catch((error) => reportError(error))}>
                <Plus size={16} /> Duplicate Scene
              </button>
            </div>
          )}
          {hasPermission("scene.delete") && (
            <div className="danger-zone">
              <p className="account-summary">
                Deleting this scene is permanent. It removes {listCounts([
                  [sceneDeleteImpact.tokens, "token"], [sceneDeleteImpact.sceneChatMessages, "chat message"], [sceneDeleteImpact.fogRegions, "fog region"],
                  [sceneDeleteImpact.walls, "wall"], [sceneDeleteImpact.lights, "light"]
                ])}.
              </p>
              <input
                aria-label="Confirm scene delete"
                value={sceneDeleteConfirm}
                placeholder={`Type ${selectedScene.name} to delete`}
                onChange={(event) => setSceneDeleteConfirm(event.target.value)}
              />
              <button className="ghost-button wide danger-button" type="button" disabled={sceneEditDirty || !sceneDeleteConfirmed} onClick={() => deleteScene(selectedScene).catch((error) => reportError(error))}>
                <UserX size={16} /> Delete Scene
              </button>
            </div>
          )}
          </div>
        </details>
        <div className="scene-settings-save">
          <button className="primary-button" type="submit" disabled={missing || !draft.name.trim() || changed.length > 0}>
            <Check size={16} /> {t("Save")}
          </button>
          <button className="ghost-button" type="button" disabled={!sceneEditDirty} onClick={discardSceneEdits}>
            <RotateCcw size={16} /> {t("Discard")}
          </button>
          {!selectedScene.active && <button className="ghost-button scene-show" type="button" disabled={sceneEditDirty} onClick={() => activateSelectedScene().catch((error) => reportError(error))}>
            <Eye size={16} /> {t("Show to players")}
          </button>}
        </div>
      </SceneSettingsForm>
    );
  }

  return { sceneEditDirty, activateSelectedScene, clearSceneDeleteConfirm: () => setSceneDeleteConfirm(""), renderSceneEditor, duplicateSelectedScene };
}
