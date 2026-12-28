import { createServer, request as upstreamRequest, type IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { expect, test } from "@playwright/test";
import { observePlayback, playback } from "../e2e/audio-fixture.js";
import { fetchMountedTable } from "../../apps/desktop/src/tunnel-client.js";
import { mountedRequestHeaders, verifiedRelayMount } from "../../apps/desktop/src/relay-mount.js";

const publications = ["tbl_synthetic_public_table_A", "tbl_synthetic_public_table_B"] as const;

/** Loopback-only fixture. Two publication paths point at the same disposable web build and API. */
async function publishedTables(localWebBaseUrl: string) {
  const host = new URL(localWebBaseUrl);
  if (host.hostname !== "127.0.0.1") throw new Error("Test requires the loopback web fixture");
  const sockets = new Set<Socket>();
  const upgrades: string[] = [];
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test port");
  const origin = "http://127.0.0.1:" + address.port;
  const mounts = publications.map((slug) => verifiedRelayMount(
    { relayBaseUrl: origin, localWebBaseUrl }, { publicUrl: origin + "/t/" + slug, slug }
  ));
  function destination(request: IncomingMessage) {
    const incoming = new URL(request.url ?? "/", origin);
    const mount = mounts.find((table) => incoming.pathname === table.path || incoming.pathname.startsWith(table.path + "/"));
    if (!mount) return;
    const path = (incoming.pathname.slice(mount.path.length) || "/") + incoming.search;
    const target = new URL(path, host);
    if (target.origin !== host.origin) return;
    const headers = mountedRequestHeaders(mount, Object.fromEntries(
      Object.entries(request.headers).map(([name, value]) => [name, String(value)])
    ));
    if (!headers) return;
    headers.host = host.host;
    return { path, mount, headers, target };
  }
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  server.on("request", async (request, reply) => {
    const route = destination(request);
    if (!route) return reply.writeHead(403).end();
    try {
      const { mount, path, headers } = route;
      const data: Buffer[] = [];
      for await (const chunk of request) data.push(chunk);
      const { response, headers: output } = await fetchMountedTable(
        mount, path, request.method ?? "GET", headers, data.length ? Buffer.concat(data) : undefined,
        AbortSignal.timeout(30_000)
      );
      delete output["transfer-encoding"];
      reply.writeHead(response.status, output).end(Buffer.from(await response.arrayBuffer()));
    } catch { reply.writeHead(502).end(); }
  });
  server.on("upgrade", (request, client, head) => {
    const route = destination(request);
    if (!route) return client.destroy();
    const proxy = upstreamRequest(route.target, { headers: route.headers });
    proxy.on("error", () => client.destroy());
    proxy.on("response", (response) => { response.resume(); client.destroy(); });
    proxy.on("upgrade", (response, upstream, initial) => {
      upgrades.push(route.mount.path + route.path);
      const close = () => { upstream.destroy(); client.destroy(); };
      client.on("error", close).once("close", close);
      upstream.on("error", close).once("close", close);
      client.write("HTTP/1.1 101 Switching Protocols\r\n");
      for (const [name, value] of Object.entries(response.headers)) client.write(name + ": " + value + "\r\n");
      client.write("\r\n");
      if (initial.length) client.write(initial);
      if (head.length) upstream.write(head);
      client.pipe(upstream).pipe(client);
    });
    proxy.end();
  });
  return {
    origin, upgrades,
    close() {
      for (const socket of sockets) socket.destroy();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };
}

test("the built host compresses immutable scripts and styles and the desktop mount serves the same bytes", async ({ page, baseURL }) => {
  const tables = await publishedTables(baseURL!);
  try {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
    const resources = () => page.evaluate(() => performance.getEntriesByType("resource")
      .filter((item): item is PerformanceResourceTiming => item instanceof PerformanceResourceTiming)
      .filter(item => /\/assets\/.+-[\w-]{8,}\.(?:js|css)$/.test(item.name) && item.decodedBodySize > 10_000)
      .map(item => ({ path: new URL(item.name).pathname, encoded: item.encodedBodySize, decoded: item.decodedBodySize, transfer: item.transferSize })));
    const cold = await resources();
    expect(cold.reduce((total, item) => total + item.encoded, 0)).toBeLessThan(cold.reduce((total, item) => total + item.decoded, 0));
    for (const extension of [".js", ".css"]) {
      const asset = cold.find(row => row.path.endsWith(extension))!;
      expect(asset).toBeDefined();
      const original = await fetch(baseURL + asset.path, { headers: { "Accept-Encoding": "identity" } });
      const bytes = Buffer.from(await original.arrayBuffer());
      expect(bytes.length).toBe(asset.decoded);
      for (const coding of ["identity", "gzip", "br"]) {
        const headers = { "Accept-Encoding": coding };
        const direct = await fetch(baseURL + asset.path, { headers });
        expect(direct.headers.get("content-encoding") ?? "identity").toBe(coding);
        expect(direct.headers.get("vary")).toBe("Accept-Encoding");
        expect(Buffer.from(await direct.arrayBuffer()).equals(bytes)).toBe(true);
        const mounted = await fetch(tables.origin + "/t/" + publications[0] + asset.path, { headers });
        expect(mounted.headers.get("content-encoding")).toBeNull();
        expect(mounted.headers.get("cache-control")).toContain("immutable");
        expect(Buffer.from(await mounted.arrayBuffer()).equals(bytes)).toBe(true);
      }
    }
    await page.reload();
    await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
    const warm = await resources();
    for (const asset of cold) expect(warm.find(row => row.path === asset.path)?.transfer).toBe(0);
  } finally {
    await tables.close();
  }
});

test("published desktop links keep login, navigation, media and realtime on their own table", async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const tables = await publishedTables(baseURL!);
  const context = await browser.newContext({ extraHTTPHeaders: { Origin: tables.origin } });
  try {
    const [first, second] = publications.map((slug) => tables.origin + "/t/" + slug);
    const page = await context.newPage();
    await observePlayback(page);
    const outside: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.origin === tables.origin && !url.pathname.startsWith("/t/")) outside.push(url.pathname);
    });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(first + "#/c/camp_demo/live/journal/jnl_hook");
    await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
    // The production bundle omits the dev-only Explore demo button. Use the
    // disposable campaign's login API through the same path as a real client.
    const login = await page.request.post(first + "/api/v1/auth/login", { data: { email: "gm@example.test" } });
    expect(login.ok()).toBe(true);
    await page.evaluate(({ path, userId }) => {
      localStorage.setItem(path + ":otte:userId", userId);
      localStorage.setItem(path + ":otte:sessionTransport", "cookie");
    }, { path: "/t/" + publications[0], userId: (await login.json()).user.id as string });
    await page.reload();
    const journal = page.getByRole("article", { name: "Journal entry Session Hook" });
    await expect(journal).toBeFocused();
    await journal.getByRole("button", { name: "Copy journal link for Session Hook" }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(first + "/#/c/camp_demo/live/journal/jnl_hook");
    await expect.poll(() => tables.upgrades.some((path) => path.startsWith("/t/" + publications[0] + "/api/v1/realtime?"))).toBe(true);
    await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
    await expect(page.locator(".scene-board")).toBeVisible();
    await page.getByRole("button", { name: "Copy scene link" }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(first + "/#/c/camp_demo/live/scn_vault_entry");
    const panel = page.getByRole("complementary", { name: "Soundboard" });
    await page.getByRole("button", { name: "Soundboard", exact: true }).click();
    await panel.locator(".audio-heroes summary").click();
    const line = page.waitForResponse(first + "/assets/ember-vault/valen-tripwire.mp3");
    await panel.getByRole("button", { name: "Preview privately" }).click();
    const recording = await line;
    expect(recording.ok()).toBe(true);
    expect(recording.headers()["content-type"]).toBe("audio/mpeg");
    await expect.poll(async () => (await playback(page)).effects).toBe(1);
    await page.goto(second + "/");
    await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("otte:sessionTransport"))).toBeNull();
    await page.goto(first + "/");
    await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText("The Ember Vault");
    expect(outside).toEqual([]);
  } finally {
    await context.close();
    await tables.close();
  }
});
