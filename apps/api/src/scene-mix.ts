import { tableSoundFromUrl, type SceneMixLayer } from "@open-tabletop/api-contracts/audio-cue";
import type { AudioTrack, CampaignArchive, MapAsset, Scene } from "@open-tabletop/core";
import { audioAssetId, normalizeAudioTrackUrl, soundSourceAvailable } from "./audio-cue-plan.js";
import { canCampaign, canManageSceneSecrets } from "./campaign-record-access.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

export const mixError = "Choose up to one music, ambience and effect source with a volume from 0 to 1.";
export const mixSourceError = "Choose available soundboard tracks from this campaign with matching layers.";

export function canManageSceneMix(store: StateStore, userId: string, campaignId: string): boolean {
  const seat = store.state.members.find((row) => row.campaignId === campaignId && row.userId === userId);
  return (seat?.role === "owner" || seat?.role === "gm") &&
    canCampaign(store, userId, campaignId, "campaign.update") && canCampaign(store, userId, campaignId, "scene.read") &&
    canManageSceneSecrets(store, userId, campaignId);
}

type Prepared = Pick<Scene, "sceneMix" | "scenePhases">;
function allLayers(scene: Prepared) {
  return [...(scene.sceneMix ?? []), ...(scene.scenePhases?.flatMap((phase) => phase.mix) ?? [])];
}

export function sceneMixTrackIds(scene: Prepared) {
  return allLayers(scene).flatMap((layer) => "trackId" in layer ? [layer.trackId] : []);
}

function hasMix(data: unknown): boolean {
  return isRecord(data) && (data.sceneMix !== undefined || data.scenePhases !== undefined ||
    (Array.isArray(data.sceneEditHistory) && data.sceneEditHistory.some((entry) =>
      isRecord(entry) && isRecord(entry.state) && (entry.state.sceneMix !== undefined || entry.state.scenePhases !== undefined))));
}

export function archiveHasSceneMix(archive: CampaignArchive): boolean {
  return archive.data.scenes.some(hasMix) || archive.data.proposals.some((proposal) =>
    [...proposal.changesJson, ...(proposal.inverseChangesJson ?? [])].some((change) => change.entity === "scene" && hasMix(change.data)) ||
    proposal.revertGuardsJson?.some((guard) => guard.entity === "scene" && hasMix(guard.expected)));
}

/** The reusable preset has no authority to play a URL. Resolve campaign
 * tracks by ID and require the intended layer even after archive import. */
function sceneMixTracksMatch(
  mix: SceneMixLayer[], campaignId: string, resolve: (id: string) => AudioTrack | undefined,
): boolean {
  return mix.every((layer) => {
    if ("sound" in layer) return true;
    const track = resolve(layer.trackId);
    return !!track && track.campaignId === campaignId && track.kind === layer.kind && typeof track.url === "string" &&
      !tableSoundFromUrl(track.url) && normalizeAudioTrackUrl(track.url) === track.url &&
      (!track.url.startsWith("/api/") || !!audioAssetId(track.url));
  });
}

export function archivedMixSourcesMatch(
  scene: Scene, tracks: ReadonlyMap<string, AudioTrack>, assets: ReadonlyMap<string, MapAsset>,
): boolean {
  return sceneMixTracksMatch(allLayers(scene), scene.campaignId, (id) => {
    const track = tracks.get(id);
    if (!track || typeof track.url !== "string") return;
    const assetId = audioAssetId(track.url);
    if (!assetId) return track;
    const asset = assets.get(assetId);
    if (asset?.campaignId === scene.campaignId && typeof asset.mimeType === "string" && /^audio\//i.test(asset.mimeType)) return track;
  });
}

/** Partial restores can skip the referenced track or replace one used by a
 * retained scene. Check the actual merged graph before writing any files. */
export function reviewSceneMixImport(store: StateStore, userId: string, archive: CampaignArchive) {
  const incoming = archive.data;
  if (!incoming.scenes.length && !incoming.audioTracks.length && !incoming.assets.length) return;
  const current = store.state;
  const scenes = new Map(incoming.scenes.map((row) => [row.id, row]));
  const restricted = new Set(incoming.scenes.filter(hasMix).map((row) => row.campaignId));
  const previous = current.scenes.filter(hasMix);
  for (const scene of previous) if (scenes.has(scene.id)) restricted.add(scene.campaignId);
  if (restricted.size && current.campaigns.some((campaign) =>
    restricted.has(campaign.id) && !canManageSceneMix(store, userId, campaign.id))) return "forbidden";
  if (!restricted.size && !previous.length) return;

  const tracks = new Map([...current.audioTracks, ...incoming.audioTracks].map((row) => [row.id, row]));
  const assets = new Map([...current.assets, ...incoming.assets].map((row) => [row.id, row]));
  const replaced = new Set(incoming.audioTracks.map((row) => row.id));
  const files = new Set(incoming.assets.map((row) => row.id));
  for (const scene of previous) {
    if (scenes.has(scene.id)) continue;
    if (sceneMixTrackIds(scene).some((id) => replaced.has(id) || files.has(audioAssetId(tracks.get(id)?.url ?? "") ?? ""))) {
      scenes.set(scene.id, scene);
    }
  }
  for (const scene of scenes.values()) if (!archivedMixSourcesMatch(scene, tracks, assets)) return "invalid";
}

export function sceneMixAvailable(store: StateStore, campaignId: string, mix: SceneMixLayer[]): boolean {
  return sceneMixTracksMatch(mix, campaignId, (id) => {
    const track = store.state.audioTracks.find((item) => item.id === id && item.campaignId === campaignId);
    return track && soundSourceAvailable(track.url, campaignId, store.state.assets) ? track : undefined;
  });
}

export function sceneMixUsesTrack(store: StateStore, track: AudioTrack): boolean {
  return store.state.scenes.some((scene) => scene.campaignId === track.campaignId &&
    allLayers(scene).some((layer) => "trackId" in layer && layer.trackId === track.id));
}
