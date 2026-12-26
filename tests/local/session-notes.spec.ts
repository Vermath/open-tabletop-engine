// Use the local launcher only in isolated temporary profiles.
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createOwner, invitePlayers, joinDesktopTable, watchForNote } from "../e2e/desktop-fixtures.js";
import { expectCurrentCampaign } from "../e2e/table-seats.js";
import { selectInspectorPanel } from "../e2e/inspector-navigation.js";
import { withTableHost } from "./table-host.js";

async function switchToTemporary(page: Page) {
  const notes = page.getByRole("dialog", { name: "My notes" });
  const button = (name: string) => notes.getByRole("button", { name, exact: true });
  await button("Files and storage").click();
  await button("Use session only").click();
  await button("Remove saved copy").click();
  await button("Back to notes").click();
  await expect(notes).toContainText("Session only");
}

for (const storage of ["default", "temporary"]) {
  test("changing your password with " + storage + " player notes", async ({ page: gm, browser }) => {
    const dir = await mkdtemp(join(tmpdir(), "table-session-notes-"));
    const campaign = "Along the water";
    const email = "river@example.test";
    const mark = randomUUID();
    const key = randomUUID();
    const clue = "East harbor " + mark;
    const draft = "Last crossing\nWest gate " + mark;
    // WebKit can send the request through its service worker and skip the
    // simulated outage. The default case and table.spec.ts run with workers.
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 }, reducedMotion: "reduce",
      serviceWorkers: storage === "temporary" ? "block" : "allow",
    });
    const seen = [watchForNote(p, mark), watchForNote(gm, mark)];
    const button = (name: string) => p.getByRole("button", { name, exact: true });
    const notes = p.getByRole("dialog", { name: "My notes", exact: true });
    const editor = notes.getByRole("textbox", { name: "Personal note", exact: true });
    const list = notes.getByRole("list", { name: "Personal notes" });
    const open = async () => {
      await selectInspectorPanel(p, "Journal");
      await button("My notes").click();
      await expect(editor).toBeVisible();
    };
    const file = async (action: string) => {
      const download = p.waitForEvent("download");
      await button(action).click();
      return readFile(await (await download).path(), "utf8");
    };
    try {
      await withTableHost(["apps/desktop/dist/local-table.js", "--data-dir", dir], {}, async origin => {
        await gm.goto(origin);
        await createOwner(gm, campaign, "host@example.test", randomUUID());
        await expectCurrentCampaign(gm, campaign);
        const url = new URL("/join", origin);
        const [invite] = await invitePlayers(gm, [email]);
        url.searchParams.set("invite", invite!);
        await joinDesktopTable(p, url, campaign, email, "River", key);
        await open();
        if (storage === "temporary") {
          await switchToTemporary(p);
          // The GM has a draft but no entries. Joining another table would clear it.
          await selectInspectorPanel(gm, "Journal");
          await gm.getByRole("button", { name: "My notes", exact: true }).click();
          await switchToTemporary(gm);
          await gm.getByRole("textbox", { name: "Personal note", exact: true }).fill("A different clue " + mark);
          await expect(gm.getByRole("dialog", { name: "My notes" })).toContainText("Draft kept in this session");
          await gm.getByRole("button", { name: "Close my notes" }).click();
          await gm.getByRole("button", { name: "Manage", exact: true }).click();
          await gm.getByRole("button", { name: /^People\b/ }).click();
          await gm.getByText("Join a game", { exact: true }).click();
          await expect(gm.getByRole("button", { name: "Join", exact: true })).toHaveAccessibleDescription(/Accepting an invitation clears temporary notes.*My notes/);
        } else await expect(notes).toContainText("Autosaves on this device");
        await editor.fill(clue);
        await button("Add note").click();
        await expect(list).toContainText(clue);
        await editor.fill(draft);
        await expect(notes).toContainText(storage === "temporary" ? "Draft kept in this session" : "Draft saved on this device");
        await button("Files and storage").click();
        const backup = await file("Save backup");
        const text = await file("Save draft file");
        expect(JSON.parse(backup).notes.map((n: { text: string }) => n.text)).toEqual([clue]);
        expect(backup).not.toContain("Last crossing");
        expect(text).toBe(draft);
        await button("Close my notes").click();
        await open();
        await expect(list).toContainText(clue);
        await expect(editor).toHaveValue(draft);
        await button("Close my notes").click();
        await button("Account").click();
        const settings = p.getByRole("region", { name: "Manage workspace panel" });
        const warning = settings.getByText(/Signing out or changing your password clears temporary notes in this tab/);
        const invitationWarning = settings.getByText(/Accepting an invitation clears temporary notes in this tab/);
        const change = settings.getByRole("button", { name: "Password", exact: true });
        if (storage === "temporary") {
          await expect(warning).toBeVisible();
          const drawer = settings.getByText("Join a game", { exact: true });
          await drawer.click();
          await expect(invitationWarning).toBeVisible();
          await expect(button("Join")).toHaveAccessibleDescription(/^Accepting an invitation clears temporary notes.*My notes/);
          for (const action of [change, button("Logout")]) {
            await expect(action).toHaveAccessibleDescription(/Signing out or changing your password clears temporary notes.*My notes.*entries and unfinished drafts/);
          }
          await expect(settings).not.toContainText(mark);
          expect(await warning.evaluate(node => node.parentElement!.scrollWidth <= node.parentElement!.clientWidth)).toBe(true);
          await drawer.click();
        } else {
          await expect(warning).toHaveCount(0);
          await expect(invitationWarning).toHaveCount(0);
        }
        await settings.getByLabel("Current password", { exact: true }).fill(key);
        await settings.getByLabel("New password", { exact: true }).fill(randomUUID());
        if (storage === "temporary") {
          // A rejected change leaves the original notebook and its warning intact.
          await p.route("**/api/v1/auth/password/change", route => route.fulfill({
            status: 503, json: { message: "Account maintenance" }
          }), { times: 1 });
          await change.click();
          await expect(settings.getByText("Account maintenance", { exact: true })).toBeVisible();
          await expect(warning).toBeVisible();
          await settings.getByRole("button", { name: "Close", exact: true }).click();
          await open();
          await expect(list).toContainText(clue);
          await expect(editor).toHaveValue(draft);
          await button("Close my notes").click();
          await button("Account").click();
          await settings.getByLabel("Current password", { exact: true }).fill(key);
          await settings.getByLabel("New password", { exact: true }).fill(randomUUID());
        }
        await change.click();
        await expect(p.getByText("Password changed", { exact: true })).toBeVisible();
        await expect(warning).toHaveCount(0);
        await expect(invitationWarning).toHaveCount(0);
        await settings.getByRole("button", { name: "Close", exact: true }).click();
        await open();
        if (storage === "default") {
          await expect(list).toContainText(clue);
          await expect(editor).toHaveValue(draft);
        } else {
          await expect(notes).toContainText("Session only");
          await expect(editor).toHaveValue("");
          await expect(list.getByRole("listitem")).toHaveCount(0);
          // The new session can restore both downloads without enabling device storage.
          await editor.fill(text);
          await button("Files and storage").click();
          await notes.locator('input[type="file"]').setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from(backup) });
          await button("Add reviewed notes").click();
          await button("Back to notes").click();
          await expect(list).toContainText(clue);
          await expect(editor).toHaveValue(draft);
          await button("Close my notes").click();
          await button("Account").click();
          await expect(warning).toBeVisible();
        }
        expect(seen.flat()).toEqual([]);
      });
    } finally {
      await p.close();
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  });
}
