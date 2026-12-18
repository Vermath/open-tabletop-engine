import type { Scene } from "@open-tabletop/core";

export type WorldAtlasFilter = "all" | "unfiled" | string;
export type LoreCollectionLoadState = "idle" | "loading" | "ready" | "error";

type SceneWithWorld = Scene & { worldId?: string };

export function sceneWorldId(scene: Scene): string {
  return (scene as SceneWithWorld).worldId ?? "";
}

export function worldFilterMatchesScene(scene: Scene, filter: WorldAtlasFilter): boolean {
  if (filter === "all") return true;
  if (filter === "unfiled") return !sceneWorldId(scene);
  return sceneWorldId(scene) === filter;
}

export function selectedSceneForWorldFilter(scenes: Scene[], selectedSceneId: string, filter: WorldAtlasFilter): Scene | undefined {
  const matchingScenes = scenes.filter((scene) => worldFilterMatchesScene(scene, filter));
  return matchingScenes.find((scene) => scene.id === selectedSceneId)
    ?? matchingScenes.find((scene) => scene.active)
    ?? matchingScenes[0];
}

export function canonicalSceneIdForWorldFilter(scenes: Scene[], selectedSceneId: string, filter: WorldAtlasFilter): string {
  return selectedSceneForWorldFilter(scenes, selectedSceneId, filter)?.id ?? "";
}
