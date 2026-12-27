import { mkdir, writeFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, clipboard, dialog, ipcMain, powerMonitor, shell, type IpcMainInvokeEvent } from "electron";
import type { ApiRuntime } from "@open-tabletop/api/runtime";
import type { WebStaticRuntime } from "@open-tabletop/web/static-runtime";
import { desktopDataPaths, desktopRendererUrlAllowed, shutdownDesktopResources, type DesktopDataPaths } from "./desktop-runtime.js";
import { startDesktopHost } from "./local-host.js";
import { CloudflareHelper } from "./cloudflare-helper.js";
import { CloudflareSession } from "./cloudflare-session.js";
import { RelayTunnelSession, withInviteToken } from "./tunnel-client.js";
import { relayAddressStore, relayClientProof } from "./relay-address.js";
import { beyondSignIn } from "./beyond-sign-in.js";
import { restrictTableDisplayWindow, tableDisplayWindow } from "./table-display-window.js";
import type { DesktopStatus, StartInternetShareInput } from "./desktop-api.js";

const desktopDir = dirname(fileURLToPath(import.meta.url));
const relayBaseUrl = process.env.OTTE_RELAY_URL ?? "https://share.open-tabletop.org";

if (app.commandLine.hasSwitch("user-data-dir")) {
  const userDataRoot = app.commandLine.getSwitchValue("user-data-dir");
  if (!isAbsolute(userDataRoot)) throw new Error("--user-data-dir must specify an absolute directory path");
  mkdirSync(userDataRoot, { recursive: true });
  app.setPath("userData", userDataRoot);
}

let paths: DesktopDataPaths;
let apiRuntime: ApiRuntime | undefined;
let webRuntime: WebStaticRuntime | undefined;
let mainWindow: BrowserWindow | undefined;
let shareSession: RelayTunnelSession | CloudflareSession | undefined;
let cloudflare: CloudflareHelper;
let shareStartPromise: Promise<unknown> | undefined;
let shutdownStarted = false;
let relayClientSecret = "";

async function main(): Promise<void> {
  await app.whenReady();
  paths = desktopDataPaths(app.getPath("userData"));
  const host = await startDesktopHost(paths, resolveWebRoot(), async (detail) => {
    const { response } = await dialog.showMessageBox({
      type: "warning",
      title: "OpenTabletop",
      message: "This profile’s local address is unavailable",
      detail,
      buttons: ["Try again", "Quit"],
      defaultId: 0,
      cancelId: 1,
    });
    return response === 0;
  });
  if (!host) {
    app.quit();
    return;
  }
  if (shutdownStarted) {
    await shutdownDesktopResources(host);
    return;
  }
  webRuntime = host.web;
  apiRuntime = host.api;
  relayClientSecret = host.relayClientSecret;
  // A sleeping computer keeps a dead socket. Check as soon as it wakes.
  powerMonitor.on("resume", () => shareSession?.checkConnection());
  cloudflare = new CloudflareHelper(paths.root);
  registerIpcHandlers();
  mainWindow = createMainWindow();
  await mainWindow.loadURL(webRuntime.url);
}

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1360,
    height: 920,
    minWidth: 1024,
    minHeight: 720,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: join(desktopDir, "preload.js")
    }
  });
  window.once("ready-to-show", () => {
    if (mainWindow === window && !shutdownStarted) window.show();
  });
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = undefined;
  });
  window.webContents.setWindowOpenHandler((request) => {
    const display = webRuntime && tableDisplayWindow(request, window.webContents.getURL(), webRuntime.url);
    if (display) return display;
    if (/^https?:/i.test(request.url)) void shell.openExternal(request.url);
    return { action: "deny" };
  });
  window.webContents.on("did-create-window", restrictTableDisplayWindow);
  window.webContents.on("will-navigate", (event, url) => {
    if (webRuntime && desktopRendererUrlAllowed(url, webRuntime.url)) return;
    event.preventDefault();
    if (/^https?:/i.test(url)) void shell.openExternal(url);
  });
  return window;
}

function registerIpcHandlers(): void {
  ipcMain.handle("desktop:getStatus", (event) => {
    assertTrustedRenderer(event);
    return desktopStatus();
  });
  ipcMain.handle("desktop:installCloudflare", async event => {
    assertTrustedRenderer(event);
    if (shutdownStarted) throw new Error("OpenTabletop is closing");
    await cloudflare.install();
    return desktopStatus();
  });
  ipcMain.handle("desktop:startInternetShare", async (event, input?: StartInternetShareInput) => {
    assertTrustedRenderer(event);
    if (shutdownStarted || !webRuntime) throw new Error("Desktop web runtime is not ready");
    const current = shareSession?.status().state;
    if (current === "connected" || current === "reconnecting") return desktopStatus();
    if (shareStartPromise) {
      await shareStartPromise;
      return desktopStatus();
    }
    if (input?.provider !== undefined && input.provider !== "cloudflare") throw new Error("Unknown sharing method");
    const session = input?.provider === "cloudflare"
      ? new CloudflareSession(webRuntime.url, cloudflare)
      : createShareSession(webRuntime.url);
    shareSession = session;
    const starting = session.start();
    shareStartPromise = starting;
    try {
      await starting;
      return desktopStatus();
    } finally {
      if (shareStartPromise === starting) shareStartPromise = undefined;
    }
  });
  ipcMain.handle("desktop:stopInternetShare", async (event) => {
    assertTrustedRenderer(event);
    const session = shareSession;
    const starting = shareStartPromise;
    await session?.stop();
    await starting?.catch(() => undefined);
    if (shareSession === session) shareSession = undefined;
    if (shareStartPromise === starting) shareStartPromise = undefined;
    return desktopStatus();
  });
  ipcMain.handle("desktop:retireShareAddress", async (event) => {
    assertTrustedRenderer(event);
    if (shutdownStarted || !webRuntime) throw new Error("Desktop web runtime is not ready");
    if (shareSession instanceof CloudflareSession) {
      if (shareSession.status().state !== "error") throw new Error("Stop Cloudflare before replacing a relay link");
      shareSession = undefined;
    }
    const session = shareSession ?? createShareSession(webRuntime.url);
    await session.retireAddress();
    if (shareSession === session) shareSession = undefined;
    return desktopStatus();
  });
  ipcMain.handle("desktop:copyInviteLink", (event, inviteToken?: string) => {
    assertTrustedRenderer(event);
    const current = shareSession?.status();
    if (!current?.publicUrl || (current.state !== "connected" &&
      !(shareSession instanceof RelayTunnelSession && current.state === "reconnecting"))) return "";
    // Only the session owns the verified address. Never retain a one-time
    // invite across users, campaign switches, revocation or a later copy.
    const link = withInviteToken(current.publicUrl, inviteToken);
    clipboard.writeText(link);
    return link;
  });
  ipcMain.handle("desktop:openDataFolder", async (event) => {
    assertTrustedRenderer(event);
    await shell.openPath(paths.root);
    return paths.root;
  });
  ipcMain.handle("desktop:exportLogs", async (event) => {
    assertTrustedRenderer(event);
    const exportPath = join(paths.backupsDir, `desktop-diagnostics-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    const { relay, ...status } = desktopStatus();
    // Do not export either invitation tokens or private table addresses.
    await writeFile(exportPath, JSON.stringify({
      exportedAt: new Date().toISOString(),
      status: { ...status, relay: { state: relay.state, provider: relay.provider ?? "relay", since: relay.since } }
    }, null, 2));
    shell.showItemInFolder(exportPath);
    return exportPath;
  });
  ipcMain.handle("desktop:signInToBeyond", (event) => {
    assertTrustedRenderer(event);
    return beyondSignIn(mainWindow!);
  });
}

function createShareSession(localWebBaseUrl: string): RelayTunnelSession {
  return new RelayTunnelSession({
    relayBaseUrl,
    localWebBaseUrl,
    addressStore: relayAddressStore(paths.root, relayBaseUrl),
    clientProof: relayClientProof(relayClientSecret),
    log: (message) => console.warn(`[desktop-relay] ${message}`)
  });
}

function assertTrustedRenderer(event: IpcMainInvokeEvent): void {
  const senderUrl = event.senderFrame?.url ?? "";
  if (!webRuntime || event.sender !== mainWindow?.webContents || !desktopRendererUrlAllowed(senderUrl, webRuntime.url)) {
    throw new Error("Desktop API is only available to the local OpenTabletop renderer");
  }
}

function desktopStatus(): DesktopStatus {
  return {
    apiUrl: apiRuntime?.url,
    webUrl: webRuntime?.url,
    dataRoot: paths.root,
    uploadDir: paths.uploadDir,
    logsDir: paths.logsDir,
    cloudflare: cloudflare.status(),
    relay: shareSession?.status() ?? { state: "stopped", relayBaseUrl }
  };
}

function resolveWebRoot(): string {
  if (app.isPackaged) return join(process.resourcesPath, "web");
  return fileURLToPath(new URL("../../web/dist/", import.meta.url));
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (!mainWindow && webRuntime && apiRuntime && !shutdownStarted) {
    mainWindow = createMainWindow();
    void mainWindow.loadURL(webRuntime.url);
  }
});

app.on("before-quit", (event) => {
  if (shutdownStarted) return;
  event.preventDefault();
  shutdownStarted = true;
  void shutdownDesktopResources({ relay: shareSession, web: webRuntime, api: apiRuntime })
    .then((failures) => {
      for (const failure of failures) console.error(`Failed to close desktop ${failure.resource} runtime: ${failure.message}`);
    })
    .finally(() => app.quit());
});

main().catch(async (error) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  const shutdownFailures = await shutdownDesktopResources({ relay: shareSession, web: webRuntime, api: apiRuntime });
  const crashPath = join(app.getPath("userData"), "logs", "startup-error.log");
  await mkdir(dirname(crashPath), { recursive: true });
  const shutdownDetails = shutdownFailures.length > 0 ? `\n\nShutdown failures:\n${shutdownFailures.map((failure) => `- ${failure.resource}: ${failure.message}`).join("\n")}` : "";
  await writeFile(crashPath, `${message}${shutdownDetails}`);
  console.error(message);
  if (error instanceof Error && error.message.startsWith("Incomplete table folder.")) {
    dialog.showErrorBox("OpenTabletop could not reopen this table",
      `The database is missing or empty. Keep this profile intact and restore the complete table from a backup before reopening.\n\n${paths.sqlitePath}`);
  }
  app.exit(1);
});
