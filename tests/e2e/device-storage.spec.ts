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
