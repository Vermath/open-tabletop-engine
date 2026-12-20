import { EventEmitter } from "node:events";
import type { BrowserWindow, PostBody } from "electron";
import { describe, expect, it, vi } from "vitest";
import { restrictTableDisplayWindow, tableDisplayWindow } from "./table-display-window.js";

const runtime = "http://127.0.0.1:43127";
const url = `${runtime}/?table-display`;

describe("desktop table display", () => {
  it("allows only the exact local display document in a sandbox tied to its opener", () => {
    const result = tableDisplayWindow({ url }, runtime + "/?campaign=one", runtime);
    expect(result).toMatchObject({
      action: "allow",
      outlivesOpener: false,
      overrideBrowserWindowOptions: {
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: undefined },
      },
    });
    for (const candidate of [runtime, runtime + "/api?table-display", url + "&extra", url + "#fragment", "https://other.test/?table-display"]) {
      expect(tableDisplayWindow({ url: candidate }, runtime, runtime)).toBeUndefined();
    }
    expect(tableDisplayWindow({ url }, "https://other.test", runtime)).toBeUndefined();
    expect(tableDisplayWindow({ url, postBody: {} as PostBody }, runtime, runtime)).toBeUndefined();
  });

  it("keeps the projection in its document and prevents nested windows", () => {
    const webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler: vi.fn() });
    const child = { setMenu: vi.fn(), webContents };
    restrictTableDisplayWindow(child as unknown as BrowserWindow);
    expect(child.setMenu).toHaveBeenCalledWith(null);
    expect(webContents.setWindowOpenHandler.mock.calls[0]![0]()).toEqual({ action: "deny" });
    const preventDefault = vi.fn();
    webContents.emit("will-navigate", { preventDefault });
    webContents.emit("will-redirect", { preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(2);
  });
});
