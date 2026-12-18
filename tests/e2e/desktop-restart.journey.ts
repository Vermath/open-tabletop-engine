import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron, expect, test, type Page } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign } from "./table-seats.js";

const desktop = createRequire(new URL("../../apps/desktop/package.json", import.meta.url));

test("a full desktop restart restores notes and drafts privately and shared chat from SQLite", async () => {
  const profile = await mkdtemp(join(tmpdir(), "otte-restart-"));
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && !name.startsWith("OTTE_") && name !== "ELECTRON_RUN_AS_NODE" && name !== "NODE_OPTIONS") env[name] = value;
  }
  const campaign = "The Winter Gate";
  const email = "host@example.test";
  const password = randomUUID();
  const shared = "The moon rises " + randomUUID();
  const marker = randomUUID();
  const note = "My private lead " + marker;
  const draft = "My unfinished clue " + marker;
  const leaks: string[] = [];

  async function run(first: boolean) {
    const app = await _electron.launch({
      executablePath: desktop("electron"),
      args: ["--user-data-dir=" + profile, resolve("apps/desktop/dist/main.js")],
      env,
    });
    try {
      const page = await app.firstWindow();
      page.setDefaultTimeout(15_000);
      watchForNote(page);
      const login = page.getByRole("textbox", { name: "Login email" });
      if (first) {
        await page.getByRole("textbox", { name: "Owner email" }).fill(email);
        await page.getByRole("textbox", { name: "Owner display name" }).fill("Winter host");
        await page.getByLabel("Owner password").fill(password);
        await page.getByRole("textbox", { name: "Initial campaign name" }).fill(campaign);
        await page.getByRole("button", { name: "Create", exact: true }).click();
      } else {
        await expect(login.or(page.getByLabel("Current campaign", { exact: true }))).toBeVisible();
        if (await login.isVisible()) {
          await login.fill(email);
          await page.getByLabel("Login password").fill(password);
          await page.getByRole("button", { name: "Login", exact: true }).click();
        }
      }
      await expectCurrentCampaign(page, campaign);
      await page.getByRole("button", { name: "Live Table", exact: true }).click();
      await selectInspectorPanel(page, "Chat");
      if (first) {
        await page.getByRole("textbox", { name: "Chat message" }).fill(shared);
        await page.getByRole("button", { name: "Send chat command" }).click();
      }
      await expect(page.getByLabel("Chat messages")).toContainText(shared);
      await selectInspectorPanel(page, "Journal");
      await page.getByRole("button", { name: "My notes", exact: true }).click();
      const book = page.getByRole("dialog", { name: "My notes" });
      const input = book.getByRole("textbox", { name: "Personal note", exact: true });
      if (first) {
        await input.fill(note);
        await input.press("Control+Enter");
        await expect(input).toHaveValue("");
        await input.fill(draft);
      }
      await expect(book.getByRole("list", { name: "Personal notes" })).toContainText(note);
      await expect(input).toHaveValue(draft);
      await expect(book).toContainText("Draft saved on this device");
      return new URL(page.url()).origin;
    } finally {
      await app.close();
    }
  }

  function watchForNote(page: Page) {
    page.on("request", (req) => {
      if (req.url().includes(marker) || req.postDataBuffer()?.includes(marker)) leaks.push(req.method());
    });
    page.on("websocket", (socket) => socket.on("framesent", ({ payload }) => {
      if (payload.includes(marker)) leaks.push("WebSocket");
    }));
  }

  try {
    const origin = await run(true);
    const port = (await readFile(join(profile, "desktop-web-port"), "utf8")).trim();
    expect(origin).toBe("http://127.0.0.1:" + port);
    expect(await run(false)).toBe(origin);
    expect(leaks).toEqual([]);
    const db = await readFile(join(profile, "data", "opentabletop.sqlite"));
    expect(db.includes(shared)).toBe(true);
    expect(db.includes(marker)).toBe(false);
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
});
