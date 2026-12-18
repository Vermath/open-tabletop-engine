import type { SceneMemoryCommand, VisionSnapshot } from "@open-tabletop/core";
import { lazy, useEffect, useState } from "react";
import { apiGet, apiPatch } from "./api.js";
import { DeferredPanel, deferredPanelImporters } from "./deferred-panels.js";
import type { MemoryChoice } from "./scene-memory-dialog.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { SceneToolOptions } from "./use-scene-tools.js";

const MemoryDialog = lazy(deferredPanelImporters.mapMemory);

export function useSceneMemory(options: SceneToolOptions) {
  const { currentUserId, selectedScene: scene, campaignId, hasPermission, requests, refresh, setQuietStatus } = options;
  const scope = JSON.stringify([campaignId, currentUserId, scene?.id]);
  const [start, setStart] = useState<{ scope: string; mode: MemoryChoice; revision: string }>();
  useEffect(() => { setStart(undefined); }, [scope]);
  const enabled = Boolean(scene && !options.disableMapMemory && !options.localGeometry && hasPermission("campaign.update") &&
    hasPermission("scene.update") && hasPermission("token.reveal"));

  async function open() {
    if (!enabled || !scene) return;
    const request = requests.currentWorkspaceRequestIdentity();
    try {
      const vision = await apiGet<VisionSnapshot>("/api/v1/scenes/" + scene.id + "/vision");
      if (requests.workspaceIdentityIsCurrent(request)) {
        setStart({ scope, mode: vision.mapMemory?.mode ?? "off", revision: vision.mapMemory?.sceneUpdatedAt ?? scene.updatedAt });
      }
    } catch (error) { if (requests.workspaceIdentityIsCurrent(request)) options.reportError(error); }
  }

  async function save(mapMemory: SceneMemoryCommand) {
    if (!enabled || !scene || start?.scope !== scope) return;
    const request = requests.currentWorkspaceRequestIdentity();
    const payload = { expectedUpdatedAt: start.revision, mapMemory };
    const idempotencyKey = sharedMutationIdempotencyKey("scene:memory:" + scene.id, start.revision, payload);
    await requests.runSharedMutation(() => apiPatch("/api/v1/scenes/" + scene.id, payload, { idempotencyKey }), campaignId, scene.id);
    if (!requests.workspaceIdentityIsCurrent(request)) return;
    setStart(undefined);
    setQuietStatus("reset" in mapMemory ? "Map discoveries cleared" : mapMemory.mode === "off" ?
      "Map memory off" : mapMemory.mode === "party" ? "Party map enabled" : "Each player keeps their own map");
    await refresh(campaignId, options.realtimeSelectionRef.current.sceneId, { syncStatus: false });
  }

  return {
    open: enabled ? open : undefined,
    dialog: enabled && scene && start?.scope === scope && <DeferredPanel label="map memory">
      <MemoryDialog key={scope} scene={scene} current={start.mode} onSave={save} onClose={() => setStart(undefined)} />
    </DeferredPanel>,
  };
}
