import { expect, test } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableSeat } from "./table-seats.js";

test("a player can review and clear only their own local notebook, preserving edits from another tab", async ({ page, context }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tableSeat(page, "player");
  await selectInspectorPanel(page, "Journal");
  await page.getByRole("button", { name: "My notes", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "My notes" });
  await panel.getByRole("textbox", { name: "Personal note", exact: true }).fill("Find the ferryman");
  await panel.getByRole("button", { name: "Add note", exact: true }).click();
  await panel.getByRole("textbox", { name: "Personal note", exact: true }).fill("Unfinished private clue");
  await panel.getByRole("button", { name: "Close my notes" }).click();
  const key = await page.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith("otte:personal-notes:1:"))!);
  expect(key).toBeTruthy();
  await page.evaluate((name) => localStorage.setItem(name + "-other", "other account"), key);

  await page.getByRole("button", { name: "Account", exact: true }).click();
  const device = page.locator("#device-storage");
  const summary = device.locator("summary");
  await summary.click();
  const clear = device.getByRole("button", { name: "Clear My notes", exact: true });
  const confirm = device.getByRole("button", { name: "Clear from device", exact: true });
  const cancel = device.getByRole("button", { name: "Cancel", exact: true });
  await expect(clear).toBeVisible();
  await clear.press("Enter");
  await expect(cancel).toBeFocused();
  await expect(cancel).toHaveAccessibleDescription(/Save backup exports finished entries only/);
  await expect(device).not.toContainText(/ferryman|Unfinished private clue/);
  expect(await device.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  for (const action of [cancel, confirm]) {
    await action.scrollIntoViewIfNeeded();
    expect(await action.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return box.height >= 44 && el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
    })).toBe(true);
  }
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("device-clear-phone.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(clear).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(summary).toBeFocused();
  await expect(clear).toBeHidden();
  await page.keyboard.press("Enter");
  await clear.click();
  const other = await context.newPage();
  await other.goto(page.url());
  await other.evaluate((name) => {
    localStorage.setItem(name, localStorage.getItem(name)!.replace("ferryman", "riverboat"));
  }, key);
  await other.close();
  await confirm.click();
  await expect(device.getByRole("alert")).toContainText("saved data changed");
  await expect(cancel).toBeFocused();
  await expect(confirm).toBeDisabled();
  expect(await page.evaluate((name) => localStorage.getItem(name), key)).toContain("riverboat");
  await cancel.click();
  await expect(clear).toBeFocused();
  await clear.click();
  await confirm.click();
  await expect(device.getByRole("status")).toContainText("My notes cleared");
  await expect(summary).toBeFocused();
  await expect(clear).toHaveCount(0);
  expect(await page.evaluate((name) => [localStorage.getItem(name), localStorage.getItem(name + "-other")], key)).toEqual([null, "other account"]);
});

test("site storage protection only asks on an explicit choice and reflects the browser's answer", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "storage", { configurable: true, value: {
      persisted: async () => sessionStorage.getItem("testPermission") === "granted",
      persist: async () => {
        const answer = sessionStorage.getItem("testPermission") === "denied";
        sessionStorage.setItem("testPermission", answer ? "granted" : "denied");
        return answer;
      },
    } });
  });
  await tableSeat(page, "player");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  const summary = page.locator("#device-storage summary");
  await summary.click();
  const policy = page.getByRole("region", { name: "Site storage" });
  const ask = policy.getByRole("button", { name: "Ask browser to keep data" });
  await expect(ask).toBeVisible();
  await expect(ask).toHaveAccessibleDescription(/all tables and accounts on this site in this browser profile/);
  await ask.scrollIntoViewIfNeeded();
  expect(await policy.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("device-consent-phone.png"), animations: "disabled" });
  expect(await page.evaluate(() => sessionStorage.getItem("testPermission"))).toBeNull();
  await ask.press("Enter");
  await expect(policy.getByText(/The browser declined/)).toBeFocused();
  await summary.click();
  await expect(policy).toHaveCount(0);
  await summary.click();
  await ask.click();
  await expect(policy).toContainText("has granted persistent storage");
  await summary.click();
  await expect(policy).toHaveCount(0);
  await summary.click();
  await expect(policy).toContainText("has granted persistent storage");
  await expect(ask).toHaveCount(0);
});

test("blocked device storage can be refreshed after site access is restored", async ({ page }) => {
  test.setTimeout(90_000);
  await tableSeat(page, "player");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  const device = page.locator("#device-storage");
  await expect(device.locator("summary")).toBeVisible();
  await page.evaluate(() => {
    const original = Storage.prototype.key;
    Storage.prototype.key = function (i: number) {
      if (this === localStorage) throw new DOMException("Blocked", "SecurityError");
      return original.call(this, i);
    };
    window.addEventListener("restore-storage-test", () => { Storage.prototype.key = original; }, { once: true });
  });
  await device.locator("summary").click();
  await expect(device.getByRole("alert")).toContainText("blocked access");
  const refresh = device.getByRole("button", { name: "Refresh device storage" });
  await expect(refresh).toBeEnabled();
  await page.evaluate(() => window.dispatchEvent(new Event("restore-storage-test")));
  await refresh.press("Enter");
  await expect(device.getByRole("alert")).toHaveCount(0);
  await expect(device.getByText(/ total$/)).toBeVisible();
  await expect(refresh).toBeFocused();
});

test("play preferences stay on this device while public display names still go to the table", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await tableSeat(page, "player");
  const writes: Record<string, unknown>[] = [];
  page.on("request", (request) => {
    if (request.method() === "PATCH" && request.url().endsWith("/api/v1/auth/profile")) writes.push(request.postDataJSON());
  });
  const form = page.locator(".profile-preferences");
  const theme = form.getByRole("combobox", { name: "Persisted interface theme" });
  const sync = form.getByRole("checkbox", { name: "Sync play preferences across devices" });
  const name = form.getByRole("textbox", { name: "Profile display name" });
  const save = form.getByRole("button", { name: "Save profile & preferences", exact: true });
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await expect(form).toBeVisible();
  const original = await name.inputValue();
  const next = (await theme.inputValue()) === "ember" ? "midnight" : "ember";
  await expect(sync).not.toBeChecked();
  await expect(sync).toHaveAccessibleDescription(/Your display name is shared.*in this browser/);
  await expect(form.getByRole("checkbox", { name: "Reduce interface motion", exact: true })).toBeVisible();
  const volume = form.getByRole("slider", { name: "Interface sound volume" });
  await expect(volume).toHaveAttribute("aria-valuetext", Math.round(Number(await volume.inputValue()) * 100) + "%");
  expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("profile-privacy-phone.png"), animations: "disabled" });
  await theme.selectOption(next);
  await save.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", next);
  await expect(form.getByRole("status")).toHaveText("Preferences saved on this device");
  await sync.press("Space");
  await expect(sync).toBeChecked();
  await expect(sync).toHaveAccessibleDescription(/Saving sends the settings below to your account/);
  await expect(form.getByRole("status")).toHaveCount(0);
  // An unsubmitted opt-in must not survive reload or send account preferences.
  // The Account route survives reload. On a phone it replaces the bottom rail.
  await page.reload();
  await expect(form).toBeVisible({ timeout: 20_000 });
  await expect(sync).not.toBeChecked();
  await expect(theme).toHaveValue(next);
  expect(writes).toEqual([]);
  const renamed = original + " · local profile check";
  async function rename(value: string) {
    await name.fill(value);
    const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith("/api/v1/auth/profile"));
    await save.click();
    expect((await saved).ok()).toBe(true);
    await expect(save).toBeEnabled();
    await expect(name).toHaveValue(value);
  }
  try {
    await rename(renamed);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.displayName).toBe(renamed);
    expect(writes[0]).not.toHaveProperty("preferences");
  } finally {
    if (writes[0]?.displayName === renamed) await rename(original);
  }
});

test("a second tab respects sync opt-out and keeps local shortcuts when saving other Account edits", async ({ page, context }) => {
  test.setTimeout(90_000);
  await tableSeat(page, "player");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  const account = page.locator(".profile-preferences");
  const sync = account.getByRole("checkbox", { name: "Sync play preferences across devices" });
  const save = account.getByRole("button", { name: "Save profile & preferences" });
  await sync.check();
  await save.click();
  await expect(account.getByRole("status")).toHaveText("Profile preferences synced");

  const other = await context.newPage();
  await other.setViewportSize({ width: 1540, height: 940 });
  await other.goto("/");
  const open = other.getByRole("button", { name: "Account", exact: true });
  await open.click();
  const form = other.locator(".profile-preferences");
  const otherSync = form.getByRole("checkbox", { name: "Sync play preferences across devices" });
  const theme = form.getByRole("combobox", { name: "Persisted interface theme" });
  const motion = form.getByRole("checkbox", { name: "Reduce interface motion" });
  const sounds = form.getByRole("checkbox", { name: "Play interface sounds" });
  await expect(otherSync).toBeChecked();
  const previousTheme = await theme.inputValue();
  const nextTheme = previousTheme === "ember" ? "midnight" : "ember";
  const nextMotion = !await motion.isChecked();
  const nextSounds = !await sounds.isChecked();
  await motion.setChecked(nextMotion);
  const writes: string[] = [];
  context.on("request", request => {
    if (request.method() === "PATCH" && request.url().endsWith("/api/v1/auth/profile")) writes.push(request.method());
  });
  await sync.uncheck();
  await save.click();
  await expect(account.getByRole("status")).toHaveText("Preferences saved on this device");
  await expect(otherSync).not.toBeChecked();
  await expect(motion).toBeChecked({ checked: nextMotion });

  await other.getByRole("region", { name: "Manage workspace panel" }).getByRole("button", { name: "Close", exact: true }).click();
  await other.getByRole("button", { name: "Switch color theme", exact: true }).click();
  await other.getByRole("button", { name: nextSounds ? "Unmute interface sounds" : "Mute interface sounds", exact: true }).click();
  await open.click();
  await expect(theme).toHaveValue(nextTheme);
  await expect(sounds).toBeChecked({ checked: nextSounds });
  await expect(motion).toBeChecked({ checked: nextMotion });
  await form.getByRole("button", { name: "Save profile & preferences" }).click();
  await expect(form.getByRole("status")).toHaveText("Preferences saved on this device");
  await expect(account.getByRole("checkbox", { name: "Reduce interface motion" })).toBeChecked({ checked: nextMotion });
  await other.reload();
  await expect(form).toBeVisible({ timeout: 20_000 });
  await expect(otherSync).not.toBeChecked();
  await expect(theme).toHaveValue(nextTheme);
  await expect(sounds).toBeChecked({ checked: nextSounds });
  await expect(motion).toBeChecked({ checked: nextMotion });
  expect(writes).toEqual([]);
});
