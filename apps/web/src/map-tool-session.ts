import type { PermissionName, Scene } from "@open-tabletop/core";
import { getSessionTransportEpoch } from "./api.js";
import { activeTableSeat } from "./table-seat.js";
import type { SceneToolOptions } from "./use-scene-tools.js";

type MapSession = Pick<SceneToolOptions, "mapSeat" | "localGeometry" | "realtimeSelectionRef" | "snapshot" | "snapshotRef" | "currentUserId">;

/** A scene response can contain GM labels and hidden targets. Accept it only
 * in the same session and with the same readable map and current grants. */
function currentMap(options: MapSession, scene: Scene, permission?: PermissionName) {
  if (options.localGeometry) return scene;
  const { campaignId } = scene;
  const { currentUserId, mapSeat, snapshotRef } = options;
  const selection = options.realtimeSelectionRef.current;
  const epoch = getSessionTransportEpoch();
  if (!mapSeat?.active || mapSeat.campaignId !== campaignId || mapSeat.userId !== currentUserId ||
      options.snapshot.membershipScope?.sessionEpoch !== epoch || selection.userId !== currentUserId ||
      selection.campaignId !== campaignId || selection.sceneId !== scene.id) return;
  const now = activeTableSeat(snapshotRef.current, campaignId, currentUserId, epoch);
  if (!now || now.id !== mapSeat.id || now.createdAt !== mapSeat.createdAt || now.role !== mapSeat.role || now.updatedAt !== mapSeat.updatedAt ||
      (permission && !now.permissions.includes(permission)) || now.permissions.length !== mapSeat.permissions.length ||
      now.permissions.some((grant) => !mapSeat.permissions.includes(grant))) return;
  return snapshotRef.current.scenes.find((map) => map.campaignId === campaignId && map.id === scene.id && map.createdAt === scene.createdAt);
}

export function currentMapSeat(options: MapSession, scene: Scene, permission?: PermissionName) {
  return !!currentMap(options, scene, permission);
}

/** A later socket refresh can win the race against a response made in the same seat. */
export function currentMapResult(options: MapSession, scene: Scene, permission?: PermissionName) {
  const latest = currentMap(options, scene, permission);
  return !!latest && latest.updatedAt <= scene.updatedAt;
}
