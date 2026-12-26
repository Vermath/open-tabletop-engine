import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { startLocalCodexAppServer, stopLocalCodexAppServers, type CodexAppServerStartDependencies } from "@open-tabletop/codex-app-server-provider";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { registerApiRuntimeShutdown, seedBundledPluginPackages, startApiRuntime } from "./runtime.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { FileStateStore } from "./store.js";
import { buildApp } from "./app.js";
import { maintenanceSchedule } from "./maintenance-schedule.js";

describe("api runtime entrypoint", () => {
  it("closes the default file store exactly once on success and failed startup, leaving supplied stores usable", async () => {
    const root = mkdtempSync(join(tmpdir(), "otte-app-files-"));
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
    const close = vi.spyOn(FileStateStore.prototype, "close");
    const external = new FileStateStore(join(root, "external.json"), { seedDemo: false });
    try {
      vi.stubEnv("OTTE_ASSET_STORAGE", "unsupported-test-provider");
      await expect(buildApp()).rejects.toThrow("Unsupported OTTE_ASSET_STORAGE provider");
      expect(close).toHaveBeenCalledTimes(1);
      await expect(buildApp({ store: external })).rejects.toThrow("Unsupported OTTE_ASSET_STORAGE provider");
      vi.stubEnv("OTTE_ASSET_STORAGE", "local");
      const supplied = await buildApp({ store: external });
      await supplied.close();
      expect(close).toHaveBeenCalledTimes(1);
      external.save();
      external.flush();
      const app = await buildApp();
      await app.close();
      await app.close();
      expect(close).toHaveBeenCalledTimes(2);
      expect(close.mock.contexts[0]).not.toBe(close.mock.contexts[1]);
    } finally {
      vi.unstubAllEnvs();
      close.mockRestore();
      cwd.mockRestore();
      external.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("preserves the startup error if closing the default file store also fails", async () => {
    const root = mkdtempSync(join(tmpdir(), "otte-app-files-error-"));
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
    const original = FileStateStore.prototype.close;
    const cleanup = new Error("file cleanup failed");
    const close = vi.spyOn(FileStateStore.prototype, "close").mockImplementationOnce(function (this: FileStateStore) {
      original.call(this);
      throw cleanup;
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      vi.stubEnv("OTTE_ASSET_STORAGE", "unsupported-test-provider");
      await expect(buildApp()).rejects.toThrow("Unsupported OTTE_ASSET_STORAGE provider");
      expect(close).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith(expect.any(String), cleanup);
    } finally {
      vi.unstubAllEnvs();
      log.mockRestore();
      close.mockRestore();
      cwd.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("drains a scheduled run that is still waiting for I/O on shutdown", async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const schedule = maintenanceSchedule(() => pending, true, 60);
    schedule.start();
    let stopped = false;
    const close = schedule.stop().then(() => { stopped = true; });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(stopped).toBe(false);
    finish();
    await close;
    expect(stopped).toBe(true);
  });

  it("closes each owned database once, including concurrent shutdown and a failed bind", async () => {
    const root = mkdtempSync(join(tmpdir(), "otte-owned-runtime-"));
    const options = { host: "127.0.0.1", port: 0, sqlitePath: join(root, "state.sqlite"), uploadDir: root };
    const close = vi.spyOn(SqliteStateStore.prototype, "close");
    try {
      const runtime = await startApiRuntime(options);
      try {
        await expect(startApiRuntime({ ...options, sqlitePath: join(root, "conflict.sqlite"), port: runtime.port }))
          .rejects.toMatchObject({ code: "EADDRINUSE" });
        expect(close).toHaveBeenCalledTimes(1);
        const failed = close.mock.contexts[0];
        expect(failed instanceof SqliteStateStore && failed.readiness().reason).toBe("sqlite_store_closed");
        expect((await runtime.app.inject({ url: "/api/v1/health" })).statusCode).toBe(200);
      } finally {
        await Promise.all([runtime.close(), runtime.close()]);
      }
      await runtime.close();
      expect(close).toHaveBeenCalledTimes(2);
      const again = await startApiRuntime({ ...options, requireExistingSqlite: true });
      await again.app.close();
      expect(close).toHaveBeenCalledTimes(3);
      for (const store of close.mock.contexts) {
        expect(store instanceof SqliteStateStore && store.readiness().reason).toBe("sqlite_store_closed");
      }
    } finally {
      close.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("resumes saved book work only when a localhost runtime has bound its port", async () => {
    const root = mkdtempSync(join(tmpdir(), "otte-resume-on-bind-"));
    const sqlitePath = join(root, "books.sqlite");
    const signedIn = vi.fn(async () => false);
    const aiProvider = { id: "test", label: "Test", signedIn, async *stream() { throw new Error("Unexpected model call"); } };
    const options = { host: "localhost", port: 0, sqlitePath, uploadDir: root, aiProvider };
    try {
      const store = new SqliteStateStore(sqlitePath, { seedDemo: true });
      try {
        const stamp = "2026-01-01T00:00:00.000Z";
        store.state.bookReadings.push({
          id: "book", ownerUserId: "usr_demo_gm", campaignId: "camp_demo", name: "Book", status: "reading",
          sections: [{ first: 1, last: 1 }], pools: [], pageCount: 1, createdAt: stamp, updatedAt: stamp
        });
        store.state.bookReadingPages.push({ id: "book:1", readingId: "book", page: 1, text: "A page" });
        store.save();
      } finally {
        store.close();
      }
      const other = await startApiRuntime({ ...options, sqlitePath: join(root, "other.sqlite") });
      try {
        await expect(startApiRuntime({ ...options, port: other.port })).rejects.toMatchObject({ code: "EADDRINUSE" });
        expect(signedIn).not.toHaveBeenCalled();
      } finally {
        await other.close();
      }
      const runtime = await startApiRuntime(options);
      try {
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(signedIn).toHaveBeenCalledTimes(1);
      } finally {
        await runtime.close();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("leaves caller-owned SQLite stores usable after the app closes", async () => {
    const root = mkdtempSync(join(tmpdir(), "otte-injected-runtime-"));
    const store = new SqliteStateStore(join(root, "injected.sqlite"), { seedDemo: false });
    try {
      const app = await buildApp({ store, uploadDir: root });
      await app.close();
      expect(store.readiness()).toEqual({ ok: true });
    } finally {
      store.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses to initialize a missing or empty SQLite database for a returning profile", async () => {
    const root = mkdtempSync(join(tmpdir(), "otte-api-profile-"));
    const sqlitePath = join(root, "opentabletop.sqlite");
    const start = () => startApiRuntime({ sqlitePath, requireExistingSqlite: true, host: "127.0.0.1", port: 0 });
    try {
      await expect(start()).rejects.toThrow(/Incomplete table folder.*opentabletop\.sqlite.*backup/);
      expect(existsSync(sqlitePath)).toBe(false);
      writeFileSync(sqlitePath, "");
      await expect(start()).rejects.toThrow("Incomplete table folder");
      expect(readFileSync(sqlitePath)).toHaveLength(0);
      rmSync(sqlitePath);
      mkdirSync(sqlitePath);
      await expect(start()).rejects.toThrow("Incomplete table folder");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("starts on an ephemeral local port and answers health checks", async () => {
    const root = mkdtempSync(join(tmpdir(), "otte-api-runtime-"));
    const bundledPluginRoot = join(root, "bundled-plugins");
    const pluginRoot = join(root, "plugins");
    writePluginPackage(bundledPluginRoot, "bundled-probe", "bundled-probe", "Bundled probe");
    const runtime = await startApiRuntime({
      host: "127.0.0.1",
      port: 0,
      sqlitePath: join(root, "data", "opentabletop.sqlite"),
      uploadDir: join(root, "uploads"),
      pluginRoot,
      bundledPluginRoot
    });

    try {
      expect(runtime.port).toBeGreaterThan(0);
      const response = await fetch(`${runtime.url}/api/v1/health`);
      expect(response.status).toBe(200);
      expect(existsSync(join(pluginRoot, "bundled-probe", "plugin.manifest.json"))).toBe(true);
      const catalog = await runtime.app.inject({ method: "GET", url: "/api/v1/plugins", headers: { "x-user-id": "usr_demo_gm" } });
      expect(catalog.statusCode).toBe(200);
      expect(catalog.json()).toEqual(expect.arrayContaining([expect.objectContaining({ id: "bundled-probe" })]));
    } finally {
      await runtime.close();
    }
  });

  it("never overwrites an existing persisted plugin package", () => {
    const root = mkdtempSync(join(tmpdir(), "otte-api-plugin-seed-"));
    const bundledPluginRoot = join(root, "bundled-plugins");
    const pluginRoot = join(root, "plugins");
    try {
      writePluginPackage(bundledPluginRoot, "shared-package", "shared-plugin", "Bundled implementation");
      writePluginPackage(pluginRoot, "shared-package", "shared-plugin", "Persisted implementation");
      writePluginPackage(bundledPluginRoot, "new-package", "new-plugin", "New bundled implementation");
      mkdirSync(join(bundledPluginRoot, "system-only"), { recursive: true });
      writeFileSync(join(bundledPluginRoot, "system-only", "system.manifest.json"), "{}");

      expect(seedBundledPluginPackages(bundledPluginRoot, pluginRoot)).toEqual(["new-package"]);
      expect(readFileSync(join(pluginRoot, "shared-package", "server.js"), "utf8")).toContain("Persisted implementation");
      expect(readFileSync(join(pluginRoot, "new-package", "server.js"), "utf8")).toContain("New bundled implementation");
      expect(existsSync(join(pluginRoot, "system-only"))).toBe(false);
      expect(seedBundledPluginPackages(bundledPluginRoot, pluginRoot)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("drains the runtime once when Railway sends termination signals", async () => {
    const signals = new EventEmitter();
    const close = vi.fn(async () => undefined);
    const shutdown = registerApiRuntimeShutdown(
      { close },
      { signalSource: signals }
    );

    signals.emit("SIGTERM");
    signals.emit("SIGINT");
    await shutdown.shutdown();

    expect(close).toHaveBeenCalledTimes(1);
    expect(signals.listenerCount("SIGTERM")).toBe(0);
    expect(signals.listenerCount("SIGINT")).toBe(0);
  });

  it("reports shutdown failures without leaving signal handlers registered", async () => {
    const signals = new EventEmitter();
    const failure = new Error("close failed");
    const onError = vi.fn();
    const shutdown = registerApiRuntimeShutdown(
      { close: vi.fn(async () => { throw failure; }) },
      { signalSource: signals, onError }
    );

    await shutdown.shutdown("SIGTERM");

    expect(onError).toHaveBeenCalledWith(failure, "SIGTERM");
    expect(signals.listenerCount("SIGTERM")).toBe(0);
    expect(signals.listenerCount("SIGINT")).toBe(0);
  });

  it.each([
    { failFlush: false, failStop: false },
    { failFlush: false, failStop: true },
    { failFlush: true, failStop: false },
    { failFlush: true, failStop: true },
  ])("stops the managed child on close (flush failure $failFlush, stop failure $failStop)", async ({ failFlush, failStop }) => {
    const previousProvider = process.env.OTTE_AI_PROVIDER;
    const root = mkdtempSync(join(tmpdir(), "otte-api-runtime-codex-close-"));
    const child = new FakeManagedCodexChild();
    let spawned = false;
    let runtime: Awaited<ReturnType<typeof startApiRuntime>> | undefined;
    try {
      await startLocalCodexAppServer(
        { url: "ws://127.0.0.1:45991", command: "C:\\fake\\codex.exe", timeoutMs: 100 },
        {
          fetch: async () => new Response(null, { status: spawned ? 200 : 503 }),
          spawn: (() => {
            spawned = true;
            return child;
          }) as unknown as CodexAppServerStartDependencies["spawn"]
        }
      );
      process.env.OTTE_AI_PROVIDER = "disabled";
      runtime = await startApiRuntime({
        host: "127.0.0.1",
        port: 0,
        sqlitePath: join(root, "opentabletop.sqlite"),
        uploadDir: join(root, "uploads")
      });

      if (!failFlush && !failStop) {
        // A second API that cannot bind must leave this host's child running.
        await expect(startApiRuntime({
          host: "127.0.0.1", port: runtime.port,
          sqlitePath: join(root, "conflict.sqlite"), uploadDir: join(root, "uploads")
        })).rejects.toMatchObject({ code: "EADDRINUSE" });
        expect(child.killed).toBe(false);
      }

      const failure = new Error("terminal flush failed");
      const stop = vi.spyOn(child, "kill");
      if (failStop) stop.mockImplementationOnce(() => { throw new Error("child stop failed"); });
      const flush = failFlush ? vi.spyOn(SqliteStateStore.prototype, "flush").mockImplementationOnce(() => { throw failure; }) : undefined;
      try {
        const closing = runtime.close();
        runtime = undefined;
        if (failFlush) await expect(closing).rejects.toBe(failure);
        else if (failStop) await expect(closing).rejects.toThrow("child stop failed");
        else await closing;
        expect(stop).toHaveBeenCalledTimes(1);
        expect(child.killed).toBe(!failStop);
      } finally {
        stop.mockRestore();
        flush?.mockRestore();
      }
    } finally {
      await runtime?.close();
      await stopLocalCodexAppServers({ timeoutMs: 20, forceKillTimeoutMs: 20 });
      if (previousProvider === undefined) delete process.env.OTTE_AI_PROVIDER;
      else process.env.OTTE_AI_PROVIDER = previousProvider;
    }
  });
});

class FakeManagedCodexChild extends EventEmitter {
  exitCode: number | null = null;
  killed = false;
  readonly stdout = undefined;
  readonly stderr = undefined;

  kill(_signal?: NodeJS.Signals | number): boolean {
    this.killed = true;
    this.exitCode = 0;
    this.emit("exit", 0, null);
    return true;
  }
}

function writePluginPackage(root: string, packageId: string, pluginId: string, responseBody: string): void {
  const packagePath = join(root, packageId);
  mkdirSync(packagePath, { recursive: true });
  writeFileSync(join(packagePath, "plugin.manifest.json"), JSON.stringify({
    id: pluginId,
    name: pluginId,
    version: "1.0.0",
    compatibleCore: ">=0.1.0",
    entrypoints: { server: "./server.js" },
    runtime: { apiVersion: "0.1", sandbox: "vm" },
    permissions: ["chat.write"],
    chatCommands: [{ command: `/${pluginId}`, description: "Runtime seed probe" }]
  }));
  writeFileSync(join(packagePath, "server.js"), `registerCommand("/${pluginId}", () => ({ body: ${JSON.stringify(responseBody)}, visibility: "public" }));`);
}
