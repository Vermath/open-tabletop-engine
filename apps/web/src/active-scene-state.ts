import type { Campaign, Scene, SceneCreationReceipt } from "@open-tabletop/core";

export interface SceneFollowState {
  sceneSwitch: { readonly current: { sceneId: string } | undefined };
  sceneDraftDirty?: { readonly current: boolean };
}

/** The old scene stays selected while a manually chosen map is loading. */
export function canFollowScene(state: SceneFollowState, from: string, current: string): boolean {
  return from === current && !state.sceneSwitch.current && !state.sceneDraftDirty?.current;
}

/** A delegated read can include an inactive map in a player's snapshot.
 * Only an occupied level remains on the board after the active map changes. */
export function displayableScenes(scenes: Scene[], canUpdateScenes: boolean): Scene[] {
  return canUpdateScenes ? scenes : scenes.filter(scene => scene.active || scene.occupiedLevel);
}

export function selectedDisplayScene(accessibleScenes: readonly Scene[], sceneId: string): Scene | undefined {
  return accessibleScenes.find(scene => scene.id === sceneId) ?? accessibleScenes.find(scene => scene.active)
    ?? accessibleScenes.find(scene => scene.occupiedLevel);
}

function upsertScene(scenes: Scene[], scene: Scene): Scene[] {
  return scenes.some((candidate) => candidate.id === scene.id)
    ? scenes.map((candidate) => candidate.id === scene.id ? scene : candidate)
    : [...scenes, scene];
}

/** Scene events carry neither background assets nor vision. Even previously
 * loaded art can arrive with a new fog mask in the same edit. */
export function needsPlayerSceneSnapshot(scenes: readonly Scene[], incoming: Scene, canUpdateScenes: boolean): boolean {
  if (canUpdateScenes || (!incoming.active && !incoming.occupiedLevel)) return false;
  const previous = scenes.find((scene) => scene.id === incoming.id);
  return (incoming.active && !previous?.active) || previous?.backgroundAssetId !== incoming.backgroundAssetId;
}

/** A token receipt can advance a known scene. Leave changes of map, floor
 * access or artwork to the scene update that also reconciles vision. */
export function tokenSceneReceipt(scenes: Scene[], incoming: Scene): Scene[] {
  const index = scenes.findIndex((scene) => scene.id === incoming.id && scene.campaignId === incoming.campaignId);
  const current = scenes[index];
  if (!current || current.createdAt !== incoming.createdAt || current.updatedAt >= incoming.updatedAt ||
      current.active !== incoming.active || Boolean(current.occupiedLevel) !== Boolean(incoming.occupiedLevel) ||
      current.backgroundAssetId !== incoming.backgroundAssetId) return scenes;
  const next = scenes.slice();
  next[index] = incoming;
  return next;
}

/**
 * Reconciles the active-scene identity from an authoritative scene response or
 * realtime event. A scene activation is exclusive within its campaign, so the
 * previously active scene must be cleared in the same render.
 */
export function applyAuthoritativeScene(scenes: Scene[], scene: Scene): Scene[] {
  const next = upsertScene(scenes, scene);
  if (!scene.active) return next;
  return next.map((candidate) =>
    candidate.campaignId === scene.campaignId && candidate.id !== scene.id && candidate.active
      ? { ...candidate, active: false }
      : candidate
  );
}

/** A create can finish before its background read, or after a newer one.
 * Publish the campaign revision and new scene together without putting
 * receipt metadata on the map or replaying a past activation. */
export function applySceneResponse<T extends { campaigns: Campaign[]; scenes: Scene[] }>(current: T, receipt: SceneCreationReceipt): T {
  if (!("campaignUpdatedAt" in receipt)) {
    return { ...current, scenes: applyAuthoritativeScene(current.scenes, receipt) };
  }
  const { campaignUpdatedAt, ...scene } = receipt;
  const campaign = current.campaigns.find(item => item.id === scene.campaignId);
  if (!campaign || (campaignUpdatedAt && campaign.updatedAt > campaignUpdatedAt)) return current;
  const campaigns = campaignUpdatedAt && campaign.updatedAt < campaignUpdatedAt
    ? current.campaigns.map(item => item === campaign ? { ...campaign, updatedAt: campaignUpdatedAt } : item)
    : current.campaigns;
  const scenes = current.scenes.some(item => item.id === scene.id)
    ? current.scenes : applyAuthoritativeScene(current.scenes, scene);
  return scenes === current.scenes && campaigns === current.campaigns ? current : { ...current, campaigns, scenes };
}

/**
 * Applies the activation identity confirmed by a successful session-start
 * request while the complete scene snapshot reconciles in the background.
 */
export function applyActiveSceneIdentity(scenes: Scene[], campaignId: string, sceneId: string): Scene[] {
  const target = scenes.find((scene) => scene.id === sceneId && scene.campaignId === campaignId);
  if (!target) return scenes;
  return applyAuthoritativeScene(scenes, target.active ? target : { ...target, active: true });
}
