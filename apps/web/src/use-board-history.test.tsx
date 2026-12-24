import type { Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { reviewedChanges } from "./movement-party.js";
import { setTokenFaceList, tokenFaceSelection, tokenFaceState } from "./token-face-state.js";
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
  const reportError = vi.fn();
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
      requests, refresh, reportError, applySceneToSnapshot: vi.fn(), applyTokensToSnapshot,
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
    history, sync, requests, snapshotRef, realtimeSelectionRef, scene, tokens, setStatus, reportError,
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

  it.each(["before dispatch", "during a request", "before a late receipt"])(
    "keeps a reviewed route unconfirmed when switching seats %s", async (when) => {
      const { history, requests, realtimeSelectionRef, scene, tokens, applyTokensToSnapshot, setStatus } = tabletop();
      const plan = reviewedChanges(scene.updatedAt, [{
        token: tokens[0]!, points: [{ x: 25, y: 25 }, { x: 75, y: 25 }], cost: 5, reactions: [],
      }], "formation", { budget: 30, dash: false, via: [] });
      const post = vi.spyOn(api, "apiPost").mockResolvedValue({ tokens });
      if (when === "during a request") post.mockRejectedValueOnce(new DOMException("Cancelled", "AbortError"));
      if (when === "before dispatch") realtimeSelectionRef.current.userId = "other";
      const pending = history.persistSceneCanvasTokenMove(plan);
      requests.abortWorkspaceRequests();
      realtimeSelectionRef.current.userId = "other";
      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
      expect(post).toHaveBeenCalledTimes(when === "before dispatch" ? 0 : 1);
      expect(applyTokensToSnapshot).not.toHaveBeenCalled();
      expect(history.shortcuts(true).undoCount).toBe(0);
      expect(setStatus).not.toHaveBeenCalled();
    }
  );

  it("still drops a cancelled ordinary drag silently", async () => {
    const { history, requests, tokens, applyTokensToSnapshot, setStatus } = tabletop();
    vi.spyOn(api, "apiPost").mockResolvedValue({ tokens });
    const pending = history.persistSceneCanvasTokenMove([{ token: tokens[0]!, position: { x: 50, y: 0 } }]);
    requests.abortWorkspaceRequests();
    await expect(pending).resolves.toBeUndefined();
    expect(applyTokensToSnapshot).not.toHaveBeenCalled();
    expect(history.shortcuts(true).undoCount).toBe(0);
    expect(setStatus).not.toHaveBeenCalled();
  });

  it("does not borrow a later revision for a stale move batch or resize", async () => {
    const { history, sync, tokens, snapshotRef } = tabletop();
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ tokens });
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(tokens[1]);
    const second = tokens[1]!;
    const newer = { ...second, updatedAt: "2026-07-17T12:00:01.000Z" };
    const changes = tokens.map((token) => ({ token, position: { x: 125, y: 75 } }));
    for (const current of [{ ...newer, x: 100 }, { ...newer, height: 90 }, { ...newer, createdAt: newer.updatedAt }]) {
      snapshotRef.current.tokens = [tokens[0]!, current];
      await expect(history.persistSceneCanvasTokenMove(changes)).rejects.toThrow("A token changed");
      await expect(sync.persistSceneCanvasTokenResize(second, { x: 0, y: 0, width: 80, height: 80 })).rejects.toThrow("A token changed");
    }
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(history.shortcuts(true).undoCount).toBe(0);
  });

  it("says when a drag is being taken back, so the turn's distance comes back too", async () => {
    const { history, sync, tokens } = tabletop();
    const token = tokens[0]!;
    vi.spyOn(api, "apiPost").mockResolvedValue({ tokens: [{ ...token, x: 50 }] });
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(token);
    await history.persistSceneCanvasTokenMove([{ token, position: { x: 50, y: 0 } }]);
    await history.undo();
    await history.redo();
    await sync.flush();
    expect(patch.mock.calls.map((call) => call[1])).toEqual([
      { x: 0, y: 0, undo: true, expectedUpdatedAt: timestamp },
      { x: 50, y: 0, expectedUpdatedAt: timestamp }
    ]);
  });

  it("accepts an art-only revision and the server timestamp of a newly pasted token", async () => {
    const { history, sync, tokens, snapshotRef } = tabletop();
    const updatedAt = "2026-07-17T12:00:01.000Z";
    const source = tokens[0]!;
    const latest = { ...source, imageAssetId: "moon", updatedAt };
    snapshotRef.current.tokens = [latest];
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ tokens: [{ ...latest, x: 75 }] });
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue({ ...latest, width: 90 });
    await history.persistSceneCanvasTokenMove([{ token: source, position: { x: 75, y: 0 } }]);
    expect(post.mock.calls[0]?.[1]).toMatchObject({ changes: [{ tokenId: source.id, expectedUpdatedAt: updatedAt }] });
    await sync.persistSceneCanvasTokenResize({ ...source, updatedAt: "", createdAt: "local" }, { x: 0, y: 0, width: 90, height: 50 });
    expect(patch.mock.calls[0]?.[1]).toMatchObject({ expectedUpdatedAt: updatedAt });
  });

  it.each(["move", "resize"] as const)("rejects a %s receipt superseded by another position before recording undo", async (kind) => {
    const { history, sync, tokens, snapshotRef } = tabletop();
    const token = tokens[0]!;
    const destination = { x: 50, y: 0, width: kind === "resize" ? 80 : 50, height: 50 };
    const receipt = { ...token, ...destination, updatedAt: "2026-07-17T12:00:01.000Z" };
    vi.spyOn(api, "apiPost").mockResolvedValue({ tokens: [receipt] });
    vi.spyOn(api, "apiPatch").mockResolvedValue(receipt);
    const pending = kind === "move"
      ? history.persistSceneCanvasTokenMove([{ token, position: { x: destination.x, y: destination.y } }])
      : sync.persistSceneCanvasTokenResize(token, destination);
    snapshotRef.current.tokens = [{ ...receipt, x: 150, updatedAt: "2026-07-17T12:00:02.000Z" }];
    await expect(pending).rejects.toThrow("A token changed");
    expect(history.shortcuts(true).undoCount).toBe(0);
  });

  it("reconciles failed writes without dropping later commands and skips canceled queued work", async () => {
    const { history, sync, requests, tokens, refresh, scene, reportError } = tabletop();
    const remove = vi.spyOn(api, "apiDelete").mockRejectedValueOnce(new Error("Blocked")).mockResolvedValue(undefined);
    await history.deleteTokens([tokens[0]!]);
    await history.deleteTokens([tokens[1]!]);
    await sync.flush();
    expect(remove).toHaveBeenCalledTimes(2);
    expect(reportError).toHaveBeenCalledExactlyOnceWith("Board sync failed: Blocked");
    expect(refresh).toHaveBeenCalledExactlyOnceWith(scene.campaignId, scene.id, { syncStatus: false });
    expect(history.shortcuts(true)).toMatchObject({ undoCount: 1, redoCount: 0 });
    void history.deleteTokens(tokens);
    requests.abortWorkspaceRequests();
    await sync.flush();
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it.each(["paste", "restore"])("uses the actual %s receipt to remove the piece after it left the local board", async kind => {
    const { history, scene, tokens, sync, snapshotRef } = tabletop();
    const token = tokens[0]!;
    const revision = "2026-07-17T12:01:00.000Z";
    const remove = vi.spyOn(api, "apiDelete").mockResolvedValue(token);
    vi.spyOn(api, "apiGet").mockResolvedValue(scene);
    vi.spyOn(api, "apiPost").mockImplementation(async (_url, payload) => ({
      ...token, ...(payload as Token), updatedAt: revision, createdAt: revision,
    }));
    if (kind === "paste") {
      await history.copy([token]);
      await history.paste(scene, true);
    } else {
      await history.deleteTokens([token]);
      await sync.flush();
      await history.undo();
    }
    const copy = snapshotRef.current.tokens.at(-1)!;
    await sync.flush();
    if (kind === "paste") await history.undo();
    else await history.redo();
    await sync.flush();
    expect(snapshotRef.current.tokens.some(row => row.id === copy.id)).toBe(false);
    expect(remove.mock.calls.at(-1)?.[0]).toBe("/api/v1/tokens/" + copy.id + "?expectedUpdatedAt=" + encodeURIComponent(revision));
    expect(copy.updatedAt).not.toBe(revision);
  });

  it("does not send an undo queued behind a rejected delete or keep an unusable redo", async () => {
    const { history, tokens, scene, sync, refresh } = tabletop();
    let rejectDelete!: (reason: Error) => void;
    const pending = new Promise<never>((_, reject) => { rejectDelete = reject; });
    const remove = vi.spyOn(api, "apiDelete").mockReturnValueOnce(pending);
    const read = vi.spyOn(api, "apiGet").mockResolvedValue(scene);
    const restore = vi.spyOn(api, "apiPost").mockResolvedValue(tokens[0]);
    await history.deleteTokens(tokens);
    await history.undo();
    expect(history.shortcuts(true).redoCount).toBe(1);
    rejectDelete(new Error("Please reconnect"));
    await sync.flush();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
    expect(restore).not.toHaveBeenCalled();
    expect(history.shortcuts(true)).toMatchObject({ undoCount: 0, redoCount: 0 });
  });

  it("does not offer to undo a rejected paste or redo a rejected restore", async () => {
    const { history, scene, tokens, sync, refresh } = tabletop();
    vi.spyOn(api, "apiGet").mockResolvedValue(scene);
    vi.spyOn(api, "apiPost").mockRejectedValue(new Error("Offline"));
    vi.spyOn(api, "apiDelete").mockResolvedValue(tokens[0]);
    await history.copy(tokens);
    await history.paste(scene, true);
    await sync.flush();
    expect(history.shortcuts(true)).toEqual({ canPaste: true, undoCount: 0, redoCount: 0 });
    await history.deleteTokens(tokens);
    await sync.flush();
    expect(history.shortcuts(true).undoCount).toBe(1);
    await history.undo();
    await sync.flush();
    expect(history.shortcuts(true)).toEqual({ canPaste: true, undoCount: 0, redoCount: 0 });
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("sends reviewed revisions, undoes the entire plan with the returned inverse, and checks redo again", async () => {
    const { history, scene, tokens, snapshotRef } = tabletop();
    const token = tokens[0]!;
    const movedAt = "2026-07-17T12:05:00.000Z";
    const undoneAt = "2026-07-17T12:07:00.000Z";
    const position = { x: 100, y: 0 };
    const movementPlan = { budget: 20, dash: false, cost: 10, via: [{ x: 75, y: 25 }],
      route: [{ x: 25, y: 25 }, { x: 75, y: 25 }, { x: 125, y: 25 }] };
    const review = { expectedSceneUpdatedAt: scene.updatedAt, movementPlan };
    const undo = { expectedSceneUpdatedAt: scene.updatedAt, changes: [{ tokenId: token.id, x: 0, y: 0, expectedUpdatedAt: movedAt }] };
    const redo = { expectedSceneUpdatedAt: scene.updatedAt, changes: [{ tokenId: token.id, ...position, expectedUpdatedAt: undoneAt }] };
    const placed = { tokens: [{ ...token, ...position, updatedAt: movedAt }], undo, movedAt };
    const post = vi.spyOn(api, "apiPost").mockResolvedValueOnce(placed)
      .mockResolvedValueOnce({ tokens: [{ ...token, updatedAt: undoneAt }], movedAt: undoneAt, undo: redo })
      .mockResolvedValueOnce(placed);
    snapshotRef.current.tokens = [{ ...token, updatedAt: "2026-07-17T12:04:00.000Z" }];
    const undoThis = await history.persistSceneCanvasTokenMove([{ token, position, review }]);
    expect(post.mock.calls[0]?.[1]).toEqual({ ...review, changes: [{ tokenId: token.id, ...position, expectedUpdatedAt: timestamp }] });
    await undoThis!();
    expect(post.mock.calls[1]?.[1]).toEqual(undo);
    expect(history.shortcuts(true)).toMatchObject({ undoCount: 0, redoCount: 1 });
    await expect(undoThis!()).rejects.toThrow("last board change");
    await history.redo();
    expect(post.mock.calls[2]?.[1]).toEqual({ ...redo, movementPlan });
    expect(history.shortcuts(true)).toMatchObject({ undoCount: 1, redoCount: 0 });
  });

  it("refreshes every adjacent revision by token ID across two group moves, undo twice and redo twice", async () => {
    const { history, scene, tokens } = tabletop();
    const revision = (step: number) => new Date(Date.parse(timestamp) + step * 1000).toISOString();
    const at = (x: number, step: number) => tokens.map((token, index) => ({
      ...token, x, y: index * 50, updatedAt: revision(step),
    }));
    const plan = (x: number, step: number) => reviewedChanges(scene.updatedAt,
      at(x, step).map((token) => ({
        token, points: [25, 75].map((offset) => ({ x: x + offset, y: token.y + 25 })), cost: 5, reactions: [],
      })), "formation", { budget: 30, dash: false, via: [] });
    const request = (x: number, step: number) => ({
      expectedSceneUpdatedAt: scene.updatedAt,
      changes: at(x, step).reverse().map(({ id, x, y, updatedAt }) => ({ tokenId: id, x, y, expectedUpdatedAt: updatedAt })),
    });
    const post = vi.spyOn(api, "apiPost");
    let origin = 0;
    [50, 100, 50, 0, 50, 100].forEach((x, index) => {
      const step = index + 1;
      post.mockResolvedValueOnce({ tokens: at(x, step).reverse(), movedAt: revision(step), undo: request(origin, step) });
      origin = x;
    });
    await history.persistSceneCanvasTokenMove(plan(0, 0));
    await history.persistSceneCanvasTokenMove(plan(50, 1));
    await history.undo();
    await history.undo();
    expect(post.mock.calls[3]?.[1]).toEqual(request(0, 3));
    await history.redo();
    await history.redo();
    expect(post.mock.calls[5]?.[1]).toEqual({ ...request(100, 5), movementPlan: plan(50, 5)[0]!.review!.movementPlan });
    expect(history.shortcuts(true)).toMatchObject({ undoCount: 2, redoCount: 0 });
  });

  it("keeps an unconfirmed planned undo off the redo stack and refuses to undo a different action", async () => {
    const { history, scene, tokens } = tabletop();
    const token = tokens[0]!;
    const position = { x: 50, y: 0 };
    const review = { expectedSceneUpdatedAt: scene.updatedAt, movementPlan: { budget: 20, dash: false, cost: 5, via: [],
      route: [{ x: 25, y: 25 }, { x: 75, y: 25 }] } };
    const undo = { expectedSceneUpdatedAt: scene.updatedAt, changes: [{ tokenId: token.id, x: 0, y: 0, expectedUpdatedAt: timestamp }] };
    const post = vi.spyOn(api, "apiPost").mockResolvedValueOnce({ tokens: [token], undo }).mockRejectedValueOnce(new Error("Map changed"));
    const undoThis = await history.persistSceneCanvasTokenMove([{ token, position, review }]);
    await expect(undoThis!()).rejects.toThrow("Map changed");
    expect(history.shortcuts(true)).toMatchObject({ undoCount: 1, redoCount: 0 });
    history.pushBoardHistoryAction({ kind: "tokens.create", tokens });
    await expect(undoThis!()).rejects.toThrow("last board change");
    expect(post).toHaveBeenCalledTimes(2);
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

  it("keeps outside art or a default marker when editing private faces until a face is selected", () => {
    const faces = [{ label: "Dawn", imageAssetId: "sun" }, { label: "Dusk", imageAssetId: "moon" }];
    for (const imageAssetId of ["cover", null]) {
      const source = { imageAssetId, faces };
      expect(tokenFaceSelection(source, [...faces].reverse(), imageAssetId)).toBe(imageAssetId);
      expect(tokenFaceSelection(source, faces, "moon")).toBe("moon");
      expect(tokenFaceSelection(source, faces.slice(1), "sun")).toBe(imageAssetId);
    }
    expect(tokenFaceSelection({ imageAssetId: "sun", faces }, faces.slice(1), "sun")).toBe("sun");
    expect(tokenFaceSelection({ imageAssetId: "cover", faces: null }, faces, "cover")).toBe("cover");
    expect(tokenFaceSelection({ imageAssetId: null, faces: null }, faces, null)).toBe("sun");
  });

  it("edits, undoes and redoes a private label without resubmitting unrelated public art", async () => {
    const { tokens, history, snapshotRef, applyTokensToSnapshot } = tabletop();
    const token = tokens[0]!;
    token.imageAssetId = "cover";
    const faces = [{ label: "Dawn", imageAssetId: "sun" }, { label: "Dusk", imageAssetId: "moon" }];
    const renamed = [{ label: "Day", imageAssetId: "sun" }, faces[1]!];
    snapshotRef.current.tokenFaceSets = [{ tokenId: token.id, faces }];
    const before = tokenFaceState(token, snapshotRef.current.tokenFaceSets);
    applyTokensToSnapshot.mockImplementation(([updated]: Token[]) => { snapshotRef.current.tokens = [updated!]; });
    const patch = vi.spyOn(api, "apiPatch")
      .mockResolvedValueOnce({ ...token, updatedAt: "2026-07-17T12:00:01.000Z" })
      .mockResolvedValueOnce({ ...token, updatedAt: "2026-07-17T12:00:02.000Z" })
      .mockResolvedValueOnce({ ...token, updatedAt: "2026-07-17T12:00:03.000Z" });
    await history.changeTokenFace(token, before, setTokenFaceList(before, { ...before, faces: renamed }));
    await history.undo();
    expect(tokenFaceState(snapshotRef.current.tokens[0]!, snapshotRef.current.tokenFaceSets)).toEqual(before);
    await history.redo();
    expect(tokenFaceState(snapshotRef.current.tokens[0]!, snapshotRef.current.tokenFaceSets)).toEqual({ ...before, faces: renamed });
    expect(patch.mock.calls.map(([, data]) => data)).toEqual([
      { faceChange: { action: "set", faces: renamed }, expectedUpdatedAt: timestamp },
      { faceChange: { action: "set", faces }, expectedUpdatedAt: "2026-07-17T12:00:01.000Z" },
      { faceChange: { action: "set", faces: renamed }, expectedUpdatedAt: "2026-07-17T12:00:02.000Z" },
    ]);
  });

  it("waits for a pending token move and replays the actual rolled image on redo", async () => {
    const { tokens, history, snapshotRef, applyTokensToSnapshot } = tabletop();
    const token = tokens[0]!;
    token.imageAssetId = "sun";
    const faces = [{ label: "Morning", imageAssetId: "sun" }, { label: "Midnight", imageAssetId: "moon" }];
    snapshotRef.current.tokenFaceSets = [{ tokenId: token.id, faces }];
    applyTokensToSnapshot.mockImplementation(([updated]: Token[]) => { snapshotRef.current.tokens = [updated!]; });
    const moved = { ...token, x: 125, updatedAt: "2026-07-17T12:00:01.000Z" };
    const rolled = { ...moved, imageAssetId: "moon", updatedAt: "2026-07-17T12:00:02.000Z" };
    const undone = { ...moved, updatedAt: "2026-07-17T12:00:03.000Z" };
    const redone = { ...rolled, updatedAt: "2026-07-17T12:00:04.000Z" };
    let complete!: (value: unknown) => void;
    vi.spyOn(api, "apiPost").mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValueOnce(rolled).mockResolvedValueOnce(undone).mockResolvedValueOnce(redone);
    const pending = history.persistSceneCanvasTokenMove([{ token, position: { x: moved.x, y: moved.y } }]);
    const command = history.changeTokenFace(token, tokenFaceState(token, snapshotRef.current.tokenFaceSets), { action: "roll" });
    expect(patch).not.toHaveBeenCalled();
    complete({ tokens: [moved] });
    await Promise.all([pending, command]);
    expect(patch.mock.calls[0]?.[1]).toEqual({ faceChange: { action: "roll" }, expectedUpdatedAt: moved.updatedAt });
    expect(history.shortcuts(true).undoCount).toBe(2);
    await history.undo();
    await history.redo();
    expect(patch.mock.calls[1]?.[1]).toEqual({ faceChange: { action: "set", faces, imageAssetId: "sun" }, expectedUpdatedAt: rolled.updatedAt });
    expect(patch.mock.calls[2]?.[1]).toEqual({ faceChange: { action: "set", faces, imageAssetId: "moon" }, expectedUpdatedAt: undone.updatedAt });
    expect(snapshotRef.current.tokens).toEqual([redone]);
    snapshotRef.current.tokenFaceSets[0]!.faces = [...faces].reverse();
    await expect(history.undo()).rejects.toThrow("faces changed");
    expect(patch).toHaveBeenCalledTimes(3);
    expect(history.shortcuts(true).undoCount).toBe(2);
  });

  it("keeps private labels detached through paste, delete and restore while preserving sight and light", async () => {
    const { tokens, history, snapshotRef, scene, sync } = tabletop();
    const token = tokens[0]!;
    token.visionCone = { angle: 90, facing: 30 };
    token.lamp = { lit: true, brightRadius: 10, dimRadius: 30, color: "#aabbcc", angle: 360, facing: 0, animation: "none", ownerControl: true };
    const faces = [{ label: "Secret", imageAssetId: "a" }, { label: "Hidden", imageAssetId: "b" }];
    snapshotRef.current.tokenFaceSets = [{ tokenId: token.id, faces }];
    vi.spyOn(api, "apiGet").mockResolvedValue(scene);
    const post = vi.spyOn(api, "apiPost").mockImplementation(async (_url, payload) => ({ ...token, ...(payload as Token) }));
    vi.spyOn(api, "apiDelete").mockResolvedValue(token);
    await history.copy([token]);
    await history.paste(scene, true);
    await sync.flush();
    const copy = snapshotRef.current.tokens.at(-1)!;
    expect(copy.id).not.toBe(token.id);
    expect(JSON.stringify(snapshotRef.current.tokens)).not.toContain("Secret");
    expect(tokenFaceState(copy, snapshotRef.current.tokenFaceSets).faces).toEqual(faces);
    await history.deleteTokens([copy]);
    expect(snapshotRef.current.tokenFaceSets).toHaveLength(1);
    await history.undo();
    await sync.flush();
    expect(tokenFaceState(copy, snapshotRef.current.tokenFaceSets).faces).toEqual(faces);
    expect(post).toHaveBeenCalledTimes(2);
    for (const call of post.mock.calls) expect(call[1]).toMatchObject({ id: copy.id, tokenFaces: faces, lamp: token.lamp, visionCone: token.visionCone });
  });
});
