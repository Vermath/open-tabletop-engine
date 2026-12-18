import { expect, test } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableSeat } from "./table-seats.js";

test("a player can review and clear only their own local notebook, preserving edits from another tab", async ({ page, context }) => {
  test.setTimeout(90_000);
  await tableSeat(page, "player");
  await selectInspectorPanel(page, "Journal");
  await page.getByRole("button", { name: "My notes", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "My notes" });
  await panel.getByRole("textbox", { name: "Personal note", exact: true }).fill("Find the ferryman");
  await panel.getByRole("button", { name: "Add note", exact: true }).click();
  await panel.getByRole("button", { name: "Close my notes" }).click();
  const key = await page.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith("otte:personal-notes:1:"))!);
  expect(key).toBeTruthy();
  await page.evaluate((name) => localStorage.setItem(name + "-other", "other account"), key);

  await page.getByRole("button", { name: "Account", exact: true }).click();
  const device = page.locator("#device-storage");
  await device.locator("summary").click();
  const clear = device.getByRole("button", { name: "Clear My notes", exact: true });
  await expect(clear).toBeVisible();
  await expect(device).not.toContainText("ferryman");
  await clear.click();
  await device.getByRole("button", { name: "Cancel", exact: true }).click();
  await clear.click();
  const other = await context.newPage();
  await other.goto(page.url());
  await other.evaluate((name) => {
    localStorage.setItem(name, localStorage.getItem(name)!.replace("ferryman", "riverboat"));
  }, key);
  await other.close();
  const confirm = device.getByRole("button", { name: "Clear from device", exact: true });
  await confirm.click();
  await expect(device.getByRole("alert")).toContainText("saved data changed");
  expect(await page.evaluate((name) => localStorage.getItem(name), key)).toContain("riverboat");
  await device.getByRole("button", { name: "Cancel", exact: true }).click();
  await clear.click();
  await confirm.click();
  await expect(device.getByRole("status")).toContainText("My notes cleared");
  await expect(clear).toHaveCount(0);
  expect(await page.evaluate((name) => [localStorage.getItem(name), localStorage.getItem(name + "-other")], key)).toEqual([null, "other account"]);
});

test("site storage protection only asks on an explicit choice and reflects the browser's answer", async ({ page }) => {
  test.setTimeout(90_000);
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
  expect(await page.evaluate(() => sessionStorage.getItem("testPermission"))).toBeNull();
  await ask.click();
  await expect(policy).toContainText("The browser declined");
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

test("play preferences stay on this device while public display names still go to the table", async ({ page }) => {
  test.setTimeout(90_000);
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
  const open = async () => {
    const account = page.getByRole("button", { name: "Account", exact: true });
    if (!await form.isVisible()) await account.click();
    await expect(form).toBeVisible();
  };
  await open();
  const original = await name.inputValue();
  const next = (await theme.inputValue()) === "ember" ? "midnight" : "ember";
  await expect(sync).not.toBeChecked();
  await theme.selectOption(next);
  await save.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", next);
  await page.reload();
  await open();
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
