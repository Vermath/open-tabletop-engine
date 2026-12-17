import type { BrowserWindow, HandlerDetails, WindowOpenHandlerResponse } from "electron";
import { desktopRendererUrlAllowed } from "./desktop-runtime.js";

/** Only this query on the local renderer may create a second app window. */
export function tableDisplayWindow(
  request: Pick<HandlerDetails, "url" | "postBody">,
  openerUrl: string,
  runtimeUrl: string,
): WindowOpenHandlerResponse | undefined {
  if (request.postBody || !desktopRendererUrlAllowed(openerUrl, runtimeUrl) ||
    request.url !== new URL("/?table-display", runtimeUrl).href) return;
  return {
    action: "allow",
    outlivesOpener: false,
    overrideBrowserWindowOptions: {
      width: 1120,
      height: 720,
      autoHideMenuBar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: undefined },
    },
  };
}

export function restrictTableDisplayWindow(child: BrowserWindow) {
  child.setMenu(null);
  child.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  child.webContents.on("will-navigate", (event) => event.preventDefault());
  child.webContents.on("will-redirect", (event) => event.preventDefault());
}
