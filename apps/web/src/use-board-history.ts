import type { BoardAction as BoardEdit, MonsterPlacementHistory } from "./compendium-placement-client.js";
import { copyTokenFaces, replaceTokenFaces, sameTokenFaces, setTokenFaceList, type ChangeTokenFace, type PrivateTokenFaces, type TokenFaceHistory } from "./token-face-state.js";
import type { Scene, Token } from "@open-tabletop/core";
import { useRef } from "react";
import { applyLocalBoardHistoryAction, boardHistoryStatus, createTokenCopies, type BoardHistoryAction, type BoardHistoryDirection, type BoardTokenFrameChange, type ReviewedMove } from "./board-history.js";
import type { TokenMovePersistenceChange } from "./scene-canvas.js";
import { formatNumber } from "./sheet-format.js";
import type { BoardSync } from "./use-board-sync.js";
import type { SnapshotUpdates } from "./use-workspace-requests.js";

const boardHistoryLimit = 50;
type BoardAction = BoardEdit | TokenFaceHistory;

interface BoardHistoryOptions extends SnapshotUpdates {
  sync: Pick<BoardSync, "localOnly" | "move" | "flush" | "persist" | "replayPlan" | "changeFaces">;
  status: string;
  setStatus(message: string): void;
  setQuietStatus(message: string): void;
  selectCanvasTokens(tokenIds: string[]): void;
  clearTokenSelection(): void;
  invalidateInFlightRefreshes(): void;
  changePlacement(action: MonsterPlacementHistory, direction: BoardHistoryDirection): Promise<boolean>;
}

/** The stacks and clipboard are read on demand and never require a board render. */
export function useBoardHistory(options: BoardHistoryOptions) {
  const {
    sync, snapshotRef, setSnapshot, status, setStatus, setQuietStatus, selectCanvasTokens,
    clearTokenSelection, invalidateInFlightRefreshes, changePlacement
  } = options;
  const boardUndoStack = useRef<BoardAction[]>([]);
  const boardRedoStack = useRef<BoardAction[]>([]);
  const clipboard = useRef<Token[]>([]);
  const clipboardFaces = useRef<PrivateTokenFaces[] | undefined>(undefined);
  const replaying = useRef(false);

  function clear() {
    boardUndoStack.current = [];
    boardRedoStack.current = [];
    clipboard.current = [];
    clipboardFaces.current = undefined;
  }

  function shortcuts(canCreate: boolean) {
    return {
      canPaste: clipboard.current.length > 0 && canCreate,
      undoCount: boardUndoStack.current.length,
      redoCount: boardRedoStack.current.length
    };
  }

  function rememberPlacement(action: MonsterPlacementHistory) {
    const known = boardUndoStack.current.some((entry) => entry.kind === "monster.place" && entry.placementId === action.placementId);
    if (!known) pushBoardHistoryAction(action);
  }

  function pushBoardHistoryAction(action: BoardAction) {
    const size = action.kind === "monster.place" || action.kind === "token.faces" ? 1 : action.kind === "tokens.move" || action.kind === "tokens.resize" ? action.changes.length : action.tokens.length;
    if (size === 0) return;
    boardUndoStack.current = [...boardUndoStack.current, action].slice(-boardHistoryLimit);
    boardRedoStack.current = [];
  }

  function forgetFailedAction(action: BoardHistoryAction) {
    boardUndoStack.current = boardUndoStack.current.filter(entry => entry !== action);
    boardRedoStack.current = boardRedoStack.current.filter(entry => entry !== action);
  }

  function applyLocalBoardHistory(action: BoardHistoryAction, direction: BoardHistoryDirection) {
    const tokens = snapshotRef.current.tokens;
    const result = applyLocalBoardHistoryAction(tokens, action, direction);
    if ((action.kind === "tokens.create" || action.kind === "tokens.delete") && !result.selectedTokenIds.length) {
      // A move and its undo can advance the revision after the original paste.
      const visible = new Map(tokens.map(token => [token.id, token]));
      action.tokens = action.tokens.map(token => {
        const current = visible.get(token.id);
        return current && current.createdAt === token.createdAt && current.updatedAt > token.updatedAt ? current : token;
      });
    }
    setSnapshot((current) => ({
      ...current,
      ...(action.kind === "tokens.create" || action.kind === "tokens.delete" ? {
        tokenFaceSets: replaceTokenFaces(current.tokenFaceSets, action.tokens, result.selectedTokenIds.length ? action.faces : undefined)
      } : {}),
      tokens: current.tokens === tokens ? result.tokens : applyLocalBoardHistoryAction(current.tokens, action, direction).tokens
    }));
    selectCanvasTokens(result.selectedTokenIds);
    setStatus(boardHistoryStatus(action, direction));
    sync.persist(action, direction, forgetFailedAction);
  }

  async function deleteTokens(tokensToDelete: Token[], statusLabel?: string) {
    if (tokensToDelete.length === 0) {
      setStatus("No selected token to delete");
      return;
    }
    const ids = new Set(tokensToDelete.map((token) => token.id));
    const faces = copyTokenFaces(snapshotRef.current.tokenFaceSets, tokensToDelete);
    invalidateInFlightRefreshes();
    setSnapshot((current) => ({ ...current, tokens: current.tokens.filter((token) => !ids.has(token.id)),
      tokenFaceSets: replaceTokenFaces(current.tokenFaceSets, tokensToDelete) }));
    const action: BoardHistoryAction = { kind: "tokens.delete", tokens: tokensToDelete, faces };
    pushBoardHistoryAction(action);
    clearTokenSelection();
    setStatus(statusLabel ?? `${formatNumber(tokensToDelete.length)} token${tokensToDelete.length === 1 ? "" : "s"} deleted`);
    sync.persist(action, "redo", forgetFailedAction);
  }

  function recordTokenMoveAction(changes: TokenMovePersistenceChange[], reviewed?: ReviewedMove) {
    const positions = changes.map(({ token, position }) => ({ tokenId: token.id, before: { x: token.x, y: token.y }, after: position }));
    const action: BoardHistoryAction = { kind: "tokens.move", changes: positions, reviewed };
    pushBoardHistoryAction(action);
    const label = `${formatNumber(changes.length)} token${changes.length === 1 ? "" : "s"} moved`;
    if (status !== label) setQuietStatus(label);
    if (changes[0]?.review) return () => changeBoardHistory("undo", action);
  }

  function recordTokenResizeAction(changes: BoardTokenFrameChange[]) {
    pushBoardHistoryAction({ kind: "tokens.resize", changes });
    setQuietStatus(`${formatNumber(changes.length)} token${changes.length === 1 ? "" : "s"} resized`);
  }

  const changeTokenFace: ChangeTokenFace = async (token, before, command) => {
    if (replaying.current) throw new Error("Wait for the current board change to finish.");
    replaying.current = true;
    try {
      const updated = await sync.changeFaces(token, before, command);
      if (!updated) return;
      const after = { imageAssetId: updated.imageAssetId ?? null, faces: command.action === "set" ? command.faces : before.faces };
      if (!sameTokenFaces(before, after)) {
        pushBoardHistoryAction({ kind: "token.faces", token: { id: token.id, sceneId: token.sceneId }, before, after });
      } else {
        advanceMoveRevision(boardUndoStack.current.at(-1), updated, "undo");
      }
      setStatus(command.action === "roll" && before.imageAssetId === after.imageAssetId ? "Rolled the same face" : "Token face updated");
    } finally { replaying.current = false; }
  };

  // A flip can advance the revision of a piece without changing its position.
  // Update only the adjacent plan at the exact position just confirmed.
  function advanceMoveRevision(adjacent: BoardAction | undefined, restored: Token, direction: BoardHistoryDirection) {
    if (adjacent?.kind !== "tokens.move" || adjacent.reviewed?.sceneId !== restored.sceneId) return;
    const previous = adjacent.changes.find((change) => restored.id === change.tokenId);
    const inverse = adjacent.reviewed.next.changes.find((change) => restored.id === change.tokenId);
    if (!previous || !inverse) return;
    const point = direction === "undo" ? previous.after : previous.before;
    if (restored.x === point.x && restored.y === point.y) inverse.expectedUpdatedAt = restored.updatedAt;
  }

  async function changeBoardHistory(direction: BoardHistoryDirection, expected?: BoardAction) {
    const from = direction === "undo" ? boardUndoStack : boardRedoStack;
    const to = direction === "undo" ? boardRedoStack : boardUndoStack;
    const action = from.current.at(-1);
    if (expected && action !== expected) throw new Error("This move is no longer the last board change.");
    if (replaying.current) return;
    if (!action) return setStatus("Nothing to " + direction);
    if (action.kind === "monster.place") {
      await sync.flush();
      if (from.current.at(-1) !== action || !await changePlacement(action, direction)) return;
    } else if (action.kind === "token.faces") {
      replaying.current = true;
      try {
        await sync.flush();
        if (from.current.at(-1) !== action) return;
        const [source, target] = direction === "undo" ? [action.after, action.before] : [action.before, action.after];
        const restored = await sync.changeFaces(action.token, source, setTokenFaceList(source, target));
        if (!restored) return;
        selectCanvasTokens([restored.id]);
        setStatus(direction === "undo" ? "Token face undone" : "Token face redone");
        advanceMoveRevision(from.current.at(-2), restored, direction);
      } finally { replaying.current = false; }
    } else if (action.kind === "tokens.move" && action.reviewed) {
      // A planned move is one transaction, including all its stops. Use the
      // server's inverse verbatim so stale undo can never move a newer piece.
      replaying.current = true;
      try {
        await sync.flush();
        if (from.current.at(-1) !== action) throw new Error("The board changed before " + direction + ".");
        const result = await sync.replayPlan(action.reviewed, direction);
        if (!result) return;
        action.reviewed.next = result.undo;
        selectCanvasTokens(result.tokens.map((token) => token.id));
        setStatus(boardHistoryStatus(action, direction));
        for (const restored of result.tokens) advanceMoveRevision(from.current.at(-2), restored, direction);
      } finally { replaying.current = false; }
    } else {
      applyLocalBoardHistory(action, direction);
    }
    const wasLast = from.current.at(-1) === action;
    from.current = from.current.filter((entry) => entry !== action);
    if (wasLast) to.current = [...to.current, action].slice(-boardHistoryLimit);
  }

  async function copy(selectedTokens: Token[]) {
    if (selectedTokens.length === 0) {
      setStatus("No selected token to copy");
      return;
    }
    clipboard.current = selectedTokens;
    clipboardFaces.current = copyTokenFaces(snapshotRef.current.tokenFaceSets, selectedTokens);
    setStatus(`${formatNumber(selectedTokens.length)} token${selectedTokens.length === 1 ? "" : "s"} copied`);
  }

  async function paste(selectedScene: Scene | undefined, canCreate: boolean) {
    if (!selectedScene) return;
    if (clipboard.current.length === 0) {
      setStatus("No copied token to paste");
      return;
    }
    if (!canCreate) {
      setStatus("Missing token.create permission");
      return;
    }
    const pasteSources = clipboard.current.map((token) => ({ ...token, sceneId: selectedScene.id }));
    const pastedTokens = createTokenCopies(pasteSources, { scene: selectedScene, offset: Math.max(16, Math.round(selectedScene.gridSize / 2)), pendingServerRevision: !sync.localOnly });
    const faces = copyTokenFaces(clipboardFaces.current, pasteSources, pastedTokens);
    setSnapshot((current) => ({ ...current, tokens: [...current.tokens, ...pastedTokens],
      tokenFaceSets: replaceTokenFaces(current.tokenFaceSets, pastedTokens, faces) }));
    selectCanvasTokens(pastedTokens.map((token) => token.id));
    const action: BoardHistoryAction = { kind: "tokens.create", tokens: pastedTokens, faces };
    pushBoardHistoryAction(action);
    setQuietStatus(`${formatNumber(pastedTokens.length)} token${pastedTokens.length === 1 ? "" : "s"} pasted`);
    sync.persist(action, "redo", forgetFailedAction);
  }

  return {
    clear, shortcuts, rememberPlacement, pushBoardHistoryAction, deleteTokens, recordTokenResizeAction, copy, paste, changeTokenFace,
    undo: () => changeBoardHistory("undo"),
    redo: () => changeBoardHistory("redo"),
    persistSceneCanvasTokenMove: (changes: TokenMovePersistenceChange[]) => sync.move(changes, recordTokenMoveAction)
  };
}
