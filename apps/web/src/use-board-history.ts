import type { BoardAction, MonsterPlacementHistory } from "./compendium-placement-client.js";
import type { Scene, Token } from "@open-tabletop/core";
import { useRef } from "react";
import { applyLocalBoardHistoryAction, boardHistoryStatus, createTokenCopies, type BoardHistoryAction, type BoardHistoryDirection, type BoardTokenFrameChange } from "./board-history.js";
import type { TokenMovePersistenceChange } from "./scene-canvas.js";
import { formatNumber } from "./sheet-format.js";
import type { BoardSync } from "./use-board-sync.js";
import type { SnapshotUpdates } from "./use-workspace-requests.js";

const boardHistoryLimit = 50;

interface BoardHistoryOptions extends SnapshotUpdates {
  sync: Pick<BoardSync, "localOnly" | "move" | "flush" | "create" | "remove" | "replay">;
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

  function clear() {
    boardUndoStack.current = [];
    boardRedoStack.current = [];
    clipboard.current = [];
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
    const size = action.kind === "monster.place" ? 1 : action.kind === "tokens.move" || action.kind === "tokens.resize" ? action.changes.length : action.tokens.length;
    if (size === 0) return;
    boardUndoStack.current = [...boardUndoStack.current, action].slice(-boardHistoryLimit);
    boardRedoStack.current = [];
  }

  function applyLocalBoardHistory(action: BoardHistoryAction, direction: BoardHistoryDirection) {
    const tokens = snapshotRef.current.tokens;
    const result = applyLocalBoardHistoryAction(tokens, action, direction);
    setSnapshot((current) => ({
      ...current,
      tokens: current.tokens === tokens ? result.tokens : applyLocalBoardHistoryAction(current.tokens, action, direction).tokens
    }));
    selectCanvasTokens(result.selectedTokenIds);
    setStatus(boardHistoryStatus(action, direction));
    sync.replay(action, direction);
  }

  async function deleteTokens(tokensToDelete: Token[], statusLabel?: string) {
    if (tokensToDelete.length === 0) {
      setStatus("No selected token to delete");
      return;
    }
    const ids = new Set(tokensToDelete.map((token) => token.id));
    invalidateInFlightRefreshes();
    setSnapshot((current) => ({ ...current, tokens: current.tokens.filter((token) => !ids.has(token.id)) }));
    pushBoardHistoryAction({ kind: "tokens.delete", tokens: tokensToDelete });
    clearTokenSelection();
    setStatus(statusLabel ?? `${formatNumber(tokensToDelete.length)} token${tokensToDelete.length === 1 ? "" : "s"} deleted`);
    sync.remove(tokensToDelete);
  }

  function recordTokenMoveAction(changes: TokenMovePersistenceChange[]) {
    const positions = changes.map(({ token, position }) => ({ tokenId: token.id, before: { x: token.x, y: token.y }, after: position }));
    pushBoardHistoryAction({ kind: "tokens.move", changes: positions });
    const label = `${formatNumber(changes.length)} token${changes.length === 1 ? "" : "s"} moved`;
    if (status !== label) setQuietStatus(label);
  }

  function recordTokenResizeAction(changes: BoardTokenFrameChange[]) {
    pushBoardHistoryAction({ kind: "tokens.resize", changes });
    setQuietStatus(`${formatNumber(changes.length)} token${changes.length === 1 ? "" : "s"} resized`);
  }

  async function changeBoardHistory(direction: BoardHistoryDirection) {
    const from = direction === "undo" ? boardUndoStack : boardRedoStack;
    const to = direction === "undo" ? boardRedoStack : boardUndoStack;
    const action = from.current.at(-1);
    if (!action) return setStatus("Nothing to " + direction);
    if (action.kind === "monster.place") {
      await sync.flush();
      if (from.current.at(-1) !== action || !await changePlacement(action, direction)) return;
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
    setSnapshot((current) => ({ ...current, tokens: [...current.tokens, ...pastedTokens] }));
    selectCanvasTokens(pastedTokens.map((token) => token.id));
    pushBoardHistoryAction({ kind: "tokens.create", tokens: pastedTokens });
    setQuietStatus(`${formatNumber(pastedTokens.length)} token${pastedTokens.length === 1 ? "" : "s"} pasted`);
    sync.create(pastedTokens);
  }

  return {
    clear, shortcuts, rememberPlacement, pushBoardHistoryAction, deleteTokens, recordTokenResizeAction, copy, paste,
    undo: () => changeBoardHistory("undo"),
    redo: () => changeBoardHistory("redo"),
    persistSceneCanvasTokenMove: (changes: TokenMovePersistenceChange[]) => sync.move(changes, recordTokenMoveAction)
  };
}
