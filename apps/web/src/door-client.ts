import type { DoorInteraction, PermissionName, Scene } from "@open-tabletop/core";
import { apiPatch } from "./api.js";
import type { RefreshWorkspace, WorkspaceRequests } from "./use-workspace-requests.js";

export interface DoorCommand {
  sceneId: string;
  wallId: string;
  expectedUpdatedAt: string;
  interaction: DoorInteraction;
}
export interface DoorProps {
  onDoorInteraction?(command: DoorCommand): Promise<void>;
}

interface Context {
  requests: WorkspaceRequests;
  refresh: RefreshWorkspace;
  hasPermission(permission: PermissionName): boolean;
  currentSceneId(): string;
}

export function doorControls({ requests, refresh, hasPermission, currentSceneId }: Context): DoorProps {
  const canReview = hasPermission("scene.update") && hasPermission("token.reveal");
  if (!hasPermission("scene.read") || (!canReview && !(hasPermission("token.read") && hasPermission("token.move")))) return {};
  return {
    onDoorInteraction: ({ sceneId, wallId, ...data }) => requests.runWorkspaceBoundAction(
      async (request) => {
        // Asking again after a decline is a separate intent even when the
        // token and scene revisions haven't changed. Retries reuse the key.
        const scope = ["door", request.userId, sceneId, wallId].join(":");
        const attempt = requests.beginAppendMutation(scope, data);
        const path = "/api/v1/scenes/" + encodeURIComponent(sceneId) + "/walls/" + encodeURIComponent(wallId);
        await apiPatch<Scene>(path, data, { idempotencyKey: attempt.idempotencyKey, signal: request.controller.signal });
        requests.completeAppendMutation(scope, attempt);
      },
      async (_result, request) => {
        // A request may be from a different floor. Keep the GM on their map.
        await refresh(request.campaignId, currentSceneId(), { syncStatus: false });
      },
    ),
  };
}
