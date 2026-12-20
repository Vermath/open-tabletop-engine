import { tableSoundUrl, zoneSounds } from "@open-tabletop/api-contracts/audio-cue";
import type { AmbientLayer, AudioTrack, MapAmbience, VisionSnapshot } from "@open-tabletop/core";
import { useReconciledVision, type VisionReconciliation } from "./vision-reconciliation.js";

export const mapLayerUrl = tableSoundUrl("map");

export const describeMix = (layers: readonly AmbientLayer[]) =>
  layers.map((layer) => zoneSounds[layer.sound].name + " " + Math.round(layer.volume * 100) + "%").join(" · ");

export interface AudioSeat {
  store: VisionReconciliation;
  vision?: VisionSnapshot;
  sceneId?: string;
  userId: string;
}

/** Reconcile at the audio layer only. A private preview or a late vision
 * response for another user, scene or play command cannot start playback. */
export function useAudibleMap(seat: AudioSeat, tracks: readonly AudioTrack[], enabled = true) {
  const track = tracks.find((item) => item.url === mapLayerUrl && item.playing && item.volume > 0);
  return useReconciledVision(seat.store, seat.vision, seat.sceneId, seat.userId, (view) => {
    const current = view?.mapAmbience;
    return enabled && track && current?.trackUpdatedAt === track.updatedAt ? current : undefined;
  });
}

export function listeningTracks(tracks: readonly AudioTrack[], mix?: MapAmbience): readonly AudioTrack[] {
  if (!tracks.some((track) => track.url === mapLayerUrl)) return tracks;
  return tracks.flatMap((track) => {
    if (track.url !== mapLayerUrl) return [track];
    if (!track.playing || !track.volume || !mix || mix.trackUpdatedAt !== track.updatedAt) return [];
    return mix.layers.map((layer: AmbientLayer) => ({
      ...track, id: "map:" + track.id + ":" + layer.sound, name: zoneSounds[layer.sound].name,
      url: tableSoundUrl(layer.sound), volume: track.volume * layer.volume, loop: true,
    }));
  });
}
