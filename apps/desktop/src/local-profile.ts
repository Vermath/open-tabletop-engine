import { mkdir, readFile, readdir, realpath, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, posix, relative, resolve, sep, win32 } from "node:path";
import { parseArgs } from "node:util";
import { desktopDataPaths } from "./desktop-runtime.js";

export const localTableHelp = "pnpm table [--data-dir <absolute path>]\nStart a private table on this computer. The default folder is ~/.opentabletop/table.";

export function localTableDirectory(args: string[], platform = process.platform) {
  const { values } = parseArgs({ args, options: { "data-dir": { type: "string" }, help: { type: "boolean", short: "h" } } });
  if (values.help) return;
  const paths = platform === "win32" ? win32 : posix;
  const path = values["data-dir"] ?? paths.join(homedir(), ".opentabletop", "table");
  if (!paths.isAbsolute(path)) throw new Error("--data-dir needs an absolute path to a local table folder.");
  // A single leading slash on Windows resolves against the checkout's current drive.
  if (platform === "win32" && paths.parse(path).root.length === 1) {
    throw new Error("--data-dir needs an absolute path with a drive letter or a full UNC path on Windows.");
  }
  const root = paths.resolve(path);
  if (paths.resolve(desktopDataPaths(root).root) !== root) throw new Error("Choose a table path without literal backslashes.");
  return root;
}

const profileVersion = "OpenTabletop local table 1\n";

// A new profile may have several missing directories below a symlink or junction.
// Resolve the existing part without creating any of those directories.
async function resolveExistingParent(path: string): Promise<string> {
  const target = resolve(path);
  let current = target;
  for (;;) {
    try {
      return join(await realpath(current), relative(current, target));
    } catch (error) {
      const parent = dirname(current);
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || parent === current) throw error;
      current = parent;
    }
  }
}

function containsPath(directory: string, target: string): boolean {
  const child = relative(directory, target);
  return !isAbsolute(child) && child !== ".." && !child.startsWith(".." + sep);
}

/** Check before building as well as before writing. Vite clears its outputs
 * and copies public assets into each one. */
export async function checkTableLocation(root: string, webRoot: string) {
  const resolvedRoot = await resolveExistingParent(root);
  const web = dirname(resolve(webRoot));
  const webFolders = ["public", "dist", ".sample-dist", ".perf-dist"];
  for (const directory of [webRoot, ...webFolders.map(name => join(web, name))]) {
    if (containsPath(directory, root) || containsPath(await resolveExistingParent(directory), resolvedRoot)) {
      throw new Error("Choose a private --data-dir outside the generated web and public assets folders.");
    }
  }
}

/** Never initialize a fresh database over an unrelated or incomplete profile. */
export async function openLocalProfile(root: string, webRoot: string) {
  await checkTableLocation(root, webRoot);
  const paths = desktopDataPaths(root);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const marker = join(root, "local-table");
  const files = await readdir(root);
  if (!files.length) {
    await writeFile(marker, profileVersion, { flag: "wx", mode: 0o600, flush: true });
    return { paths, existing: false };
  }
  if (!files.includes("local-table") || await readFile(marker, "utf8") !== profileVersion) {
    throw new Error(`Unrecognized table folder ${root}. Choose an empty folder or a profile created by pnpm table.`);
  }
  // SQLite checks its own file after recovering any interrupted restore.
  const required = ["desktop-web-port", "data/asset-url-signing.key"];
  for (const name of required) {
    const item = await stat(join(root, name)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    if (!item?.isFile() || !item.size) {
      throw new Error(`Incomplete table folder ${root}. Restore ${name} from the same backup or start in a new empty folder.`);
    }
  }
  return { paths, existing: true };
}

/** A shell used for a deployment or demo must not redirect this private table. */
export function setLocalEnvironment(env: NodeJS.ProcessEnv) {
  for (const key of Object.keys(env)) if (/^OTTE_/i.test(key)) delete env[key];
  Object.assign(env, {
    NODE_ENV: "production",
    OTTE_PUBLIC_REGISTRATION: "false",
    // Like local Compose, this launcher is HTTP, fixed to loopback, with no
    // public listener or relay. WebKit rejects Secure cookies at http://127.0.0.1.
    OTTE_SESSION_COOKIE_SECURE: "false",
    OTTE_ALLOW_INSECURE_LOCAL_SESSION_COOKIE: "true",
  });
}
