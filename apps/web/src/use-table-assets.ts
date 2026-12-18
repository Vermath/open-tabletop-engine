import type { MapAsset, PermissionName, Scene, Token } from "@open-tabletop/core";
import { useEffect, useState, type RefObject } from "react";
import { apiPatch, apiPost, apiUploadAsset, baseUrl } from "./api.js";
import { assetLink, copyAssetLink, type AssetDelivery } from "./asset-link.js";
import { createBlankCanvasDemoAsset } from "./blank-canvas-demo.js";
import type { AssetLifecycleStatus, FailedAssetUpload } from "./content-import-data.js";
import { assetFileType, readLocalMapVideo } from "./map-media.js";
import { newPreparedSceneMapPayload, readSceneMapDimensions, reviewSceneMapPreparation, sceneMapBackgroundPayload, setPreparedSceneMap, uploadPreparedSceneMap, type useSceneMapPreparation } from "./scene-map-preparation.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { errorMessage } from "./sheet-format.js";
import type { DemoSceneInput } from "./use-scene-creation.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";
import { assetTagsFromInput } from "./workspace-types.js";

interface TableAssetOptions extends SnapshotUpdates {
  campaignId: string;
  currentUserId: string;
  sceneId: string;
  selectedScene?: Scene;
  selectedToken?: Token;
  active: boolean;
  requests: WorkspaceRequests;
  refresh: RefreshWorkspace;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  blankCanvasDemoOpen: boolean;
  localUrls: Set<string>;
  nextBlankCanvasDemoId(prefix: string): string;
  createDemoScene(input: DemoSceneInput): Scene;
  hasPermission(permission: PermissionName): boolean;
  currentSceneForMutation(scene: Scene): Scene;
  finishSceneBackgroundChange(scene: Scene, name: string, options: { selected: boolean }): void;
  setSceneId(id: string): void;
  setStatus(message: string): void;
  setCanvasAssetId(id: string): void;
  sceneMapPreparation: Pick<ReturnType<typeof useSceneMapPreparation>, "review">;
  applyTokensToSnapshot(tokens: Token[]): void;
}

export function useTableAssets(options: TableAssetOptions) {
  const {
    campaignId, currentUserId, sceneId, selectedScene, selectedToken, active, requests, refresh,
    snapshotRef, setSnapshot, realtimeSelectionRef, blankCanvasDemoOpen, localUrls, nextBlankCanvasDemoId,
    createDemoScene, hasPermission, currentSceneForMutation, finishSceneBackgroundChange,
    setSceneId, setStatus, setCanvasAssetId, sceneMapPreparation
  } = options;
  const { beginAppendMutation, completeAppendMutation, runWorkspaceBoundAction,
    workspaceBoundRequestIsCurrent, currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent } = requests;
  const [assetSearch, setAssetSearch] = useState("");
  const [assetStatus, setAssetStatus] = useState("No asset action this session");
  const [failedAssetUpload, setFailedAssetUpload] = useState<FailedAssetUpload | undefined>();
  const [assetLifecycleReason, setAssetLifecycleReason] = useState("Managed from asset library");
  const [assetFolder, setAssetFolder] = useState("maps");
  const [assetTags, setAssetTags] = useState("map");

  const [manualAssetLink, setManualAssetLink] = useState<{ name: string; url: string; expiresAt?: string }>();
  useEffect(() => {
    if (!manualAssetLink?.expiresAt) return;
    const timer = setTimeout(() => setManualAssetLink(undefined), Math.max(0, Date.parse(manualAssetLink.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [manualAssetLink]);

  function reset() {
    setManualAssetLink(undefined);
    setFailedAssetUpload(undefined);
    setAssetStatus("No asset action this session");
    setAssetSearch("");
    setAssetFolder("maps");
    setAssetTags("map");
    setAssetLifecycleReason("Managed from asset library");
  }

  async function uploadMap(file: File) {
    if (!selectedScene) throw new Error("Select a scene before uploading a map.");
    if (blankCanvasDemoOpen) { await uploadAssetToLibrary(file, true); return; }
    const targetSceneId = selectedScene.id;
    const latestScene = currentSceneForMutation(selectedScene);
    const targetSceneName = latestScene.name;
    const uploadScope = `asset-map:${targetSceneId}`;
    const uploadAttempt = beginAppendMutation(uploadScope, { campaignId, sceneId: targetSceneId, name: file.name, size: file.size, type: file.type, lastModified: file.lastModified });
    setStatus(`Uploading ${file.name} to ${targetSceneName}...`);
    await runWorkspaceBoundAction(
      (request) => uploadPreparedSceneMap({ scene: latestScene, tokens: snapshotRef.current.tokens, file, canCreateScene: hasPermission("scene.create"), signal: request.controller.signal, idempotencyKey: uploadAttempt.idempotencyKey, review: sceneMapPreparation.review }),
      async (result, request) => {
        completeAppendMutation(uploadScope, uploadAttempt);
        if (result.scene) {
          if (result.scene.id !== targetSceneId) setSceneId(result.scene.id);
          finishSceneBackgroundChange(result.scene, file.name, { selected: true });
        } else setStatus(`${file.name} saved to the library. The scene is unchanged.`);
        await refresh(request.campaignId, result.scene?.id ?? targetSceneId, { syncStatus: false });
      }
    );
  }

  async function uploadSelectedTokenImage(file: File, input?: HTMLInputElement) {
    if (!active || !selectedToken) return;
    const targetSceneId = selectedScene?.id ?? sceneId;
    const targetToken = selectedToken;
    const uploadScope = `asset-token:${targetToken.id}`;
    const uploadAttempt = beginAppendMutation(uploadScope, { campaignId, tokenId: targetToken.id, name: file.name, size: file.size, type: file.type, lastModified: file.lastModified });
    if (input) input.value = "";
    setStatus(`Uploading ${file.name} for ${targetToken.name}...`);
    try {
      await runWorkspaceBoundAction(
        async (request) => {
          const result = await apiUploadAsset({
            campaignId: request.campaignId,
            sceneId: targetSceneId,
            file,
            folder: "tokens",
            tags: ["token"]
          }, { signal: request.controller.signal, idempotencyKey: uploadAttempt.idempotencyKey });
          const latest = snapshotRef.current.tokens.find((token) => token.id === targetToken.id) ?? targetToken;
          const payload = { imageAssetId: result.asset.id, expectedUpdatedAt: latest.updatedAt };
          await apiPatch<Token>(`/api/v1/tokens/${targetToken.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`token:image:${targetToken.id}`, latest.updatedAt, payload) });
        },
        async (_result, request) => {
          completeAppendMutation(uploadScope, uploadAttempt);
          setStatus(`${targetToken.name} image updated`);
          await refresh(request.campaignId, targetSceneId);
        }
      );
    } catch (error) {
      setStatus(`Token image upload failed: ${errorMessage(error)}`);
    }
  }

  async function uploadAssetToLibrary(file: File, setAsBackground: boolean, retryInput?: { folder: string; tags: string }) {
    if (!active) return;
    const targetSceneId = selectedScene?.id ?? sceneId;
    const folder = retryInput?.folder ?? assetFolder;
    const tags = retryInput?.tags ?? assetTags;
    setAssetStatus(`Uploading ${file.name}...`);
    if (blankCanvasDemoOpen) {
      const timestamp = new Date().toISOString();
      const mimeType = assetFileType(file);
      const url = URL.createObjectURL(file);
      localUrls.add(url);
      const asset = createBlankCanvasDemoAsset({
        id: nextBlankCanvasDemoId("asset_demo"),
        name: file.name,
        url,
        mimeType,
        sizeBytes: file.size,
        folder: folder.trim() || undefined,
        tags: assetTagsFromInput(tags),
        timestamp
      });
      const demoRequest = currentWorkspaceRequestIdentity();
      if (mimeType.startsWith("video/")) {
        try { asset.video = await readLocalMapVideo(url); }
        catch (error) {
          localUrls.delete(url);
          URL.revokeObjectURL(url);
          if (workspaceIdentityIsCurrent(demoRequest)) setAssetStatus(errorMessage(error));
          throw error;
        }
      } else asset.image = await readSceneMapDimensions(asset, file);
      if (!workspaceIdentityIsCurrent(demoRequest)) return;
      setSnapshot((current) => ({ ...current, assets: [...current.assets, asset] }));
      setCanvasAssetId(asset.id);
      setFailedAssetUpload(undefined);
      setAssetStatus(`${asset.name} added locally`);
      if (setAsBackground) await setSceneBackgroundFromAsset(asset); else setStatus("Demo asset added");
      return;
    }
    const backgroundScene = setAsBackground ? snapshotRef.current.scenes.find((candidate) => candidate.id === targetSceneId) : undefined;
    const uploadScope = `asset-library:${setAsBackground ? targetSceneId : "general"}`;
    const uploadAttempt = beginAppendMutation(uploadScope, { campaignId, sceneId: setAsBackground ? targetSceneId : undefined, setAsBackground, folder: folder.trim(), tags: assetTagsFromInput(tags), name: file.name, size: file.size, type: file.type, lastModified: file.lastModified });
    try {
      if (setAsBackground && !backgroundScene) throw new Error("Reload the selected scene before setting its background.");
      await runWorkspaceBoundAction(
        async (request) => {
          if (setAsBackground && backgroundScene) return uploadPreparedSceneMap({ scene: currentSceneForMutation(backgroundScene), tokens: snapshotRef.current.tokens, file, folder: folder.trim() || undefined, tags: assetTagsFromInput(tags), canCreateScene: hasPermission("scene.create"), signal: request.controller.signal, idempotencyKey: uploadAttempt.idempotencyKey, review: sceneMapPreparation.review });
          return apiUploadAsset({ campaignId: request.campaignId, file, folder: folder.trim() || undefined, tags: assetTagsFromInput(tags) }, { signal: request.controller.signal, idempotencyKey: uploadAttempt.idempotencyKey });
        },
        async (result, request) => {
          completeAppendMutation(uploadScope, uploadAttempt);
          setFailedAssetUpload(undefined);
          setAssetStatus(`${result.asset.name} uploaded${result.scene ? " and set as scene background" : ""}`);
          if (result.scene) {
            if (result.scene.id !== targetSceneId) setSceneId(result.scene.id);
            finishSceneBackgroundChange(result.scene, result.asset.name, { selected: true });
          } else setStatus(setAsBackground ? `${result.asset.name} saved to the library. The scene is unchanged.` : "Asset uploaded");
          await refresh(request.campaignId, result.scene?.id ?? targetSceneId, { syncStatus: false });
        }
      );
    } catch (error) {
      const message = errorMessage(error);
      setFailedAssetUpload({ file, setAsBackground, folder, tags, message });
      setAssetStatus(`Upload failed: ${message}`);
      setStatus("Asset upload failed");
    }
  }

  async function retryAssetUpload() {
    if (!failedAssetUpload) return;
    await uploadAssetToLibrary(failedAssetUpload.file, failedAssetUpload.setAsBackground, {
      folder: failedAssetUpload.folder,
      tags: failedAssetUpload.tags
    });
  }

  function dismissFailedAssetUpload() {
    setFailedAssetUpload(undefined);
    setAssetStatus("Upload failure dismissed");
  }

  async function updateAssetMetadata(asset: MapAsset, input: { name: string; folder: string; tags: string }) {
    if (blankCanvasDemoOpen) {
      const timestamp = new Date().toISOString();
      setSnapshot((current) => ({
        ...current,
        assets: current.assets.map((item) => item.id === asset.id ? { ...item, name: input.name.trim() || item.name, folder: input.folder.trim() || undefined, tags: assetTagsFromInput(input.tags), updatedAt: timestamp } : item)
      }));
      setAssetStatus(`${input.name.trim() || asset.name} metadata updated locally`);
      setStatus("Demo asset updated");
      return;
    }
    await runWorkspaceBoundAction(
      (request) => {
        const latest = snapshotRef.current.assets.find((candidate) => candidate.id === asset.id) ?? asset;
        const payload = { name: input.name, folder: input.folder.trim() || null, tags: assetTagsFromInput(input.tags), expectedUpdatedAt: latest.updatedAt };
        return apiPatch<MapAsset>(`/api/v1/assets/${asset.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`asset:metadata:${asset.id}`, latest.updatedAt, payload) });
      },
      async (updated, request) => {
        setAssetStatus(`${updated.name} metadata updated`);
        setStatus("Asset metadata updated");
        await refresh(request.campaignId, realtimeSelectionRef.current.sceneId);
      }
    );
  }

  async function setSceneBackgroundFromAsset(asset: MapAsset) {
    if (!selectedScene) return;
    const targetScene = currentSceneForMutation(selectedScene);
    if (targetScene.backgroundAssetId === asset.id) { setAssetStatus(`${asset.name} is already the ${targetScene.name} background`); return; }
    const scope = `scene-background:${targetScene.id}`;
    const attempt = beginAppendMutation(scope, { sceneId: targetScene.id, assetId: asset.id });
    await runWorkspaceBoundAction(
      async (request) => {
        const input = { scene: targetScene, tokens: snapshotRef.current.tokens, asset, canCreateScene: hasPermission("scene.create"), signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey, review: sceneMapPreparation.review };
        if (!blankCanvasDemoOpen) return setPreparedSceneMap(input);
        const preparation = await reviewSceneMapPreparation(input);
        if (preparation.choice === "cancel") return { asset };
        const timestamp = new Date().toISOString();
        if (preparation.choice === "new-scene") {
          if (!input.canCreateScene || !preparation.dimensions) throw new Error("Creating a map-sized scene requires scene.create permission and readable map dimensions.");
          const scene = createDemoScene(newPreparedSceneMapPayload(targetScene, asset, preparation.dimensions, attempt.idempotencyKey));
          return { asset, scene };
        }
        const { expectedUpdatedAt: _revision, ...changes } = sceneMapBackgroundPayload(targetScene, asset, preparation);
        return { asset, scene: { ...targetScene, ...changes, updatedAt: timestamp } };
      },
      async (result, request) => {
        completeAppendMutation(scope, attempt);
        if (result.scene) {
          if (result.scene.id !== targetScene.id) setSceneId(result.scene.id);
          setAssetStatus(`${asset.name} set as ${result.scene.name} background${blankCanvasDemoOpen ? " locally" : ""}`);
          finishSceneBackgroundChange(result.scene, asset.name, { selected: true });
        } else {
          setAssetStatus(`${asset.name} kept in the library. The scene is unchanged.`);
          setStatus(`${asset.name} kept in the library. The scene is unchanged.`);
        }
        await refresh(request.campaignId, result.scene?.id ?? targetScene.id, { syncStatus: false });
      }
    );
  }

  async function updateAssetLifecycle(asset: MapAsset, status: AssetLifecycleStatus) {
    const reason = assetLifecycleReason.trim() || undefined;
    if (blankCanvasDemoOpen) {
      const timestamp = new Date().toISOString();
      setSnapshot((current) => ({
        ...current,
        assets: current.assets.map((item) => item.id === asset.id ? { ...item, lifecycle: { ...item.lifecycle, status, reason, updatedAt: timestamp, updatedByUserId: currentUserId }, updatedAt: timestamp } : item)
      }));
      setAssetStatus(`${asset.name} marked ${status} locally`);
      setStatus("Demo asset updated");
      return;
    }
    await runWorkspaceBoundAction(
      (request) => {
        const latest = snapshotRef.current.assets.find((candidate) => candidate.id === asset.id) ?? asset;
        const payload = { status, reason, expectedUpdatedAt: latest.updatedAt };
        return apiPatch<MapAsset>(`/api/v1/assets/${asset.id}/lifecycle`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`asset:lifecycle:${asset.id}`, latest.updatedAt, payload) });
      },
      async (updated, request) => {
        setAssetStatus(`${updated.name} marked ${updated.lifecycle?.status ?? status}`);
        setStatus("Asset lifecycle updated");
        await refresh(request.campaignId, realtimeSelectionRef.current.sceneId);
      }
    );
  }

  async function createAssetDeliveryUrl(asset: MapAsset) {
    setManualAssetLink(undefined);
    await runWorkspaceBoundAction(
      async (request) => {
        const delivery: AssetDelivery = blankCanvasDemoOpen
          ? { url: asset.url }
          : await apiPost<AssetDelivery>(`/api/v1/assets/${asset.id}/delivery-url`, {
              expiresInSeconds: 900, disposition: "inline"
            }, { signal: request.controller.signal });
        return { url: assetLink(asset.id, delivery, baseUrl, window.location.origin), expiresAt: delivery.expiresAt };
      },
      async (link, request) => {
        const copied = await copyAssetLink(link.url, navigator.clipboard);
        if (!workspaceBoundRequestIsCurrent(request)) return;
        if (!copied) setManualAssetLink({ name: asset.name, ...link });
        if (blankCanvasDemoOpen) {
          setAssetStatus(`Local link ${copied ? "copied" : "ready"} for ${asset.name}`);
          setStatus(copied ? "Demo asset link copied" : "Select and copy the local link in Assets");
        } else {
          setAssetStatus(`Signed URL ready for ${asset.name}`);
          setStatus(copied ? "Asset delivery URL created and copied" : "Asset delivery URL created. Select and copy it in Assets.");
        }
      }
    );
  }

  return {
    reset, uploadMap, uploadSelectedTokenImage, setSceneBackgroundFromAsset,
    library: {
      assetSearch, setAssetSearch, assetFolder, setAssetFolder, assetTags, setAssetTags, assetStatus, failedAssetUpload,
      manualAssetLink, onDismissAssetLink: () => setManualAssetLink(undefined),
      onRetryFailedAssetUpload: retryAssetUpload, onDismissFailedAssetUpload: dismissFailedAssetUpload,
      lifecycleReason: assetLifecycleReason, setLifecycleReason: setAssetLifecycleReason, onUploadAsset: uploadAssetToLibrary,
      onSetSceneBackground: setSceneBackgroundFromAsset, onUpdateAssetMetadata: updateAssetMetadata,
      onUpdateAssetLifecycle: updateAssetLifecycle, onCreateAssetDeliveryUrl: createAssetDeliveryUrl
    }
  };
}
