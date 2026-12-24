import { zoneTerrain, type Scene } from "@open-tabletop/core";
import { combatZonesForUser } from "./combat-zone-state.js";
import { canReadHiddenTokens, createTokenVisibilityCache, visibleTokensForUser, visionSnapshotForUser } from "./scene-sight.js";
import type { StateStore } from "./store.js";

/** What this person's planner had to work with, webs and ice included. */
export function movementContextForUser(store: StateStore, userId: string, scene: Scene) {
  const { campaignId } = scene;
  const cache = createTokenVisibilityCache();
  const combat = store.state.combats.some((entry) => entry.campaignId === campaignId && entry.active);
  return {
    vision: canReadHiddenTokens(store, userId, campaignId) ? undefined : visionSnapshotForUser(store, userId, campaignId, scene, cache),
    combatTokens: combat ? visibleTokensForUser(store, userId, campaignId, { sceneId: scene.id }, cache) : undefined,
    terrain: zoneTerrain(scene, combatZonesForUser(store, campaignId, userId)),
  };
}
