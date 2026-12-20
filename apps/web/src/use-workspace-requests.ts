import { useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { Snapshot } from "./api.js";
import { workspaceSelectionMatches } from "./realtime-refresh.js";
import { settleWorkspaceBoundAction, type WorkspaceBoundRequest, type WorkspaceRequestIdentity } from "./workspace-bound-action.js";
import { useAppendMutations } from "./use-append-mutations.js";
import { isStaleWriteError, staleDraftPreservedMessage } from "./shared-mutation.js";

export type WorkspaceSelection = WorkspaceRequestIdentity & { sceneId: string };
export interface WorkspaceRefreshOptions {
  syncStatus?: boolean;
  /** Check the intent during retries and the actual destination before selection. */
  selectSceneOnLoad?: (loaded?: Snapshot) => boolean;
  sceneWorldId?: string;
}
export type RefreshWorkspace = (
  campaignId?: string,
  sceneId?: string,
  options?: WorkspaceRefreshOptions
) => Promise<Snapshot>;
export type SelectWorkspace = (campaignId: string, sceneId?: string, userId?: string, options?: { preserveCampaignSetup?: boolean }) => void;
export interface SnapshotUpdates {
  snapshotRef: RefObject<Snapshot>;
  setSnapshot: Dispatch<SetStateAction<Snapshot>>;
}

export type WorkspaceRequests = ReturnType<typeof useWorkspaceRequests>;

/** One registry for the active workspace. Resolve identity at request time, even during a switch. */
export function useWorkspaceRequests(
  realtimeSelectionRef: RefObject<WorkspaceSelection>,
  snapshotRef: RefObject<Snapshot>,
  refresh: RefreshWorkspace
) {
  const workspaceAbortControllersRef = useRef<Set<AbortController>>(new Set());
  const { beginAppendMutation, completeAppendMutation } = useAppendMutations();

  function abortWorkspaceRequests() {
    for (const controller of workspaceAbortControllersRef.current) controller.abort();
    workspaceAbortControllersRef.current.clear();
  }

  function workspaceRequestIsCurrent(requestCampaignId: string, requestUserId: string): boolean {
    return workspaceSelectionMatches(
      { campaignId: requestCampaignId, userId: requestUserId },
      { campaignId: realtimeSelectionRef.current.campaignId, userId: realtimeSelectionRef.current.userId }
    );
  }

  function currentWorkspaceRequestIdentity(): WorkspaceRequestIdentity {
    return {
      campaignId: realtimeSelectionRef.current.campaignId,
      userId: realtimeSelectionRef.current.userId
    };
  }

  function workspaceIdentityIsCurrent(request: WorkspaceRequestIdentity): boolean {
    return workspaceRequestIsCurrent(request.campaignId, request.userId);
  }

  function beginWorkspaceBoundRequest(): WorkspaceBoundRequest {
    const controller = new AbortController();
    workspaceAbortControllersRef.current.add(controller);
    return {
      campaignId: realtimeSelectionRef.current.campaignId,
      userId: realtimeSelectionRef.current.userId,
      campaignUpdatedAt: snapshotRef.current.campaigns.find((candidate) => candidate.id === realtimeSelectionRef.current.campaignId)?.updatedAt ?? "",
      controller
    };
  }

  function workspaceBoundRequestIsCurrent(request: WorkspaceBoundRequest): boolean {
    return !request.controller.signal.aborted && workspaceRequestIsCurrent(request.campaignId, request.userId);
  }

  function finishWorkspaceBoundRequest(request: WorkspaceBoundRequest) {
    workspaceAbortControllersRef.current.delete(request.controller);
  }

  function cancelWorkspaceBoundRequest(request: WorkspaceBoundRequest) {
    request.controller.abort();
    finishWorkspaceBoundRequest(request);
  }

  function refreshWriteConflict(sceneId: string) {
    // The write has already left the registry. Keep its recovery bound to the
    // same workspace until the refresh and its feedback have both settled.
    return settleWorkspaceBoundAction(
      beginWorkspaceBoundRequest(), workspaceBoundRequestIsCurrent,
      ({ campaignId }) => refresh(campaignId, sceneId, { syncStatus: false }),
      () => { throw new Error(staleDraftPreservedMessage); },
      finishWorkspaceBoundRequest
    );
  }

  async function runWorkspaceBoundAction<T>(task: (request: WorkspaceBoundRequest) => Promise<T>, onCurrentResult: (result: T, request: WorkspaceBoundRequest) => void | Promise<void>) {
    const request = beginWorkspaceBoundRequest();
    try {
      await settleWorkspaceBoundAction(request, workspaceBoundRequestIsCurrent, task, onCurrentResult, finishWorkspaceBoundRequest);
    } catch (error) {
      if (!workspaceBoundRequestIsCurrent(request)) return;
      if (!isStaleWriteError(error)) throw error;
      return refreshWriteConflict(realtimeSelectionRef.current.sceneId);
    }
  }

  async function runSharedMutation<T>(task: () => Promise<T>, targetCampaignId = realtimeSelectionRef.current.campaignId, targetSceneId = realtimeSelectionRef.current.sceneId): Promise<T> {
    const request = currentWorkspaceRequestIdentity();
    try {
      return await task();
    } catch (error) {
      if (!isStaleWriteError(error) || targetCampaignId !== request.campaignId) throw error;
      if (workspaceIdentityIsCurrent(request)) await refreshWriteConflict(targetSceneId);
      // Callers need a real mutation receipt. A cancelled read cannot stand in for one.
      throw new DOMException("The table changed before the edit could be refreshed.", "AbortError");
    }
  }

  return {
    workspaceRequestIsCurrent, currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent,
    beginWorkspaceBoundRequest, workspaceBoundRequestIsCurrent, finishWorkspaceBoundRequest,
    cancelWorkspaceBoundRequest, abortWorkspaceRequests, runWorkspaceBoundAction,
    beginAppendMutation, completeAppendMutation, runSharedMutation
  };
}
