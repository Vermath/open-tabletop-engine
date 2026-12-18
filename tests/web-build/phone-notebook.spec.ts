import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { selectInspectorPanel } from "../e2e/inspector-navigation.js";
import { expectEmberTable, tableSeat } from "../e2e/table-seats.js";

test("a player keeps writing in the same device notebook across a fully offline reload", async ({ page, context }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const marker = randomUUID();
  const sentence = "Pocket the blue key " + marker;
  const errors: string[] = [];
  let inOfflineEditor = false;
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (request.url().includes(marker) || request.postData()?.includes(marker)) errors.push("Sent note by HTTP");
    if (inOfflineEditor && ["script", "fetch", "xhr"].includes(request.resourceType())) {
      errors.push("Offline notebook requested " + request.resourceType());
    }
  });
  page.on("websocket", socket => socket.on("framesent", frame => {
    if (frame.payload.toString().includes(marker)) errors.push("Sent note by socket");
  }));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog", { name: "My notes" });
  const editor = dialog.getByRole("textbox", { name: "Personal note", exact: true });
  const list = dialog.getByRole("list", { name: "Personal notes" });
  const open = async () => {
    await button("My notes").click();
    await expect(dialog).toBeVisible();
  };
  await tableSeat(page, "player");
  await selectInspectorPanel(page, "Journal");
  await open();
  await editor.fill(sentence);
  await button("Files and storage").click();
  const setting = dialog.getByRole("checkbox", { name: "Open My notes offline" });
  await expect(setting).not.toBeChecked();
  await setting.check();
  await expect(setting).toBeChecked();
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole("status")).toHaveText("Offline");
    await expect(page.getByText(sentence)).toHaveCount(0);
    inOfflineEditor = true;
    await open();
    await expect(button("Files and storage")).toHaveCount(0);
    await expect(editor).toHaveValue(sentence);
    await dialog.getByRole("checkbox", { name: "Task", exact: true }).check();
    await button("Add task").click();
    await expect(list).toContainText(sentence);
    await editor.fill("Unfinished " + marker);
    const downloading = page.waitForEvent("download");
    await button("Save backup").click();
    const backup = await downloading;
    expect(JSON.parse(await readFile(await backup.path(), "utf8"))).toEqual({
      format: "open-tabletop.personal-notebook", version: 1,
      notes: [{
        text: sentence, task: true, done: false, pinned: false,
        createdAt: expect.any(Number), updatedAt: expect.any(Number),
      }],
    });
    inOfflineEditor = false;
    await page.reload();
    await open();
    await expect(editor).toHaveValue("Unfinished " + marker);
    await expect(list).toContainText(sentence);
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("offline-notebook.png") });
    await button("Close my notes").click();
    await button("Remove shortcut").click();
    await page.reload();
    await expect(button("My notes")).toHaveCount(0);
  } finally {
    await context.setOffline(false);
  }
  await page.reload();
  await expectEmberTable(page);
  await selectInspectorPanel(page, "Journal");
  await open();
  await expect(editor).toHaveValue("Unfinished " + marker);
  await expect(list).toContainText(sentence);
  const copies = await page.evaluate((id) => Object.keys(localStorage).filter(key => localStorage.getItem(key)?.includes(id)), marker);
  expect(copies).toHaveLength(1);
  expect(copies[0]).toContain("otte:personal-notes:1:");
  expect(errors).toEqual([]);
});
