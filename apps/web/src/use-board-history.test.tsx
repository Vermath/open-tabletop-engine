import type { Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { useBoardHistory } from "./use-board-history.js";
import { useBoardSync, type BoardSync } from "./use-board-sync.js";
import { useWorkspaceRequests, type SnapshotUpdates, type WorkspaceRequests } from "./use-workspace-requests.js";

const timestamp = "2026-07-17T12:00:00.000Z";

function tabletop(local = false) {
  const snapshot = createBlankCanvasDemoSnapshot(timestamp);
  const scene = snapshot.scenes[0]!;
  const { campaignId, id: sceneId } = scene;
  const tokens: Token[] = ["b", "a"].map((id) => ({
    id, name: id, sceneId, x: 0, y: 0, width: 50, height: 50, rotation: 0, hidden: false, locked: false,
    visionEnabled: false, visionRadius: 0, disposition: "neutral", metadata: {}, targetedByUserIds: ["other"],
    createdAt: timestamp, updatedAt: timestamp
  }));
  snapshot.tokens = tokens;
  const snapshotRef = { current: snapshot };
  const setSnapshot: SnapshotUpdates["setSnapshot"] = (update) => {
    snapshotRef.current = typeof update === "function" ? update(snapshotRef.current) : update;
  };
  const realtimeSelectionRef = { current: { campaignId, sceneId, userId: "gm" } };
  const refresh = vi.fn(async () => snapshotRef.current);
  const setStatus = vi.fn();
  const applyTokensToSnapshot = vi.fn();
  const selectCanvasTokens = vi.fn();
  const changePlacement = vi.fn(async () => true);
  let history!: ReturnType<typeof useBoardHistory>;
  let sync!: BoardSync;
  let requests!: WorkspaceRequests;
  function Probe() {
    requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
    sync = useBoardSync({
      campaignId, currentUserId: "gm", blankCanvasDemoOpen: local, snapshotRef, setSnapshot, realtimeSelectionRef,
      requests, refresh, setStatus, applySceneToSnapshot: vi.fn(), applyTokensToSnapshot,
      latestAuthoritativeToken: (id, fallback) => snapshotRef.current.tokens.find((token) => token.id === id) ?? fallback
    });
    history = useBoardHistory({
      sync, snapshotRef, setSnapshot, status: "", setStatus, setQuietStatus: vi.fn(), selectCanvasTokens,
      clearTokenSelection: vi.fn(), changePlacement, invalidateInFlightRefreshes: vi.fn()
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return {
    history, sync, requests, snapshotRef, scene, tokens, setStatus,
    applyTokensToSnapshot, refresh, changePlacement, selectCanvasTokens
  };
}

afterEach(() => vi.restoreAllMocks());

describe("board history and synchronization", () => {
  it("keeps demo paste, delete, undo and redo local and clears all history on exit", async () => {
    const { history, sync, snapshotRef, scene, tokens, selectCanvasTokens } = tabletop(true);
    const post = vi.spyOn(api, "apiPost").mockResolvedValue(undefined);
    const remove = vi.spyOn(api, "apiDelete").mockResolvedValue(undefined);
    await history.copy(tokens);
    expect(history.shortcuts(false).canPaste).toBe(false);
    await history.paste(scene, false);
    expect(snapshotRef.current.tokens).toHaveLength(2);
    await history.paste(scene, true);
    const copies = snapshotRef.current.tokens.slice(2);
    expect(copies).toHaveLength(2);
    expect(copies.map((token) => token.targetedByUserIds)).toEqual([[], []]);
    expect(selectCanvasTokens).toHaveBeenLastCalledWith(copies.map((token) => token.id));
    await history.deleteTokens(copies);
    expect(snapshotRef.current.tokens).toEqual(tokens);
    await history.undo();
    expect(snapshotRef.current.tokens).toEqual([...tokens, ...copies]);
    await history.redo();
    expect(snapshotRef.current.tokens).toEqual(tokens);
    await sync.flush();
    expect(post).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(history.shortcuts(true)).toEqual({ canPaste: true, undoCount: 2, redoCount: 0 });
    history.clear();
    expect(history.shortcuts(true)).toEqual({ canPaste: false, undoCount: 0, redoCount: 0 });
  });

  it("submits a stable movement batch and records only confirmed moves", async () => {
    const { history, tokens, scene, applyTokensToSnapshot } = tabletop();
    const post = vi.spyOn(api, "apiPost").mockResolvedValueOnce({ tokens }).mockRejectedValueOnce(new Error("Too far"));
    const changes = tokens.map((token) => ({ token, position: { x: 125, y: 75 } }));
    await history.persistSceneCanvasTokenMove(changes);
    expect(post).toHaveBeenCalledExactlyOnceWith("/api/v1/scenes/" + scene.id + "/tokens/move", {
      expectedSceneUpdatedAt: scene.updatedAt,
      changes: ["a", "b"].map((tokenId) => ({ tokenId, x: 125, y: 75, expectedUpdatedAt: timestamp }))
    }, { signal: expect.any(AbortSignal), idempotencyKey: expect.any(String) });
    await expect(history.persistSceneCanvasTokenMove(changes)).rejects.toThrow("Too far");
    expect(applyTokensToSnapshot).toHaveBeenCalledExactlyOnceWith(tokens);
    expect(history.shortcuts(true).undoCount).toBe(1);
  });

  it("reconciles failed writes without dropping later commands and skips canceled queued work", async () => {
    const { sync, requests, tokens, refresh, scene, setStatus } = tabletop();
    const remove = vi.spyOn(api, "apiDelete").mockRejectedValueOnce(new Error("Blocked")).mockResolvedValue(undefined);
    sync.remove([tokens[0]!]);
    sync.remove([tokens[1]!]);
    await sync.flush();
    expect(remove).toHaveBeenCalledTimes(2);
    expect(setStatus).toHaveBeenCalledWith("Board sync failed: Blocked");
    expect(refresh).toHaveBeenCalledExactlyOnceWith(scene.campaignId, scene.id, { syncStatus: false });
    sync.remove(tokens);
    requests.abortWorkspaceRequests();
    await sync.flush();
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it("deduplicates placement replays and preserves undo when the placement server declines", async () => {
    const { history, changePlacement, scene } = tabletop();
    const action = { kind: "monster.place", sceneId: scene.id, placementId: "ambush" } as const;
    history.rememberPlacement(action);
    history.rememberPlacement({ ...action });
    changePlacement.mockResolvedValueOnce(false);
    await history.undo();
    expect(history.shortcuts(true)).toMatchObject({ undoCount: 1, redoCount: 0 });
    await history.undo();
    expect(history.shortcuts(true)).toMatchObject({ undoCount: 0, redoCount: 1 });
    await history.redo();
    expect(changePlacement).toHaveBeenLastCalledWith(action, "redo");
    expect(history.shortcuts(true)).toMatchObject({ undoCount: 1, redoCount: 0 });
  });

  it("bounds the undo list and drops redo when a new change follows an undo", async () => {
    const { history, tokens } = tabletop(true);
    for (let index = 0; index < 55; index++) history.pushBoardHistoryAction({ kind: "tokens.create", tokens });
    expect(history.shortcuts(true).undoCount).toBe(50);
    await history.undo();
    expect(history.shortcuts(true)).toMatchObject({ undoCount: 49, redoCount: 1 });
    history.pushBoardHistoryAction({ kind: "tokens.create", tokens });
    expect(history.shortcuts(true)).toMatchObject({ undoCount: 50, redoCount: 0 });
  });
});
