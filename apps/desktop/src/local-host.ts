import { randomBytes } from "node:crypto";
import { mkdir, readdir, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startApiRuntime, type ApiRuntime } from "@open-tabletop/api/runtime";
import type { WebStaticRuntime, WebStaticRuntimeOptions } from "@open-tabletop/web/static-runtime";
import { desktopRuntimeEnv, ensureDesktopAssetSigningSecret, shutdownDesktopResources, type DesktopDataPaths } from "./desktop-runtime.js";
import { startDesktopWeb } from "./desktop-web.js";

type Retry = (detail: string) => Promise<boolean>;
interface HostProfile {
  requireExistingSqlite?: boolean;
  markStarted?(): Promise<void>;
}

// Match SQLite's managed backup names, including those from older versions
// that predate the stable web port and completion marker.
async function hasManagedBackup(paths: DesktopDataPaths) {
  try {
    const names = await readdir(join(paths.dataDir, "backups"));
    return names.some(name => /^opentabletop-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.sqlite$/.test(name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return false;
  }
}

async function desktopProfile(paths: DesktopDataPaths): Promise<HostProfile> {
  const files = await readdir(paths.root);
  if (files.includes("desktop-table")) return { requireExistingSqlite: true };
  const starting = files.includes("desktop-table-starting");
  const database = await stat(paths.sqlitePath).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  // Only a known interrupted first start can resume an empty database. Let
  // SQLite recover any interrupted restore before checking the live file.
  const requireExistingSqlite = (!!database && (!starting || database.size > 0)) || await hasManagedBackup(paths);
  const marker = join(paths.root, "desktop-table");
  const pending = join(paths.root, "desktop-table-starting");
  const mark = (path: string) => writeFile(path, "OpenTabletop desktop table 1\n", { flag: "wx", mode: 0o600, flush: true });
  if (requireExistingSqlite && !starting) return { requireExistingSqlite, markStarted: () => mark(marker) };
  if (!starting) await mark(pending);
  return { requireExistingSqlite, markStarted: () => rename(pending, marker) };
}

export function startDesktopHost(paths: DesktopDataPaths, webRoot: string, retry: Retry) {
  return startLocalHost(paths, webRoot, retry, desktopProfile);
}

/** Start both loopback services for one local profile, or return undefined when the caller declines a retry. */
export async function startLocalHost(
  paths: DesktopDataPaths,
  webRoot: string,
  retry: Retry,
  options: HostProfile | ((paths: DesktopDataPaths) => Promise<HostProfile>) = {},
): Promise<{ web: WebStaticRuntime; api: ApiRuntime; relayClientSecret: string } | undefined> {
  await Promise.all([paths.dataDir, paths.uploadDir, paths.pluginDir, paths.logsDir, paths.backupsDir]
    .map((path) => mkdir(path, { recursive: true })));
  const env = desktopRuntimeEnv(paths);
  // Known only to this process and its API, and replaced on every launch.
  const relayClientSecret = randomBytes(32).toString("hex");
  env.OTTE_RELAY_CLIENT_SECRET = relayClientSecret;
  env.OTTE_ASSET_URL_SIGNING_SECRET = await ensureDesktopAssetSigningSecret(paths, env);

  // Bind first so cookie authentication trusts this profile's exact browser origin.
  const webOptions: WebStaticRuntimeOptions = { root: webRoot, tableCalls: env.OTTE_TABLE_CALLS?.trim() };
  const web = await startDesktopWeb(paths.root, webOptions, retry);
  if (!web) return undefined;
  let api: ApiRuntime | undefined;
  try {
    const profile = typeof options === "function" ? await options(paths) : options;
    if (!env.OTTE_WEB_ORIGIN?.trim()) env.OTTE_WEB_ORIGIN = web.url;
    if (!env.OTTE_PUBLIC_URL?.trim()) env.OTTE_PUBLIC_URL = web.url;
    env.OTTE_CORS_ALLOWED_ORIGINS = [...new Set([
      ...(env.OTTE_CORS_ALLOWED_ORIGINS?.split(",") ?? []).map((origin) => origin.trim()).filter(Boolean),
      web.url
    ])].join(",");
    api = await startApiRuntime({
      host: "127.0.0.1",
      port: 0,
      sqlitePath: paths.sqlitePath,
      requireExistingSqlite: profile.requireExistingSqlite,
      uploadDir: paths.uploadDir,
      pluginRoot: paths.pluginDir,
      env
    });
    await profile.markStarted?.();
    webOptions.apiBaseUrl = api.url;
    return { web, api, relayClientSecret };
  } catch (error) {
    // The caller owns neither listener until the profile is ready.
    const failures = await shutdownDesktopResources({ web, api });
    if (!failures.length) throw error;
    const message = error instanceof Error ? error.message : String(error);
    const details = failures.map(failure => `- ${failure.resource}: ${failure.message}`).join("\n");
    throw new Error(`${message}\n\nShutdown failures:\n${details}`, { cause: error });
  }
}
