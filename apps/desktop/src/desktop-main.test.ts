import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IpcMainInvokeEvent } from "electron";
import type { ApiRuntimeOptions } from "@open-tabletop/api/runtime";
import type { WebStaticRuntimeOptions } from "@open-tabletop/web/static-runtime";

const startup = vi.hoisted(() => ({
  profile: "",
  webUrl: "http://127.0.0.1:43127",
  apiUrl: "http://127.0.0.1:43128",
  webOptions: undefined as WebStaticRuntimeOptions | undefined,
  apiEnv: undefined as NodeJS.ProcessEnv | undefined,
  events: [] as string[],
  startApi: vi.fn(),
  onWebBind: vi.fn(),
  showMessageBox: vi.fn(),
  showErrorBox: vi.fn(),
  quit: vi.fn(),
  closeApi: vi.fn(),
  closeWeb: vi.fn(),
  loadURL: vi.fn(),
  exit: vi.fn(),
  onApp: vi.fn<(name: string, listener: (event?: { preventDefault(): void }) => void) => void>(),
  createWindow: vi.fn<(window: EventEmitter & { show(): void; webContents: object }) => void>(),
}));

vi.mock("electron", () => ({
  app: {
    commandLine: { hasSwitch: () => false },
    whenReady: async () => undefined,
    getPath: () => startup.profile,
    isPackaged: false,
    on: startup.onApp,
    exit: startup.exit,
    quit: startup.quit,
  },
  dialog: { showMessageBox: startup.showMessageBox, showErrorBox: startup.showErrorBox },
  BrowserWindow: class extends EventEmitter {
    webContents = { setWindowOpenHandler: vi.fn(), on: vi.fn() };
    constructor() { super(); startup.createWindow(this); startup.events.push("window"); }
    show = vi.fn();
    loadURL = startup.loadURL;
  },
  ipcMain: { handle: vi.fn() },
  powerMonitor: { on: vi.fn() },
  clipboard: { writeText: vi.fn() },
  shell: { openExternal: vi.fn(), openPath: vi.fn(), showItemInFolder: vi.fn() },
}));
vi.mock("@open-tabletop/api/runtime", () => ({ startApiRuntime: startup.startApi }));
vi.mock("@open-tabletop/web/static-runtime", () => ({
  startWebStaticRuntime: async (options: WebStaticRuntimeOptions) => {
    startup.events.push("web");
    startup.webOptions = options;
    startup.onWebBind(options.port);
    return { url: startup.webUrl, port: Number(new URL(startup.webUrl).port), close: startup.closeWeb };
  },
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  startup.profile = mkdtempSync(join(tmpdir(), "otte-desktop-main-"));
  startup.webOptions = undefined;
  startup.apiEnv = undefined;
  startup.events = [];
  vi.stubEnv("OTTE_ASSET_URL_SIGNING_SECRET", "desktop-main-test-only-key");
  vi.stubEnv("OTTE_TRUSTED_PROXY_HOPS", "0");
  startup.startApi.mockImplementation(async (options: ApiRuntimeOptions) => {
    startup.apiEnv = { ...options.env };
    startup.events.push("api");
    return { url: startup.apiUrl, close: startup.closeApi };
  });
  startup.showMessageBox.mockResolvedValue({ response: 1 });
  startup.closeWeb.mockResolvedValue(undefined);
  startup.closeApi.mockResolvedValue(undefined);
  startup.loadURL.mockImplementation(async () => {
    expect(startup.webOptions?.apiBaseUrl).toBe(startup.apiUrl);
    startup.events.push("load");
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  const root = resolve(startup.profile);
  if (!root.startsWith(resolve(tmpdir()) + sep) || !basename(root).startsWith("otte-desktop-main-")) throw new Error("Refusing to clean an unowned test directory");
  rmSync(root, { recursive: true, force: true });
});

describe("desktop runtime startup", () => {
  it("starts a fresh local profile without starting Electron", async () => {
    vi.stubEnv("OTTE_ASSET_URL_SIGNING_SECRET", "");
    const { desktopDataPaths, shutdownDesktopResources } = await import("./desktop-runtime.js");
    const { startLocalHost } = await import("./local-host.js");
    const paths = desktopDataPaths(join(startup.profile, "local table"));
    const root = join(startup.profile, "web");
    const retry = vi.fn(async () => false);
    const host = await startLocalHost(paths, root, retry);
    try {
      expect(host?.web.url).toBe(startup.webUrl);
      expect(host?.api.url).toBe(startup.apiUrl);
      expect(startup.events).toEqual(["web", "api"]);
      expect(startup.onApp).not.toHaveBeenCalled();
      expect(retry).not.toHaveBeenCalled();
      expect(startup.webOptions).toMatchObject({ root, apiBaseUrl: startup.apiUrl, host: "127.0.0.1" });
      expect(startup.startApi).toHaveBeenCalledWith(expect.objectContaining({
        host: "127.0.0.1", port: 0, sqlitePath: paths.sqlitePath, uploadDir: paths.uploadDir, pluginRoot: paths.pluginDir,
      }));
      for (const dir of [paths.dataDir, paths.uploadDir, paths.pluginDir, paths.logsDir, paths.backupsDir]) {
        expect(statSync(dir).isDirectory()).toBe(true);
      }
      const key = readFileSync(join(paths.dataDir, "asset-url-signing.key"), "utf8").trim();
      expect(key).toMatch(/^[a-f0-9]{64}$/);
      expect(startup.apiEnv?.OTTE_ASSET_URL_SIGNING_SECRET).toBe(key);
    } finally {
      if (host) await shutdownDesktopResources(host);
    }
    expect(startup.closeWeb).toHaveBeenCalledOnce();
    expect(startup.closeApi).toHaveBeenCalledOnce();
  });

  it("binds the original address before checking the returning table database and closes it on failure", async () => {
    const { openLocalProfile } = await import("./local-profile.js");
    const { startLocalHost } = await import("./local-host.js");
    const root = join(startup.profile, "web");
    const first = await openLocalProfile(startup.profile, root);
    vi.stubEnv("OTTE_ASSET_URL_SIGNING_SECRET", "");
    const host = await startLocalHost(first.paths, root, async () => false, { requireExistingSqlite: first.existing });
    expect(startup.startApi).toHaveBeenCalledWith(expect.objectContaining({ requireExistingSqlite: false }));
    await host!.web.close();
    await host!.api.close();
    const { paths, existing } = await openLocalProfile(startup.profile, root);
    startup.startApi.mockRejectedValueOnce(new Error("Incomplete table folder"));
    await expect(startLocalHost(paths, root, async () => false, { requireExistingSqlite: existing }))
      .rejects.toThrow("Incomplete table folder");
    expect(startup.onWebBind.mock.calls).toEqual([[0], [43127]]);
    expect(startup.startApi).toHaveBeenLastCalledWith(expect.objectContaining({
      sqlitePath: paths.sqlitePath, requireExistingSqlite: true,
    }));
    expect(startup.closeWeb).toHaveBeenCalledTimes(2);
  });

  it.each(["", "https://public.example.test"])("binds and trusts the exact renderer origin before API startup, preserving configured origin %j", async (configuredOrigin) => {
    vi.stubEnv("OTTE_WEB_ORIGIN", configuredOrigin);
    vi.stubEnv("OTTE_PUBLIC_URL", configuredOrigin);
    vi.stubEnv("OTTE_TABLE_CALLS", configuredOrigin ? "relay" : "");
    vi.stubEnv("OTTE_ASSET_CDN_BASE_URL", configuredOrigin ? "https://cdn.example.test" : "");
    vi.stubEnv("OTTE_CORS_ALLOWED_ORIGINS", configuredOrigin
      ? `https://existing.example.test, ${startup.webUrl},https://existing.example.test`
      : "https://existing.example.test");

    await import("./main.js");
    await vi.waitFor(() => expect(startup.loadURL).toHaveBeenCalledWith(startup.webUrl));

    expect(startup.webOptions).toMatchObject({ host: "127.0.0.1", port: 0 });
    expect(readFileSync(join(startup.profile, "desktop-web-port"), "utf8").trim()).toBe("43127");
    expect(startup.apiEnv).toMatchObject({
      OTTE_WEB_ORIGIN: configuredOrigin || startup.webUrl,
      OTTE_PUBLIC_URL: configuredOrigin || startup.webUrl,
      OTTE_ASSET_CDN_BASE_URL: configuredOrigin ? "https://cdn.example.test" : "",
      OTTE_CORS_ALLOWED_ORIGINS: `https://existing.example.test,${startup.webUrl}`,
      OTTE_TRUSTED_PROXY_HOPS: "0",
    });
    expect(startup.webOptions?.tableCalls).toBe(configuredOrigin ? "relay" : "");
    expect(startup.apiEnv!.OTTE_CORS_ALLOWED_ORIGINS).not.toContain(startup.apiUrl);
    expect(startup.events).toEqual(["web", "api", "window", "load"]);
    expect(startup.exit).not.toHaveBeenCalled();
  });

  it("passes the host's explicit local Codex choice to the API while respecting a disabled installation policy", async () => {
    vi.stubEnv("OTTE_AI_PROVIDER", "codex-app-server");
    vi.stubEnv("OTTE_CODEX_APP_SERVER_URL", "ws://127.0.0.1:4501");
    vi.stubEnv("OTTE_AI_ENABLED", "false");
    vi.stubEnv("OTTE_WEB_ORIGIN", "");
    await import("./main.js");
    await vi.waitFor(() => expect(startup.loadURL).toHaveBeenCalledOnce());
    expect(startup.apiEnv).toMatchObject({
      NODE_ENV: "production", OTTE_AI_ENABLED: "false", OTTE_AI_PROVIDER: "codex-app-server",
      OTTE_CODEX_APP_SERVER_URL: "ws://127.0.0.1:4501", OTTE_CODEX_APP_SERVER_AUTOSTART: "false",
    });
    expect(startup.apiEnv!.OTTE_WEB_ORIGIN).toBe(startup.webUrl);
  });

  it("limits Cloudflare setup and publication to the local main renderer and keeps the actions separate", async () => {
    const { ipcMain } = await import("electron");
    const { CloudflareHelper } = await import("./cloudflare-helper.js");
    const { CloudflareSession } = await import("./cloudflare-session.js");
    const install = vi.spyOn(CloudflareHelper.prototype, "install").mockResolvedValue(undefined);
    const start = vi.spyOn(CloudflareSession.prototype, "start").mockResolvedValue(undefined);
    await import("./main.js");
    await vi.waitFor(() => expect(startup.loadURL).toHaveBeenCalledOnce());
    const sender = startup.createWindow.mock.calls[0]![0].webContents;
    const calls = vi.mocked(ipcMain.handle).mock.calls;
    const setup = calls.find(([name]) => name === "desktop:installCloudflare")![1];
    const publish = calls.find(([name]) => name === "desktop:startInternetShare")![1];
    for (const event of [
      { sender, senderFrame: { url: "https://remote.trycloudflare.com/" } },
      { sender: {}, senderFrame: { url: startup.webUrl } },
    ]) {
      await expect(setup(event as IpcMainInvokeEvent)).rejects.toThrow(/local OpenTabletop/);
      await expect(publish(event as IpcMainInvokeEvent, { provider: "cloudflare" })).rejects.toThrow(/local OpenTabletop/);
    }
    const local = { sender, senderFrame: { url: startup.webUrl } } as IpcMainInvokeEvent;
    await expect(publish(local, { provider: "other" })).rejects.toThrow(/Unknown sharing/);
    expect(install).not.toHaveBeenCalled();
    await setup(local);
    expect(install).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
    await publish(local, { provider: "cloudflare" });
    expect(start).toHaveBeenCalledOnce();
    expect(install).toHaveBeenCalledOnce();
  });

  it("copies only the current relay invitation and never retains an earlier seat's code", async () => {
    const { clipboard, ipcMain } = await import("electron");
    const { RelayTunnelSession } = await import("./tunnel-client.js");
    const relayBaseUrl = "https://relay.example.test";
    const publicUrl = relayBaseUrl + "/t/tbl_invite_test_publication";
    const status = { state: "connected" as const, relayBaseUrl, publicUrl };
    vi.spyOn(RelayTunnelSession.prototype, "start").mockResolvedValue(status);
    vi.spyOn(RelayTunnelSession.prototype, "status").mockReturnValue(status);
    await import("./main.js");
    await vi.waitFor(() => expect(startup.loadURL).toHaveBeenCalledOnce());
    const sender = startup.createWindow.mock.calls[0]![0].webContents;
    const local = { sender, senderFrame: { url: startup.webUrl } } as IpcMainInvokeEvent;
    const calls = vi.mocked(ipcMain.handle).mock.calls;
    const publish = calls.find(([name]) => name === "desktop:startInternetShare")![1];
    const copy = calls.find(([name]) => name === "desktop:copyInviteLink")![1];
    expect(copy(local, "oti_first")).toBe("");
    const started = await publish(local, { inviteToken: "oti_stale" });
    expect(JSON.stringify(started)).not.toContain("oti_stale");
    expect(copy(local, "oti_first")).toBe(publicUrl + "/join?invite=oti_first");
    expect(copy(local, "oti_next")).toBe(publicUrl + "/join?invite=oti_next");
    expect(copy(local, "")).toBe(publicUrl);
    expect(copy(local)).toBe(publicUrl);
    expect(() => copy(local, "oti_next&redirect=other")).toThrow("Invalid invitation");
    expect(() => copy({ ...local, sender: {} } as IpcMainInvokeEvent, "oti_next")).toThrow(/local OpenTabletop/);
    expect(vi.mocked(clipboard.writeText).mock.calls).toEqual([
      [publicUrl + "/join?invite=oti_first"], [publicUrl + "/join?invite=oti_next"], [publicUrl], [publicUrl]
    ]);
  });

  it("shows the replacement window when macOS activates the running host after its last window closes", async () => {
    await import("./main.js");
    await vi.waitFor(() => expect(startup.loadURL).toHaveBeenCalledOnce());
    const activate = startup.onApp.mock.calls.find(([name]) => name === "activate")![1];
    const first = startup.createWindow.mock.calls[0]![0];
    first.emit("ready-to-show");
    expect(first.show).toHaveBeenCalledOnce();
    first.emit("closed");
    activate();
    activate();

    expect(startup.createWindow).toHaveBeenCalledTimes(2);
    expect(startup.loadURL.mock.calls).toEqual([[startup.webUrl], [startup.webUrl]]);
    expect(startup.onWebBind).toHaveBeenCalledOnce();
    expect(startup.startApi).toHaveBeenCalledOnce();
    const reopened = startup.createWindow.mock.calls[1]![0];
    expect(reopened.show).not.toHaveBeenCalled();
    reopened.emit("ready-to-show");
    expect(reopened.show).toHaveBeenCalledOnce();
    expect(first.show).toHaveBeenCalledOnce();
  });

  it("remembers the exact web origin when the same profile starts again", async () => {
    await import("./main.js");
    await vi.waitFor(() => expect(startup.loadURL).toHaveBeenCalledTimes(1));
    expect(startup.startApi).toHaveBeenCalledWith(expect.objectContaining({ requireExistingSqlite: false }));
    expect(existsSync(join(startup.profile, "desktop-table"))).toBe(true);
    vi.resetModules();
    await import("./main.js");
    await vi.waitFor(() => expect(startup.loadURL).toHaveBeenCalledTimes(2));
    expect(startup.startApi).toHaveBeenLastCalledWith(expect.objectContaining({ requireExistingSqlite: true }));
    expect(startup.onWebBind.mock.calls).toEqual([[0], [43127]]);
    expect(startup.loadURL.mock.calls).toEqual([[startup.webUrl], [startup.webUrl]]);
    expect(startup.showMessageBox).not.toHaveBeenCalled();
  });

  it.each(["missing", "empty"])("protects a legacy desktop profile before opening a window when its database is %s", async kind => {
    const data = join(startup.profile, "data");
    const db = join(data, "opentabletop.sqlite");
    const backups = join(data, "backups");
    const pair = join(backups, "opentabletop-2026-10-29T07-15-30-126Z.sqlite");
    mkdirSync(backups, { recursive: true });
    if (kind === "empty") writeFileSync(db, ""); // No markers or backups on this older installation.
    else writeFileSync(pair, "last recovery point");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    startup.startApi.mockRejectedValueOnce(new Error("Incomplete table folder. Restore the database."));

    await import("./main.js");
    await vi.waitFor(() => expect(startup.exit).toHaveBeenCalledWith(1));
    expect(startup.startApi).toHaveBeenCalledWith(expect.objectContaining({ requireExistingSqlite: true }));
    expect(startup.showErrorBox).toHaveBeenCalledWith(expect.stringContaining("reopen"), expect.stringContaining("restore"));
    expect(startup.createWindow).not.toHaveBeenCalled();
    expect(startup.closeWeb).toHaveBeenCalledOnce();
    expect(existsSync(join(startup.profile, "desktop-table"))).toBe(false);
    expect(existsSync(join(startup.profile, "desktop-table-starting"))).toBe(false);
    if (kind === "empty") expect(statSync(db).size).toBe(0);
    else {
      expect(existsSync(db)).toBe(false);
      expect(readFileSync(pair, "utf8")).toBe("last recovery point");
    }
  });

  it.each(["intact", "recovering"])("marks a legacy profile only after the API opens its %s database", async state => {
    const { desktopDataPaths, shutdownDesktopResources } = await import("./desktop-runtime.js");
    const { startDesktopHost } = await import("./local-host.js");
    const paths = desktopDataPaths(startup.profile);
    const backups = join(paths.dataDir, "backups");
    mkdirSync(backups, { recursive: true });
    if (state === "intact") writeFileSync(paths.sqlitePath, "existing table");
    else writeFileSync(join(backups, "opentabletop-2026-10-29T07-15-30-126Z.sqlite"), "recovery point");
    startup.startApi.mockImplementationOnce(async (options: ApiRuntimeOptions) => {
      expect(options.requireExistingSqlite).toBe(true);
      expect(existsSync(join(paths.root, "desktop-table"))).toBe(false);
      // During a restore the live file can be absent until the store handles its journal.
      if (state === "recovering") writeFileSync(paths.sqlitePath, "restored by SQLite");
      return { url: startup.apiUrl, close: startup.closeApi };
    });
    const host = await startDesktopHost(paths, join(startup.profile, "web"), async () => false);
    expect(host).toBeDefined();
    await shutdownDesktopResources(host!);
    expect(readFileSync(paths.sqlitePath, "utf8")).toBe(state === "intact" ? "existing table" : "restored by SQLite");
    expect(existsSync(join(paths.root, "desktop-table"))).toBe(true);
  });

  it("resumes a known interrupted first start even when it left an empty database", async () => {
    const { desktopDataPaths, shutdownDesktopResources } = await import("./desktop-runtime.js");
    const { startDesktopHost } = await import("./local-host.js");
    const paths = desktopDataPaths(startup.profile);
    const backups = join(paths.dataDir, "backups");
    mkdirSync(backups, { recursive: true });
    writeFileSync(join(backups, "unrelated.sqlite"), "other file");
    const start = () => startDesktopHost(paths, join(startup.profile, "web"), async () => false);
    startup.startApi.mockImplementationOnce(async () => {
      writeFileSync(paths.sqlitePath, "");
      throw new Error("First start interrupted");
    });
    await expect(start()).rejects.toThrow("First start interrupted");
    expect(existsSync(join(paths.root, "desktop-table"))).toBe(false);
    expect(existsSync(join(paths.root, "desktop-table-starting"))).toBe(true);
    const host = await start();
    expect(host).toBeDefined();
    await shutdownDesktopResources(host!);
    expect(startup.startApi).toHaveBeenNthCalledWith(1, expect.objectContaining({ requireExistingSqlite: false }));
    expect(startup.startApi).toHaveBeenNthCalledWith(2, expect.objectContaining({ requireExistingSqlite: false }));
    expect(readdirSync(backups)).toEqual(["unrelated.sqlite"]);
    expect(existsSync(join(paths.root, "desktop-table-starting"))).toBe(false);
    expect(existsSync(join(paths.root, "desktop-table"))).toBe(true);
  });

  it("releases both listeners when the profile marker cannot be completed", async () => {
    const { desktopDataPaths } = await import("./desktop-runtime.js");
    const { startDesktopHost } = await import("./local-host.js");
    const paths = desktopDataPaths(startup.profile);
    startup.startApi.mockImplementationOnce(async () => {
      rmSync(join(paths.root, "desktop-table-starting"));
      return { url: startup.apiUrl, close: startup.closeApi };
    });
    await expect(startDesktopHost(paths, join(paths.root, "web"), async () => false)).rejects.toMatchObject({ code: "ENOENT" });
    expect(startup.closeWeb).toHaveBeenCalledOnce();
    expect(startup.closeApi).toHaveBeenCalledOnce();
    expect(startup.webOptions?.apiBaseUrl).toBeUndefined();
  });

  it("closes the unclaimed listener when another first launch saves its port", async () => {
    const path = join(startup.profile, "desktop-web-port");
    startup.onWebBind.mockImplementationOnce(() => writeFileSync(path, "43127\n"));
    await import("./main.js");
    await vi.waitFor(() => expect(startup.loadURL).toHaveBeenCalledTimes(1));
    expect(startup.onWebBind.mock.calls).toEqual([[0], [43127]]);
    expect(startup.closeWeb).toHaveBeenCalledOnce();
    expect(startup.events).toEqual(["web", "web", "api", "window", "load"]);
  });

  it.each([false, true])("never assigns a new origin to a completed profile with no port file (restore %s)", async restore => {
    const path = join(startup.profile, "desktop-web-port");
    writeFileSync(join(startup.profile, "desktop-table"), "OpenTabletop desktop table 1\n");
    if (restore) startup.showMessageBox.mockImplementationOnce(async () => {
      writeFileSync(path, "43127\n");
      return { response: 0 };
    });
    await import("./main.js");
    await vi.waitFor(() => expect(restore ? startup.loadURL : startup.quit).toHaveBeenCalledOnce());
    expect(startup.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({
      detail: expect.stringMatching(/desktop-web-port.*backup.*private notes/),
      buttons: ["Try again", "Quit"],
    }));
    expect(startup.onWebBind.mock.calls).toEqual(restore ? [[43127]] : []);
    expect(startup.startApi).toHaveBeenCalledTimes(restore ? 1 : 0);
    expect(existsSync(path)).toBe(restore);
  });

  it("only retries the saved address after explicit confirmation", async () => {
    writeFileSync(join(startup.profile, "desktop-web-port"), "43127\n");
    startup.onWebBind.mockImplementationOnce(() => {
      throw Object.assign(new Error("busy"), { code: "EADDRINUSE" });
    });
    startup.showMessageBox.mockResolvedValueOnce({ response: 0 });
    await import("./main.js");
    await vi.waitFor(() => expect(startup.loadURL).toHaveBeenCalledTimes(1));
    expect(startup.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({
      detail: expect.stringContaining("127.0.0.1:43127"),
      buttons: ["Try again", "Quit"],
      cancelId: 1,
    }));
    expect(startup.onWebBind.mock.calls).toEqual([[43127], [43127]]);
    expect(startup.events).toEqual(["web", "web", "api", "window", "load"]);
  });

  it.each(["", "0", "80", "1023", "65536", "0xabcd", "43127bad", "4e4"])("leaves an invalid stored port %j untouched and lets the user quit", async (value) => {
    const path = join(startup.profile, "desktop-web-port");
    writeFileSync(path, value);
    await import("./main.js");
    await vi.waitFor(() => expect(startup.quit).toHaveBeenCalledOnce());
    expect(startup.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.stringContaining("desktop-web-port") }));
    expect(startup.events).toEqual([]);
    expect(readFileSync(path, "utf8")).toBe(value);
  });

  it("closes both runtimes if the desktop quits during API startup", async () => {
    startup.startApi.mockImplementationOnce(async () => {
      const beforeQuit = startup.onApp.mock.calls.find(([name]) => name === "before-quit")![1];
      beforeQuit({ preventDefault: vi.fn() });
      return { url: startup.apiUrl, close: startup.closeApi };
    });

    await import("./main.js");
    await vi.waitFor(() => expect(startup.closeApi).toHaveBeenCalledOnce());
    expect(startup.closeWeb).toHaveBeenCalledOnce();
    expect(startup.createWindow).not.toHaveBeenCalled();
    expect(startup.quit).toHaveBeenCalledOnce();
  });

  it.each([false, true])("closes the bound web server when API startup fails (close failure %s)", async (closeFails) => {
    vi.stubEnv("OTTE_WEB_ORIGIN", "");
    vi.stubEnv("OTTE_CORS_ALLOWED_ORIGINS", "");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    startup.startApi.mockRejectedValueOnce(new Error("API startup fixture failure"));
    if (closeFails) startup.closeWeb.mockRejectedValueOnce(new Error("web close fixture failure"));

    await import("./main.js");
    await vi.waitFor(() => expect(startup.exit).toHaveBeenCalledWith(1));

    expect(startup.closeWeb).toHaveBeenCalledTimes(1);
    expect(startup.closeApi).not.toHaveBeenCalled();
    expect(startup.createWindow).not.toHaveBeenCalled();
    expect(startup.loadURL).not.toHaveBeenCalled();
    const log = readFileSync(join(startup.profile, "logs", "startup-error.log"), "utf8");
    expect(log).toContain("API startup fixture failure");
    if (closeFails) expect(log).toContain("Shutdown failures:\n- web: web close fixture failure");
  });
});
