import { randomUUID } from "node:crypto";
import { BrowserWindow, session, type WebPreferences } from "electron";
import { beyondSignInWorks } from "@open-tabletop/api/runtime";
import type { BeyondSignIn } from "./desktop-api.js";

const signInPage = "https://www.dndbeyond.com/login";
const cookieName = "CobaltSession";
const beyondHost = /^\.?(?:www\.)?dndbeyond\.com$/;
const webPreferences: WebPreferences = { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: undefined };

/** The window has no address bar, so its title always says which site is asking for a password. */
function guard(window: BrowserWindow) {
  const contents = window.webContents;
  const secure = (event: { preventDefault(): void }, url: string) => { if (!url.startsWith("https://")) event.preventDefault(); };
  window.setMenu(null);
  window.on("page-title-updated", (event) => event.preventDefault());
  contents.on("did-navigate", (_event, url) => window.setTitle(`${URL.parse(url)?.host || "D&D Beyond"} – OpenTabletop sign-in`));
  contents.on("will-navigate", secure);
  contents.on("will-redirect", secure);
  // Some sign-ins open a second window. It stays in the same throwaway session.
  contents.setWindowOpenHandler(({ url }) => url.startsWith("https://") || url === "about:blank"
    ? { action: "allow", overrideBrowserWindowOptions: { parent: window, width: 520, height: 720, autoHideMenuBar: true, webPreferences } }
    : { action: "deny" });
  contents.on("did-create-window", guard);
}

/**
 * Lets the GM sign in on D&D Beyond's own page and hands back the cookie that the copy needs.
 * The window can't reach the app, and everything it stored is dropped when it closes.
 */
async function signIn(parent: BrowserWindow): Promise<BeyondSignIn> {
  // Without "persist:" the session stays in memory.
  const visit = session.fromPartition(`beyond-sign-in-${randomUUID()}`);
  visit.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  visit.on("will-download", (event) => event.preventDefault());
  const window = new BrowserWindow({
    parent, width: 960, height: 820, title: "D&D Beyond – OpenTabletop sign-in", autoHideMenuBar: true,
    webPreferences: { ...webPreferences, session: visit },
  });
  guard(window);
  try {
    return await new Promise<BeyondSignIn>((resolve) => {
      const tried = new Set<string>();
      visit.cookies.on("changed", (_event, cookie, _cause, removed) => {
        if (removed || cookie.name !== cookieName || !cookie.domain || !beyondHost.test(cookie.domain) || !cookie.value || tried.has(cookie.value)) return;
        tried.add(cookie.value);
        // A visitor who hasn't signed in may get this cookie as well, so D&D Beyond has the last word.
        void beyondSignInWorks(cookie.value).then((works) => { if (works) resolve({ cookie: cookie.value }); });
      });
      window.on("closed", () => resolve({}));
      window.webContents.on("did-fail-load", (_event, code, _description, _url, mainFrame) => {
        // -3 is a page that another one replaced.
        if (mainFrame && code !== -3) resolve({ problem: "D&D Beyond’s sign-in page didn’t open. Check your internet connection and try again." });
      });
      void window.loadURL(signInPage).catch(() => undefined);
    });
  } finally {
    if (!window.isDestroyed()) window.destroy();
    await Promise.all([visit.clearStorageData(), visit.clearCache()]).catch(() => undefined);
  }
}

let open: Promise<BeyondSignIn> | undefined;

/** One sign-in at a time. Asking again while the window is open waits for the same one. */
export function beyondSignIn(parent: BrowserWindow): Promise<BeyondSignIn> {
  return open ??= signIn(parent).finally(() => { open = undefined; });
}
