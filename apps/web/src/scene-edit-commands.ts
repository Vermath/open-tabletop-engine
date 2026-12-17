import type { PermissionName, Scene, Token } from "@open-tabletop/core";
import { apiDelete, apiPatch, apiPost } from "./api.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests } from "./use-workspace-requests.js";

export interface SceneEditOptions {
  selectedScene?: Scene;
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

const wallDefaults = {
  wall: { left: 0.25, right: 0.75, y: 0.28, properties: { blocksVision: true }, scope: "scene:wall:add", message: "Wall added" },
  terrain: { left: 0.28, right: 0.72, y: 0.42, properties: { blocksVision: true, blocksMovement: false, kind: "terrain" }, scope: "scene:wall:add-terrain", message: "Terrain wall added" },
  door: { left: 0.42, right: 0.58, y: 0.34, properties: { kind: "door", open: false }, scope: "scene:wall:add-door", message: "Closed door added; double-click its handle to open it" },
  window: { left: 0.42, right: 0.58, y: 0.5, properties: { kind: "window", open: false }, scope: "scene:wall:add-window", message: "Closed window added; double-click its handle to open it" }
} as const;

/** Every child write addresses the most recent revision of its scene, including a prior batch result. */
export function sceneEditCommands(options: SceneEditOptions) {
  const {
    selectedScene, selectedToken, campaignId, snapshotRef, runSharedMutation, refresh, hasPermission,
    applySceneToSnapshot, setQuietStatus, setStatus, reportError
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
    if (!selectedScene) return;
    applySceneToSnapshot(await deleteSceneChildMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/walls/${wallId}`, `scene:wall:delete:${wallId}`));
    setQuietStatus("Wall deleted");
    void refresh(campaignId, selectedScene.id, { syncStatus: false });
  }

  async function toggleScenePortal(wall: Scene["walls"][number], toggleLock = false) {
    if (!selectedScene || !hasPermission("scene.update") || (wall.kind !== "door" && wall.kind !== "window")) return;
    if (toggleLock ? wall.kind !== "door" : wall.locked) return;
    const patch = toggleLock ? { locked: !wall.locked } : { open: !wall.open };
    const updated = await patchSceneChildMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/walls/${wall.id}`, patch, `scene:wall:toggle:${wall.id}`).catch((error: unknown) => { reportError(error); return undefined; });
    if (!updated) return;
    applySceneToSnapshot(updated);
    setQuietStatus(`${wall.kind === "door" ? "Door" : "Window"} ${toggleLock ? (patch.locked ? "locked" : "unlocked") : (patch.open ? "opened" : "closed")}`);
    void refresh(campaignId, selectedScene.id, { syncStatus: false });
  }

  async function deleteSceneLight(lightId: string) {
    if (!selectedScene) return;
    applySceneToSnapshot(await deleteSceneChildMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}/lights/${lightId}`, `scene:light:delete:${lightId}`));
    setQuietStatus("Light deleted");
    void refresh(campaignId, selectedScene.id, { syncStatus: false });
  }

  async function addBarrier(kind: keyof typeof wallDefaults) {
    if (!selectedScene) return;
    const { left, right, y, scope, message, properties } = wallDefaults[kind];
    applySceneToSnapshot(await postSceneMutation(selectedScene, "/api/v1/scenes/" + selectedScene.id + "/walls", {
      x1: Math.round(selectedScene.width * left),
      y1: Math.round(selectedScene.height * y),
      x2: Math.round(selectedScene.width * right),
      y2: Math.round(selectedScene.height * y),
      ...properties
    }, scope));
    if (kind === "door" || kind === "window") setStatus(message);
    else setQuietStatus(message);
    void refresh(campaignId, selectedScene.id, { syncStatus: false });
  }

  async function addSceneLight(darkness: boolean) {
    if (!selectedScene) return;
    const properties = darkness
      ? { radius: 180, color: "#111827", intensity: 0.86, kind: "darkness", magical: true }
      : { radius: 210, brightRadius: 80, dimRadius: 210, color: "#38bdf8", intensity: 0.32 };
    applySceneToSnapshot(await postSceneMutation(selectedScene, "/api/v1/scenes/" + selectedScene.id + "/lights", {
      x: selectedToken ? selectedToken.x + selectedToken.width / 2 : selectedScene.width / 2,
      y: selectedToken ? selectedToken.y + selectedToken.height / 2 : selectedScene.height / 2,
      ...properties
    }, darkness ? "scene:light:add-darkness" : "scene:light:add"));
    if (darkness) setQuietStatus("Magical darkness added");
    else setStatus("Dual-zone light added");
    void refresh(campaignId, selectedScene.id, { syncStatus: false });
  }

  return {
    currentSceneForMutation, postSceneMutation, patchSceneChildMutation, deleteSceneChildMutation,
    deleteSceneWall, deleteSceneLight, toggleScenePortal,
    addWall: () => addBarrier("wall"),
    addTerrainWall: () => addBarrier("terrain"),
    addDoor: () => addBarrier("door"),
    addWindow: () => addBarrier("window"),
    addLight: () => addSceneLight(false),
    addDarkness: () => addSceneLight(true)
  };
}
