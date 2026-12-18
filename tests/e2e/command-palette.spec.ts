import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { tableSeat } from "./table-seats.js";

async function openPalette(page: Page) {
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Command palette" });
  const search = dialog.getByRole("combobox", { name: "Command palette search" });
  await expect(search).toBeFocused();
  const list = dialog.getByRole("listbox", { name: "Command results" });
  await expect(search).toHaveAttribute("aria-controls", (await list.getAttribute("id"))!);
  return { dialog, search, list };
}

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

test("a GM pins tools per campaign, searches by purpose and opens the dungeon preview without saving", async ({ page }, info) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await tableSeat(page, "gm");
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && /\/scenes(?:\/import-universal-vtt)?$/.test(request.url())) writes.push(request.url());
  });
  const { search, list, dialog } = await openPalette(page);
  await dialog.getByRole("button", { name: "Pin tools" }).click();
  await search.fill("rsvp");
  await expect(list.getByRole("option").first()).toContainText("Session desk");
  await search.press("Enter");
  await expect(list.getByRole("option").first()).toHaveAttribute("aria-checked", "true");
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(list.getByRole("option").first()).toContainText("Session desk");
  await search.press("ArrowDown");
  const next = list.getByRole("option").nth(1);
  await expect(next).toHaveAttribute("aria-selected", "true");
  await expect(search).toHaveAttribute("aria-activedescendant", (await next.getAttribute("id"))!);
  await search.press("ArrowUp");
  await capture(page, info, "palette-gm");
  await search.press("Escape");
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText("The Ember Vault");
  await openPalette(page);
  await expect(list.getByRole("option").first()).toContainText("Session desk");
  await search.fill("connected rooms");
  await expect(list.getByRole("option").first()).toContainText("Build dungeon");
  await search.press("Enter");
  const builder = page.getByRole("dialog", { name: "Dungeon builder" });
  await expect(builder).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(builder).toBeHidden();
  expect(writes).toEqual([]);
  await openPalette(page);
  await search.fill("lighting dynamic");
  await search.press("Enter");
  const geometry = page.getByRole("dialog", { name: "Walls and lights" });
  await expect(geometry).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(geometry).toBeHidden();
});

test("a player searches on a narrow phone, sees only available tools and rolls a reviewed expression once", async ({ page }, info) => {
  test.setTimeout(65_000);
  await page.setViewportSize({ width: 320, height: 568 });
  await tableSeat(page, "player");
  const { search, dialog, list } = await openPalette(page);
  const filter = dialog.getByRole("combobox", { name: "Filter commands" });
  await filter.selectOption("Tools");
  await expect(list).not.toContainText(/Build dungeon|Session desk|Walls and lights|soundboard|map memory/i);
  await expect(list).toContainText("Chat and dice");
  expect(await dialog.evaluate((box) => {
    const rect = box.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight && box.scrollWidth <= box.clientWidth;
  })).toBe(true);
  await capture(page, info, "palette-player");
  await filter.selectOption("Dice");
  const requests: unknown[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/dice/roll")) requests.push(request.postDataJSON());
  });
  await search.fill("/gmroll 4d6kh3+2");
  await expect(list.getByRole("option")).toHaveCount(0);
  await search.press("Enter");
  await expect(search).toBeFocused();
  await search.fill("/r 4d6kh3+2");
  await expect(list.getByRole("option").first()).toContainText("Public");
  const response = page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/dice/roll"));
  await search.press("Enter");
  expect((await response).ok()).toBe(true);
  expect(requests).toMatchObject([{ formula: "4d6kh3+2", visibility: "public" }]);
  await expect(dialog).toBeHidden();
});
