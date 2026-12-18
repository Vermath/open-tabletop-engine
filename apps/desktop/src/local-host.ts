import { mkdir } from "node:fs/promises";
import { startApiRuntime, type ApiRuntime } from "@open-tabletop/api/runtime";
import type { WebStaticRuntime, WebStaticRuntimeOptions } from "@open-tabletop/web/static-runtime";
import { desktopRuntimeEnv, ensureDesktopAssetSigningSecret, shutdownDesktopResources, type DesktopDataPaths } from "./desktop-runtime.js";
import { startDesktopWeb } from "./desktop-web.js";

/** Start both loopback services for one local profile, or return undefined when the caller declines a retry. */
export async function startLocalHost(
  paths: DesktopDataPaths,
  webRoot: string,
  retry: (detail: string) => Promise<boolean>,
  options: { requireExistingSqlite?: boolean } = {},
): Promise<{ web: WebStaticRuntime; api: ApiRuntime } | undefined> {
  await Promise.all([paths.dataDir, paths.uploadDir, paths.pluginDir, paths.logsDir, paths.backupsDir]
    .map((path) => mkdir(path, { recursive: true })));
  const env = desktopRuntimeEnv(paths);
  env.OTTE_ASSET_URL_SIGNING_SECRET = await ensureDesktopAssetSigningSecret(paths, env);

  // Bind first so cookie authentication trusts this profile's exact browser origin.
  const webOptions: WebStaticRuntimeOptions = { root: webRoot, tableCalls: env.OTTE_TABLE_CALLS?.trim() };
  const web = await startDesktopWeb(paths.root, webOptions, retry);
  if (!web) return undefined;
  try {
    if (!env.OTTE_WEB_ORIGIN?.trim()) env.OTTE_WEB_ORIGIN = web.url;
    if (!env.OTTE_PUBLIC_URL?.trim()) env.OTTE_PUBLIC_URL = web.url;
    env.OTTE_CORS_ALLOWED_ORIGINS = [...new Set([
      ...(env.OTTE_CORS_ALLOWED_ORIGINS?.split(",") ?? []).map((origin) => origin.trim()).filter(Boolean),
      web.url
    ])].join(",");
    const api = await startApiRuntime({
      host: "127.0.0.1",
      port: 0,
      sqlitePath: paths.sqlitePath,
      requireExistingSqlite: options.requireExistingSqlite,
      uploadDir: paths.uploadDir,
      pluginRoot: paths.pluginDir,
      env
    });
    webOptions.apiBaseUrl = api.url;
    return { web, api };
  } catch (error) {
    // Neither caller owns the listener until both services have started.
    const [failure] = await shutdownDesktopResources({ web });
    if (!failure) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}\n\nShutdown failures:\n- web: ${failure.message}`, { cause: error });
  }
}
