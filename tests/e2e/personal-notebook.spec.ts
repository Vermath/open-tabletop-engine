import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Download, type Page } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectEmberTable, tableApi, tableSeat, watchForSentText } from "./table-seats.js";

const notebook = (page: Page) => page.getByRole("dialog", { name: "My notes" });
const notebookButton = (page: Page) => page.getByRole("button", { name: "My notes", exact: true });
const downloadedText = async (file: Download) => readFile(await file.path(), "utf8");
const journal = tableApi + "/campaigns/camp_demo/journal";
const saved = (page: Page) => page.evaluate(() => Object.keys(localStorage)
  .filter((key) => key.startsWith("otte:personal-notes:")).map((key) => localStorage.getItem(key)).join(""));

async function openNotes(page: Page) {
  await selectInspectorPanel(page, "Journal");
  await notebookButton(page).click();
  await expect(notebook(page)).toBeVisible();
}

test("a player autosaves unfinished writing, follows a clue and chooses what stays on this device", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce",
    extraHTTPHeaders: { Origin: baseURL! } });
  const player = await phone.newPage();
  const panel = notebook(player);
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const list = panel.getByRole("list", { name: "Personal notes" });
  const input = panel.getByRole("textbox", { name: "Personal note", exact: true });
  const link = panel.getByRole("combobox", { name: "Link a table record" });
  const marker = randomUUID().slice(0, 8);
  const quick = "Ask about the obelisk " + marker;
  const task = "اتبع الثعلب · Cafe\u0301 🦊 " + marker;
  const title = "Where the wildwood begins " + randomUUID().slice(0, 6);
  const headers = () => ({ "idempotency-key": "notes-" + randomUUID() });
  let source: { id: string; updatedAt: string } | undefined;
  async function setVisibility(visibility: "gm_only" | "public") {
    const change = await page.request.patch(tableApi + "/journal/" + source!.id, {
      headers: headers(), data: { visibility, expectedUpdatedAt: source!.updatedAt },
    });
    expect(change.ok(), await change.text()).toBe(true);
    source = await change.json();
  }
  async function saveWhileHidden(action: "Save edit" | "Add task") {
    await link.selectOption({ label: title });
    await setVisibility("gm_only");
    await expect(link.locator("option:checked")).toHaveText("Reference unavailable");
    await button(action).click();
    await expect(list).toContainText("Reference unavailable");
    await expect(list.getByRole("button", { name: /^(Journal|Scene|Character) · / })).toHaveCount(0);
    const stored = await saved(player);
    expect(JSON.parse(stored).notes[0].link).toEqual({ kind: "journal", id: source!.id });
    expect(stored).not.toContain(title);
    await setVisibility("public");
    await expect(button("Journal · " + title)).toBeVisible();
  }
  const leaks: string[] = [];
  player.on("request", (request) => {
    if (request.url().includes(marker) || request.postData()?.includes(marker)) leaks.push(request.method());
  });
  try {
    await tableSeat(page, "gm");
    const response = await page.request.post(journal, { headers: headers(), data: { title, body: "Look for tracks.", visibility: "public" } });
    expect(response.ok(), await response.text()).toBe(true);
    source = await response.json();
    await tableSeat(player, "player");
    await openNotes(player);
    await expect(panel).toContainText("Autosaves on this device");
    await input.fill(quick);
    await input.dispatchEvent("keydown", { key: "Enter", ctrlKey: true, isComposing: true });
    await input.dispatchEvent("keydown", { key: "Enter", ctrlKey: true, keyCode: 229 });
    await expect(input).toHaveValue(quick);
    await expect(list.getByRole("listitem")).toHaveCount(0);
    await expect(panel).toContainText("Draft saved on this device");
    expect(await saved(player)).toContain(quick);
    await player.reload();
    await expectEmberTable(player);
    await openNotes(player);
    await expect(input).toHaveValue(quick);
    // On edit the unavailable journal must not silently revert to this scene.
    await link.selectOption((await link.locator('option[value^="scene:"]').first().getAttribute("value"))!);
    await input.press("Control+Enter");
    await expect(list).toContainText(quick);
    await button("Close my notes").click();
    await notebookButton(player).click();
    await expect(list).toContainText(quick);
    await expect(input).toHaveValue("");
    await button("Edit note").click();
    await button("Cancel").click();
    await expect(input).toHaveValue("");
    await button("Edit note").click();
    await input.fill(quick + " tonight");
    await button("Close my notes").click();
    await player.reload();
    await expectEmberTable(player);
    await openNotes(player);
    await expect(input).toHaveValue(quick + " tonight");
    await expect(button("Save edit")).toBeEnabled();
    await button("Discard draft").click();
    await expect(button("Keep editing")).toBeFocused();
    await expect(button("Keep editing")).toHaveAccessibleDescription(/Your saved entry won’t change/);
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await player.screenshot({ path: info.outputPath("draft-discard-phone.png"), animations: "disabled" });
    }
    await player.keyboard.press("Escape");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(quick + " tonight");
    expect(await saved(player)).toContain(quick + " tonight");
    await button("Discard draft").click();
    await player.keyboard.press("Tab");
    await expect(button("Discard")).toBeFocused();
    await player.keyboard.press("Enter");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("");
    await expect(list).toContainText(quick);
    expect(await saved(player)).not.toContain("tonight");
    await button("Edit note").click();
    await saveWhileHidden("Save edit");
    await button("Delete note").click();
    await button("Delete").click();
    await expect(list.getByRole("listitem")).toHaveCount(0);
    await input.fill(task);
    await expect(input).toHaveCSS("direction", "rtl");
    await panel.getByRole("checkbox", { name: "Task", exact: true }).check();
    await saveWhileHidden("Add task");
    // A saved row can stay mounted while the player writes. Its actions
    // must preserve the most recent keystroke in browser storage.
    await input.fill(quick);
    await input.pressSequentially(" at dusk");
    await button("Pin note").click();
    await expect(button("Pin note")).toHaveAttribute("aria-pressed", "true");
    await expect(panel).toContainText("Pinned.");
    expect(await saved(player)).toContain(quick + " at dusk");
    await button("Discard draft").click();
    await expect(button("Keep editing")).toHaveAccessibleDescription(/cannot be undone/);
    await button("Keep editing").click();
    await expect(input).toHaveValue(quick + " at dusk");
    await button("Discard draft").click();
    await button("Discard").click();
    await expect(input).toHaveValue("");
    await panel.getByRole("searchbox").fill("CAFÉ");
    await expect(list.locator("li > p")).toHaveCSS("direction", "rtl");
    await expect(list.locator("li > p")).toHaveText(task);
    await panel.getByRole("searchbox").fill("wildwood");
    await expect(list).toContainText(task);
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await player.screenshot({ path: info.outputPath("personal-notes-phone.png"), animations: "disabled" });
    }
    await button("Journal · " + title).click();
    const article = player.getByRole("article", { name: "Journal entry " + title });
    await expect(article).toHaveAttribute("data-current", "true");
    await expect(article).toBeFocused();
    // Changing the filter must leave focus in the field, even if a selected
    // result reappears. A second explicit notebook visit must reveal it.
    const search = player.getByRole("textbox", { name: "Search journal", exact: true });
    await search.fill(marker);
    await expect(article).toBeHidden();
    await search.fill(title);
    await expect(article).toBeVisible();
    await expect(search).toBeFocused();
    await search.fill(marker);
    await expect(article).toBeHidden();
    await notebookButton(player).click();
    await button("Journal · " + title).click();
    await expect(search).toHaveValue("");
    await expect(article).toBeFocused();
    await expect(article).toBeInViewport();
    await notebookButton(player).click();
    await list.getByRole("checkbox", { name: "To do", exact: true }).check();
    await expect(list.getByRole("checkbox", { name: "Done" })).toBeChecked();
    await input.fill(quick + " unfinished");
    await button("Files and storage").click();
    await expect(panel).toContainText("Autosaves on this device");
    await expect(panel).toContainText("without links or drafts");
    const draftFile = player.waitForEvent("download");
    await button("Save draft file").click();
    expect(await downloadedText(await draftFile)).toBe(quick + " unfinished");
    const stored = await saved(player);
    expect(stored).toContain(task);
    expect(stored).toContain(quick + " unfinished");
    expect(stored).not.toContain(title);

    const downloading = player.waitForEvent("download");
    await button("Save backup").click();
    const backup = await downloading;
    const path = await backup.path();
    const content = await readFile(path, "utf8");
    expect(content).toContain(task);
    expect(content).not.toContain(quick);
    expect(content).not.toContain(source!.id);
    expect(content).not.toContain(title);
    await player.reload();
    await expectEmberTable(player);
    await openNotes(player);
    await expect(list).toContainText(task);
    await expect(input).toHaveValue(quick + " unfinished");
    await expect(list.getByRole("checkbox", { name: "Done" })).toBeChecked();

    await openNotes(page);
    await expect(notebook(page)).not.toContainText(task);
    expect(await (await page.request.get(journal)).text()).not.toContain(marker);
    await button("Files and storage").click();
    await button("Use session only").click();
    await button("Remove saved copy").click();
    expect(await saved(player)).not.toContain(marker);
    await button("Clear notebook").click();
    await button("Erase all notes").click();
    await expect(panel).toContainText("Notebook erased.");
    const file = panel.locator('input[type="file"]');
    await file.setInputFiles(path);
    await expect(panel.getByRole("list", { name: "Notes to add" })).toContainText(task);
    await expect(button("Add reviewed notes")).toHaveAccessibleDescription(/this session only.*Reloading or signing out clears them/);
    await button("Add reviewed notes").click();
    await expect(panel).toContainText("Reviewed entries added for this session only. Keep your backup.");
    await file.setInputFiles(path);
    await expect(panel).toContainText("0 new · 1 skipped");
    await button("Cancel").click();
    await button("Back to notes").click();
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list).toContainText(task);
    await expect(list).not.toContainText(title);
    expect(await saved(player)).not.toContain(marker);
    await input.fill(quick);
    await expect(panel).toContainText("Draft kept in this session");
    await player.reload();
    await expectEmberTable(player);
    await openNotes(player);
    await expect(panel).toContainText("Session only");
    await expect(input).toHaveValue("");
    await expect(list.getByRole("listitem")).toHaveCount(0);
    await button("Files and storage").click();
    await button("Keep on device").click();
    await button("Save on this device").click();
    await expect(panel).toContainText("Autosaves on this device");
    expect(leaks).toEqual([]);
  } finally {
    await phone.close();
    if (source) {
      const cleanup = await page.request.delete(tableApi + "/journal/" + source.id, {
        headers: headers(), params: { expectedUpdatedAt: source.updatedAt },
      });
      expect(cleanup.ok(), await cleanup.text()).toBe(true);
    }
  }
});

test("restore repeated notebook entries only after a fresh review", async ({ page }, info) => {
  test.setTimeout(90_000);
  const marker = randomUUID();
  const sent = watchForSentText(page, marker);
  const text = "Check the watchtower " + marker;
  const draft = "Unfinished map " + marker;
  await tableSeat(page, "player");
  await openNotes(page);
  const panel = notebook(page);
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const input = panel.getByRole("textbox", { name: "Personal note", exact: true });
  const list = panel.getByRole("list", { name: "Personal notes" });
  const addTask = async () => {
    await input.fill(text);
    await panel.getByRole("checkbox", { name: "Task", exact: true }).check();
    await button("Add task").click();
  };
  // Exercise the actual portable backup. The pinned task sorts first in the
  // notebook, but comes last in the file behind a note and a second task.
  await addTask();
  await button("Pin note").click();
  await list.getByRole("checkbox", { name: "To do" }).check();
  await addTask();
  await input.fill(text);
  await button("Add note").click();
  const original = JSON.parse(await saved(page)).notes as { id: string }[];
  await button("Files and storage").click();
  const downloading = page.waitForEvent("download");
  await button("Save backup").click();
  const backup = await downloading;
  const rows = JSON.parse(await downloadedText(backup)).notes as { updatedAt: number }[];
  expect(new Set(rows.map(row => row.updatedAt)).size).toBe(3);
  await button("Back to notes").click();
  for (let i = 0; i < 2; i++) {
    await list.getByRole("listitem").filter({ has: page.getByRole("checkbox") }).first().getByRole("button", { name: "Delete note" }).click();
    await button("Delete").click();
  }
  await input.fill(draft);
  await expect(panel).toContainText("Draft saved on this device");
  const before = JSON.parse(await saved(page));
  expect(before.notes).toEqual([original[0]]);
  await page.setViewportSize({ width: 320, height: 740 });
  await button("Files and storage").click();
  const preview = panel.getByRole("list", { name: "Notes to add" });
  const repeat = panel.getByRole("checkbox", { name: "Include repeated entries" });
  const review = async () => {
    await panel.locator('input[type="file"]').setInputFiles(await backup.path());
    await expect(panel).toContainText("1 new · 2 skipped");
    await expect(repeat).not.toBeChecked();
    await expect(preview.getByRole("listitem")).toHaveCount(1);
    await expect(preview.locator("small")).toContainText(/^Task · /);
    await repeat.check();
    await expect(panel).toContainText("3 to add · 0 skipped");
    await expect(preview.locator("small")).toHaveText([/^Note · /, /^Task · /, /^Completed task · Pinned · /]);
    await expect(preview.locator("p")).toHaveText([text, text, text]);
    expect(await preview.locator("time").evaluateAll(times => times.map(time => time.getAttribute("datetime"))))
      .toEqual(rows.map(row => new Date(row.updatedAt).toISOString()));
  };
  await review();
  await expect(repeat).toHaveAccessibleDescription(/even within this file/);
  await preview.scrollIntoViewIfNeeded();
  expect(await panel.evaluate(node => [node, ...node.querySelectorAll(".notebook-body, .notebook-confirm, ul, li")]
    .every(item => item.scrollWidth <= item.clientWidth + 1))).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("repeated-notes-phone.png") });
  await button("Cancel").click();
  await expect(button("Review backup")).toBeFocused();
  expect(JSON.parse(await saved(page))).toEqual(before);
  await review();
  await expect(button("Add reviewed notes")).toHaveAccessibleDescription(/on this device, even after sign-out/);
  await button("Add reviewed notes").click();
  await expect(panel).toContainText("Reviewed entries added. Saved on this device.");
  const restored = JSON.parse(await saved(page));
  expect(restored.draft).toEqual(before.draft);
  expect(restored.notes).toMatchObject([...before.notes, ...rows]);
  expect(new Set([...original, ...restored.notes.slice(1)].map(row => row.id)).size).toBe(6);
  await page.reload();
  await expectEmberTable(page);
  await openNotes(page);
  await expect(input).toHaveValue(draft);
  await expect(list.getByRole("listitem")).toHaveCount(4);
  await expect(list.getByRole("checkbox", { name: "Done" })).toBeChecked();
  await expect(list.getByRole("checkbox", { name: "To do" })).not.toBeChecked();
  await expect(list.getByRole("button", { name: "Pin note", pressed: true })).toHaveCount(1);
  expect(JSON.parse(await saved(page))).toEqual(restored);
  expect(sent).toEqual([]);
});

test("temporary notes survive a disconnect but close when another live tab signs out", async ({ page, context }) => {
  test.setTimeout(90_000);
  // Keep the editor tab free of fixture login scripts so Refresh reads the new identity.
  const other = await context.newPage();
  await tableSeat(other, "player");
  await page.goto(other.url());
  await expectEmberTable(page);
  await openNotes(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const input = notebook(page).getByRole("textbox", { name: "Personal note", exact: true });
  await button("Files and storage").click();
  await button("Use session only").click();
  await button("Remove saved copy").click();
  await button("Back to notes").click();
  const text = "Temporary clue " + randomUUID();
  await context.setOffline(true);
  try {
    await input.fill(text);
    await expect(notebook(page)).toContainText("Draft kept in this session");
    await button("Close my notes").click();
    await notebookButton(page).click();
    await expect(input).toHaveValue(text);
    expect(await saved(page)).not.toContain(text);
  } finally {
    await context.setOffline(false);
  }
  const account = other.getByRole("button", { name: "Account", exact: true });
  await (await account.isVisible() ? account : other.getByRole("button", { name: "Manage", exact: true })).click();
  const panel = other.getByRole("region", { name: "Manage workspace panel" });
  await panel.locator(".manage-category-button", { hasText: "Account" }).click();
  await expect(input).toHaveValue(text);
  await panel.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(other.getByRole("heading", { name: "Sign In" })).toBeVisible();
  await expect(notebook(page)).toHaveCount(0);
  await expect(notebookButton(page)).toHaveCount(0);
  const refresh = button("Refresh for My notes");
  await expect(refresh).toBeVisible();
  await other.close();

  // Another login alone cannot restore the old editor or hand it to a new seat.
  await tableSeat(await context.newPage(), "gm");
  await expect(refresh).toBeVisible();
  await expect(notebookButton(page)).toHaveCount(0);
  await Promise.all([page.waitForEvent("load"), refresh.click()]);
  await expectEmberTable(page);
  await openNotes(page);
  await expect(input).toHaveValue("");
  await expect(notebook(page)).toContainText("Autosaves on this device");
  expect(await saved(page)).toBe("session-only");
});

test("a long paste stays intact and protects the last saved draft until it fits", async ({ page }) => {
  await tableSeat(page, "player");
  await openNotes(page);
  const panel = notebook(page);
  const input = panel.getByRole("textbox", { name: "Personal note", exact: true });
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const warns = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  const text = "🌒".repeat(9999) + "OK";
  await input.fill(text);
  await expect(panel).toContainText("Draft saved on this device");
  expect(await warns()).toBe(false);
  const original = await saved(page);
  expect(original).toContain(text);
  await input.fill(text + " spare");
  await expect(input).toHaveValue(text + " spare");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(panel).toContainText("Over the 20,000 character limit");
  await expect(button("Add note")).toBeDisabled();
  await input.press("Control+Enter");
  expect(await saved(page)).toEqual(original);
  expect(await warns()).toBe(true);
  const downloading = page.waitForEvent("download");
  await button("Save draft file").click();
  expect(await downloadedText(await downloading)).toBe(text + " spare");
  await button("Files and storage").click();
  await expect(button("Clear notebook")).toBeDisabled();
  await button("Back to notes").click();
  await input.fill(text.slice(0, -2) + "Go");
  await expect(panel).toContainText("Draft saved on this device");
  expect(await warns()).toBe(false);
  await button("Add note").click();
  await page.reload();
  await expectEmberTable(page);
  await openNotes(page);
  await expect(input).toHaveValue("");
  await expect(panel.getByRole("list", { name: "Personal notes" })).toContainText(text.slice(0, -2) + "Go");
});

test("two tabs protect local drafts and report quota failures without losing the editor", async ({ page, context }) => {
  test.setTimeout(90_000);
  await tableSeat(page, "player");
  await openNotes(page);
  const note = (tab: Page) => notebook(tab).getByRole("textbox", { name: "Personal note", exact: true });
  await note(page).fill("An earlier clue");
  const other = await context.newPage();
  await other.goto(page.url());
  await expectEmberTable(other);
  await openNotes(other);
  await notebook(other).getByRole("button", { name: "Discard draft" }).click();
  await expect(notebook(other).getByRole("button", { name: "Keep editing" })).toBeFocused();
  await note(page).fill("The first clue");
  await expect(notebook(other)).toContainText("changed in another tab");
  await expect(notebook(other).getByRole("button", { name: "Discard", exact: true })).toHaveCount(0);
  await expect(notebook(other).getByRole("button", { name: "Review saved copy" })).toBeFocused();
  await expect(note(other)).toHaveValue("An earlier clue");
  expect(await saved(other)).toContain("The first clue");
  await note(other).fill("Competing clue");
  await expect(notebook(other)).toContainText("Draft not saved");
  await expect(notebook(other).getByRole("button", { name: "Save draft file" })).toBeEnabled();
  await expect(notebook(other).getByRole("button", { name: "Add note" })).toBeDisabled();
  await note(other).press("Control+Enter");
  await expect(note(other)).toHaveValue("Competing clue");
  expect(await saved(other)).not.toContain("Competing");
  await other.close();
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    window.addEventListener("release-test-quota", () => { Storage.prototype.setItem = save; }, { once: true });
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("otte:personal-notes:")) throw new DOMException("Unavailable", "QuotaExceededError");
      save.call(this, key, value);
    };
  });
  await note(page).fill("A newer clue");
  await expect(notebook(page)).toContainText("Draft not saved");
  await expect(notebook(page)).toContainText("Your latest changes aren’t saved");
  await expect(note(page)).toHaveValue("A newer clue");
  await notebook(page).getByRole("button", { name: "Close my notes" }).click();
  await expect(notebook(page)).toContainText("Close without saving");
  await expect(notebook(page).getByRole("button", { name: "Keep editing" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(note(page)).toBeFocused();
  await expect(note(page)).toHaveValue("A newer clue");
  expect(await saved(page)).toContain("The first clue");
  expect(await saved(page)).not.toContain("A newer clue");
  const button = (name: string) => notebook(page).getByRole("button", { name, exact: true });
  await button("Review saved copy").click();
  const comparison = notebook(page).getByRole("region", { name: "Compare drafts" });
  await expect(comparison).toContainText("The first clue");
  await expect(comparison).toContainText("A newer clue");
  await expect(button("Keep editing")).toBeFocused();
  await expect(button("Keep both")).toHaveCount(0);
  await button("Restore saved draft").click();
  await expect(note(page)).toBeFocused();
  await expect(note(page)).toHaveValue("The first clue");
  await note(page).fill("The clue to keep");
  await expect(button("Retry autosave")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("release-test-quota")));
  await button("Retry autosave").click();
  await expect(note(page)).toBeFocused();
  await expect(notebook(page)).toContainText("Autosaves on this device");
  await expect(button("Retry autosave")).toHaveCount(0);
  expect(await saved(page)).toContain("The clue to keep");
});

test("Back protects a conflicting notebook draft and still works after discard or autosave", async ({ page, context }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await tableSeat(page, "player");
  await selectInspectorPanel(page, "Chat");
  await expect(page).toHaveURL(/\/panel\/chat$/);
  await openNotes(page);
  await expect(page).toHaveURL(/\/panel\/journal$/);
  const other = await context.newPage();
  await other.goto(page.url());
  await expectEmberTable(other);
  await openNotes(other);
  const input = (tab: Page) => notebook(tab).getByRole("textbox", { name: "Personal note", exact: true });
  const button = (name: string) => notebook(page).getByRole("button", { name, exact: true });
  await input(other).fill("The saved clue");
  await expect(notebook(page)).toContainText("changed in another tab");
  await input(page).fill("Only in this tab");
  await expect(notebook(page)).toContainText("Draft not saved");
  await page.goBack();
  await expect(page).toHaveURL(/\/panel\/journal$/);
  await expect(input(page)).toHaveValue("Only in this tab");
  await button("Review saved copy").click();
  await expect(notebook(page)).toContainText("The saved clue");
  await button("Keep editing").click();
  await button("Close my notes").click();
  await button("Discard and close").click();
  await page.goBack();
  await expect(page).toHaveURL(/\/panel\/chat$/);
  await openNotes(page);
  await expect(input(page)).toHaveValue("The saved clue");
  await input(page).fill("Now on this device");
  await expect(notebook(page)).toContainText("Draft saved on this device");
  await page.goBack();
  await expect(page).toHaveURL(/\/panel\/chat$/);
  await openNotes(page);
  await expect(input(page)).toHaveValue("Now on this device");
  await button("Close my notes").click();
  await expect(notebook(page)).toHaveCount(0);
});

test("a player can compare and keep two drafts without overriding a later edit or device opt-out", async ({ page, context }, info) => {
  test.setTimeout(90_000);
  await tableSeat(page, "player");
  await openNotes(page);
  const other = await context.newPage();
  await other.setViewportSize({ width: 390, height: 844 });
  await other.goto(page.url());
  await expectEmberTable(other);
  await openNotes(other);
  const note = (tab: Page) => notebook(tab).getByRole("textbox", { name: "Personal note", exact: true });
  const button = (name: string) => notebook(other).getByRole("button", { name, exact: true });
  const comparison = notebook(other).getByRole("region", { name: "Compare drafts" });
  await note(page).fill("A mirror in the crypt");
  await expect(notebook(other)).toContainText("changed in another tab");
  await note(other).fill("Ask the ferryman for his name");
  await notebook(other).getByRole("checkbox", { name: "Task", exact: true }).check();
  await button("Review saved copy").click();
  await expect(comparison).toContainText("A mirror in the crypt");
  await note(page).fill("Two mirrors under the bridge");
  await button("Keep both").click();
  await expect(notebook(other)).toContainText("changed again");
  await expect(button("Review saved copy")).toBeFocused();
  await expect(note(other)).toHaveValue("Ask the ferryman for his name");
  expect(await saved(other)).not.toContain("ferryman");
  await button("Review saved copy").click();
  await expect(comparison).toContainText("Two mirrors under the bridge");
  await expect(comparison).toContainText("Saved draft · 0 finished entries");
  await expect(notebook(other)).toContainText("Autosave is paused");
  await expect(comparison).toContainText("Ask the ferryman for his name");
  expect(await comparison.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE) await other.screenshot({ path: info.outputPath("draft-recovery-phone.png") });
  await button("Keep both").click();
  await expect(note(other)).toHaveValue("Two mirrors under the bridge");
  await expect(notebook(other)).toContainText("Autosaves on this device");
  await expect(notebook(other).getByText(/Your text was added separately/)).toBeVisible();
  await expect(notebook(other).getByRole("list", { name: "Personal notes" })).toContainText("Ask the ferryman for his name");
  await expect(notebook(other).getByRole("checkbox", { name: "To do" })).not.toBeChecked();

  await button("Files and storage").click();
  await button("Use session only").click();
  await button("Remove saved copy").click();
  await expect(notebook(other)).toContainText("Browser copy removed");
  await notebook(page).getByRole("button", { name: "Review saved copy" }).click();
  await expect(notebook(page)).toContainText("Device storage was turned off");
  await expect(notebook(page).getByRole("button", { name: "Keep both" })).toHaveCount(0);
  await notebook(page).getByRole("button", { name: "Load saved copy" }).click();
  await expect(note(page)).toHaveValue("");
  await expect(notebook(page)).toContainText("Session only");
  expect(await saved(page)).not.toMatch(/ferryman|mirrors/);
  await other.close();
});
