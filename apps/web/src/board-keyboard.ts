import type { WorkspaceMode } from "./workspace-types.js";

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
  defaultPrevented?: boolean;
  isComposing?: boolean;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  target?: unknown;
}

export function boardKeyboardAction(event: BoardKeyboardEventLike, state: BoardKeyboardState): BoardKeyboardAction | null {
  if (event.defaultPrevented || event.isComposing || event.altKey || isEditableShortcutTarget(event.target)) return null;
  const key = event.key.toLowerCase();
  const code = event.code?.toLowerCase();
  const modKey = Boolean(event.ctrlKey || event.metaKey);
  if (modKey && (key === "z" || code === "keyz")) {
    if (event.shiftKey) return state.redoCount > 0 ? "redo" : null;
    return state.undoCount > 0 ? "undo" : null;
  }
  if (event.shiftKey) return null;
  if (modKey && (key === "y" || code === "keyy") && state.redoCount > 0) return "redo";
  if (modKey && (key === "c" || code === "keyc") && state.canCopy && state.selectedCount > 0) {
    if (globalThis.document?.getSelection?.()?.toString()) return null;
    return "copy";
  }
  if (modKey && (key === "v" || code === "keyv") && state.canPaste) return "paste";
  if (!modKey && event.key === "Delete" && state.canDelete && state.selectedCount > 0) return "delete-selected";
  return null;
}

type BoardCommands = Record<BoardKeyboardAction, () => Promise<void>> & { deleteOverlay?(): Promise<void> };

export async function dispatchBoardShortcut(
  event: BoardKeyboardEventLike & { preventDefault(): void },
  state: BoardKeyboardState & { previewOpen: boolean; modalOpen?: boolean },
  commands: BoardCommands
): Promise<void> {
  if (state.previewOpen || state.modalOpen || event.defaultPrevented || event.isComposing) return;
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

type ShortcutModal = "palette" | "help" | "other";

/** Only a dialog's own toggle may run above it. Nested dialogs own all keystrokes. */
export function activeShortcutModal(): ShortcutModal | undefined {
  const dialogs = document.querySelectorAll('dialog[open], [aria-modal="true"]:not(dialog), :is([popover]:popover-open)');
  if (!dialogs.length) return;
  if (dialogs.length === 1) {
    if (dialogs[0]?.classList.contains("command-palette")) return "palette";
    if (dialogs[0]?.classList.contains("shortcut-overlay")) return "help";
  }
  return "other";
}

interface TableShortcutState {
  previewOpen: boolean;
  modal?: ShortcutModal;
  workspaceMode: WorkspaceMode;
  commandPaletteOpen: boolean;
  canReadScene: boolean;
  canUpdateScene: boolean;
  canSketch?: boolean;
}

const readTools = { r: "ruler", c: "measure-circle", o: "measure-cone", p: "ping" } as const;
const editTools = { d: "drawing", a: "template" } as const;

export function tableShortcut(event: BoardKeyboardEventLike, state: TableShortcutState) {
  if (event.defaultPrevented || event.isComposing || state.previewOpen) return;
  const key = event.key.toLowerCase();
  if (event.ctrlKey || event.metaKey || event.altKey) {
    if (!event.altKey && key === "k" && (!state.modal || state.modal === "palette")) return "palette";
    return;
  }
  if (isEditableShortcutTarget(event.target)) return;
  if (key === "?" && (!state.modal || state.modal === "help")) return "help";
  if (state.modal || state.commandPaletteOpen) return;
  if (key === "escape") return "escape";
  if (key === "[") return "sidebar";
  if (state.workspaceMode !== "live" && state.workspaceMode !== "prep") return;
  if (key === "]") return "inspector";
  if (key === "f") return "focus";
  if (key === "v") return "select";
  if (state.canReadScene && Object.hasOwn(readTools, key)) return readTools[key as keyof typeof readTools];
  if (state.canSketch && state.canReadScene && state.workspaceMode === "live" && key === "d") return "drawing";
  if (state.canUpdateScene && Object.hasOwn(editTools, key)) return editTools[key as keyof typeof editTools];
}

export function isEditableShortcutTarget(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const candidate = target as { tagName?: unknown; isContentEditable?: unknown };
  if (candidate.isContentEditable === true) return true;
  return typeof candidate.tagName === "string" && ["INPUT", "TEXTAREA", "SELECT"].includes(candidate.tagName.toUpperCase());
}
