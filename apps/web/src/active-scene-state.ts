import type { Campaign, Scene, SceneCreationReceipt } from "@open-tabletop/core";

function upsertScene(scenes: Scene[], scene: Scene): Scene[] {
  return scenes.some((candidate) => candidate.id === scene.id)
    ? scenes.map((candidate) => candidate.id === scene.id ? scene : candidate)
    : [...scenes, scene];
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
