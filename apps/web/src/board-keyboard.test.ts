import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { stripTypeScriptTypes } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { boardKeyboardAction, dispatchBoardShortcut } from "./board-keyboard";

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

  it("maps copy and paste shortcuts for selected board tokens", () => {
    expect(boardKeyboardAction(event({ key: "c", ctrlKey: true }), { selectedCount: 2, canDelete: true, canCopy: true, canPaste: false, undoCount: 0, redoCount: 0 })).toBe("copy");
    expect(boardKeyboardAction(event({ key: "v", ctrlKey: true }), { selectedCount: 0, canDelete: true, canCopy: false, canPaste: true, undoCount: 0, redoCount: 0 })).toBe("paste");
  });

  it("ignores shortcuts while the user is editing text", () => {
    expect(boardKeyboardAction(event({ key: "Delete", target: { tagName: "INPUT" } }), { selectedCount: 1, canDelete: true, undoCount: 0, redoCount: 0 })).toBeNull();
  });
});

const appSource = readFileSync(resolve(__dirname, "App.tsx"), "utf8");
function appKeyboardHandler(name: string, scope: Record<string, unknown>) {
  const start = appSource.indexOf(`const ${name} = (event: KeyboardEvent) => {`);
  const end = appSource.indexOf(`window.addEventListener("keydown", ${name})`, start);
  if (start < 0 || end < 0) throw new Error(`Keyboard handler ${name} not found`);
  const code = stripTypeScriptTypes(`${appSource.slice(start, end)}\n${name};`);
  return runInNewContext(code, scope) as (keyboardEvent: ReturnType<typeof event> & { preventDefault(): void }) => void;
}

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
    const setCommandPaletteOpen = vi.fn();
    const toggleAnnotationTool = vi.fn();
    const scope = { playerPreview: { open: true }, setCommandPaletteOpen, toggleAnnotationTool, hasPermission: () => true, workspaceMode: "live", commandPaletteOpen: false, shortPhone: false };
    appKeyboardHandler("handlePaletteShortcut", scope)({ ...event({ key: "k", ctrlKey: true }), preventDefault: vi.fn() });
    appKeyboardHandler("handleToolHotkeys", scope)({ ...event({ key: "d" }), preventDefault: vi.fn() });
    expect(setCommandPaletteOpen).not.toHaveBeenCalled();
    expect(toggleAnnotationTool).not.toHaveBeenCalled();
  });
});
