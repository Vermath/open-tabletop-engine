import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { selectInspectorPanel } from "../e2e/inspector-navigation.js";
import { expectEmberTable, tableSeat } from "../e2e/table-seats.js";

async function signOut(page: Page) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const account = button("Account");
  await (await account.isVisible() ? account : button("Manage")).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await panel.locator(".manage-category-button", { hasText: "Account" }).click();
  await panel.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
}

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
  await expect(editor).toHaveAccessibleDescription(/Autosaves on this device.*unencrypted.*Nothing is shared with the table/);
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

for (const [blocked, blockedOutbox, outcome] of [
  [false, false, "clears offline access when removal is refused"],
  [true, false, "warns if both removal and replacement are blocked"],
  [false, true, "warns if only the outbox stays behind"],
  [true, true, "warns about both a saved shortcut and the outbox"]
] as const) {
  test("notebook logout " + outcome, async ({ page, context }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await tableSeat(page, "player");
    await selectInspectorPanel(page, "Journal");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const note = "Private writing " + randomUUID();
    await button("My notes").click();
    await page.getByRole("textbox", { name: "Personal note", exact: true }).fill(note);
    await button("Add note").click();
    await expect(page.getByRole("list", { name: "Personal notes" })).toContainText(note);
    await button("Files and storage").click();
    await page.getByRole("checkbox", { name: "Open My notes offline" }).check();
    await button("Close my notes").click();

    const original = await page.evaluate(({ blocked, blockedOutbox }) => {
      const pointer = "otte:offline-notebook:1";
      const queue = "otte:outbox:1:" + JSON.stringify(["prior-table", "usr_demo_player"]);
      sessionStorage.setItem(queue, JSON.stringify([{ kind: "chat", data: { body: "Pending clue" } }]));
      sessionStorage.setItem("other-tab-data", "left alone");
      const key = localStorage.getItem(pointer);
      if (!key?.startsWith("otte:personal-notes:1:")) throw new Error("Offline notebook was not enabled");
      const remove = Storage.prototype.removeItem;
      const write = Storage.prototype.setItem;
      // Keep the old transport hint too, so it cannot mask a failed shortcut cleanup.
      Storage.prototype.removeItem = function (name) {
        if (this === localStorage && (name === pointer || name === "otte:sessionTransport")) return;
        if (this === sessionStorage && name === queue) return;
        return remove.call(this, name);
      };
      Storage.prototype.setItem = function (name, value) {
        if (blocked && this === localStorage && name === pointer) throw new DOMException("Blocked", "SecurityError");
        if (blockedOutbox && this === sessionStorage && name === queue) return;
        return write.call(this, name, value);
      };
      return { key, body: localStorage.getItem(key), queue };
    }, { blocked, blockedOutbox });
    expect(original.body).toContain(note);
    await signOut(page);
    const status = page.getByRole("region", { name: "Sign In" }).getByRole("status");
    await expect(status).toBeVisible();
    const after = await page.evaluate(({ key, queue }) => ({
      pointer: localStorage.getItem("otte:offline-notebook:1"), body: localStorage.getItem(key),
      pending: sessionStorage.getItem(queue), unrelated: sessionStorage.getItem("other-tab-data")
    }), { key: original.key, queue: original.queue });
    expect(after.body).toBe(original.body);
    expect(after.unrelated).toBe("left alone");
    if (blockedOutbox) {
      expect(after.pending).toContain("Pending clue");
      await expect(status).toContainText("Queued messages or rolls may remain in this tab");
      await expect(status).toContainText("Close this tab before sharing this device");
    } else {
      expect(after.pending).toBeFalsy();
      await expect(status).not.toContainText("Queued messages");
    }
    if (blocked) {
      expect(after.pointer).toBe(original.key);
      await expect(status).toContainText("couldn’t confirm it cleared offline access");
      await expect(status).toContainText("remove any My notes shortcut or saved sheet before sharing this device");
      return;
    }
    expect(after.pointer).toBe("");
    await expect(status).not.toContainText("couldn’t confirm it cleared offline access");
    if (!blockedOutbox) await expect(status).toHaveText("Signed out");
    // Use a clean tab without the tableSeat sign-in script or storage overrides.
    const offline = await context.newPage();
    await context.setOffline(true);
    try {
      await offline.goto("/");
      await expect(offline.getByRole("status")).toHaveText("Offline");
      await expect(offline.getByRole("button", { name: "My notes", exact: true })).toHaveCount(0);
      await expect(offline.getByText(note)).toHaveCount(0);
      expect(await offline.evaluate(key => localStorage.getItem(key), original.key)).toBe(original.body);
    } finally {
      await context.setOffline(false);
      await offline.close();
    }
  });
}

test("offline notes follow the account’s text size and a refused shortcut removal can be retried at 320px", async ({ page, context }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 740 });
  await tableSeat(page, "player");
  const button = (name: string) => ({ name, exact: true });
  await selectInspectorPanel(page, "Journal");
  await page.getByRole("button", button("My notes")).click();
  const sentence = "Remember the blue key";
  await page.getByRole("textbox", button("Personal note")).fill(sentence);
  await page.getByRole("button", button("Add note")).click();
  await page.getByRole("button", button("Files and storage")).click();
  await page.getByRole("checkbox", { name: "Open My notes offline" }).check();
  await page.getByRole("button", button("Close my notes")).click();
  await page.getByRole("button", button("Account")).click();
  const size = page.getByRole("combobox", { name: "Text size", exact: true });
  await size.selectOption("largest");
  const offline = await context.newPage();
  await offline.setViewportSize({ width: 320, height: 740 });
  await context.setOffline(true);
  try {
    await offline.goto("/");
    const root = offline.locator("html");
    await expect(root).toHaveAttribute("data-text-size", "largest");
    await offline.getByRole("button", button("My notes")).press("Enter");
    const dialog = offline.getByRole("dialog", { name: "My notes" });
    const editor = dialog.getByRole("textbox", button("Personal note"));
    await expect(editor).toBeFocused();
    expect(await editor.evaluate(input => parseFloat(getComputedStyle(input).fontSize))).toBeGreaterThan(20);
    await expect(dialog.getByText(sentence)).toBeVisible();
    for (const area of [root, dialog, dialog.locator(".notebook-body")]) {
      expect(await area.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    }
    if (process.env.OTTE_E2E_EVIDENCE) await offline.screenshot({ path: info.outputPath("offline-notebook-largest.png") });
    await size.selectOption("larger");
    await expect(root).toHaveAttribute("data-text-size", "larger");
    await size.selectOption("system");
    await expect(root).not.toHaveAttribute("data-text-size");
    await expect(editor).toBeFocused();
    await offline.getByRole("button", button("Close my notes")).press("Enter");
    await offline.evaluate(() => {
      const original = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (key: string) {
        if (this !== localStorage || key !== "otte:offline-notebook:1") return original.call(this, key);
        Storage.prototype.removeItem = original;
      };
    });
    const remove = offline.getByRole("button", button("Remove shortcut"));
    await remove.press("Enter");
    await expect(offline.getByRole("alert")).toContainText("Couldn’t remove the shortcut");
    await expect(remove).toBeFocused();
    await remove.press("Enter");
    await expect(offline.getByRole("heading", { name: "Waiting for the table" })).toBeFocused();
    await expect(offline.getByRole("alert")).toHaveCount(0);
    await expect(offline.getByRole("button", button("My notes"))).toHaveCount(0);
  } finally {
    await context.setOffline(false);
    await offline.close();
  }
});

test("removing an offline shortcut leaves only a conflicting draft for recovery until sign-out", async ({ page, context }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await tableSeat(page, "player");
  await selectInspectorPanel(page, "Journal");
  const button = (name: string) => ({ name, exact: true });
  await page.getByRole("button", button("My notes")).click();
  await page.getByRole("button", button("Files and storage")).click();
  await page.getByRole("checkbox", { name: "Open My notes offline" }).check();
  const key = await page.evaluate(() => localStorage.getItem("otte:offline-notebook:1"));
  expect(key).toBeTruthy();
  const other = await context.newPage();
  const saved = "A dragon " + randomUUID();
  const unsaved = "Another clue " + randomUUID();
  const recovery = page.getByRole("dialog", { name: "Unsaved draft" });
  await context.setOffline(true);
  try {
    await page.reload();
    await other.goto("/");
    for (const tab of [page, other]) {
      await tab.getByRole("button", button("My notes")).click();
      await expect(tab.getByRole("dialog", { name: "My notes" })).toBeVisible();
    }
    const editor = { name: "Personal note", exact: true };
    await other.getByRole("textbox", editor).fill(saved);
    await expect(page.getByText(/These notes changed in another tab/)).toBeVisible();
    await page.getByRole("textbox", editor).fill(unsaved);
    await other.getByRole("button", button("Close my notes")).click();
    await other.getByRole("button", button("Remove shortcut")).click();
    await expect(recovery).toBeVisible();
    const draft = recovery.getByRole("textbox", { name: "Draft text" });
    await expect(draft).toHaveValue(unsaved);
    await expect(draft).not.toBeEditable();
    await expect(page.getByRole("button", button("Add note"))).toHaveCount(0);
    await expect(recovery).not.toContainText(saved);
    await expect(recovery.getByRole("button", button("Discard and close"))).toBeVisible();
    const downloading = page.waitForEvent("download");
    await recovery.getByRole("button", button("Save draft file")).click();
    expect(await readFile(await (await downloading).path(), "utf8")).toBe(unsaved);
    const stored = await page.evaluate(id => localStorage.getItem(id), key!);
    expect(stored).toContain(saved);
    expect(stored).not.toContain(unsaved);
  } finally {
    await context.setOffline(false);
  }

  // The remaining in-memory text must disappear when the account signs out elsewhere.
  await other.reload();
  await expectEmberTable(other);
  await expect(recovery).toBeVisible();
  await signOut(other);
  await expect(recovery).toHaveCount(0);
  await expect(page.getByRole("button", button("My notes"))).toHaveCount(0);
});

test("offline notes keep only unsaved text when storage reads fail across reconnect", async ({ page, context }) => {
  test.setTimeout(90_000);
  const saved = "Finished note " + randomUUID();
  const draft = "Unfinished clue " + randomUUID();
  const button = (name: string) => ({ name, exact: true });
  await tableSeat(page, "player");
  await selectInspectorPanel(page, "Journal");
  await page.getByRole("button", button("My notes")).click();
  await page.getByRole("textbox", button("Personal note")).fill(saved);
  await page.getByRole("button", button("Add note")).click();
  await page.getByRole("button", button("Files and storage")).click();
  await page.getByRole("checkbox", { name: "Open My notes offline" }).check();
  await page.getByRole("button", button("Close my notes")).click();
  const offline = await context.newPage();
  await offline.setViewportSize({ width: 390, height: 844 });
  await context.setOffline(true);
  try {
    await offline.goto("/");
    await offline.getByRole("button", button("My notes")).click();
    await expect(offline.getByText(saved)).toBeVisible();
    await offline.evaluate(() => {
      const read = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        if (this === localStorage) throw new DOMException("Access blocked", "SecurityError");
        return read.call(this, key);
      };
    });
    await offline.getByRole("textbox", button("Personal note")).fill(draft);
    await context.setOffline(false);
    const recovery = offline.getByRole("dialog", { name: "Unsaved draft" });
    await expect(recovery).toBeVisible();
    await expect(offline.getByRole("status")).toHaveText("Local copy");
    const text = recovery.getByRole("textbox", button("Draft text"));
    await expect(text).toHaveValue(draft);
    await expect(text).not.toBeEditable();
    await expect(offline.getByText(saved)).toHaveCount(0);
    await expect(offline.getByRole("button", button("Save backup"))).toHaveCount(0);
    const downloading = offline.waitForEvent("download");
    await recovery.getByRole("button", button("Save draft file")).click();
    expect(await readFile(await (await downloading).path(), "utf8")).toBe(draft);
    const copy = await page.evaluate(() => localStorage.getItem(localStorage.getItem("otte:offline-notebook:1")!));
    expect(copy).toContain(saved);
    expect(copy).not.toContain(draft);

    // The explicit logout event must still end recovery even while reads fail.
    await signOut(page);
    await expect(recovery).toHaveCount(0);
    await expect(offline.getByRole("button", button("My notes"))).toHaveCount(0);
  } finally {
    await context.setOffline(false);
    await offline.close();
  }
});

test("a damaged offline notebook leaves a downloadable draft and a healthy one can retry a failed write", async ({ page, context }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 740 });
  await tableSeat(page, "player");
  await selectInspectorPanel(page, "Journal");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog", { name: "My notes" });
  const editor = dialog.getByRole("textbox", { name: "Personal note", exact: true });
  await button("My notes").click();
  await editor.fill("Original clue");
  await button("Files and storage").click();
  await dialog.getByRole("checkbox", { name: "Open My notes offline" }).check();
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole("status")).toHaveText("Offline");
    const damaged = "Broken copy " + randomUUID();
    const saved = await page.evaluate(value => {
      const key = localStorage.getItem("otte:offline-notebook:1")!;
      const raw = localStorage.getItem(key)!;
      localStorage.setItem(key, value);
      return { key, raw };
    }, damaged);
    await button("My notes").press("Enter");
    await expect(editor).toBeFocused();
    await expect(editor).toHaveAccessibleDescription(/contents are untouched.*disappear when you close My notes/);
    const text = "Look under the arch 🌒\n" + randomUUID();
    await editor.fill(text);
    await expect(dialog).not.toContainText(damaged);
    await expect(dialog).not.toContainText(/Offline access changed|temporary notes/);
    for (const name of ["Add note", "Save backup", "Retry autosave", "Review saved copy"]) {
      await expect(button(name)).toHaveCount(0);
    }
    await editor.press("Escape");
    await expect(button("Keep editing")).toBeFocused();
    await button("Keep editing").press("Enter");
    await expect(editor).toHaveValue(text);
    const downloading = page.waitForEvent("download");
    await button("Save draft file").click();
    expect(await readFile(await (await downloading).path(), "utf8")).toBe(text);
    await button("Close my notes").click();
    await button("Discard and close").click();
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(key => localStorage.getItem(key), saved.key)).toBe(damaged);

    // A healthy notebook with a later transient write failure keeps its normal retry path.
    await page.evaluate(({ key, raw }) => {
      localStorage.setItem(key, raw);
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (this !== localStorage || name !== key) return write.call(this, name, value);
        Storage.prototype.setItem = write;
        throw new DOMException("Temporarily full", "QuotaExceededError");
      };
    }, saved);
    await button("My notes").click();
    await expect(editor).toHaveValue("Original clue");
    await editor.fill(text);
    await expect(dialog).toContainText("Draft not saved");
    await button("Retry autosave").click();
    await expect(dialog).toContainText("Draft saved on this device");
    await button("Close my notes").click();
    await button("My notes").click();
    await expect(editor).toHaveValue(text);
  } finally {
    await context.setOffline(false);
  }
});
