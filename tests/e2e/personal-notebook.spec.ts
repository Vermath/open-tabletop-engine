import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectEmberTable, tableApi, tableSeat } from "./table-seats.js";

const notebook = (page: Page) => page.getByRole("dialog", { name: "My notes" });
const notebookButton = (page: Page) => page.getByRole("button", { name: "My notes", exact: true });
const journal = tableApi + "/campaigns/camp_demo/journal";
const saved = (page: Page) => page.evaluate(() => Object.keys(localStorage)
  .filter((key) => key.startsWith("otte:personal-notes:")).map((key) => localStorage.getItem(key)).join(""));

async function openNotes(page: Page) {
  await selectInspectorPanel(page, "Journal");
  await notebookButton(page).click();
  await expect(notebook(page)).toBeVisible();
}

test("a player keeps temporary notes, follows a clue and chooses what stays on this device", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce",
    extraHTTPHeaders: { Origin: baseURL! } });
  const player = await phone.newPage();
  const panel = notebook(player);
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const list = panel.getByRole("list", { name: "Personal notes" });
  const input = panel.getByRole("textbox", { name: "Personal note", exact: true });
  const marker = randomUUID().slice(0, 8);
  const quick = "Ask about the obelisk " + marker;
  const task = "Follow the silver fox " + marker;
  const title = "Where the wildwood begins " + randomUUID().slice(0, 6);
  const headers = () => ({ "idempotency-key": "notes-" + randomUUID() });
  let source: { id: string; updatedAt: string } | undefined;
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
    await expect(panel).toContainText("Session only");
    await input.fill(quick);
    await input.press("Control+Enter");
    await expect(list).toContainText(quick);
    await button("Close my notes").click();
    await notebookButton(player).click();
    await expect(list).toContainText(quick);
    expect(await saved(player)).toBe("");

    await player.reload();
    await expectEmberTable(player);
    await openNotes(player);
    await expect(panel).not.toContainText(quick);
    await input.fill(task);
    await panel.getByRole("checkbox", { name: "Task", exact: true }).check();
    await panel.getByRole("combobox", { name: "Link a table record" }).selectOption({ label: title });
    await button("Add task").click();
    await button("Pin note").click();
    await expect(button("Pin note")).toHaveAttribute("aria-pressed", "true");
    await panel.getByRole("searchbox").fill("wildwood");
    await expect(list).toContainText(task);
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await player.screenshot({ path: info.outputPath("personal-notes-phone.png"), animations: "disabled" });
    }
    await button("Journal · " + title).click();
    await expect(player.getByRole("article", { name: "Journal entry " + title })).toHaveAttribute("data-current", "true");
    await notebookButton(player).click();
    await list.getByRole("checkbox", { name: "To do", exact: true }).check();
    await expect(list.getByRole("checkbox", { name: "Done" })).toBeChecked();
    await button("Files and storage").click();
    await button("Keep on device").click();
    expect(await saved(player)).toBe("");
    await button("Save on this device").click();
    await expect(panel).toContainText("Saved on this device");
    const stored = await saved(player);
    expect(stored).toContain(task);
    expect(stored).not.toContain(title);

    const downloading = player.waitForEvent("download");
    await button("Save backup").click();
    const backup = await downloading;
    const path = await backup.path();
    const content = await readFile(path, "utf8");
    expect(content).toContain(task);
    expect(content).not.toContain(source!.id);
    expect(content).not.toContain(title);
    await player.reload();
    await expectEmberTable(player);
    await openNotes(player);
    await expect(list).toContainText(task);
    await expect(list.getByRole("checkbox", { name: "Done" })).toBeChecked();

    await openNotes(page);
    await expect(notebook(page)).not.toContainText(task);
    expect(await (await page.request.get(journal)).text()).not.toContain(marker);
    await button("Files and storage").click();
    await button("Use session only").click();
    await button("Remove saved copy").click();
    expect(await saved(player)).toBe("");
    await button("Clear notebook").click();
    await button("Erase all notes").click();
    await expect(panel).toContainText("Notebook erased.");
    const file = panel.locator('input[type="file"]');
    await file.setInputFiles(path);
    await expect(panel.getByRole("list", { name: "Notes to add" })).toContainText(task);
    await button("Add reviewed notes").click();
    await file.setInputFiles(path);
    await expect(panel).toContainText("0 new · 1 skipped");
    await button("Cancel").click();
    await button("Back to notes").click();
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list).toContainText(task);
    await expect(list).not.toContainText(title);
    expect(await saved(player)).toBe("");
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
