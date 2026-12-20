import { tableSoundUrl } from "@open-tabletop/api-contracts/audio-cue";
import { mixMapAmbience, tokenCenter, validSoundZones, type MapAmbience, type Scene } from "@open-tabletop/core";
import { boardPlayerSeat } from "./board-seat.js";
import { canManageSceneSecrets } from "./campaign-record-access.js";
import { seatFloors } from "./scene-levels.js";
import type { StateStore } from "./store.js";

export const zonesError = "Use up to 12 map sounds with a valid radius, volume and wall setting. Keep each source inside the map.";

/** GM monitoring follows the party. Other seats hear only from their own
 * visible player pieces on their current floor. Locked pieces and characters
 * waiting for their turn can still hear. No opponent can change this mix. */
export function mapAmbienceForUser(store: StateStore, userId: string, scene: Scene): MapAmbience | undefined {
  if (!scene.soundZones?.length || !validSoundZones(scene.soundZones, scene)) return;
  const { campaignId } = scene;
  const track = store.state.audioTracks.find((item) => item.campaignId === campaignId && item.playing && item.loop &&
    item.kind === "ambient" && item.volume > 0 && item.url === tableSoundUrl("map"));
  if (!track) return;
  const gm = canManageSceneSecrets(store, userId, campaignId);
  const possible = gm
    ? store.state.members.filter((row) => row.campaignId === campaignId && row.role === "player").map((row) => row.userId)
    : [userId];
  const seats = new Set(possible.filter((id) => boardPlayerSeat(store, id, scene) &&
    (scene.active || seatFloors(store.state, campaignId, id)?.has(scene.id))));
  if (!seats.size) return;
  const actors = new Set(store.state.actors.filter((row) => row.campaignId === campaignId &&
    row.ownerUserId && seats.has(row.ownerUserId)).map((row) => row.id));
  const listeners = store.state.tokens.filter((token) => token.sceneId === scene.id && !token.hidden &&
    (token.layer ?? "player") === "player" && (scene.active || scene.levels?.arrivals?.includes(token.id)) &&
    (token.ownerUserIds?.some((id) => seats.has(id)) || (token.actorId && actors.has(token.actorId)))).map(tokenCenter)
    .filter((point) => point.x >= 0 && point.x <= scene.width && point.y >= 0 && point.y <= scene.height);
  const layers = mixMapAmbience(scene, listeners);
  return layers.length ? { trackUpdatedAt: track.updatedAt, layers } : undefined;
}
