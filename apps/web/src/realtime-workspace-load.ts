import type { VisionSnapshot } from "@open-tabletop/core";
import { apiGet, type Snapshot } from "./api.js";
import { applySceneVision, hasSceneVision, workspaceScene } from "./player-scene-visibility.js";
import { activeTableSeat } from "./table-seat.js";
import type { WorldAtlasWorld } from "./world-atlas-panel.js";

/** When the former map is still readable the host may have sent its vision.
 * Get sight for the displayed map before exposing any of its artwork. */
export async function matchPlayerVision(snapshot: Snapshot, requested: string, reload?: (sceneId: string) => Promise<Snapshot>): Promise<Snapshot> {
  const userId = snapshot.session?.user.id;
  const seat = snapshot.members.find(member => member.active && member.user.id === userId);
  if (!userId || !seat || seat.permissions.includes("scene.update")) return snapshot;
  const scene = workspaceScene(snapshot, requested);
  if (!scene || hasSceneVision(snapshot, scene.id, userId)) return snapshot;
  const [vision] = await loadRealtimeWorkspaceChanges(scene.campaignId, scene.id, false, seat.permissions.includes("token.read"));
  if (vision?.userId === userId && vision.sceneId === scene.id) {
    const aligned = applySceneVision(snapshot, vision);
    if (hasSceneVision(aligned, scene.id, userId)) return aligned;
    // A write can land between the opening snapshot and this read while
    // realtime is still buffering. Ask for the displayed scene once.
    if (reload && vision.sceneUpdatedAt && Date.parse(vision.sceneUpdatedAt) > Date.parse(scene.updatedAt)) {
      const fresh = await reload(scene.id);
      if (activeTableSeat(fresh, scene.campaignId, userId, snapshot.membershipScope?.sessionEpoch)) {
        return matchPlayerVision(fresh, requested);
      }
    }
  }
  throw new Error("The visible map changed. Refresh to see your current view.");
}

export function loadRealtimeWorkspaceChanges(campaignId: string, visionSceneId: string | undefined, loadLore: boolean, includeTokens = false) {
  return Promise.all([
    visionSceneId ? apiGet<VisionSnapshot>(`/api/v1/scenes/${visionSceneId}/vision${includeTokens ? "?includeTokens=true" : ""}`) : undefined,
    loadLore ? Promise.all([
      apiGet<WorldAtlasWorld[]>(`/api/v1/campaigns/${campaignId}/worlds`),
      apiGet<Snapshot["worldRecords"]>(`/api/v1/campaigns/${campaignId}/world-records`),
      apiGet<Snapshot["worldRelations"]>(`/api/v1/campaigns/${campaignId}/world-relations`),
    ]) : undefined,
  ]);
}
