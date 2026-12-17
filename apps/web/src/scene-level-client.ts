import type { PermissionName, Scene, SceneLevelCommand, SceneLevelResult } from "@open-tabletop/core";
import { apiPost } from "./api.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { RefreshWorkspace, WorkspaceRequests } from "./use-workspace-requests.js";

export interface SceneLevelProps {
  levelScenes?: Scene[];
  canActivateLevel?: boolean;
  canMoveLevelParty?: boolean;
  onSelectLevel?(sceneId: string, worldId?: string): boolean;
  onCreateLevel?(): Promise<void>;
  onLevelCommand?(scene: Scene, command: SceneLevelCommand): Promise<void>;
}

interface Context {
  requests: WorkspaceRequests;
  refresh: RefreshWorkspace;
  scenes: Scene[];
  hasPermission(permission: PermissionName): boolean;
  selectScene: NonNullable<SceneLevelProps["onSelectLevel"]>;
  createScene(options: { active: false }): Promise<void>;
  currentSceneId(): string;
}

export function sceneLevelControls({ requests, refresh, selectScene, createScene, hasPermission, scenes, currentSceneId }: Context): SceneLevelProps {
  const manager = hasPermission("campaign.update") && hasPermission("scene.update") && hasPermission("token.reveal");
  const canMove = hasPermission("token.read") && hasPermission("token.move");
  if (!hasPermission("scene.read") || (!manager && !canMove)) return {};
  return {
    ...(manager ? { levelScenes: scenes, onSelectLevel: selectScene, canMoveLevelParty: canMove, canActivateLevel: hasPermission("scene.activate") } : {}),
    ...(manager && hasPermission("scene.create") ? { onCreateLevel: () => createScene({ active: false }) } : {}),
    onLevelCommand: (scene, command) => requests.runWorkspaceBoundAction(
      (request) => apiPost<SceneLevelResult>(`/api/v1/scenes/${encodeURIComponent(scene.id)}/levels`, command, {
        idempotencyKey: sharedMutationIdempotencyKey(`scene:levels:${scene.id}`, command.expectedUpdatedAt, command),
        signal: request.controller.signal,
      }),
      async (_result, request) => {
        // Destination IDs never travel in a player command or the response.
        // After an authorized crossing, find the same token in a fresh projection.
        const snapshot = await refresh(scene.campaignId, currentSceneId(), { syncStatus: false });
        if (!requests.workspaceBoundRequestIsCurrent(request) || currentSceneId() !== scene.id) return;
        const movedId = command.action === "travel" ? command.tokens[0]?.id : command.action === "undo" ? scene.levels?.undo?.tokens[0]?.id : undefined;
        const destination = movedId && snapshot.tokens.find((token) => token.id === movedId)?.sceneId;
        const next = snapshot.scenes.find((floor) => floor.id === destination);
        if (next && next.id !== scene.id) selectScene(next.id, next.worldId);
      },
    ),
  };
}
