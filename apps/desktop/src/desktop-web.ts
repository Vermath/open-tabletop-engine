import { readdir, readFile, writeFile } from "node:fs/promises";
import { startWebStaticRuntime, type WebStaticRuntime, type WebStaticRuntimeOptions } from "@open-tabletop/web/static-runtime";
import { joinDesktopPath } from "./desktop-runtime.js";

type Retry = (detail: string) => Promise<boolean>;

// Electron keys browser storage by origin, including the port. Bind the saved
// address ourselves before trusting it. Never load another listener or silently
// rotate the address, either of which would break the profile's local storage.
export async function startDesktopWeb(
  profile: string,
  options: WebStaticRuntimeOptions,
  retry: Retry,
): Promise<WebStaticRuntime | undefined> {
  const path = joinDesktopPath(profile, "desktop-web-port");
  options.host = "127.0.0.1";
  for (;;) {
    const saved = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    const port = saved === undefined ? 0 : Number(saved.trim());
    // Older profiles need their first stable address. A completed desktop
    // profile already had one, so a missing file needs the same care as a damaged one.
    const needsPortRestore = saved === undefined
      ? (await readdir(profile)).includes("desktop-table")
      : !/^[1-9]\d{3,4}$/.test(saved.trim()) || port < 1024 || port > 65535;
    if (needsPortRestore) {
      if (await retry(`Restore ${path} from a backup of this profile, then choose Try again. Changing the original port can hide your private notes, drafts and settings.`)) continue;
      return undefined;
    }

    // Keep the same options object. The API address is assigned after the web
    // server binds so cookie authentication trusts the exact renderer origin.
    options.port = port;
    let web: WebStaticRuntime;
    try {
      web = await startWebStaticRuntime(options);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!port || (code !== "EADDRINUSE" && code !== "EACCES")) throw error;
      if (await retry(`Your private notes and settings use 127.0.0.1:${port}. Close any other copy of OpenTabletop or free this port, then try again.`)) continue;
      return undefined;
    }
    if (port) return web;
    try {
      await writeFile(path, `${web.port}\n`, { flag: "wx", mode: 0o600, flush: true });
      return web;
    } catch (error) {
      await web.close();
      // A simultaneous first launch won the race. Use only its saved address.
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}
