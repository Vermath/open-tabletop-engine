import { useRef } from "react";
import { type Snapshot } from "./api.js";
import { workspaceSelectionMatches } from "./realtime-refresh.js";
import { settleWorkspaceBoundAction, type WorkspaceBoundRequest, type WorkspaceRequestIdentity } from "./workspace-bound-action.js";
import { appendMutationAttemptForIntent, appendMutationFingerprint, type AppendMutationAttempt } from "./append-mutation-idempotency.js";
import { isStaleWriteError } from "./shared-mutation.js";
import type { Dispatch, RefObject, SetStateAction } from "react";

export type WorkspaceSelection = WorkspaceRequestIdentity & { sceneId: string };
export type RefreshWorkspace = (
  campaignId?: string,
  sceneId?: string,
  options?: { syncStatus?: boolean; selectSceneOnLoad?: () => boolean; sceneWorldId?: string }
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
  const appendMutationAttemptsRef = useRef(new Map<string, AppendMutationAttempt>());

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

  function beginAppendMutation(scope: string, intent: unknown): AppendMutationAttempt {
    const attempt = appendMutationAttemptForIntent(appendMutationAttemptsRef.current.get(scope), scope, appendMutationFingerprint(intent), () => window.crypto.randomUUID());
    appendMutationAttemptsRef.current.set(scope, attempt);
    return attempt;
  }

  function completeAppendMutation(scope: string, attempt: AppendMutationAttempt) {
    if (appendMutationAttemptsRef.current.get(scope)?.idempotencyKey === attempt.idempotencyKey) appendMutationAttemptsRef.current.delete(scope);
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

  async function runWorkspaceBoundAction<T>(task: (request: WorkspaceBoundRequest) => Promise<T>, onCurrentResult: (result: T, request: WorkspaceBoundRequest) => void | Promise<void>) {
    const request = beginWorkspaceBoundRequest();
    try {
      await settleWorkspaceBoundAction(request, workspaceBoundRequestIsCurrent, task, onCurrentResult, finishWorkspaceBoundRequest);
    } catch (error) {
      if (!isStaleWriteError(error) || !workspaceRequestIsCurrent(request.campaignId, request.userId)) throw error;
      await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      throw new Error("This record changed elsewhere. The latest revision is loaded; your draft is preserved. Review and retry.");
    }
  }

  async function runSharedMutation<T>(task: () => Promise<T>, targetCampaignId = realtimeSelectionRef.current.campaignId, targetSceneId = realtimeSelectionRef.current.sceneId): Promise<T> {
    try {
      return await task();
    } catch (error) {
      if (!isStaleWriteError(error) || !workspaceRequestIsCurrent(targetCampaignId, realtimeSelectionRef.current.userId)) throw error;
      await refresh(targetCampaignId, targetSceneId, { syncStatus: false });
      throw new Error("This record changed elsewhere. The latest revision is loaded; your draft is preserved. Review and retry.");
    }
  }

  return {
    workspaceRequestIsCurrent, currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent,
    beginWorkspaceBoundRequest, workspaceBoundRequestIsCurrent, finishWorkspaceBoundRequest,
    cancelWorkspaceBoundRequest, abortWorkspaceRequests, runWorkspaceBoundAction,
    beginAppendMutation, completeAppendMutation, runSharedMutation
  };
}
