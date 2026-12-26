import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bundledAssetNotices } from "../web-bundle.js";
import browserConfig, {
  ENTRY_CHUNK_BUDGET_BYTES,
  apiSourceFingerprintInputChanged,
  bundledClientReadiness,
  checkDevApiCompatibility,
  devApiSourceFingerprint,
  devApiProxyTarget,
  diceAssetFingerprint,
  diceAssetLockOwnerIsAbandoned,
  entryChunkBudgetFailures,
  restartDevServerOnApiSourceChange,
  sharedTableChunk,
  syncDiceBoxAssets,
  syncDiceBoxAssetsOnce,
  webManualChunk
} from "../vite.config.js";

const temporaryRoots: string[] = [];

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("Dice Box build assets", () => {
  it("replaces stale copied support files when the dependency changes", () => {
    const root = mkdtempSync(join(tmpdir(), "otte-dice-assets-"));
    temporaryRoots.push(root);
    const source = join(root, "source");
    const target = join(root, "target");
    mkdirSync(source, { recursive: true });
    mkdirSync(target, { recursive: true });
    writeFileSync(join(source, "texture.webp"), "new-version");
    writeFileSync(join(target, "texture.webp"), "old-version");
    writeFileSync(join(target, "removed-by-upgrade.webp"), "stale");

    syncDiceBoxAssets(source, target);

    expect(readFileSync(join(target, "texture.webp"), "utf8")).toBe("new-version");
    expect(existsSync(join(target, "removed-by-upgrade.webp"))).toBe(false);
  });

  it("reuses one completed dice asset copy across concurrent server startup", async () => {
    const root = mkdtempSync(join(tmpdir(), "otte-dice-assets-once-"));
    temporaryRoots.push(root);
    const source = join(root, "source");
    const cache = join(root, ".vite", "dice-box");
    const target = join(root, "public", "assets", "dice-box");
    mkdirSync(join(source, "sounds"), { recursive: true });
    writeFileSync(join(source, "sounds", "roll.mp3"), "dice");
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, ".otte-source"), "v2:" + root);

    await Promise.all([
      syncDiceBoxAssetsOnce(source, target, cache),
      syncDiceBoxAssetsOnce(source, target, cache),
      syncDiceBoxAssetsOnce(source, target, cache),
    ]);

    expect(readFileSync(join(target, "sounds", "roll.mp3"), "utf8")).toBe("dice");
    expect(existsSync(`${target}.lock`)).toBe(false);
    expect(readdirSync(target)).toEqual(["sounds"]);
    expect(readdirSync(cache)).toEqual(["source"]);
    expect(readFileSync(join(cache, "source"), "utf8")).toMatch(/^v3:[0-9a-f]{64}$/);

    rmSync(target, { recursive: true });
    await syncDiceBoxAssetsOnce(source, target, cache);
    expect(readFileSync(join(target, "sounds", "roll.mp3"), "utf8")).toBe("dice");
  });

  it("invalidates the marker when nested asset bytes change", async () => {
    const root = mkdtempSync(join(tmpdir(), "otte-dice-assets-nested-"));
    temporaryRoots.push(root);
    const source = join(root, "source");
    const target = join(root, "target");
    const nestedSource = join(source, "textures", "die.webp");
    const cache = join(root, ".vite", "dice-box");
    mkdirSync(join(source, "textures"), { recursive: true });
    writeFileSync(nestedSource, "version-one");

    await syncDiceBoxAssetsOnce(source, target, cache);
    const firstFingerprint = diceAssetFingerprint(source);
    writeFileSync(nestedSource, "version-two");
    const secondFingerprint = diceAssetFingerprint(source);
    await syncDiceBoxAssetsOnce(source, target, cache);

    expect(secondFingerprint).not.toBe(firstFingerprint);
    expect(readFileSync(join(target, "textures", "die.webp"), "utf8")).toBe("version-two");
  });

  function diceAssetFixture() {
    const root = mkdtempSync(join(tmpdir(), "otte-dice-assets-cache-"));
    temporaryRoots.push(root);
    const source = join(root, "source");
    mkdirSync(source);
    return { root, source, target: join(root, "target"), cache: join(root, "cache") };
  }

  it("repairs incomplete or modified cache hits but does not rewrite a clean tree", async () => {
    const { source, target, cache } = diceAssetFixture();
    const sync = () => syncDiceBoxAssetsOnce(source, target, cache);
    const die = join(target, "textures", "die.webp");
    mkdirSync(join(source, "textures"));
    writeFileSync(join(source, "textures", "die.webp"), "dice");
    await sync();
    const saved = new Date("2020-01-01T00:00:00Z");
    utimesSync(die, saved, saved);
    await sync();
    expect(lstatSync(die).mtimeMs).toBe(saved.getTime());

    writeFileSync(die, "oops");
    utimesSync(die, saved, saved);
    await sync();
    expect(readFileSync(die, "utf8")).toBe("dice");
    rmSync(die);
    await sync();
    expect(readFileSync(die, "utf8")).toBe("dice");

    // A second server must validate the tree after the owner releases the lock.
    const lock = join(cache, "copy.lock");
    writeFileSync(lock, JSON.stringify({ token: "owner", pid: process.pid, createdAt: Date.now() }));
    const waiting = [sync(), sync()];
    writeFileSync(join(target, "stale.mp3"), "unexpected");
    rmSync(lock);
    await Promise.all(waiting);
    expect(readdirSync(target)).toEqual(["textures"]);
    expect(readFileSync(die, "utf8")).toBe("dice");
  });

  it("replaces a linked destination without changing what the link points to", async () => {
    const { root, source, target, cache } = diceAssetFixture();
    writeFileSync(join(source, "die.webp"), "dice");
    await syncDiceBoxAssetsOnce(source, target, cache);
    const previous = join(root, "previous");
    renameSync(target, previous);
    symlinkSync(previous, target, "junction");
    await syncDiceBoxAssetsOnce(source, target, cache);
    expect(lstatSync(target).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(previous, "die.webp"), "utf8")).toBe("dice");
    expect(readFileSync(join(target, "die.webp"), "utf8")).toBe("dice");
  });

  it("rejects recursive directory links before copying anything", async () => {
    const { source, target, cache } = diceAssetFixture();
    const textures = join(source, "textures");
    mkdirSync(textures);
    symlinkSync(textures, join(textures, "loop"), "junction");
    await expect(syncDiceBoxAssetsOnce(source, target, cache)).rejects.toThrow(/Unsupported dice asset/);
    expect(existsSync(target)).toBe(false);
    expect(readdirSync(cache)).toEqual([]);
  });

  it("materializes local file links without retaining a path to a previous checkout", async ({ skip }) => {
    const { root, source, target, cache } = diceAssetFixture();
    writeFileSync(join(source, "die.webp"), "dice");
    try {
      symlinkSync("die.webp", join(source, "alt.webp"), "file");
    } catch (error) {
      if (process.platform === "win32" && (error as NodeJS.ErrnoException).code === "EPERM") {
        return skip("Windows requires permission to create file symlinks.");
      }
      throw error;
    }
    await syncDiceBoxAssetsOnce(source, target, cache);
    const copy = join(target, "alt.webp");
    expect(lstatSync(copy).isSymbolicLink()).toBe(false);

    // A previous build copied a relative link as an absolute source path.
    rmSync(copy);
    symlinkSync(join(source, "die.webp"), copy, "file");
    const moved = join(root, "moved");
    renameSync(source, moved);
    await syncDiceBoxAssetsOnce(moved, target, cache);
    expect(lstatSync(copy).isSymbolicLink()).toBe(false);
    expect(readFileSync(copy, "utf8")).toBe("dice");

    writeFileSync(join(root, "other.webp"), "outside the asset directory");
    symlinkSync("../other.webp", join(moved, "outside.webp"), "file");
    await expect(syncDiceBoxAssetsOnce(moved, target, cache)).rejects.toThrow(/Unsupported dice asset/);
    expect(existsSync(join(target, "outside.webp"))).toBe(false);
    expect(readFileSync(join(target, "die.webp"), "utf8")).toBe("dice");
    expect(readdirSync(cache)).toEqual(["source"]);
  });

  it("classifies dead and stale lock owners without reclaiming a live fresh owner", () => {
    const nowMs = Date.parse("2026-07-17T12:00:00.000Z");
    const owner = { token: "owner", pid: 1234, createdAt: nowMs - 1_000 };

    expect(diceAssetLockOwnerIsAbandoned(owner, nowMs - 1_000, nowMs, () => false)).toBe(true);
    expect(diceAssetLockOwnerIsAbandoned({ ...owner, createdAt: nowMs - 10 * 60_000 }, nowMs, nowMs, () => true)).toBe(true);
    expect(diceAssetLockOwnerIsAbandoned(owner, nowMs - 1_000, nowMs, () => true)).toBe(false);
  });

  it.each(["cache", "legacy"])("reclaims a stale %s lock instead of timing out startup", async (location) => {
    const root = mkdtempSync(join(tmpdir(), "otte-dice-assets-stale-lock-"));
    temporaryRoots.push(root);
    const source = join(root, "source");
    const target = join(root, "target");
    const cache = join(root, ".vite", "dice-box");
    const lock = location === "legacy" ? `${target}.lock` : join(cache, "copy.lock");
    mkdirSync(cache, { recursive: true });
    mkdirSync(source, { recursive: true });
    writeFileSync(join(source, "die.webp"), "dice");
    writeFileSync(lock, JSON.stringify({
      token: "abandoned",
      pid: process.pid,
      createdAt: Date.now() - 10 * 60_000
    }));

    await syncDiceBoxAssetsOnce(source, target, cache);

    expect(readFileSync(join(target, "die.webp"), "utf8")).toBe("dice");
    expect(existsSync(lock)).toBe(false);
  });
});

describe("web bundle boundaries", () => {
  it("ships offline notices for the installed fonts, dice and demo art", () => {
    const root = join(__dirname, "..");
    const notices = bundledAssetNotices(root);
    expect(notices).not.toContain(root);
    for (const name of ["@fontsource-variable/alegreya", "@fontsource-variable/figtree", "@3d-dice/dice-box-threejs"]) {
      const folder = join(root, "node_modules", name);
      const { version } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
      expect(notices).toContain(name + "@" + version);
      expect(notices).toContain(readFileSync(join(folder, "LICENSE"), "utf8"));
    }
    expect(notices).toContain(readFileSync(join(root, "../api/demo-art/NOTICE"), "utf8"));
  });

  it("fails an oversized initial entry but ignores deferred chunks", () => {
    expect(entryChunkBudgetFailures([
      { type: "chunk", fileName: "index.js", isEntry: true, code: "x", imports: ["react-vendor.js"] },
      { type: "chunk", fileName: "react-vendor.js", isEntry: false, code: "x".repeat(ENTRY_CHUNK_BUDGET_BYTES) },
      { type: "chunk", fileName: "compendium.js", isEntry: false, code: "x".repeat(ENTRY_CHUNK_BUDGET_BYTES + 1) }
    ])).toEqual([expect.stringContaining("index.js")]);
  });

  it("counts shared code once across sign-in and the tabletop, including multibyte text", () => {
    const graph = [
      { type: "chunk", fileName: "index.js", code: "å", facadeModuleId: "/web/index.html", isEntry: true, imports: ["shared.js"] },
      { type: "chunk", fileName: "table.js", code: "abc", facadeModuleId: "C:\\repo\\src\\App.tsx", imports: ["shared.js"] },
      { type: "chunk", fileName: "shared.js", code: "x", imports: ["index.js"] }
    ];
    expect(entryChunkBudgetFailures(graph, 3, 6)).toEqual([]);
    expect(entryChunkBudgetFailures(graph.filter(chunk => chunk.fileName !== "table.js"))).toEqual([expect.stringContaining("live workspace")]);
    expect(entryChunkBudgetFailures(graph, 3, 5)).toEqual(["index.js + table.js initial static graph is 6 bytes (budget 5)"]);
    expect(entryChunkBudgetFailures(graph, 2, 6)).toEqual(["index.js initial static graph is 3 bytes (budget 2)"]);
  });

  it("groups table helpers without pulling sign-in, offline or lazy-only modules into the table", () => {
    const path = (name: string) => join(__dirname, name);
    const gear = path("../../../packages/api-contracts/dist/dnd-gear.js");
    const model = path("actor-sheet-model.ts");
    const imports = new Map([
      [gear, [path("shared.ts")]],
      [model, [path("panel.tsx")]],
      [path("shared.ts"), [path("tool.tsx"), path("loop.ts")]],
      [path("loop.ts"), [path("shared.ts")]],
      [path("tool.tsx"), [path("App.tsx")]],
      [path("panel.tsx"), []],
      [path("index.html"), []],
      [path("offline.html"), []],
    ]);
    const graph = {
      getModuleInfo(id: string) {
        const importers = imports.get(id);
        return importers ? { importers, isEntry: id.endsWith(".html") } : null;
      }
    };
    expect(sharedTableChunk(path("shared.ts"), graph)).toBe("table-support");
    expect(sharedTableChunk(gear, graph)).toBe("table-support");
    expect(sharedTableChunk(model, graph)).toBeUndefined();
    expect(sharedTableChunk(path("panel.tsx"), graph)).toBeUndefined();
    expect(sharedTableChunk(path("App.tsx"), graph)).toBeUndefined();
    for (const other of ["index.html", "offline.html", "unknown.ts"]) {
      imports.set(path("loop.ts"), [path("shared.ts"), path(other)]);
      expect(sharedTableChunk(path("shared.ts"), graph)).toBeUndefined();
      expect(sharedTableChunk(gear, graph)).toBeUndefined();
    }
  });

  it("keeps expensive vendor runtimes out of the application entry", () => {
    expect(webManualChunk("/node_modules/lucide-react/dist/esm/icons/mail.mjs")).toBe("entry-icons");
    expect(webManualChunk("/node_modules/lucide-react/dist/esm/icons/notebook-pen.mjs")).toBe("notebook-icons");
    expect(webManualChunk("/node_modules/lucide-react/dist/esm/icons/sword.js")).toBe("table-icons");
    expect(webManualChunk("D:/repo/node_modules/react-dom/client.js")).toBe("react-vendor");
    expect(webManualChunk("D:/repo/node_modules/html-to-image/es/index.js")).toBe("image-export");
    expect(webManualChunk("D:/repo/node_modules/@3d-dice/dice-box-threejs/dist/index.js")).toBe("dice-runtime");
    expect(webManualChunk("D:/repo/packages/dice-engine/src/index.ts")).toBeUndefined();
  });
});

describe("multi-seat development server", () => {
  it("reports readiness only after the development client is available", () => {
    const use = vi.fn();
    const client = { bundledDev: { hasBuildOutput: false } };
    const configure = bundledClientReadiness().configureServer as (server: unknown) => void;
    configure({ environments: { client }, middlewares: { use } });
    expect(use).toHaveBeenCalledWith("/@otte/ready", expect.any(Function));
    const check = use.mock.calls[0]?.[1];
    for (const ready of [false, true]) {
      client.bundledDev.hasBuildOutput = ready;
      const response = { setHeader: vi.fn(), statusCode: 0, end: vi.fn() };
      check({}, response);
      expect(response.statusCode).toBe(ready ? 204 : 503);
      expect(response.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
      expect(response.end).toHaveBeenCalledOnce();
    }
  });

  it("compiles dynamic modules before opening more tabs without changing normal builds", async () => {
    try {
      vi.stubEnv("OTTE_BUNDLED_DEV", "true");
      vi.stubEnv("OTTE_E2E_STATIC_DEV", "false");
      const server = await browserConfig({ command: "serve", mode: "development" });
      expect(server.experimental?.bundledDev).toBe(true);
      expect(server.server?.watch).toBeUndefined();
      expect(server.build?.rollupOptions?.experimental?.devMode).toEqual({ lazy: false });
      vi.stubEnv("OTTE_E2E_STATIC_DEV", "true");
      const testServer = await browserConfig({ command: "serve", mode: "development" });
      expect(testServer.server?.watch).toBeNull();
      for (const mode of ["production", "table-local", "table-sample"]) {
        const build = await browserConfig({ command: "build", mode });
        expect(build.experimental?.bundledDev).toBe(false);
        expect(build.server?.watch).toBeUndefined();
        expect(build.build?.rollupOptions?.experimental?.devMode).toBeUndefined();
      }
      vi.stubEnv("OTTE_BUNDLED_DEV", "false");
      const ordinary = await browserConfig({ command: "serve", mode: "development" });
      expect(ordinary.experimental?.bundledDev).toBe(false);
      expect(ordinary.server?.watch).toBeUndefined();
      expect(ordinary.build?.rollupOptions?.experimental?.devMode).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("local API proxy identity", () => {
  it("keeps both local launchers on the web origin even with a configured remote API", async () => {
    vi.stubEnv("VITE_API_URL", "https://other.example");
    vi.stubEnv("OTTE_DEV_API_URL", "invalid configuration for a dev server");
    try {
      for (const mode of ["table-local", "table-sample", "production"]) {
        const config = await browserConfig({ mode, command: "build" });
        expect(config.define?.["import.meta.env.VITE_API_URL"]).toBe(mode === "production" ? undefined : JSON.stringify(""));
      }
    } finally { vi.unstubAllEnvs(); }
  });
  it("restarts for compatibility-fingerprint inputs but ignores generated API data", () => {
    const root = join(tmpdir(), "otte-api-source-fixture");
    expect(apiSourceFingerprintInputChanged("change", join(root, "apps/api/src/app.ts"), root)).toBe(true);
    expect(apiSourceFingerprintInputChanged("add", join(root, "packages/core/src/new-domain.ts"), root)).toBe(true);
    expect(apiSourceFingerprintInputChanged("unlink", join(root, "plugins/example/index.ts"), root)).toBe(true);
    expect(apiSourceFingerprintInputChanged("change", join(root, "pnpm-lock.yaml"), root)).toBe(true);
    expect(apiSourceFingerprintInputChanged("change", join(root, "infra/docker/stage-api.mjs"), root)).toBe(true);
    expect(apiSourceFingerprintInputChanged("change", join(root, "apps/web/src/App.tsx"), root)).toBe(false);
    expect(apiSourceFingerprintInputChanged("change", join(root, "apps/api/artifacts/report.json"), root)).toBe(false);
    expect(apiSourceFingerprintInputChanged("change", join(root, "packages/core/dist/index.js"), root)).toBe(false);
    expect(apiSourceFingerprintInputChanged("ready", join(root, "apps/api/src/app.ts"), root)).toBe(false);
  });

  it("restarts once when a watched API source input changes", async () => {
    const listeners = new Map<string, (...args: string[]) => void>();
    const watcher = {
      add: vi.fn(),
      on: vi.fn((event: string, listener: (...args: string[]) => void) => {
        listeners.set(event, listener);
        return watcher;
      }),
      off: vi.fn((event: string, listener: (...args: string[]) => void) => {
        if (listeners.get(event) === listener) listeners.delete(event);
        return watcher;
      })
    };
    const restart = vi.fn(async () => undefined);
    const root = join(tmpdir(), "otte-api-watcher-fixture");
    const plugin = restartDevServerOnApiSourceChange(root);
    const configureServer = plugin.configureServer as unknown as (server: unknown) => void;
    configureServer({
      watcher,
      restart,
      config: { logger: { info: vi.fn(), error: vi.fn() } }
    });

    const handle = listeners.get("all");
    expect(handle).toBeDefined();
    handle?.("change", join(root, "apps/web/src/App.tsx"));
    expect(restart).not.toHaveBeenCalled();
    handle?.("change", join(root, "apps/api/src/app.ts"));
    handle?.("change", join(root, "apps/api/src/routes.ts"));
    await Promise.resolve();

    expect(restart).toHaveBeenCalledTimes(1);
    expect(watcher.off).toHaveBeenCalledWith("all", handle);
  });

  it("uses an explicit current-source API origin without accepting ambiguous URL components", () => {
    expect(devApiProxyTarget(undefined)).toBe("http://127.0.0.1:4000");
    expect(devApiProxyTarget(" http://127.0.0.1:4010 ")).toBe("http://127.0.0.1:4010");
    expect(() => devApiProxyTarget("http://127.0.0.1:4010/stale")).toThrow("HTTP(S) origin");
    expect(() => devApiProxyTarget("http://user:secret@127.0.0.1:4010")).toThrow("HTTP(S) origin");
  });

  it("accepts the current API identity and blocks retained or unrelated servers", async () => {
    const matchingFetch = async () => Response.json({
      ok: true,
      version: "0.3.0",
      service: "open-tabletop-api",
      apiCompatibility: "1",
      buildFingerprint: devApiSourceFingerprint
    });
    await expect(checkDevApiCompatibility("http://127.0.0.1:4000", matchingFetch)).resolves.toBeUndefined();

    const retainedFetch = async () => Response.json({ ok: true, version: "0.3.0", service: "open-tabletop-api" });
    await expect(checkDevApiCompatibility("http://127.0.0.1:4000", retainedFetch)).rejects.toThrow("API missing");

    const unrelatedFetch = async () => Response.json({ ok: true, service: "another-service", apiCompatibility: "1" });
    await expect(checkDevApiCompatibility("http://127.0.0.1:4000", unrelatedFetch)).rejects.toThrow("Expected open-tabletop-api");

    const otherCheckoutFetch = async () => Response.json({ ok: true, service: "open-tabletop-api", apiCompatibility: "1", buildFingerprint: "sha256:other-checkout" });
    await expect(checkDevApiCompatibility("http://127.0.0.1:4000", otherCheckoutFetch)).rejects.toThrow("source fingerprint mismatch");
  });
});
