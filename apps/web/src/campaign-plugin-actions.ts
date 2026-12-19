import { apiPost, type PluginRuntimeInfo, type SystemRuntimeInfo } from "./api.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";
import { syncCampaignPluginRegistry } from "./admin-plugin-client.js";
import { errorMessage } from "./sheet-format.js";
import type { RefObject } from "react";
import type { RefreshWorkspace, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

type InstallablePlugin = Pick<PluginRuntimeInfo, "id" | "name" | "installed" | "installedVersion"> & {
  distribution: Pick<PluginRuntimeInfo["distribution"], "latestVersion">;
};

interface PluginActionOptions {
  registryRevision?: string;
  requests: Pick<WorkspaceRequests, "runWorkspaceBoundAction" | "workspaceBoundRequestIsCurrent" | "beginAppendMutation" | "completeAppendMutation">;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  refresh: RefreshWorkspace;
  setStatus(message: string): void;
}

export function campaignPluginActions(options: PluginActionOptions) {
  const { registryRevision, requests, realtimeSelectionRef, refresh, setStatus } = options;
  const { runWorkspaceBoundAction, workspaceBoundRequestIsCurrent, beginAppendMutation, completeAppendMutation } = requests;

  async function append<T>(request: WorkspaceBoundRequest, scope: string, path: string, payload: object) {
    const attempt = beginAppendMutation(scope, payload);
    const result = await apiPost<T>(path, payload, {
      signal: request.controller.signal,
      idempotencyKey: attempt.idempotencyKey
    });
    completeAppendMutation(scope, attempt);
    return result;
  }

  async function installPlugin(plugin: InstallablePlugin, version: string, permissions: string[]) {
    const action = !plugin.installed ? "installed" : version === plugin.installedVersion ? "reinstalled" :
      version === plugin.distribution.latestVersion ? "upgraded" : "rolled back";
    await runWorkspaceBoundAction(
      (request) => {
        if (!request.campaignUpdatedAt) throw new Error("Reload the campaign before installing a plugin.");
        const payload = { permissions, version, expectedUpdatedAt: request.campaignUpdatedAt };
        const scope = `plugin:install:${request.campaignId}:${plugin.id}`;
        return append(request, scope, `/api/v1/campaigns/${encodeURIComponent(request.campaignId)}/plugins/${encodeURIComponent(plugin.id)}/install`, payload);
      },
      async (_result, request) => {
        const successStatus = `${plugin.name} ${action}`;
        setStatus(successStatus);
        try {
          await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
        } catch (refreshError) {
          if (workspaceBoundRequestIsCurrent(request)) {
            setStatus(`${successStatus}; background refresh failed: ${errorMessage(refreshError)}. Reload to reconcile plugin state.`);
          }
        }
      }
    );
  }

  async function syncPluginRegistries() {
    try {
      await runWorkspaceBoundAction(
        (request) => {
          const expectedRegistryRevision = registryRevision;
          if (!expectedRegistryRevision) throw new Error("Refresh server administration before synchronizing plugin registries.");
          return syncCampaignPluginRegistry(request.campaignId, expectedRegistryRevision, request.controller.signal);
        },
        async (result, request) => {
          setStatus(`Plugin registries synced: ${result.registries.length} registries, ${result.plugins.length} packages`);
          await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
        }
      );
    } catch (error) {
      setStatus(`Plugin registry sync failed: ${errorMessage(error)}`);
    }
  }

  async function installSystem(system: Pick<SystemRuntimeInfo, "id" | "name">) {
    await runWorkspaceBoundAction(
      (request) => {
        if (!request.campaignUpdatedAt) throw new Error("Reload the campaign before activating a rules system.");
        const payload = { expectedUpdatedAt: request.campaignUpdatedAt };
        const scope = `system:install:${request.campaignId}:${system.id}`;
        return append(request, scope, `/api/v1/campaigns/${request.campaignId}/systems/${system.id}/install`, payload);
      },
      async (_result, request) => {
        setStatus(`${system.name} activated`);
        await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      }
    );
  }

  async function runPluginCommand(plugin: Pick<PluginRuntimeInfo, "id" | "name">, command: string) {
    await runWorkspaceBoundAction(
      (request) => {
        const payload = { command, args: "from the browser tabletop" };
        const scope = `plugin-command:${request.campaignId}:${plugin.id}`;
        return append<{ approvalRequired: boolean }>(request, scope, `/api/v1/campaigns/${encodeURIComponent(request.campaignId)}/plugins/${encodeURIComponent(plugin.id)}/chat-command`, payload);
      },
      async (result, request) => {
        setStatus(result.approvalRequired ? `${plugin.name} command awaiting approval` : `${plugin.name} command ran`);
        await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      }
    );
  }

  return { installPlugin, syncPluginRegistries, installSystem, runPluginCommand };
}
