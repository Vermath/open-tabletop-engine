import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { expectEmberTable } from "./table-seats.js";

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE === "true") {
    await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
  }
}

async function openVault(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo", exact: true }).click();
  await expectEmberTable(page);
  return page.getByRole("group", { name: "Vault Entry interactive battle map", exact: true });
}

test("Explore demo opens the illustrated vault and gives its monsters playable sheets", async ({ page }, info) => {
  test.setTimeout(75_000);
  const board = await openVault(page);
  await expect(board.locator(".scene-map")).toBeVisible();
  await expect(board.locator(".token-image")).toHaveCount(5);
  await expect.poll(() => board.locator(".scene-map, .token-image").evaluateAll((images: HTMLImageElement[]) =>
    images.filter((image) => image.complete && image.naturalWidth > 0).length
  )).toBe(6);
  await capture(page, info, "illustrated-gm");

  await board.getByRole("button", { name: /token Valen Ash$/ }).click();
  const actions = page.getByRole("group", { name: "Ready actions", exact: true });
  await expect(actions.getByRole("button", { name: /^Longsword,/ })).toBeVisible();
  await expect(actions.getByRole("button", { name: /^Second Wind,/ })).toBeVisible();
  await expect(actions.getByRole("button", { name: /Flurry|Patient Defense|Metabolism|Step of the Wind/i })).toHaveCount(0);
  await page.setViewportSize({ width: 1180, height: 757 });
  await expect(actions.getByRole("button", { name: /^Longsword,/ })).toBeInViewport({ ratio: 0.99 });
  await expect.poll(() => actions.evaluate((row) => {
    const rect = row.getBoundingClientRect();
    return Array.from(row.querySelectorAll(".ready-action")).every((action) => {
      const box = action.getBoundingClientRect();
      return box.right <= rect.left + 1 || box.left >= rect.right - 1 || (box.left >= rect.left - 1 && box.right <= rect.right + 1);
    });
  })).toBe(true);
  await capture(page, info, "illustrated-laptop");
  await page.setViewportSize({ width: 1440, height: 900 });

  await board.getByRole("button", { name: /token Cinder Sentry$/ }).click();
  const selected = board.locator(".token.primary-selected");
  await expect(selected.locator(".token-resize-corner")).toHaveCount(4);
  await expect.poll(() => selected.evaluate((piece) => {
    const tag = piece.querySelector(".token-nameplate")!.getBoundingClientRect();
    return [...piece.querySelectorAll(".token-resize-corner")].every((corner) => {
      const box = corner.getBoundingClientRect();
      return box.top >= tag.bottom && box.width >= 10 && box.height >= 10;
    });
  })).toBe(true);
  const inspector = page.getByRole("complementary", { name: "Inspector", exact: true });
  await expect(inspector.getByRole("heading", { name: "Cinder Sentry", exact: true })).toBeVisible();
  await expect(inspector.getByText("AC 18", { exact: true })).toBeVisible();
  await capture(page, info, "illustrated-monster");
  await inspector.getByRole("button", { name: "Sheet", exact: true }).click();
  await expect(page.getByText(/Slam/, { exact: false }).first()).toBeVisible();
});

test("the live badge and Find tools open the same read-only view and preserve the GM selection", async ({ page }) => {
  const board = await openVault(page);
  const selected = board.getByRole("button", { name: /token Cinder Sentry$/ });
  await selected.click();
  const view = page.getByRole("button", { name: "Live to players · View as player", exact: true });
  const dialog = page.getByRole("dialog", { name: "Player view", exact: true });
  await expect(view).toHaveText("Live to players");
  await expect(page.getByRole("button", { name: "Work on a copy", exact: true })).toHaveCount(0);
  await view.press("Enter");
  await expect(dialog.getByText("2 visible tokens", { exact: true })).toBeVisible();
  await expect(dialog).not.toContainText("Cinder Sentry");
  await page.keyboard.press("Escape");
  await expect(view).toBeFocused();
  await expect(selected).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "Command palette search" });
  await search.fill("what can players see");
  await expect(page.getByRole("listbox", { name: "Command results" }).getByRole("option").first()).toContainText("View as player");
  await search.press("Enter");
  await expect(dialog.getByText("2 visible tokens", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Exit player view", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(selected).toHaveAttribute("aria-pressed", "true");
});

test("the player seat keeps the illustrated map and owned hero at phone size", async ({ page }, info) => {
  test.setTimeout(75_000);
  const board = await openVault(page);
  const seat = page.getByRole("combobox", { name: "Session user", exact: true });
  await seat.selectOption("usr_demo_player");
  await expect(seat).toHaveValue("usr_demo_player");
  await expectEmberTable(page);
  await expect(page.getByRole("button", { name: "Prep", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /View as player|Work on a copy/ })).toHaveCount(0);
  const valen = board.getByRole("button", { name: /token Valen Ash$/ });
  await expect(valen.locator(".token-hp")).toBeVisible();
  await expect(valen).toHaveAccessibleDescription(/Health \d+%/);
  await expect(board.locator(".token.hostile .token-hp")).toHaveCount(0);
  await expect.poll(() => board.locator(".scene-map").evaluate((element: HTMLImageElement) =>
    element.complete && element.naturalWidth / element.naturalHeight === 4 / 3)).toBe(true);
  await expect.poll(() => valen.locator(".token-image").evaluate((element: HTMLImageElement) =>
    element.complete && element.naturalWidth > 0)).toBe(true);
  await capture(page, info, "illustrated-player");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(valen).toBeInViewport({ ratio: 1 });
  await capture(page, info, "illustrated-phone");
  await page.getByRole("button", { name: "Hide inspector", exact: true }).click();
  await expect(valen).toBeInViewport({ ratio: 1 });
  await capture(page, info, "illustrated-phone-map");
});
