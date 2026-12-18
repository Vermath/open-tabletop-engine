import { tableSoundFromUrl, tableSounds, tableSoundUrl, type AudioCueCommand } from "@open-tabletop/api-contracts";
import { createTimestamped, nowIso, type AudioTrack, type AudioTrackKind, type MapAsset } from "@open-tabletop/core";
import { isAssetDeliverable } from "./asset-operations.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";

type CuePlan =
  | { error: string; status: 400 | 409 }
  | { changes: AudioTrack[]; playing: number };

export function normalizeAudioTrackUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2000 || /[\\\u0000-\u001f\u007f]/.test(trimmed)) return;
  if (trimmed.startsWith("/")) return trimmed.startsWith("//") ? undefined : trimmed;
  try {
    const url = new URL(trimmed);
    if (url.username || url.password) return;
    return url.protocol === "http:" || url.protocol === "https:" ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

export function audioAssetId(url: string): string | undefined {
  return /^\/api\/v1\/assets\/([^/?#]+)\/blob$/.exec(url)?.[1];
}

/** A linked file must still belong to this campaign when a saved cue goes live. */
export function soundSourceAvailable(url: string, campaignId: string, assets: readonly MapAsset[]): boolean {
  if (!normalizeAudioTrackUrl(url)) return false;
  if (!url.startsWith("/api/")) return true;
  const assetId = audioAssetId(url);
  return Boolean(assetId && assets.some((asset) =>
    asset.campaignId === campaignId && asset.id === assetId && /^audio\//i.test(asset.mimeType) && isAssetDeliverable(asset)));
}

/** No writes until the complete reviewed playlist step, sound mix and scene have passed validation. */
export function planAudioCue(
  command: AudioCueCommand, campaignId: string, userId: string,
  tracks: readonly AudioTrack[], assets: readonly MapAsset[],
): CuePlan {
  const available = tracks.filter((track) => track.campaignId === campaignId);
  const active = available.filter((track) => track.playing);
  const expected = new Map(command.expectedPlaying.map((row) => [row.trackId, row.expectedUpdatedAt]));
  if (expected.size !== command.expectedPlaying.length || active.length !== expected.size ||
      active.some((track) => expected.get(track.id) !== track.updatedAt)) {
    return { status: 409, error: "Playback changed. Review the latest mix and try again." };
  }
  const map = command.layers.some((layer) => "sound" in layer && layer.sound === "map");
  if (map && !command.scene) return { status: 400, error: "Choose the scene for map ambience." };
  if (command.mode === "play" && (command.layers.length !== 1 || (command.scene && (!map || command.scene.activate || command.scene.weather !== undefined)))) {
    return { status: 400, error: "Play accepts one audio layer and leaves the scene alone." };
  }

  const selected = new Map<AudioTrackKind, { track: AudioTrack; volume: number }>();
  for (const layer of command.layers) {
    let track: AudioTrack;
    if ("sound" in layer) {
      const url = tableSoundUrl(layer.sound);
      const sound = tableSounds[layer.sound];
      const source = { ...sound, url, loop: sound.kind !== "sfx" };
      const existing = available.find((row) => row.url === url);
      track = existing ? { ...existing, ...source } : createTimestamped("aud", {
        ...source, campaignId, createdBy: userId, playing: false, volume: layer.volume
      });
    } else {
      const existing = available.find((row) => row.id === layer.trackId);
      if (!existing || existing.updatedAt !== layer.expectedUpdatedAt || tableSoundFromUrl(existing.url) ||
          !soundSourceAvailable(existing.url, campaignId, assets)) {
        return { status: 409, error: "A track changed or is unavailable. Review your selection." };
      }
      track = existing;
    }
    if (selected.has(track.kind)) return { status: 400, error: "Choose one track each for music, ambience and effect." };
    selected.set(track.kind, { track, volume: layer.volume });
  }

  const changes: AudioTrack[] = [];
  let playing = selected.size;
  for (const track of active) {
    if (command.mode === "play" && !selected.has(track.kind)) { playing++; continue; }
    if (selected.get(track.kind)?.track.id === track.id) continue;
    changes.push({ ...track, playing: false, startedAt: undefined, updatedAt: nextRevisionTimestamp(track.updatedAt) });
  }
  // One clock edge for all new layers. Keep an ongoing bed aligned even if its gain changes.
  const at = nextRevisionTimestamp(nowIso(), ...[...selected.values()].map(({ track }) => track.updatedAt));
  for (const { track, volume } of selected.values()) {
    const restart = !track.playing || !track.startedAt || command.mode === "play" || track.kind === "sfx";
    if (restart || track.volume !== volume) {
      changes.push({ ...track, volume, playing: true, startedAt: restart ? at : track.startedAt, updatedAt: at });
    }
  }
  return { changes, playing };
}
