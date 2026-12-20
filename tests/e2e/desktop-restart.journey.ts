import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { createOwner, desktopTestEnv, launchDesktop, watchForNote } from "./desktop-fixtures.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign } from "./table-seats.js";

async function savedBackups(profile: string) {
  const directory = join(profile, "data", "backups");
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const names = entries.filter(entry => entry.isFile()).map(entry => relative(directory, join(entry.parentPath, entry.name))).sort();
  return Promise.all(names.map(async (name) => ({
    name,
    hash: createHash("sha256").update(await readFile(join(directory, name))).digest("hex"),
  })));
}

test("a full desktop restart restores notes and drafts privately and shared chat from SQLite", async () => {
  const profile = await mkdtemp(join(tmpdir(), "otte-restart-"));
  const campaign = "The Winter Gate";
  const email = "host@example.test";
  const password = randomUUID();
  const shared = "The moon rises " + randomUUID();
  const marker = randomUUID();
  const note = "My private lead " + marker;
  const draft = "My unfinished clue " + marker;
  const leaks: string[][] = [];

  async function run(first: boolean) {
    const app = await launchDesktop(profile, { backupRetention: 1 });
    try {
      const page = await app.firstWindow();
      page.setDefaultTimeout(15_000);
      leaks.push(watchForNote(page, marker));
      const login = page.getByRole("textbox", { name: "Login email" });
      if (first) {
        await createOwner(page, campaign, email, password);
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

  try {
    const origin = await run(true);
    const port = (await readFile(join(profile, "desktop-web-port"), "utf8")).trim();
    expect(origin).toBe("http://127.0.0.1:" + port);
    expect(await run(false)).toBe(origin);
    expect(leaks).toEqual([[], []]);
    const database = join(profile, "data", "opentabletop.sqlite");
    const db = await readFile(database);
    expect(db.includes(shared)).toBe(true);
    expect(db.includes(marker)).toBe(false);

    await test.step("an incomplete restore cannot replace the last good backup", async () => {
      const backups = await savedBackups(profile);
      const databases = backups.filter(({ name }) => name.endsWith(".sqlite"));
      expect(databases).toHaveLength(1);
      const backup = databases[0]!.name;
      expect(backups.map(({ name }) => name)).toContain(backup + ".recovery.json");
      const snapshot = await readFile(join(profile, "data", "backups", backup));
      expect(snapshot.includes(shared)).toBe(true);
      expect(snapshot.includes(marker)).toBe(false);
      const saved = database + ".saved";
      await rename(database, saved);
      // Use the desktop host directly so the native error dialog does not need a click.
      const tryIncomplete = async () => {
        await promisify(execFile)(process.execPath, ["--import", "tsx", "tests/e2e/desktop-incomplete-profile.ts", profile], {
          env: { ...desktopTestEnv(), OTTE_SQLITE_BACKUP_RETENTION_COUNT: "1" },
        });
        expect(await savedBackups(profile)).toEqual(backups);
      };
      await tryIncomplete();
      await expect(readFile(database)).rejects.toMatchObject({ code: "ENOENT" });
      const markerFile = join(profile, "desktop-table");
      const complete = await readFile(markerFile, "utf8");
      // Older profiles have no marker. Their managed backups must be enough.
      await rename(markerFile, markerFile + ".saved");
      await tryIncomplete();
      await expect(readFile(database)).rejects.toMatchObject({ code: "ENOENT" });
      await writeFile(database, "", { flag: "wx" });
      await tryIncomplete();
      expect(await readFile(database)).toHaveLength(0);
      await rename(saved, database);
      expect(await run(false)).toBe(origin);
      expect(leaks[2]).toEqual([]);
      expect(await readFile(markerFile, "utf8")).toBe(complete);
    });
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
});
