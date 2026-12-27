import { expect, test } from "@playwright/test";
import { tableSeat } from "./table-seats.js";

test.use({ viewport: { width: 1440, height: 900 } });

test("side panels and map tools move out of the way and stay there after a reload", async ({ page }) => {
  await tableSeat(page, "gm");
  const sidebar = page.locator("#workspace-sidebar");
  const map = page.locator(".map-play-surface");
  const width = async (target = sidebar) => (await target.boundingBox())!.width;
  await expect.poll(() => width()).toBeLessThan(70);
  const separator = page.getByRole("separator", { name: "Resize sidebar" });
  await expect(separator).toHaveAttribute("aria-valuemin", "64");
  await expect(separator).toHaveAttribute("aria-valuenow", "64");
  await separator.press("ArrowRight");
  await expect(separator).toHaveAttribute("aria-valuenow", "180");
  await separator.press("ArrowLeft");
  await expect(separator).toHaveAttribute("aria-valuenow", "64");
  await separator.press("Enter");
  await expect.poll(() => width()).toBeGreaterThan(180);
  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
  const [fullSidebar, fullMap] = [await width(), await width(map)];

  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  await expect.poll(() => width()).toBeLessThan(70);
  expect(await width(map)).toBeGreaterThan(fullMap + 100);
  await expect(page.getByRole("button", { name: "Prep", exact: true })).toBeVisible();
  await expect(sidebar.getByRole("button", { name: "Valen Ash Fighter", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Hide map tools", exact: true }).click();
  await expect(page.getByRole("button", { name: "Ruler", exact: true })).toBeHidden();
  await page.reload();
  await expect(page.getByRole("button", { name: "Show map tools", exact: true })).toBeVisible();
  await expect.poll(() => width()).toBeLessThan(70);

  await page.keyboard.press("[");
  await expect.poll(() => width()).toBe(fullSidebar);
  await page.keyboard.press("]");
  await expect(page.getByRole("button", { name: "Show inspector", exact: true })).toBeVisible();

  const edge = (await page.getByRole("separator", { name: "Resize sidebar" }).boundingBox())!;
  await page.mouse.move(edge.x + 4, 400);
  await page.mouse.down();
  await page.mouse.move(320, 400, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => width()).toBe(320);
});
