import { describe, expect, it, vi } from "vitest";
import { activeShortcutModal, boardKeyboardAction, dispatchBoardShortcut, tableShortcut } from "./board-keyboard";

function event(input: { key: string; code?: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; target?: Partial<HTMLElement> }) {
  return {
    key: input.key,
    code: input.code,
    ctrlKey: Boolean(input.ctrlKey),
    metaKey: Boolean(input.metaKey),
    shiftKey: Boolean(input.shiftKey),
    target: input.target ?? { tagName: "BUTTON" }
  };
}

describe("boardKeyboardAction", () => {
  it("maps delete to a board delete when selected board items can be deleted", () => {
    expect(boardKeyboardAction(event({ key: "Delete" }), { selectedCount: 2, canDelete: true, undoCount: 0, redoCount: 0 })).toBe("delete-selected");
  });

  it("maps undo and redo shortcuts", () => {
    expect(boardKeyboardAction(event({ key: "z", ctrlKey: true }), { selectedCount: 0, canDelete: true, undoCount: 1, redoCount: 0 })).toBe("undo");
    expect(boardKeyboardAction(event({ key: "y", ctrlKey: true }), { selectedCount: 0, canDelete: true, undoCount: 0, redoCount: 1 })).toBe("redo");
    expect(boardKeyboardAction(event({ key: "Unidentified", code: "KeyY", ctrlKey: true }), { selectedCount: 0, canDelete: true, undoCount: 0, redoCount: 1 })).toBe("redo");
    expect(boardKeyboardAction(event({ key: "z", ctrlKey: true, shiftKey: true }), { selectedCount: 0, canDelete: true, undoCount: 0, redoCount: 1 })).toBe("redo");
  });

  it("keeps empty redo history separate from undo and preserves native page copy", async () => {
    const state = { previewOpen: false, selectedCount: 1, canDelete: true, canCopy: true, undoCount: 2, redoCount: 0 };
    expect(boardKeyboardAction(event({ key: "Z", metaKey: true, shiftKey: true }), state)).toBeNull();
    expect(boardKeyboardAction(event({ key: "Unidentified", code: "KeyZ", ctrlKey: true, shiftKey: true }), state)).toBeNull();
    const command = vi.fn(async () => undefined);
    const preventDefault = vi.fn();
    vi.stubGlobal("document", { getSelection: () => ({ toString: () => "selected player text" }) });
    try {
      await dispatchBoardShortcut({ ...event({ key: "c", ctrlKey: true }), preventDefault }, state,
        { undo: command, redo: command, copy: command, paste: command, "delete-selected": command });
      expect(command).not.toHaveBeenCalled();
      expect(preventDefault).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("maps copy and paste shortcuts for selected board tokens", () => {
    expect(boardKeyboardAction(event({ key: "c", ctrlKey: true }), { selectedCount: 2, canDelete: true, canCopy: true, canPaste: false, undoCount: 0, redoCount: 0 })).toBe("copy");
    expect(boardKeyboardAction(event({ key: "v", ctrlKey: true }), { selectedCount: 0, canDelete: true, canCopy: false, canPaste: true, undoCount: 0, redoCount: 0 })).toBe("paste");
  });

  it("ignores shortcuts while the user is editing text", () => {
    expect(boardKeyboardAction(event({ key: "Delete", target: { tagName: "INPUT" } }), { selectedCount: 1, canDelete: true, undoCount: 0, redoCount: 0 })).toBeNull();
  });
});

describe("player preview keyboard isolation", () => {
  it("blocks hidden GM token and overlay mutations while preserving normal board shortcuts after exit", async () => {
    const commands = {
      "delete-selected": vi.fn(async () => undefined),
      undo: vi.fn(async () => undefined),
      redo: vi.fn(async () => undefined),
      copy: vi.fn(async () => undefined),
      paste: vi.fn(async () => undefined),
      deleteOverlay: vi.fn(async () => undefined)
    };
    const state = { previewOpen: true, selectedCount: 1, canDelete: true, canCopy: true, canPaste: true, undoCount: 1, redoCount: 1 };
    const keys = [{ key: "Delete" }, ...["z", "y", "c", "v"].map((key) => ({ key, ctrlKey: true }))];
    const preventDefault = vi.fn();
    for (const input of keys) await dispatchBoardShortcut({ ...event(input), preventDefault }, state, commands);
    await dispatchBoardShortcut({ ...event({ key: "Delete" }), preventDefault }, { ...state, selectedCount: 0 }, commands);
    expect(preventDefault).not.toHaveBeenCalled();
    for (const mutation of Object.values(commands)) expect(mutation).not.toHaveBeenCalled();

    const gm = { ...state, previewOpen: false };
    for (const input of keys) await dispatchBoardShortcut({ ...event(input), preventDefault }, gm, commands);
    expect(commands.deleteOverlay).not.toHaveBeenCalled();
    await dispatchBoardShortcut({ ...event({ key: "Delete" }), preventDefault }, { ...gm, selectedCount: 0 }, commands);
    for (const mutation of Object.values(commands)) expect(mutation).toHaveBeenCalledOnce();
    expect(preventDefault).toHaveBeenCalledTimes(6);
  });

  it("keeps the command palette and GM tool selection unchanged during player preview", () => {
    const preview = { previewOpen: true, workspaceMode: "live", commandPaletteOpen: false, canReadScene: true, canUpdateScene: true } as const;
    expect(tableShortcut(event({ key: "k", ctrlKey: true }), preview)).toBeUndefined();
    expect(tableShortcut(event({ key: "d" }), preview)).toBeUndefined();
    expect(tableShortcut(event({ key: "k", ctrlKey: true }), { ...preview, previewOpen: false })).toBe("palette");
    expect(tableShortcut(event({ key: "d" }), { ...preview, previewOpen: false })).toBe("drawing");
  });
});

describe("side panel shortcuts", () => {
  it("hides the sidebar anywhere, and the inspector only where there is one", () => {
    const table = { previewOpen: false, workspaceMode: "live", commandPaletteOpen: false, canReadScene: true, canUpdateScene: true } as const;
    expect(tableShortcut(event({ key: "[" }), table)).toBe("sidebar");
    expect(tableShortcut(event({ key: "]" }), table)).toBe("inspector");
    expect(tableShortcut(event({ key: "[" }), { ...table, workspaceMode: "manage" })).toBe("sidebar");
    expect(tableShortcut(event({ key: "]" }), { ...table, workspaceMode: "manage" })).toBeUndefined();
    expect(tableShortcut(event({ key: "[", target: { tagName: "INPUT" } }), table)).toBeUndefined();
  });
});

describe("modal shortcut isolation", () => {
  const table = { previewOpen: false, workspaceMode: "live", commandPaletteOpen: false, canReadScene: true, canUpdateScene: true } as const;

  it("does not run board mutations, overlays, map tools or focus changes behind a dialog", async () => {
    const run = vi.fn(async () => undefined);
    const commands = { "delete-selected": run, undo: run, redo: run, copy: run, paste: run, deleteOverlay: run };
    const state = { previewOpen: false, modalOpen: true, selectedCount: 1, canDelete: true, canCopy: true, canPaste: true, undoCount: 1, redoCount: 1 };
    const preventDefault = vi.fn();
    const keys = [{ key: "Delete" }, ...["z", "y", "c", "v"].map((key) => ({ key, ctrlKey: true }))];
    for (const input of keys) await dispatchBoardShortcut({ ...event(input), preventDefault }, state, commands);
    await dispatchBoardShortcut({ ...event({ key: "Backspace" }), preventDefault }, { ...state, selectedCount: 0 }, commands);
    expect(preventDefault).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    for (const key of ["Escape", "?", "k", "r", "c", "o", "p", "d", "a", "v", "f"]) {
      expect(tableShortcut(event({ key, ctrlKey: key === "k" }), { ...table, modal: "other" })).toBeUndefined();
    }
  });

  it("allows a single palette or shortcut dialog to close with its own toggle", () => {
    const dialogs: { classList: { contains(value: string): boolean } }[] = [];
    const add = (name: string) => dialogs.push({ classList: { contains: (value) => value === name } });
    vi.stubGlobal("document", { querySelectorAll: () => dialogs });
    try {
      expect(activeShortcutModal()).toBeUndefined();
      add("shortcut-overlay");
      expect(activeShortcutModal()).toBe("help");
      expect(tableShortcut(event({ key: "?" }), { ...table, modal: activeShortcutModal() })).toBe("help");
      add("command-palette");
      expect(activeShortcutModal()).toBe("other");
      dialogs.shift();
      expect(activeShortcutModal()).toBe("palette");
      expect(tableShortcut(event({ key: "k", metaKey: true }), { ...table, modal: activeShortcutModal() })).toBe("palette");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("retains role, workspace, composition and text-entry checks", () => {
    expect(tableShortcut(event({ key: "f" }), table)).toBe("focus");
    expect(tableShortcut(event({ key: "c" }), table)).toBe("measure-circle");
    expect(tableShortcut(event({ key: "c" }), { ...table, canReadScene: false })).toBeUndefined();
    expect(tableShortcut(event({ key: "a" }), { ...table, canUpdateScene: false })).toBeUndefined();
    expect(tableShortcut(event({ key: "d" }), { ...table, canUpdateScene: false })).toBeUndefined();
    expect(tableShortcut(event({ key: "d" }), { ...table, canUpdateScene: false, canSketch: true })).toBe("drawing");
    expect(tableShortcut(event({ key: "d" }), { ...table, canUpdateScene: false, canSketch: true, workspaceMode: "prep" })).toBeUndefined();
    expect(tableShortcut(event({ key: "v" }), { ...table, workspaceMode: "manage" })).toBeUndefined();
    expect(tableShortcut(event({ key: "r", target: { tagName: "INPUT" } }), table)).toBeUndefined();
    expect(tableShortcut({ key: "r", isComposing: true }, table)).toBeUndefined();
    expect(tableShortcut({ key: "r", defaultPrevented: true }, table)).toBeUndefined();
  });
});
