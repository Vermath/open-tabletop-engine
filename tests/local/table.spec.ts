import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type Page } from "@playwright/test";
import { createOwner, invitePlayers, joinDesktopTable, sendChat, watchForNote } from "../e2e/desktop-fixtures.js";
import { selectInspectorPanel } from "../e2e/inspector-navigation.js";
import { expectCurrentCampaign } from "../e2e/table-seats.js";

async function withTable(profile: string, visit: (origin: string) => Promise<void>) {
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => !key.startsWith("OTTE_") && key !== "NODE_OPTIONS"));
  const host = spawn(process.execPath, ["apps/desktop/dist/local-table.js", "--data-dir", profile], {
    // Even from a shell used for demos, the local launcher must start private.
    env: { ...env, OTTE_DEMO_SEED: "true", OTTE_PUBLIC_REGISTRATION: "true" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const closed = once(host, "close");
  const startup = setTimeout(() => host.kill("SIGKILL"), 30_000);
  try {
    for await (const line of createInterface({ input: host.stdout })) {
      const origin = /^Open (http:\/\/127\.0\.0\.1:\d+)\/?$/.exec(line)?.[1];
      if (!origin) continue;
      clearTimeout(startup);
      const port = (await readFile(join(profile, "desktop-web-port"), "utf8")).trim();
      expect(origin).toBe("http://127.0.0.1:" + port);
      await visit(origin);
      return origin;
    }
    throw new Error("The local table stopped before announcing its loopback address.");
  } finally {
    clearTimeout(startup);
    host.kill("SIGTERM");
    const deadline = setTimeout(() => host.kill("SIGKILL"), 10_000);
    const [code, signal] = await closed.finally(() => clearTimeout(deadline));
    // Windows terminates child processes directly on SIGTERM.
    if (process.platform !== "win32") expect(code, signal ?? "Local table exit code").toBe(0);
  }
}

test("local table keeps shared chat in SQLite and a player's draft in their browser across restarts", async ({ request, playwright, browserName, browser }) => {
  const root = await mkdtemp(resolve(tmpdir(), "otte-table-"));
  const profile = join(root, "table");
  const database = join(profile, "data", "opentabletop.sqlite");
  const campaign = "Winter watch";
  const email = "player@example.test";
  const password = randomUUID();
  const shared = "The party crossed the bridge " + randomUUID();
  const marker = randomUUID();
  const draft = "My unfinished clue " + marker;

  async function checkTable(page: Page, write: boolean) {
    await expectCurrentCampaign(page, campaign);
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    await selectInspectorPanel(page, "Chat");
    if (write) await sendChat(page, shared);
    await expect(page.getByLabel("Chat messages", { exact: true })).toContainText(shared);
    await selectInspectorPanel(page, "Journal");
    await page.getByRole("button", { name: "My notes", exact: true }).click();
    const book = page.getByRole("dialog", { name: "My notes" });
    const input = book.getByRole("textbox", { name: "Personal note", exact: true });
    if (write) await input.fill(draft);
    await expect(input).toHaveValue(draft);
    await expect(book).toContainText("Draft saved on this device");
  }

  async function visit(origin: string, first: boolean) {
    const api = origin + "/api/v1";
    const setup = await request.get(api + "/auth/bootstrap");
    expect(await setup.json()).toMatchObject({
      required: first, publicRegistration: false, userCount: first ? 0 : 2, campaignCount: first ? 0 : 1,
    });
    expect((await request.get(api + "/campaigns")).status()).toBe(401);
    if (first) {
      const demo = await request.post(api + "/auth/login", { data: { userId: "usr_demo_gm" } });
      expect(demo.status()).toBe(401);
    }
    // A missing static file can fall back to the SPA document.
    const file = await request.get(origin + "/data/opentabletop.sqlite");
    if (file.ok()) {
      const shell = await request.get(origin);
      expect((await file.body()).equals(await shell.body())).toBe(true);
    } else expect([403, 404]).toContain(file.status());

    const profile = await playwright[browserName].launchPersistentContext(join(root, "player"), { reducedMotion: "reduce" });
    const page = profile.pages()[0] ?? await profile.newPage();
    const owner = first ? await browser.newPage({ reducedMotion: "reduce" }) : undefined;
    const leaks = watchForNote(page, marker);
    try {
      await profile.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => {
        leaks.push("External request");
        return route.abort();
      });
      await profile.routeWebSocket(url => url.origin !== origin.replace("http:", "ws:"), socket => {
        leaks.push("External socket");
        return socket.close();
      });
      if (owner) {
        await owner.goto(origin);
        await expect(owner.getByRole("heading", { name: "Create Owner" })).toBeVisible();
        await createOwner(owner, campaign, "host@example.test", randomUUID());
        await expectCurrentCampaign(owner, campaign);
        const [token] = await invitePlayers(owner, [email]);
        await selectInspectorPanel(owner, "Chat");
        const url = new URL("/join", origin);
        url.searchParams.set("invite", token!);
        await joinDesktopTable(page, url, campaign, email, "River", password);
      } else {
        await page.goto(origin);
        const login = page.getByRole("textbox", { name: "Login email" });
        await expect(login.or(page.getByLabel("Current campaign", { exact: true }))).toBeVisible();
        if (await login.isVisible()) {
          await login.fill(email);
          await page.getByLabel("Login password").fill(password);
          await page.getByRole("button", { name: "Login", exact: true }).click();
        }
      }
      await checkTable(page, first);
      if (owner) {
        await expect(owner.getByLabel("Chat messages", { exact: true })).toContainText(shared);
        await expect(owner.locator("body")).not.toContainText(marker);
        await page.reload();
        await checkTable(page, false);
      }
    } finally {
      await Promise.all([profile.close(), owner?.close()]);
    }
    expect(leaks).toEqual([]);
  }

  try {
    const origin = await withTable(profile, url => visit(url, true));
    if (process.platform !== "win32") {
      for (const path of [profile, database]) expect((await stat(path)).mode & 0o077).toBe(0);
    }
    await withTable(profile, async url => {
      expect(url).toBe(origin);
      await visit(url, false);
    });
    const db = new DatabaseSync(database, { readOnly: true });
    try {
      expect(db.prepare(`SELECT json_extract(data, '$.visibility') AS visibility FROM engine_records
        WHERE collection = 'chat' AND json_extract(data, '$.body') = ?`).all(shared)).toEqual([{ visibility: "public" }]);
      expect(db.prepare("SELECT 1 FROM engine_records WHERE instr(data, ?) > 0 LIMIT 1").get(marker)).toBeUndefined();
    } finally {
      db.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
});

test("a player keeps writing on a phone while the actual table is stopped, then rejoins from the notebook", async ({ browser, page }, info) => {
  const profile = await mkdtemp(resolve(tmpdir(), "otte-notebook-"));
  const campaign = "The old canal";
  const email = "river@example.test";
  const mark = randomUUID();
  const draft = "Look for the lock " + mark;
  const revision = draft + " after dark.";
  const phone = await browser.newContext({ viewport: { width: 320, height: 740 }, reducedMotion: "reduce" });
  const sent: string[] = [];
  const button = (tab: Page, name: string) => tab.getByRole("button", { name, exact: true });
  const editor = (tab: Page) => tab.getByRole("textbox", { name: "Personal note", exact: true });
  try {
    const origin = await withTable(profile, async url => {
      await page.goto(url);
      await createOwner(page, campaign, "owner@example.test", randomUUID());
      await expectCurrentCampaign(page, campaign);
      const [token] = await invitePlayers(page, [email]);
      const invite = new URL("/join", url);
      invite.searchParams.set("invite", token!);
      const player = await phone.newPage();
      const leaks = watchForNote(player, mark);
      await joinDesktopTable(player, invite, campaign, email, "River");
      await selectInspectorPanel(player, "Journal");
      await button(player, "My notes").click();
      await editor(player).fill(draft);
      await button(player, "Files and storage").click();
      const setting = player.getByRole("checkbox", { name: "Open My notes offline" });
      await setting.check();
      await expect(setting).toBeChecked();
      await button(player, "Close my notes").click();
      await button(player, "Account").click();
      await player.getByRole("combobox", { name: "Text size", exact: true }).selectOption("largest");
      await expect(player.locator("html")).toHaveAttribute("data-text-size", "largest");
      await player.waitForFunction(() => navigator.serviceWorker.controller !== null);
      await player.close();
      sent.push(...leaks);
      await page.close();
    });

    // Stop the HTTP server itself. A browser's simulated offline switch can
    // block one tab without interrupting fetches made by its service worker.
    const offline = await phone.newPage();
    const leaks = watchForNote(offline, mark);
    await offline.goto(origin);
    await expect(offline.getByRole("heading", { name: "Waiting for the table" })).toBeVisible();
    await expect(offline.getByRole("status")).toHaveText(/Local copy|Offline/);
    await expect(offline.locator("html")).toHaveAttribute("data-text-size", "largest");
    await button(offline, "My notes").click();
    await expect(editor(offline)).toHaveValue(draft);
    await editor(offline).fill(revision);
    await expect(offline.getByRole("dialog")).toContainText("Draft saved on this device");
    await offline.reload();
    await button(offline, "My notes").click();
    await expect(editor(offline)).toHaveValue(revision);
    expect(await offline.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.OTTE_E2E_EVIDENCE) await offline.screenshot({ path: info.outputPath("host-stopped.png") });
    await button(offline, "Close my notes").click();

    await withTable(profile, async url => {
      expect(url).toBe(origin);
      await offline.getByRole("link", { name: "Return to table" }).click();
      await expectCurrentCampaign(offline, campaign);
      await button(offline, "Live Table").click();
      await selectInspectorPanel(offline, "Journal");
      await button(offline, "My notes").click();
      await expect(editor(offline)).toHaveValue(revision);
      sent.push(...leaks);
      expect(sent).toEqual([]);
      await offline.close();
    });
  } finally {
    await phone.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
});
