import type { VisionSnapshot } from "@open-tabletop/core";
import { displayableScenes, selectedDisplayScene } from "./active-scene-state.js";
import type { Snapshot } from "./api.js";
import { compareScenesForDisplay } from "./workspace-types.js";
import { sameSnapshotValue } from "./realtime-snapshot-delta.js";

/** A player can be allowed to read a prepared scene without playing there.
 * Choose the same map for the board, live subscription, and vision request. */
export function workspaceScene(snapshot: Snapshot, requested: string) {
  const userId = snapshot.session?.user.id;
  const member = snapshot.members.find(row => row.active && row.user.id === userId);
  const editor = member?.permissions.includes("scene.update") ?? false;
  const scenes = displayableScenes(snapshot.scenes, editor);
  const scene = selectedDisplayScene(scenes, requested);
  if (editor) return scene ?? scenes[0];
  if (scene?.id === requested || scene?.active) return scene;
  return [...scenes].sort(compareScenesForDisplay)[0];
}

export function hasSceneVision(snapshot: Snapshot, sceneId: string, userId: string) {
  return snapshot.vision?.sceneId === sceneId && snapshot.vision.userId === userId;
}

export function applySceneVision(snapshot: Snapshot, response: VisionSnapshot): Snapshot {
  const { visibleTokens, visibleTokenAssets, visibleForegroundAssets, sceneUpdatedAt, ...sight } = response;
  // A newer response can belong to replacement art that has not arrived yet.
  // Keep the displayed artwork, fog, door offers and tokens on the same revision.
  const scene = snapshot.scenes.find(({ id }) => id === sight.sceneId);
  if (!scene || scene.updatedAt !== sceneUpdatedAt) return snapshot;

  const vision = sight.doorOffers?.length ? { ...sight, sceneUpdatedAt } : sight;
  if (!visibleTokens) return sameSnapshotValue(snapshot.vision, vision) ? snapshot : { ...snapshot, vision };

  const known = new Map(snapshot.tokens.filter((token) => token.sceneId === scene.id).map((token) => [token.id, token]));
  const tokens = snapshot.tokens.filter((token) => token.sceneId !== scene.id);
  for (const token of visibleTokens) {
    const current = known.get(token.id);
    tokens.push(current && current.updatedAt >= token.updatedAt ? current : token);
  }
  let assets = snapshot.assets;
  if (visibleTokenAssets?.length || visibleForegroundAssets?.length) {
    const knownAssets = new Map(assets.map((asset) => [asset.id, asset]));
    let changed = false;
    for (const asset of [...(visibleTokenAssets ?? []), ...(visibleForegroundAssets ?? [])]) {
      const current = knownAssets.get(asset.id);
      if (current && current.updatedAt >= asset.updatedAt) continue;
      knownAssets.set(asset.id, asset);
      changed = true;
    }
    if (changed) assets = [...knownAssets.values()];
  }
  if (assets === snapshot.assets && sameSnapshotValue(snapshot.vision, vision) && snapshot.tokens.length === tokens.length && tokens.every((token, index) => token === snapshot.tokens[index])) return snapshot;
  return { ...snapshot, vision, tokens, assets };
}
