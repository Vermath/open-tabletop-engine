import { tokenRestorePayload } from "./token-restore.js";
import type { Scene, Token, TokenFaceCommand, TokenMoveBatchRequest, TokenMoveBatchResult } from "@open-tabletop/core";
import { replaceTokenFaces, sameTokenFaces, tokenFaceState, type TokenFaceState } from "./token-face-state.js";
import { useRef, type RefObject } from "react";
import { apiDelete, apiGet, apiPatch, apiPost } from "./api.js";
import type { BoardHistoryAction, BoardHistoryDirection, ReviewedMove, UndoBoardMove } from "./board-history.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";
import { checkTokenFrame, type TokenFrame, type TokenMovePersistenceChange } from "./board-token-geometry.js";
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
  const rejected = useRef(new WeakSet<BoardHistoryAction>());
  const moving = useRef(new Map<string, Promise<unknown>>());
  const changingFace = useRef(new Map<string, Promise<unknown>>());

  // A newer move can reach the table over the socket before our HTTP receipt.
  // In that case roll back the preview and keep its obsolete origin out of undo.
  function checkConfirmation(confirmed: Token) {
    const current = latestAuthoritativeToken(confirmed.id);
    if (current && current.updatedAt > confirmed.updatedAt) checkTokenFrame(confirmed, current);
  }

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
    for (const { token } of changes) {
      const art = changingFace.current.get(token.id);
      if (art) await art;
    }
    const review = changes[0]!.review;
    // A resolved planner move clears its private draft. Ordinary drags
    // already drop stale results silently when the seat changes.
    function cancelledMove() {
      if (review) throw new DOMException("The move was not confirmed.", "AbortError");
      return undefined;
    }
    if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return cancelledMove();
    const sceneId = changes[0]!.token.sceneId;
    const scene = snapshotRef.current.scenes.find((candidate) => candidate.id === sceneId);
    if (!scene) throw new Error("Scene is unavailable for token movement");
    // Preserve the exact scene and token revisions shown in the review.
    const payload: TokenMoveBatchRequest = {
      expectedSceneUpdatedAt: scene.updatedAt,
      ...review,
      changes: changes.map(({ token, position }) => {
        const latest = review ? token : checkTokenFrame(token, latestAuthoritativeToken(token.id));
        return { tokenId: latest.id, ...position, expectedUpdatedAt: latest.updatedAt };
      }).sort((left, right) => left.tokenId.localeCompare(right.tokenId))
    };
    const pending = commitBatch(sceneId, payload);
    for (const { token } of changes) moving.current.set(token.id, pending);
    try {
      const confirmed = await pending;
      if (!confirmed) return cancelledMove();
      if (!review) confirmed.tokens.forEach(checkConfirmation);
      return recordTokenMoveAction(changes, review ? { sceneId, plan: review.movementPlan, next: confirmed.undo } : undefined);
    } finally {
      for (const { token } of changes) if (moving.current.get(token.id) === pending) moving.current.delete(token.id);
    }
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
        const latest = checkTokenFrame(token, latestAuthoritativeToken(token.id));
        const payload = { ...frame, expectedUpdatedAt: latest.updatedAt };
        return apiPatch<Token>(`/api/v1/tokens/${token.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`token:resize:${token.id}`, latest.updatedAt, payload) });
      },
      (updated) => {
        applyTokensToSnapshot([updated]);
        checkConfirmation(updated);
      }
    );
  }

  async function changeFaces(piece: Pick<Token, "id" | "sceneId">, before: TokenFaceState, faceChange: TokenFaceCommand) {
    if (blankCanvasDemoOpen || !workspaceRequestIsCurrent(campaignId, currentUserId)) return;
    const { id, sceneId } = piece;
    let confirmed: Token | undefined;
    const pending = runWorkspaceBoundAction(async (request) => {
      // A die may be in mid-drag. Commit against the confirmed position and
      // reject an intervening change of art even if movement also advanced.
      await Promise.all([boardSyncQueueRef.current, moving.current.get(id)]);
      const token = latestAuthoritativeToken(id);
      const sets = snapshotRef.current.tokenFaceSets;
      if (!sets || !token?.updatedAt || token.sceneId !== sceneId || !sameTokenFaces(tokenFaceState(token, sets), before)) {
        throw new Error("The token or its faces changed. Reopen Token faces to review the current artwork.");
      }
      const payload = { faceChange, expectedUpdatedAt: token.updatedAt };
      return apiPatch<Token>(`/api/v1/tokens/${id}`, payload, {
        signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`token:face:${id}`, token.updatedAt, payload)
      });
    }, (updated) => {
      if (updated.id !== id || updated.sceneId !== sceneId) return;
      applyTokensToSnapshot([updated]);
      if (faceChange.action === "set") {
        const faces = faceChange.faces ? [{ tokenId: id, faces: faceChange.faces }] : [];
        setSnapshot((current) => {
          const latest = current.tokens.find((token) => token.id === id);
          if (!latest || latest.updatedAt > updated.updatedAt) return current;
          return { ...current, tokenFaceSets: replaceTokenFaces(current.tokenFaceSets, [piece], faces) };
        });
      }
      confirmed = updated;
    });
    changingFace.current.set(id, pending.catch(() => undefined));
    try { await pending; return confirmed; }
    finally { changingFace.current.delete(id); }
  }

  async function createTokensOnServer(action: Extract<BoardHistoryAction, { tokens: Token[] }>, request: WorkspaceBoundRequest) {
    const sceneRevisions = new Map<string, Scene>();
    const confirmed: Token[] = [];
    for (const token of action.tokens) {
      if (!workspaceBoundRequestIsCurrent(request)) return;
      const scene = sceneRevisions.get(token.sceneId) ?? await apiGet<Scene>(`/api/v1/scenes/${token.sceneId}`, { signal: request.controller.signal });
      const tokenFaces = action.faces?.find((set) => set.tokenId === token.id)?.faces;
      const payload = { ...tokenRestorePayload(token), ...(tokenFaces ? { tokenFaces } : {}), expectedUpdatedAt: scene.updatedAt };
      const created = await apiPost<Token>(`/api/v1/scenes/${token.sceneId}/tokens`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`token:restore:${token.id}`, scene.updatedAt, payload) });
      if (!workspaceBoundRequestIsCurrent(request)) return;
      if (created.id !== token.id || created.sceneId !== token.sceneId || !created.updatedAt) {
        throw new Error("The saved token did not match this board change.");
      }
      confirmed.push(created);
      applyTokensToSnapshot([created]);
      const updatedScene = await apiGet<Scene>(`/api/v1/scenes/${token.sceneId}`, { signal: request.controller.signal });
      sceneRevisions.set(token.sceneId, updatedScene);
      if (workspaceBoundRequestIsCurrent(request) && updatedScene.updatedAt > (snapshotRef.current.scenes.find((item) => item.id === updatedScene.id)?.updatedAt ?? "")) applySceneToSnapshot(updatedScene);
    }
    // Optimistic removal takes these pieces out of the snapshot before the
    // next DELETE. Keep the actual creation receipts for that inverse.
    action.tokens = confirmed;
  }

  async function deleteTokensOnServer(tokens: Token[], request: WorkspaceBoundRequest) {
    for (const token of tokens) {
      if (!workspaceBoundRequestIsCurrent(request)) return;
      const latest = token.updatedAt ? token : checkTokenFrame(token, latestAuthoritativeToken(token.id));
      await apiDelete<Token>(`/api/v1/tokens/${token.id}?expectedUpdatedAt=${encodeURIComponent(latest.updatedAt)}`, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`token:delete:${token.id}`, latest.updatedAt, {}) });
    }
  }

  function persist(action: BoardHistoryAction, direction: BoardHistoryDirection, onFailure: (action: BoardHistoryAction) => void) {
    if (blankCanvasDemoOpen) return;
    const request = beginWorkspaceBoundRequest();
    const previous = boardSyncQueueRef.current;
    const run = previous.catch(() => undefined).then(async () => {
      // A quick undo can already be queued when the original write fails.
      if (workspaceBoundRequestIsCurrent(request) && !rejected.current.has(action)) {
        await persistBoardHistoryAction(action, direction, request);
      }
    });
    boardSyncQueueRef.current = run.catch((error) => {
      if (!workspaceBoundRequestIsCurrent(request)) return;
      rejected.current.add(action);
      onFailure(action);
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
        const payload = { ...change[target], ...(action.kind === "tokens.move" && direction === "undo" && { undo: true }), expectedUpdatedAt: latest.updatedAt };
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

    await createTokensOnServer(action, request);
  }

  return {
    localOnly: blankCanvasDemoOpen,
    move, changeFaces,
    replayPlan(reviewed: ReviewedMove, direction: BoardHistoryDirection) {
      const payload = direction === "undo" ? reviewed.next : { ...reviewed.next, movementPlan: reviewed.plan };
      return commitBatch(reviewed.sceneId, payload);
    },
    persistSceneCanvasTokenResize,
    flush: () => boardSyncQueueRef.current,
    reset() { boardSyncQueueRef.current = Promise.resolve(); moving.current.clear(); changingFace.current.clear(); },
    persist
  };
}
