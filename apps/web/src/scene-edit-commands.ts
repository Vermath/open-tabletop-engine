import type { PermissionName, Scene, Token } from "@open-tabletop/core";
import { apiDelete, apiPatch, apiPost } from "./api.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests } from "./use-workspace-requests.js";
import type { LocalGeometry } from "./map-geometry/use-scene-geometry.js";

export interface SceneEditOptions {
  selectedScene?: Scene;
  localGeometry?: LocalGeometry;
  selectedToken?: Token;
  campaignId: string;
  snapshotRef: SnapshotUpdates["snapshotRef"];
  runSharedMutation: WorkspaceRequests["runSharedMutation"];
  refresh: RefreshWorkspace;
  hasPermission(permission: PermissionName): boolean;
  applySceneToSnapshot(scene: Scene): void;
  setQuietStatus(message: string): void;
  setStatus(message: string): void;
  reportError(error: unknown): void;
}

/** Every child write addresses the most recent revision of its scene, including a prior batch result. */
export function sceneEditCommands(options: SceneEditOptions) {
  const {
    selectedScene, campaignId, snapshotRef, runSharedMutation, refresh, hasPermission,
    applySceneToSnapshot, setQuietStatus, localGeometry, reportError
  } = options;

  function currentSceneForMutation(scene: Scene): Scene {
    const candidate = snapshotRef.current.scenes.find((item) => item.id === scene.id);
    return candidate && candidate.updatedAt > scene.updatedAt ? candidate : scene;
  }

  function writeScene(method: typeof apiPost) {
    return async (scene: Scene, path: string, input: Record<string, unknown>, scope: string): Promise<Scene> => {
      const latest = currentSceneForMutation(scene);
      const payload = { ...input, expectedUpdatedAt: latest.updatedAt };
      const idempotencyKey = sharedMutationIdempotencyKey(scope + ":" + latest.id, latest.updatedAt, payload);
      return runSharedMutation(() => method<Scene>(path, payload, { idempotencyKey }), latest.campaignId, latest.id);
    };
  }

  const postSceneMutation = writeScene(apiPost);
  const patchSceneChildMutation = writeScene(apiPatch);

  async function deleteSceneChildMutation(scene: Scene, path: string, scope: string): Promise<Scene> {
    const latest = currentSceneForMutation(scene);
    const separator = path.includes("?") ? "&" : "?";
    return runSharedMutation(() => apiDelete<Scene>(`${path}${separator}expectedUpdatedAt=${encodeURIComponent(latest.updatedAt)}`, { idempotencyKey: sharedMutationIdempotencyKey(`${scope}:${latest.id}`, latest.updatedAt, {}) }), latest.campaignId, latest.id);
  }

  async function deleteSceneWall(wallId: string) {
    if (!selectedScene || !hasPermission("scene.update")) return;
    if (localGeometry) localGeometry.commit(selectedScene, { walls: selectedScene.walls.filter(({ id }) => id !== wallId) });
    else {
      applySceneToSnapshot(await deleteSceneChildMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/walls/${wallId}`, `scene:wall:delete:${wallId}`));
      void refresh(campaignId, selectedScene.id, { syncStatus: false });
    }
    setQuietStatus("Wall deleted");
  }

  async function toggleScenePortal(wall: Scene["walls"][number], toggleLock: boolean | "reveal" = false) {
    if (!selectedScene || !hasPermission("scene.update") || (wall.kind !== "door" && wall.kind !== "window")) return;
    if (toggleLock === "reveal") {
      if (localGeometry || !wall.concealed || !hasPermission("token.reveal")) return;
      if (currentSceneForMutation(selectedScene) !== selectedScene) {
        options.setStatus("The map changed. Select the secret door again.");
        return;
      }
    } else if (wall.concealed || (toggleLock ? wall.kind !== "door" : wall.locked)) return;
    const patch = toggleLock === "reveal" ? { concealed: false } : toggleLock ? { locked: !wall.locked } : { open: !wall.open };
    if (localGeometry) {
      localGeometry.commit(selectedScene, { walls: selectedScene.walls.map((item) =>
        item.id === wall.id ? { ...item, ...patch, ...(patch.locked ? { open: false } : {}) } : item) });
    } else {
      const updated = await patchSceneChildMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/walls/${wall.id}`, patch, `scene:wall:toggle:${wall.id}`).catch((error: unknown) => { reportError(error); return undefined; });
      if (!updated) return;
      applySceneToSnapshot(updated);
      void refresh(campaignId, selectedScene.id, { syncStatus: false });
    }
    setQuietStatus(toggleLock === "reveal" ? "Door revealed to the table" :
      `${wall.kind === "door" ? "Door" : "Window"} ${toggleLock ? (patch.locked ? "locked" : "unlocked") : (patch.open ? "opened" : "closed")}`);
  }

  async function deleteSceneLight(lightId: string) {
    if (!selectedScene || !hasPermission("scene.update")) return;
    if (localGeometry) localGeometry.commit(selectedScene, { lights: selectedScene.lights.filter(({ id }) => id !== lightId) });
    else {
      applySceneToSnapshot(await deleteSceneChildMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/lights/${lightId}`, `scene:light:delete:${lightId}`));
      void refresh(campaignId, selectedScene.id, { syncStatus: false });
    }
    setQuietStatus("Light deleted");
  }

  function setSceneLightAnimation(lightId: string, animation: NonNullable<Scene["lights"][number]["animation"]>) {
    if (!selectedScene || !hasPermission("scene.update")) return;
    if (localGeometry) {
      localGeometry.commit(selectedScene, { lights: selectedScene.lights.map((item) => item.id === lightId ? { ...item, animation } : item) });
    } else {
      void patchSceneChildMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/lights/${lightId}`, { animation }, `scene:light:animation:${lightId}`)
        .then(applySceneToSnapshot).catch(reportError);
    }
  }

  return {
    currentSceneForMutation, postSceneMutation, patchSceneChildMutation, deleteSceneChildMutation,
    deleteSceneWall, deleteSceneLight, toggleScenePortal, setSceneLightAnimation
  };
}
