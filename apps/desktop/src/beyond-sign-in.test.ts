import { EventEmitter } from "node:events";
import type { BrowserWindow } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";

const works = vi.hoisted(() => vi.fn<(cookie: string) => Promise<boolean>>());
const electron = vi.hoisted(() => ({ windows: [] as unknown[], visits: [] as unknown[], partitions: [] as string[] }));
vi.mock("@open-tabletop/api/runtime", () => ({ beyondSignInWorks: works }));

class FakeWindow extends EventEmitter {
  webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler: vi.fn() });
  setMenu = vi.fn();
  setTitle = vi.fn();
  loadURL = vi.fn(async () => undefined);
  gone = false;
  isDestroyed = () => this.gone;
  destroy = vi.fn(() => { this.gone = true; this.emit("closed"); });
  constructor(readonly options: { parent?: unknown; webPreferences: Record<string, unknown> }) { super(); electron.windows.push(this); }
}
class FakeVisit extends EventEmitter {
  cookies = new EventEmitter();
  setPermissionRequestHandler = vi.fn();
  clearStorageData = vi.fn(async () => undefined);
  clearCache = vi.fn(async () => undefined);
}
vi.mock("electron", () => ({
  BrowserWindow: function (options: FakeWindow["options"]) { return new FakeWindow(options); },
  session: { fromPartition: (name: string) => { electron.partitions.push(name); const visit = new FakeVisit(); electron.visits.push(visit); return visit; } },
}));

const { beyondSignIn } = await import("./beyond-sign-in.js");
const parent = {} as BrowserWindow;
const start = () => {
  const result = beyondSignIn(parent);
  return { result, window: electron.windows.at(-1) as FakeWindow, visit: electron.visits.at(-1) as FakeVisit };
};
const settle = () => new Promise((resolve) => setImmediate(resolve));
const cookie = { name: "CobaltSession", value: "signed-in-0123456789", domain: ".dndbeyond.com" };

beforeEach(() => {
  electron.windows.length = electron.visits.length = electron.partitions.length = 0;
  works.mockReset().mockResolvedValue(true);
});

describe("signing in to D&D Beyond from the desktop app", () => {
  it("opens the real page without any way back into the app, and drops what it stored", async () => {
    const { result, window, visit } = start();
    expect(electron.partitions[0]).not.toMatch(/^persist:/);
    expect(window.loadURL).toHaveBeenCalledWith("https://www.dndbeyond.com/login");
    expect(window.options).toMatchObject({ parent, webPreferences: { session: visit, contextIsolation: true, nodeIntegration: false, sandbox: true, preload: undefined } });
    visit.cookies.emit("changed", {}, cookie, "explicit", false);
    expect(await result).toEqual({ cookie: cookie.value });
    expect(window.destroy).toHaveBeenCalledOnce();
    expect(visit.clearStorageData).toHaveBeenCalledOnce();
    expect(visit.clearCache).toHaveBeenCalledOnce();
  });

  it("waits until D&D Beyond says that the cookie belongs to somebody", async () => {
    const { result, window, visit } = start();
    works.mockResolvedValueOnce(false);
    visit.cookies.emit("changed", {}, { ...cookie, value: "only-visiting-0123456789" }, "explicit", false);
    await settle();
    expect(window.gone).toBe(false);
    for (const [other, removed] of [[{ ...cookie, name: "Geo" }, false], [{ ...cookie, domain: "dndbeyond.com.evil.test" }, false], [{ ...cookie, domain: "evil-dndbeyond.com" }, false], [cookie, true]] as const) {
      visit.cookies.emit("changed", {}, other, "explicit", removed);
    }
    await settle();
    expect(works).toHaveBeenCalledTimes(1);
    visit.cookies.emit("changed", {}, cookie, "explicit", false);
    visit.cookies.emit("changed", {}, cookie, "overwrite", false);
    expect(await result).toEqual({ cookie: cookie.value });
    expect(works).toHaveBeenCalledTimes(2);
  });

  it("keeps one window at a time and hands back nothing when it is closed", async () => {
    const { result, window } = start();
    expect(beyondSignIn(parent)).toBe(result);
    expect(electron.windows).toHaveLength(1);
    window.gone = true;
    window.emit("closed");
    expect(await result).toEqual({});
    const again = start();
    expect(electron.windows).toHaveLength(2);
    again.window.webContents.emit("did-fail-load", {}, -3, "", "", true);
    again.window.webContents.emit("did-fail-load", {}, -106, "", "", false);
    await settle();
    expect(again.window.gone).toBe(false);
    again.window.webContents.emit("did-fail-load", {}, -106, "", "", true);
    expect((await again.result).problem).toContain("didn’t open");
  });

  it("names the site in the title and only follows secure addresses, in second windows too", async () => {
    const { result, window } = start();
    const second = new FakeWindow({ webPreferences: {} });
    window.webContents.emit("did-create-window", second);
    for (const each of [window, second]) {
      const event = { preventDefault: vi.fn() };
      each.webContents.emit("did-navigate", {}, "https://accounts.example.test/login?next=dndbeyond.com");
      expect(each.setTitle).toHaveBeenLastCalledWith("accounts.example.test – OpenTabletop sign-in");
      each.emit("page-title-updated", event);
      each.webContents.emit("will-navigate", event, "http://www.dndbeyond.com/");
      each.webContents.emit("will-redirect", event, "file:///etc/passwd");
      expect(event.preventDefault).toHaveBeenCalledTimes(3);
      each.webContents.emit("will-navigate", event, "https://www.dndbeyond.com/");
      expect(event.preventDefault).toHaveBeenCalledTimes(3);
      const opens = each.webContents.setWindowOpenHandler.mock.calls[0]![0] as (request: { url: string }) => { action: string; overrideBrowserWindowOptions?: object };
      expect(opens({ url: "http://accounts.example.test" }).action).toBe("deny");
      expect(opens({ url: "opentabletop://x" }).action).toBe("deny");
      expect(opens({ url: "https://accounts.example.test" })).toMatchObject({ action: "allow", overrideBrowserWindowOptions: { webPreferences: { sandbox: true, preload: undefined } } });
    }
    window.destroy();
    await result;
  });
});
