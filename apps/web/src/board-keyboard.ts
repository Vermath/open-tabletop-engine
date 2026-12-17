export type BoardKeyboardAction = "delete-selected" | "undo" | "redo" | "copy" | "paste";

export interface BoardKeyboardState {
  selectedCount: number;
  canDelete: boolean;
  canCopy?: boolean;
  canPaste?: boolean;
  undoCount: number;
  redoCount: number;
}

export interface BoardKeyboardEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  target?: unknown;
}

export function boardKeyboardAction(event: BoardKeyboardEventLike, state: BoardKeyboardState): BoardKeyboardAction | null {
  if (isEditableShortcutTarget(event.target)) return null;
  const key = event.key.toLowerCase();
  const code = event.code?.toLowerCase();
  const modKey = Boolean(event.ctrlKey || event.metaKey);
  if (modKey && key === "z" && event.shiftKey && state.redoCount > 0) return "redo";
  if (modKey && key === "z" && state.undoCount > 0) return "undo";
  if (modKey && (key === "y" || code === "keyy") && state.redoCount > 0) return "redo";
  if (modKey && (key === "c" || code === "keyc") && state.canCopy && state.selectedCount > 0) return "copy";
  if (modKey && (key === "v" || code === "keyv") && state.canPaste) return "paste";
  if (!modKey && event.key === "Delete" && state.canDelete && state.selectedCount > 0) return "delete-selected";
  return null;
}

type BoardCommands = Record<BoardKeyboardAction, () => Promise<void>> & { deleteOverlay?(): Promise<void> };

export async function dispatchBoardShortcut(
  event: BoardKeyboardEventLike & { preventDefault(): void },
  state: BoardKeyboardState & { previewOpen: boolean },
  commands: BoardCommands
): Promise<void> {
  if (state.previewOpen) return;
  if (commands.deleteOverlay && state.selectedCount === 0 && (event.key === "Delete" || event.key === "Backspace")
    && !event.ctrlKey && !event.metaKey && !event.altKey && !isEditableShortcutTarget(event.target)) {
    event.preventDefault();
    return commands.deleteOverlay();
  }
  const action = boardKeyboardAction(event, state);
  if (!action) return;
  event.preventDefault();
  return commands[action]();
}

function isEditableShortcutTarget(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const candidate = target as { tagName?: unknown; isContentEditable?: unknown };
  if (candidate.isContentEditable === true) return true;
  return typeof candidate.tagName === "string" && ["INPUT", "TEXTAREA", "SELECT"].includes(candidate.tagName.toUpperCase());
}
