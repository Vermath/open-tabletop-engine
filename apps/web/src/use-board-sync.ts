import { tokenRestorePayload } from "./token-restore.js";
import type { Scene, Token, TokenMoveBatchRequest, TokenMoveBatchResult } from "@open-tabletop/core";
import { useRef, type RefObject } from "react";
import { apiDelete, apiGet, apiPatch, apiPost } from "./api.js";
import type { BoardHistoryAction, BoardHistoryDirection, ReviewedMove, UndoBoardMove } from "./board-history.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";
import type { TokenFrame, TokenMovePersistenceChange } from "./scene-canvas.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

export type BoardSync = ReturnType<typeof useBoardSync>;

interface BoardSyncOptions extends SnapshotUpdates {
  campaignId: string;
  currentUserId: string;
  blankCanvasDemoOpen: boolean;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests,
    "workspaceRequestIsCurrent" | "runWorkspaceBoundAction" | "beginWorkspaceBoundRequest" |
    "workspaceBoundRequestIsCurrent" | "finishWorkspaceBoundRequest">;
  refresh: RefreshWorkspace;
  latestAuthoritativeToken(tokenId: string, fallback?: Token): Token | undefined;
  applyTokensToSnapshot(tokens: Token[]): void;
  applySceneToSnapshot(scene: Scene): void;
  reportError(message: string): void;
}

/** A drag commits immediately. Undo, paste and delete are optimistic and reconcile in order. */
export function useBoardSync(options: BoardSyncOptions) {
  const {
    campaignId, currentUserId, blankCanvasDemoOpen, snapshotRef, setSnapshot, realtimeSelectionRef,
    requests, refresh, latestAuthoritativeToken, applyTokensToSnapshot, applySceneToSnapshot, reportError
  } = options;
  const {
    workspaceRequestIsCurrent, runWorkspaceBoundAction, beginWorkspaceBoundRequest,
    workspaceBoundRequestIsCurrent, finishWorkspaceBoundRequest
  } = requests;
  const boardSyncQueueRef = useRef(Promise.resolve());

  async function move(changes: TokenMovePersistenceChange[], recordTokenMoveAction: (changes: TokenMovePersistenceChange[], reviewed?: ReviewedMove) => UndoBoardMove | undefined) {
    if (changes.length === 0) return;
    if (blankCanvasDemoOpen) {
      const timestamp = new Date().toISOString();
      const positions = new Map(changes.map(({ token, position }) => [token.id, position]));
      setSnapshot((current) => ({
        ...current,
        tokens: current.tokens.map((token) => {
          const position = positions.get(token.id);
          return position ? { ...token, ...position, updatedAt: timestamp } : token;
        })
      }));
      return recordTokenMoveAction(changes);
    }
    if (changes.some(({ token }) => !latestAuthoritativeToken(token.id, token)?.updatedAt)) await boardSyncQueueRef.current;
    if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return;
    const sceneId = changes[0]!.token.sceneId;
    const scene = snapshotRef.current.scenes.find((candidate) => candidate.id === sceneId);
    if (!scene) throw new Error("Scene is unavailable for token movement");
    // Preserve the exact scene and token revisions shown in the review.
    const review = changes[0]!.review;
    const payload: TokenMoveBatchRequest = {
      expectedSceneUpdatedAt: scene.updatedAt,
      ...review,
      changes: changes.map(({ token, position }) => {
        const latest = review ? token : latestAuthoritativeToken(token.id, token)!;
        return { tokenId: latest.id, ...position, expectedUpdatedAt: latest.updatedAt };
      }).sort((left, right) => left.tokenId.localeCompare(right.tokenId))
    };
    const confirmed = await commitBatch(sceneId, payload);
    if (confirmed) return recordTokenMoveAction(changes, review ? { sceneId, plan: review.movementPlan, next: confirmed.undo } : undefined);
  }

  async function commitBatch(sceneId: string, payload: TokenMoveBatchRequest) {
    let confirmed: TokenMoveBatchResult | undefined;
    const aggregateRevision = `${payload.expectedSceneUpdatedAt}|${payload.changes.map((change) => `${change.tokenId}:${change.expectedUpdatedAt}`).join("|")}`;

    await runWorkspaceBoundAction(
      (request) => apiPost<TokenMoveBatchResult>(
        `/api/v1/scenes/${sceneId}/tokens/move`,
        payload,
        {
          signal: request.controller.signal,
          idempotencyKey: sharedMutationIdempotencyKey(`token:move-batch:${sceneId}`, aggregateRevision, payload)
        }
      ),
      (result) => {
        applyTokensToSnapshot(result.tokens);
        confirmed = result;
      }
    );
    return confirmed;
  }

  async function persistSceneCanvasTokenResize(token: Token, frame: TokenFrame) {
    if (blankCanvasDemoOpen) {
      const timestamp = new Date().toISOString();
      setSnapshot((current) => ({
        ...current,
        tokens: current.tokens.map((item) => (item.id === token.id ? { ...item, ...frame, updatedAt: timestamp } : item))
      }));
      return;
    }

    await runWorkspaceBoundAction(
      async (request) => {
        if (!latestAuthoritativeToken(token.id, token)?.updatedAt) await boardSyncQueueRef.current;
        const latest = latestAuthoritativeToken(token.id, token)!;
        const payload = { ...frame, expectedUpdatedAt: latest.updatedAt };
        return apiPatch<Token>(`/api/v1/tokens/${token.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`token:resize:${token.id}`, latest.updatedAt, payload) });
      },
      (updated) => applyTokensToSnapshot([updated])
    );
  }

  async function createTokensOnServer(tokens: Token[], request: WorkspaceBoundRequest) {
    const sceneRevisions = new Map<string, Scene>();
    for (const token of tokens) {
      if (!workspaceBoundRequestIsCurrent(request)) return;
      const scene = sceneRevisions.get(token.sceneId) ?? await apiGet<Scene>(`/api/v1/scenes/${token.sceneId}`, { signal: request.controller.signal });
      const payload = { ...tokenRestorePayload(token), expectedUpdatedAt: scene.updatedAt };
      const created = await apiPost<Token>(`/api/v1/scenes/${token.sceneId}/tokens`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`token:restore:${token.id}`, scene.updatedAt, payload) });
      if (!workspaceBoundRequestIsCurrent(request)) return;
      applyTokensToSnapshot([created]);
      const updatedScene = await apiGet<Scene>(`/api/v1/scenes/${token.sceneId}`, { signal: request.controller.signal });
      sceneRevisions.set(token.sceneId, updatedScene);
      if (workspaceBoundRequestIsCurrent(request) && updatedScene.updatedAt > (snapshotRef.current.scenes.find((item) => item.id === updatedScene.id)?.updatedAt ?? "")) applySceneToSnapshot(updatedScene);
    }
  }

  async function deleteTokensOnServer(tokens: Token[], request: WorkspaceBoundRequest) {
    for (const token of tokens) {
      if (!workspaceBoundRequestIsCurrent(request)) return;
      const latest = snapshotRef.current.tokens.find((candidate) => candidate.id === token.id) ?? token;
      await apiDelete<Token>(`/api/v1/tokens/${token.id}?expectedUpdatedAt=${encodeURIComponent(latest.updatedAt)}`, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`token:delete:${token.id}`, latest.updatedAt, {}) });
    }
  }

  function enqueueBoardSync(task: (request: WorkspaceBoundRequest) => Promise<void>) {
    if (blankCanvasDemoOpen) return;
    const request = beginWorkspaceBoundRequest();
    const previous = boardSyncQueueRef.current;
    const run = previous.catch(() => undefined).then(async () => {
      if (workspaceBoundRequestIsCurrent(request)) await task(request);
    });
    boardSyncQueueRef.current = run.catch((error) => {
      if (!workspaceBoundRequestIsCurrent(request)) return;
      reportError(`Board sync failed: ${error instanceof Error ? error.message : String(error)}`);
      refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }).catch(() => undefined);
    }).finally(() => finishWorkspaceBoundRequest(request));
  }

  async function persistBoardHistoryAction(action: BoardHistoryAction, direction: BoardHistoryDirection, request: WorkspaceBoundRequest) {
    if (action.kind === "tokens.move" || action.kind === "tokens.resize") {
      const target = direction === "undo" ? "before" : "after";
      for (const change of action.changes) {
        if (!workspaceBoundRequestIsCurrent(request)) return;
        const latest = snapshotRef.current.tokens.find((token) => token.id === change.tokenId);
        if (!latest) throw new Error("The token no longer exists. The board will refresh.");
        const payload = { ...change[target], expectedUpdatedAt: latest.updatedAt };
        const updated = await apiPatch<Token>(`/api/v1/tokens/${change.tokenId}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`token:history:${direction}:${change.tokenId}`, latest.updatedAt, payload) });
        applyTokensToSnapshot([updated]);
      }
      return;
    }

    const shouldDeleteTokens = action.kind === "tokens.create" ? direction === "undo" : direction === "redo";
    if (shouldDeleteTokens) {
      await deleteTokensOnServer(action.tokens, request);
      return;
    }

    await createTokensOnServer(action.tokens, request);
  }

  return {
    localOnly: blankCanvasDemoOpen,
    move,
    replayPlan(reviewed: ReviewedMove, direction: BoardHistoryDirection) {
      const payload = direction === "undo" ? reviewed.next : { ...reviewed.next, movementPlan: reviewed.plan };
      return commitBatch(reviewed.sceneId, payload);
    },
    persistSceneCanvasTokenResize,
    flush: () => boardSyncQueueRef.current,
    reset() { boardSyncQueueRef.current = Promise.resolve(); },
    create(tokens: Token[]) { enqueueBoardSync((request) => createTokensOnServer(tokens, request)); },
    remove(tokens: Token[]) { enqueueBoardSync((request) => deleteTokensOnServer(tokens, request)); },
    replay(action: BoardHistoryAction, direction: BoardHistoryDirection) {
      enqueueBoardSync((request) => persistBoardHistoryAction(action, direction, request));
    }
  };
}
