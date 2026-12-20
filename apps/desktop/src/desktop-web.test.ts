import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect, vi } from "vitest";
import type { WebStaticRuntime } from "@open-tabletop/web/static-runtime";
import { startDesktopWeb } from "./desktop-web.js";

it("reopens the profile origin after shutdown and refuses to switch while it is occupied", async () => {
  const profile = await mkdtemp(join(tmpdir(), "otte-desktop-web-"));
  const root = await mkdtemp(join(tmpdir(), "otte-desktop-bundle-"));
  const path = join(profile, "desktop-web-port");
  const running = new Set<WebStaticRuntime>();
  const retry = vi.fn(async () => false);
  async function start() {
    const server = await startDesktopWeb(profile, { root }, retry);
    if (server) running.add(server);
    return server;
  }
  try {
    await writeFile(join(root, "index.html"), "<p>Local table</p>");
    const first = await start();
    expect(first?.host).toBe("127.0.0.1");
    expect(first?.port).toBeGreaterThanOrEqual(1024);
    expect((await readFile(path, "utf8")).trim()).toBe(String(first!.port));
    if (process.platform !== "win32") expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await start()).toBeUndefined();
    expect(retry).toHaveBeenCalledWith(expect.stringContaining(`127.0.0.1:${first!.port}`));
    expect((await readFile(path, "utf8")).trim()).toBe(String(first!.port));
    await first!.close();
    const second = await start();
    expect(second?.url).toBe(first!.url);
    expect(await (await fetch(second!.url)).text()).toContain("Local table");
    expect(retry).toHaveBeenCalledOnce();
  } finally {
    await Promise.all([...running].map((server) => server.close()));
    await rm(profile, { recursive: true, force: true });
    await rm(root, { recursive: true, force: true });
  }
});
