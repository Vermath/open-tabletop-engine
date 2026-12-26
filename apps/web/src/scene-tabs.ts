export function sceneQuickCreateIndex(sceneCount: number): number {
  return Math.max(0, sceneCount - 1);
}

export function showTrailingSceneCreate(sceneCount: number): boolean {
  return sceneCount > 0;
}

export function sceneCopyName(sceneName: string, customName?: string): string {
  // The server allows 160 UTF-16 code units. Keep the suffix and avoid
  // cutting a non-BMP character in half when a map has a long name.
  const base = sceneName.slice(0, 155).replace(/[\uD800-\uDBFF]$/, "").trimEnd();
  return customName?.trim() || base + " Copy";
}

export function sceneDeleteConfirmationMatches(sceneName: string | undefined, confirmation: string): boolean {
  return Boolean(sceneName && confirmation === sceneName);
}

export function sceneTabWrapClass(canSelectScene: boolean, selected: boolean, canDeleteScene = false): string {
  return [
    "scene-tab-wrap",
    canSelectScene ? "selectable" : "",
    selected ? "selected" : "",
    canDeleteScene ? "deletable" : ""
  ].filter(Boolean).join(" ");
}

export type SceneSelectionWorkspaceMode = "live" | "prep" | "ai" | "manage";

export interface SceneSelectionDestination {
  workspaceMode: SceneSelectionWorkspaceMode;
  manageCategory?: "scenes";
}

/**
 * Scene navigation should not eject a GM from the scene editor. A user who
 * cannot manage scenes still lands on the live table, where selecting an
 * accessible scene has a visible result.
 */
export function sceneSelectionDestination(
  workspaceMode: SceneSelectionWorkspaceMode,
  canManageScenes: boolean,
): SceneSelectionDestination {
  if (workspaceMode !== "manage") return { workspaceMode };
  return canManageScenes
    ? { workspaceMode: "manage", manageCategory: "scenes" }
    : { workspaceMode: "live" };
}
