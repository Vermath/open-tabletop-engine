import { compressAssets, offlineShell, staticImports, type BuildChunkBudgetInput } from "./web-bundle.js";
export type { BuildChunkBudgetInput } from "./web-bundle.js";
import react from "@vitejs/plugin-react";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { computeApiSourceFingerprint, findWorkspaceRoot } from "../api/src/build-fingerprint.js";
import { apiBuildFingerprintIssue, apiCompatibilityIssue, type ApiHealthIdentity } from "./src/api-compatibility.js";

const projectDir = dirname(fileURLToPath(import.meta.url));
export const devApiSourceFingerprint = computeApiSourceFingerprint(findWorkspaceRoot(projectDir));

function diceAssetCopyMatches(target: string, marker: string, expected: string): boolean {
  // The private marker and the published tree can be restored independently.
  try {
    return lstatSync(marker, { throwIfNoEntry: false })?.isFile() === true &&
      readFileSync(marker, "utf8") === expected && diceAssetFingerprint(target, "copy") === expected;
  } catch {
    // Missing files, unreadable entries and links in the generated tree are stale.
    return false;
  }
}

export function syncDiceBoxAssets(source: string, target: string, marker?: string): void {
  if (!existsSync(source)) return;
  const fingerprint = diceAssetFingerprint(source);
  if (marker) {
    if (diceAssetCopyMatches(target, marker, fingerprint)) return;
    // An interrupted copy must never leave a valid marker behind.
    rmSync(marker, { force: true });
  }
  rmSync(target, { recursive: true, force: true });
  cpSync(source, target, { recursive: true, dereference: true });
  if (marker) writeFileSync(marker, fingerprint, "utf8");
}

const diceAssetLockStaleMs = 5 * 60_000;

export interface DiceAssetLockOwner {
  token: string;
  pid: number;
  createdAt: number;
}

export function diceAssetFingerprint(source: string, tree: "source" | "copy" = "source"): string {
  const sourceRoot = tree === "source" ? realpathSync(source) : resolve(source);
  const hash = createHash("sha256");
  const visit = (path: string): void => {
    let entry = lstatSync(path);
    const relativePath = relative(sourceRoot, path).replaceAll("\\", "/") || ".";
    if (entry.isDirectory()) {
      hash.update(`directory\0${relativePath}\0`);
      for (const child of readdirSync(path).sort()) visit(resolve(path, child));
      return;
    }
    // Only links to local regular files may be materialized. The copy must
    // never depend on paths within a previous checkout or follow a link cycle.
    if (entry.isSymbolicLink() && tree === "source" && realpathSync(path).startsWith(sourceRoot + sep)) {
      entry = statSync(path);
    }
    if (!entry.isFile()) throw new Error(`Unsupported dice asset entry at ${path}`);
    hash.update(`file\0${relativePath}\0${entry.mode}\0${entry.size}\0`);
    hash.update(readFileSync(path));
    hash.update("\0");
  };
  visit(sourceRoot);
  return `v3:${hash.digest("hex")}`;
}

function processIsAlive(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export function diceAssetLockOwnerIsAbandoned(
  owner: DiceAssetLockOwner | undefined,
  observedMtimeMs: number,
  nowMs = Date.now(),
  isAlive: (pid: number) => boolean = processIsAlive
): boolean {
  const createdAt = owner?.createdAt ?? observedMtimeMs;
  return nowMs - createdAt >= diceAssetLockStaleMs || Boolean(owner && !isAlive(owner.pid));
}

function readDiceAssetLockOwner(lockPath: string): DiceAssetLockOwner | undefined {
  try {
    const value = JSON.parse(readFileSync(lockPath, "utf8")) as Partial<DiceAssetLockOwner>;
    if (typeof value.token !== "string" || !value.token || !Number.isSafeInteger(value.pid) || typeof value.createdAt !== "number") return undefined;
    return value as DiceAssetLockOwner;
  } catch {
    return undefined;
  }
}

export function reclaimAbandonedDiceAssetLock(lockPath: string, nowMs = Date.now()): boolean {
  let observed: ReturnType<typeof statSync>;
  try {
    observed = statSync(lockPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw error;
  }
  const owner = readDiceAssetLockOwner(lockPath);
  if (!diceAssetLockOwnerIsAbandoned(owner, observed.mtimeMs, nowMs)) return false;

  try {
    const current = statSync(lockPath);
    if (current.dev !== observed.dev || current.ino !== observed.ino) return false;
    unlinkSync(lockPath);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw error;
  }
}

function removeOwnedDiceAssetLock(lockPath: string, token: string): void {
  if (readDiceAssetLockOwner(lockPath)?.token !== token) return;
  try {
    unlinkSync(lockPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export async function syncDiceBoxAssetsOnce(source: string, target: string, cache: string): Promise<void> {
  if (!existsSync(source)) return;
  // Vite publishes the entire public tree, including dotfiles and live locks.
  const marker = resolve(cache, "source");
  const lockPath = resolve(cache, "copy.lock");
  const legacyLock = `${target}.lock`;
  mkdirSync(cache, { recursive: true });
  mkdirSync(dirname(target), { recursive: true });
  let lock: number | undefined;
  let lockOwner: DiceAssetLockOwner | undefined;
  for (let attempt = 0; attempt < 400 && lock === undefined; attempt += 1) {
    if (existsSync(legacyLock) && !reclaimAbandonedDiceAssetLock(legacyLock)) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 25));
      continue;
    }
    try {
      const candidate = openSync(lockPath, "wx");
      const candidateOwner = { token: randomUUID(), pid: process.pid, createdAt: Date.now() };
      try {
        writeFileSync(candidate, JSON.stringify(candidateOwner), "utf8");
      } catch (error) {
        closeSync(candidate);
        unlinkSync(lockPath);
        throw error;
      }
      lock = candidate;
      lockOwner = candidateOwner;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (reclaimAbandonedDiceAssetLock(lockPath)) continue;
      await new Promise((resolveWait) => setTimeout(resolveWait, 25));
    }
  }
  if (lock === undefined || !lockOwner) throw new Error(`Timed out waiting to synchronize dice assets at ${target}`);

  try {
    syncDiceBoxAssets(source, target, marker);
  } finally {
    closeSync(lock);
    removeOwnedDiceAssetLock(lockPath, lockOwner.token);
  }
}

function copyDiceBoxAssets(): Plugin {
  return {
    name: "copy-dice-box-assets",
    // Vitest starts one Vite server per invocation, sometimes concurrently in
    // this workspace. Tests never serve the copied runtime, so do not let
    // parallel test startup race while replacing the shared public directory.
    apply: (_config, environment) => environment.mode !== "test",
    async buildStart() {
      const source = resolve(projectDir, "node_modules/@3d-dice/dice-box-threejs/public");
      const target = resolve(projectDir, "public/assets/dice-box");
      await syncDiceBoxAssetsOnce(source, target, resolve(projectDir, ".vite/dice-box"));
    }
  };
}

// Count the boot code once, then count the complete tabletop with that same
// entry and shared dependencies. Moving a static import into App must not let
// the authenticated graph escape its existing limit.
export const ENTRY_CHUNK_BUDGET_BYTES = 390_000;
export const TABLE_CHUNK_BUDGET_BYTES = 1_600_000;

export function entryChunkBudgetFailures(chunks: BuildChunkBudgetInput[], budgetBytes = ENTRY_CHUNK_BUDGET_BYTES, tableBudget = TABLE_CHUNK_BUDGET_BYTES): string[] {
  const encoder = new TextEncoder();
  function check(files: string[], limit: number) {
    const size = staticImports(chunks, files).reduce((sum, file) => sum + encoder.encode(file.code ?? "").byteLength, 0);
    return size > limit ? [`${files.join(" + ")} initial static graph is ${size} bytes (budget ${limit})`] : [];
  }
  const entries = chunks.filter(chunk => chunk.type === "chunk" && chunk.isEntry);
  const failures = entries.flatMap(entry => check([entry.fileName], budgetBytes));
  const main = entries.find(chunk => /(?:^|[/\\])index\.html$/.test(chunk.facadeModuleId ?? ""));
  const app = chunks.find(chunk => /[/\\]src[/\\]App\.tsx$/.test(chunk.facadeModuleId ?? ""));
  if (main && app) failures.push(...check([main.fileName, app.fileName], tableBudget));
  else if (main) failures.push("The live workspace must be a separately budgeted dynamic entry.");
  return failures;
}

function enforceEntryChunkBudget(): Plugin {
  return {
    name: "enforce-entry-chunk-budget",
    writeBundle(_options, bundle) {
      const failures = entryChunkBudgetFailures(Object.values(bundle) as BuildChunkBudgetInput[]);
      if (failures.length > 0) throw new Error(`Initial web bundle budget exceeded: ${failures.join(", ")}`);
    }
  };
}

// Avoid a network request per shared icon while keeping board-only icons
// out of the sign-in and offline clients.
const entryIcons = new Set(["check", "chevron-left", "chevron-right", "dices", "key-round", "lock-keyhole", "mail", "map", "send", "shield", "user-plus", "users", "refresh-cw"]);

const notebookIcons = new Set(["arrow-left", "arrow-up-right", "download", "hard-drive", "notebook-pen", "pencil-line", "pin", "search", "trash", "upload", "x"]);

export function webManualChunk(id: string): string | undefined {
  const normalized = id.replaceAll("\\", "/");
  if (normalized.includes("/node_modules/react/") || normalized.includes("/node_modules/react-dom/")) return "react-vendor";
  const icon = /\/node_modules\/lucide-react\/dist\/esm\/icons\/([\w-]+)\.m?js$/.exec(normalized);
  if (icon) {
    if (entryIcons.has(icon[1]!)) return "entry-icons";
    return notebookIcons.has(icon[1]!) ? "notebook-icons" : "table-icons";
  }
  if (normalized.includes("/node_modules/@3d-dice/")) return "dice-runtime";
  if (normalized.includes("/node_modules/html-to-image/")) return "image-export";
  return undefined;
}

interface ChunkGraph {
  getModuleInfo(id: string): { isEntry: boolean; importers: readonly string[] } | null;
}

const webSource = resolve(projectDir, "src").replaceAll("\\", "/") + "/";
const contracts = resolve(projectDir, "../../packages/api-contracts/dist").replaceAll("\\", "/") + "/";
const tableEntry = webSource + "App.tsx";

// Group shared modules already needed at the table. Follow static parents
// only. A path to either HTML entry keeps the module available independently
// at sign-in or offline. A lazy panel alone never qualifies.
export function sharedTableChunk(id: string, graph: ChunkGraph): string | undefined {
  const path = id.replaceAll("\\", "/");
  const tableCandidate = (path.startsWith(webSource) && /\.tsx?$/.test(path)) ||
    (path.startsWith(contracts) && path.endsWith(".js"));
  if (!tableCandidate || path === tableEntry) return;
  const pending = new Set([id]);
  let table = false;
  for (const current of pending) {
    if (current.replaceAll("\\", "/") === tableEntry) {
      table = true;
      continue;
    }
    const info = graph.getModuleInfo(current);
    if (!info || info.isEntry) return;
    for (const parent of info.importers) pending.add(parent);
  }
  return table ? "table-support" : undefined;
}

const allowedHosts = Array.from(
  new Set([
    "open-tabletopweb-production.up.railway.app",
    ...(process.env.VITE_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((host) => host.trim())
      .filter(Boolean)
  ])
);

const defaultDevApiProxyTarget = "http://127.0.0.1:4000";
const apiSourceFingerprintWatchFiles = new Set([
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "tsconfig.base.json",
  "turbo.json",
  "apps/api/package.json",
  "infra/docker/api.Dockerfile",
  "infra/docker/stage-api.mjs",
]);
const apiSourceFingerprintWatchDirectories = ["apps/api/src", "packages", "plugins"] as const;
const apiSourceFingerprintIgnoredDirectories = new Set([".turbo", "artifacts", "dist", "node_modules"]);

/** Mirrors the source inputs in apps/api/src/build-fingerprint.ts. */
export function apiSourceFingerprintInputChanged(
  event: string,
  path: string,
  workspaceRoot = findWorkspaceRoot(projectDir)
): boolean {
  if (!["add", "addDir", "change", "unlink", "unlinkDir"].includes(event)) return false;
  const relativePath = relative(resolve(workspaceRoot), resolve(workspaceRoot, path)).replaceAll("\\", "/");
  if (!relativePath || relativePath === ".." || relativePath.startsWith("../")) return false;
  if (relativePath.split("/").some((segment) => apiSourceFingerprintIgnoredDirectories.has(segment))) return false;
  if (apiSourceFingerprintWatchFiles.has(relativePath)) return true;
  return apiSourceFingerprintWatchDirectories.some(
    (directory) => relativePath === directory || relativePath.startsWith(`${directory}/`)
  );
}

export function restartDevServerOnApiSourceChange(workspaceRoot = findWorkspaceRoot(projectDir)): Plugin {
  return {
    name: "restart-on-api-source-change",
    configureServer(server) {
      server.watcher.add([
        ...Array.from(apiSourceFingerprintWatchFiles, (path) => resolve(workspaceRoot, path)),
        ...apiSourceFingerprintWatchDirectories.map((path) => resolve(workspaceRoot, path)),
      ]);
      let restarting = false;
      const handleSourceChange = (event: string, path: string) => {
        if (restarting || !apiSourceFingerprintInputChanged(event, path, workspaceRoot)) return;
        restarting = true;
        server.watcher.off("all", handleSourceChange);
        server.config.logger.info("API source changed; restarting the web dev server to refresh its compatibility fingerprint.");
        void server.restart().catch((error: unknown) => {
          const detail = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`Could not restart the web dev server after an API source change: ${detail}`);
        });
      };
      server.watcher.on("all", handleSourceChange);
    }
  };
}

export function devApiProxyTarget(value = process.env.OTTE_DEV_API_URL): string {
  const candidate = value?.trim() || defaultDevApiProxyTarget;
  const parsed = new URL(candidate);
  if (!(["http:", "https:"] as string[]).includes(parsed.protocol)
    || parsed.username
    || parsed.password
    || parsed.pathname !== "/"
    || parsed.search
    || parsed.hash) {
    throw new Error("OTTE_DEV_API_URL must be an HTTP(S) origin without credentials, a path, query, or fragment.");
  }
  return parsed.origin;
}

export async function checkDevApiCompatibility(
  target: string,
  fetchHealth: typeof fetch = fetch
): Promise<void> {
  const response = await fetchHealth(new URL("/api/v1/health", `${target}/`), {
    headers: { accept: "application/json" },
    cache: "no-store"
  });
  let health: ApiHealthIdentity | undefined;
  try {
    health = await response.json() as ApiHealthIdentity;
  } catch {
    throw new Error("API health did not return a JSON identity.");
  }
  const issue = apiCompatibilityIssue(health);
  if (issue) throw new Error(issue);
  const buildIssue = apiBuildFingerprintIssue(health, devApiSourceFingerprint);
  if (buildIssue) throw new Error(buildIssue);
}

export function guardCompatibleDevApi(target: string): Plugin {
  return {
    name: "guard-compatible-dev-api",
    configureServer(server) {
      let verifiedUntil = 0;
      let pendingCheck: Promise<void> | undefined;
      let lastReportedError = "";

      const verify = (): Promise<void> => {
        if (Date.now() < verifiedUntil) return Promise.resolve();
        pendingCheck ??= (async () => {
          await checkDevApiCompatibility(target);
          verifiedUntil = Date.now() + 2_000;
          lastReportedError = "";
        })().finally(() => {
          pendingCheck = undefined;
        });
        return pendingCheck;
      };

      server.middlewares.use((request, response, next) => {
        if (!request.url?.startsWith("/api/")) return next();
        void verify().then(
          () => next(),
          (error: unknown) => {
            const detail = error instanceof Error ? error.message : String(error);
            if (detail !== lastReportedError) {
              server.config.logger.error(`Blocked API proxy request to ${target}: ${detail}`);
              lastReportedError = detail;
            }
            response.statusCode = 502;
            response.setHeader("content-type", "application/json; charset=utf-8");
            response.setHeader("cache-control", "no-store");
            response.end(JSON.stringify({
              error: "api_compatibility_check_failed",
              message: `${detail} Start the current API or set OTTE_DEV_API_URL to its origin.`
            }));
          }
        );
      });
    }
  };
}

export function bundledClientReadiness(): Plugin {
  return {
    name: "bundled-client-readiness",
    configureServer(server) {
      server.middlewares.use("/@otte/ready", (_request, response) => {
        response.setHeader("Cache-Control", "no-store");
        response.statusCode = server.environments.client?.bundledDev?.hasBuildOutput ? 204 : 503;
        response.end();
      });
    }
  };
}

export default defineConfig(({ mode, command }) => {
  const apiProxyTarget = command === "serve" ? devApiProxyTarget() : defaultDevApiProxyTarget;
  const bundledDev = command === "serve" && process.env.OTTE_BUNDLED_DEV === "true";
  return {
    plugins: [
      bundledDev && bundledClientReadiness(),
      restartDevServerOnApiSourceChange(), guardCompatibleDevApi(apiProxyTarget),
      // In bundled dev, the shared logo loads before either HTML entry's
      // React refresh preamble. Keep both entries startable on a cold load.
      react(bundledDev ? { refreshExclude: [/\/node_modules\//, /\/src\/wordmark\.tsx$/] } : {}),
      copyDiceBoxAssets(), enforceEntryChunkBudget(), offlineShell(projectDir), compressAssets(projectDir)
    ],
    // Desktop can serve the same bundle under a relay mount. Only the HTML
    // entry needs rebasing when fonts and lazy chunks resolve beside their importer.
    experimental: {
      // Optional single-pass development graph for multi-seat testing on slow links.
      bundledDev,
      renderBuiltUrl: (_filename, { hostType }) => ({ relative: hostType !== "html" })
    },
    define: {
      // Local builds must always use the host that served this client.
      ...(mode === "table-sample" || mode === "table-local" ? { "import.meta.env.VITE_API_URL": JSON.stringify("") } : {}),
      "import.meta.env.VITE_EXPECTED_API_BUILD_FINGERPRINT": JSON.stringify(devApiSourceFingerprint)
    },
    build: {
      chunkSizeWarningLimit: 650,
      rollupOptions: {
        // Compiling the first lazy panel can invalidate a bundled dev session and
        // reload all seats when a popup opens. Keep imports split, but compile once.
        ...(bundledDev ? { experimental: { devMode: { lazy: false } } } : {}),
        input: { index: resolve(projectDir, "index.html"), offline: resolve(projectDir, "offline.html") },
        output: {
          codeSplitting: {
            groups: [
              // Keep icons unique to one editor with its code. Shared tabletop
              // icons still use a single request, including in bundled development.
              { debugName: "libraries", name: webManualChunk, test: (id) => webManualChunk(id) !== "table-icons" },
              { debugName: "common-icons", name: "table-icons", test: (id) => webManualChunk(id) === "table-icons", minShareCount: 2 },
              // Pulling in transitive dependencies would also load the board
              // in the offline notebook, which shares some of those helpers.
              { debugName: "table", name: sharedTableChunk, minShareCount: 2, includeDependenciesRecursively: false }
            ]
          }
        }
      }
    },
    server: {
      // A pnpm install in another checkout can update a linked file's metadata.
      // Keep that event from reloading every seat when the next test tab opens.
      ...(bundledDev && process.env.OTTE_E2E_STATIC_DEV === "true" ? { watch: null } : {}),
      allowedHosts,
      port: 5173,
      proxy: {
        "/.well-known/oauth-protected-resource/api/v1/mcp": { target: apiProxyTarget },
        "/.well-known/oauth-authorization-server": { target: apiProxyTarget },
        "/api": {
          target: apiProxyTarget,
          ws: true
        }
      }
    },
    preview: {
      allowedHosts
    }
  };
});
