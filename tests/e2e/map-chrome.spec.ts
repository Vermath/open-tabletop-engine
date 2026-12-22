import { expect, test, type Page } from "@playwright/test";
import { tableSeat } from "./table-seats.js";

/** An unfolded phone: as wide as a small tablet, as short as a phone on its side. */
const foldable = { width: 876, height: 551 };
test.use({ hasTouch: true, viewport: foldable });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Buttons that run past the edge of their own bar, or that something else sits on. Scene tabs scroll, so they may. */
async function misplacedControls(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".topbar button, .toolbar .tool, .vault-guide button, .map-layer-dock button")].flatMap((control) => {
    const box = control.getBoundingClientRect();
    if (!box.width || getComputedStyle(control).visibility === "hidden" || control.closest(".tool-more-panel, .scene-tabs")) return [];
    const name = (control.getAttribute("aria-label") ?? control.textContent ?? "").trim();
    const bar = control.closest(".topbar, .toolbar, .vault-guide, .map-layer-dock")!.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    const outside = box.right > innerWidth + 1 || box.left < -1 || box.bottom > innerHeight + 1 || (bar.height > 0 && (box.right > bar.right + 1 || box.left < bar.left - 1));
    return outside ? [`${name}: outside`] : hit && !control.contains(hit) ? [`${name}: covered`] : [];
  }));
}

const height = (page: Page, selector: string) => page.locator(selector).evaluate((element) => element.getBoundingClientRect().height);
const mapArea = (page: Page) => page.locator(".scene-board").evaluate((board) => {
  const box = board.getBoundingClientRect();
  return Math.round(box.width * box.height);
});

test("an unfolded phone keeps one-row bars that never cover the map or each other", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Play the adventure" }).tap();
  await page.locator(".vault-guide-toggle").tap();
  await expect(button(page, "Select")).toBeVisible();
  await expect.poll(() => misplacedControls(page)).toEqual([]);
  expect(await height(page, ".topbar")).toBeLessThanOrEqual(64);
  await expect.poll(() => page.evaluate(() => {
    const board = document.querySelector(".scene-board")!.getBoundingClientRect();
    return [".toolbar", ".topbar", ".vault-guide"].filter((bar) => {
      const box = document.querySelector(bar)!.getBoundingClientRect();
      return Math.min(box.right, board.right) - Math.max(box.left, board.left) > 1 && Math.min(box.bottom, board.bottom) - Math.max(box.top, board.top) > 1;
    });
  })).toEqual([]);

  // Two tools that look alike cannot be told apart without a tooltip, and touch has none.
  const icons = await page.locator(".toolbar .tool svg").evaluateAll((drawings) => drawings.map((drawing) => drawing.innerHTML));
  expect(new Set(icons).size).toBe(icons.length);
});

test("the banner can be put away for more map, and stays away after a reload", async ({ page }) => {
  await tableSeat(page, "gm");
  await button(page, "Hide inspector").tap();
  const before = await mapArea(page);
  await button(page, "Hide banner").tap();
  await expect(button(page, "Show banner")).toHaveAttribute("aria-expanded", "false");
  expect(await height(page, ".topbar")).toBe(0);
  await expect.poll(() => mapArea(page)).toBeGreaterThan(before);
  await expect.poll(() => misplacedControls(page)).toEqual([]);

  await page.reload();
  await expect(button(page, "Show banner")).toBeVisible();
  await button(page, "Show banner").tap();
  await expect(page.getByLabel("Current campaign", { exact: true })).toBeVisible();
  expect(await height(page, ".topbar")).toBeGreaterThan(40);
});

test("focus mode clears everything but the map on touch, and one button brings it back", async ({ page }) => {
  await tableSeat(page, "gm");
  const before = await mapArea(page);
  await button(page, "Enter map focus mode").tap();
  const exit = button(page, "Exit map focus mode");
  await expect(exit).toBeVisible();
  for (const bar of [".rail", ".toolbar", ".topbar .workspace-view-actions"]) await expect(page.locator(bar).first()).toBeHidden();
  await expect.poll(() => mapArea(page)).toBeGreaterThan(before * 1.3);
  await exit.tap();
  await expect(page.locator(".rail").first()).toBeVisible();
  await expect.poll(() => misplacedControls(page)).toEqual([]);
});

test("focus mode opened with Layers showing still has its way back", async ({ page }) => {
  await tableSeat(page, "gm");
  await button(page, "Expand layer panel").tap();
  await expect(button(page, "Collapse layer panel")).toBeVisible();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "Command palette search" });
  await search.fill("Focus the map");
  await search.press("Enter");
  const exit = button(page, "Exit map focus mode");
  await expect(exit).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".map-layer-content")).toHaveCount(0);
  await exit.tap();
  await expect(button(page, "Collapse layer panel")).toBeVisible();
});
