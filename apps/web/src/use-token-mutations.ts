import type { Token, TokenLayer } from "@open-tabletop/core";
import { useRef, type RefObject } from "react";
import { apiPatch, apiPost } from "./api.js";
import { changesRealtimeRecord, upsertNewestRealtimeRecords } from "./realtime-snapshot-delta.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";
import { nextTokenLayer, tokenLayer, tokenLayerLabel } from "./scene-canvas.js";
import type { TokenVisionPatch } from "./actor-sheet-data.js";
import { errorMessage } from "./sheet-format.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { KeyedMutationQueue } from "./keyed-mutation-queue.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

interface TokenMutationOptions extends SnapshotUpdates {
  selectedToken?: Token;
  targetSceneId: string;
  currentUserId: string;
  blankCanvasDemoOpen: boolean;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests, "beginWorkspaceBoundRequest" | "workspaceBoundRequestIsCurrent" | "finishWorkspaceBoundRequest" | "runWorkspaceBoundAction">;
  refresh: RefreshWorkspace;
  invalidateInFlightRefreshes(): void;
  setStatus(message: string): void;
  setQuietStatus(message: string): void;
  setActiveTokenLayer(layer: TokenLayer): void;
  selectSingleToken(tokenId: string): void;
}

/** Keep sheet edits, board targeting and realtime updates on the latest known token revision. */
export function useTokenMutations(options: TokenMutationOptions) {
  const {
    selectedToken, targetSceneId, currentUserId, blankCanvasDemoOpen, snapshotRef, setSnapshot,
    realtimeSelectionRef, requests, refresh, invalidateInFlightRefreshes, setStatus, setQuietStatus,
    setActiveTokenLayer, selectSingleToken
  } = options;
  const { beginWorkspaceBoundRequest, workspaceBoundRequestIsCurrent, finishWorkspaceBoundRequest, runWorkspaceBoundAction } = requests;
  const tokenMutationQueueRef = useRef(new KeyedMutationQueue());
  const tokenAuthoritativeRef = useRef<Map<string, Token>>(new Map());

  function clearTokenQueues() {
    tokenMutationQueueRef.current.clear();
    tokenAuthoritativeRef.current.clear();
  }

  function applyTokensToSnapshot(nextTokens: Token[]) {
    const activeSceneIds = new Set(snapshotRef.current.scenes.filter((scene) => scene.campaignId === realtimeSelectionRef.current.campaignId).map((scene) => scene.id));
    const changed = nextTokens.filter((token) => activeSceneIds.has(token.sceneId) && changesRealtimeRecord(latestAuthoritativeToken(token.id), token));
    if (changed.length === 0) return;
    for (const token of changed) tokenAuthoritativeRef.current.set(token.id, token);
    invalidateInFlightRefreshes();
    setSnapshot((current) => {
      const tokens = upsertNewestRealtimeRecords(current.tokens, changed);
      return tokens === current.tokens ? current : { ...current, tokens };
    });
  }

  function latestAuthoritativeToken(tokenId: string, fallback?: Token): Token | undefined {
    const snapshotToken = snapshotRef.current.tokens.find((candidate) => candidate.id === tokenId);
    const queuedToken = tokenAuthoritativeRef.current.get(tokenId);
    if (!queuedToken) return snapshotToken ?? fallback;
    if (!snapshotToken || queuedToken.updatedAt >= snapshotToken.updatedAt) return queuedToken;
    return snapshotToken;
  }

  async function queueTokenEdit(tokenId: string, failure: string, task: () => Promise<void>) {
    const queuedRequest = beginWorkspaceBoundRequest();
    try {
      await tokenMutationQueueRef.current.enqueue(tokenId, async () => {
        if (workspaceBoundRequestIsCurrent(queuedRequest)) await task();
      });
    } catch (error) {
      if (workspaceBoundRequestIsCurrent(queuedRequest)) setStatus(failure + ": " + errorMessage(error));
    } finally {
      finishWorkspaceBoundRequest(queuedRequest);
    }
  }

  async function updateSelectedTokenVision(patch: TokenVisionPatch) {
    if (!selectedToken) return false;
    try {
      if (blankCanvasDemoOpen) {
        const normalizedPatch: Partial<Token> = {};
        if (patch.visionEnabled !== undefined) normalizedPatch.visionEnabled = patch.visionEnabled;
        if (patch.visionRadius !== undefined) normalizedPatch.visionRadius = patch.visionRadius;
        if (patch.dimVisionRadius !== undefined) normalizedPatch.dimVisionRadius = patch.dimVisionRadius ?? undefined;
        if (patch.brightVisionRadius !== undefined) normalizedPatch.brightVisionRadius = patch.brightVisionRadius ?? undefined;
        setSnapshot((current) => ({
          ...current,
          tokens: current.tokens.map((token) => (token.id === selectedToken.id ? { ...token, ...normalizedPatch, updatedAt: new Date().toISOString() } : token))
        }));
        setStatus("Token vision updated for this demo tab");
        return true;
      }
      const tokenId = selectedToken.id;
      let applied = false;
      await runWorkspaceBoundAction(
        (request) => {
          const latest = latestAuthoritativeToken(tokenId, selectedToken)!;
          const payload = { ...patch, expectedUpdatedAt: latest.updatedAt };
          return apiPatch<Token>(`/api/v1/tokens/${tokenId}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`token:vision:${tokenId}`, latest.updatedAt, payload) });
        },
        (updated, request) => {
          if (updated.id !== tokenId) return;
          applyTokensToSnapshot([updated]);
          void refresh(request.campaignId, targetSceneId, { syncStatus: false });
          applied = true;
        }
      );
      return applied;
    } catch (error) {
      setStatus(`Token vision update failed: ${errorMessage(error)}`);
      return false;
    }
  }

  async function updateSelectedToken(patch: Partial<Token>) {
    if (!selectedToken) return false;
    const targetToken = selectedToken;
    const statusLabel = "Token updated";
    if (blankCanvasDemoOpen) {
      setSnapshot((current) => ({
        ...current,
        tokens: current.tokens.map((token) => (token.id === selectedToken.id ? { ...token, ...patch, id: token.id, sceneId: token.sceneId, updatedAt: new Date().toISOString() } : token))
      }));
      setStatus(`${statusLabel} for this demo tab`);
      return true;
    }
    let applied = false;
    await queueTokenEdit(targetToken.id, "Token update failed", async () => {
      await runWorkspaceBoundAction(
        (request) => {
          const latest = latestAuthoritativeToken(targetToken.id, targetToken)!;
          // A move can be rebased safely. Replacing a list after another edit
          // would overwrite markers the caller never saw.
          for (const field of ["conditions", "auras"] as const) {
            if (patch[field] && JSON.stringify(targetToken[field] ?? []) !== JSON.stringify(latest[field] ?? [])) {
              throw new Error("Markers changed. Review this token and try again.");
            }
          }
          const payload = { ...patch, expectedUpdatedAt: latest.updatedAt };
          return apiPatch<Token>(`/api/v1/tokens/${targetToken.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`token:update:${targetToken.id}`, latest.updatedAt, payload) });
        },
        (updated) => {
          applyTokensToSnapshot([updated]);
          setQuietStatus(statusLabel);
          applied = true;
        }
      );
    });
    return applied;
  }

  async function cycleTokenLayer(token: Token) {
    const nextLayer = nextTokenLayer(tokenLayer(token));
    const statusLabel = `${token.name} moved to ${tokenLayerLabel(nextLayer)}`;
    if (blankCanvasDemoOpen) {
      setSnapshot((current) => ({
        ...current,
        tokens: current.tokens.map((item) => (item.id === token.id ? { ...item, layer: nextLayer, updatedAt: new Date().toISOString() } : item))
      }));
      setActiveTokenLayer(nextLayer);
      selectSingleToken(token.id);
      setStatus(`${statusLabel} for this demo tab`);
      return;
    }
    await runWorkspaceBoundAction(
      (request) => {
        const latest = latestAuthoritativeToken(token.id, token)!;
        const payload = { layer: nextLayer, expectedUpdatedAt: latest.updatedAt };
        return apiPatch<Token>(`/api/v1/tokens/${token.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`token:layer:${token.id}`, latest.updatedAt, payload) });
      },
      (updated) => {
        applyTokensToSnapshot([updated]);
        setActiveTokenLayer(nextLayer);
        selectSingleToken(updated.id);
        setStatus(statusLabel);
      }
    );
  }

  function targetDemoTokens(tokenIds: string[], targeted: boolean) {
    const targetIds = new Set(tokenIds);
    const timestamp = new Date().toISOString();
    setSnapshot((current) => ({
      ...current,
      tokens: current.tokens.map((token) => {
        if (!targetIds.has(token.id)) return token;
        const targetedBy = new Set(token.targetedByUserIds ?? []);
        if (targeted) targetedBy.add(currentUserId);
        else targetedBy.delete(currentUserId);
        return { ...token, targetedByUserIds: [...targetedBy], updatedAt: timestamp };
      })
    }));
  }

  function postTarget(request: WorkspaceBoundRequest, token: Token, targeted: boolean) {
    const payload = { targeted, expectedUpdatedAt: token.updatedAt };
    const idempotencyKey = sharedMutationIdempotencyKey("token:target:" + token.id, token.updatedAt, payload);
    return apiPost<Token>("/api/v1/tokens/" + token.id + "/target", payload, { signal: request.controller.signal, idempotencyKey });
  }

  async function setTokenTarget(tokenId: string, targeted: boolean) {
    const statusLabel = targeted ? "Token targeted" : "Token untargeted";
    if (blankCanvasDemoOpen) {
      targetDemoTokens([tokenId], targeted);
      setStatus(`${statusLabel} for this demo tab`);
      return;
    }
    await queueTokenEdit(tokenId, "Token target update failed", async () => {
      await runWorkspaceBoundAction(
        (request) => {
          const token = latestAuthoritativeToken(tokenId);
          if (!token) throw new Error("The token no longer exists.");
          return postTarget(request, token, targeted);
        },
        async (updated, request) => {
          applyTokensToSnapshot([updated]);
          await refresh(request.campaignId, targetSceneId, { syncStatus: false });
          if (workspaceBoundRequestIsCurrent(request)) setStatus(statusLabel);
        }
      );
    });
  }

  async function setTokenTargets(tokenIds: string[], targeted: boolean) {
    const uniqueTokenIds = [...new Set(tokenIds.filter(Boolean))];
    if (uniqueTokenIds.length === 0) {
      setStatus(targeted ? "No tokens to target" : "No targets to clear");
      return;
    }
    const suffix = uniqueTokenIds.length === 1 ? "" : "s";
    if (blankCanvasDemoOpen) {
      targetDemoTokens(uniqueTokenIds, targeted);
      setStatus(targeted ? `Targeted ${uniqueTokenIds.length} token${suffix} for this demo tab` : `Cleared ${uniqueTokenIds.length} demo target${suffix}`);
      return;
    }
    const statusLabel = targeted ? `Targeted ${uniqueTokenIds.length} token${suffix}` : `Cleared ${uniqueTokenIds.length} target${suffix}`;
    try {
      await runWorkspaceBoundAction(
        async (request) => {
          for (const tokenId of uniqueTokenIds) {
            if (!workspaceBoundRequestIsCurrent(request)) return;
            await tokenMutationQueueRef.current.enqueue(tokenId, async () => {
              if (!workspaceBoundRequestIsCurrent(request)) return;
              const token = latestAuthoritativeToken(tokenId);
              if (!token) return;
              const updated = await postTarget(request, token, targeted);
              if (workspaceBoundRequestIsCurrent(request)) applyTokensToSnapshot([updated]);
            });
          }
        },
        async (_result, request) => {
          await refresh(request.campaignId, targetSceneId, { syncStatus: false });
          if (workspaceBoundRequestIsCurrent(request)) setStatus(statusLabel);
        }
      );
    } catch (error) {
      setStatus(`Token target update failed: ${errorMessage(error)}`);
    }
  }

  return {
    applyTokensToSnapshot, latestAuthoritativeToken, clearTokenQueues,
    forgetToken(tokenId: string) { tokenAuthoritativeRef.current.delete(tokenId); },
    updateSelectedTokenVision, updateSelectedToken, cycleTokenLayer, setTokenTarget, setTokenTargets
  };
}
