import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { expectEmberTable, tableSeat } from "./table-seats.js";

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
  await expectEmberTable(page);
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

async function launchTool(page: Page, query: string, title: string) {
  const { list, search } = await openPalette(page);
  await search.fill(query);
  await expect(list.getByRole("option").first()).toContainText(title);
  await search.press("Enter");
  await expect(page.locator(".command-palette-backdrop")).toHaveCount(0);
}

test("Find tools opens the active character and GM reviews without rolling, downloading, editing, or casting", async ({ page }, info) => {
  test.setTimeout(100_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await tableSeat(page, "gm");
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/character-export") ||
        (request.method() !== "GET" && /\/(dice\/roll|party-roll-requests|scenes\/[^/]+)$/.test(request.url()))) {
      writes.push(request.method() + " " + request.url());
    }
  });
  const trigger = page.getByRole("button", { name: /Find tools/ });
  await expect(trigger).toBeInViewport();
  await expect(trigger).toHaveAttribute("aria-keyshortcuts", "Control+k Meta+k");
  await page.getByRole("region", { name: "Party" }).getByRole("button", { name: "Valen Ash Fighter", exact: true }).click();
  await capture(page, info, "find-tools-desktop");
  await trigger.click();
  const search = page.getByRole("combobox", { name: "Command palette search" });
  await expect(search).toBeFocused();
  await search.fill("Character actions");
  await search.press("Enter");
  const actions = page.getByRole("tab", { name: "Actions", exact: true });
  await expect(actions).toBeFocused();
  await expect(actions).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".command-palette-backdrop")).toHaveCount(0);
  await launchTool(page, "character export", "Export character");
  await expect(page.getByRole("button", { name: "Download character JSON" })).toBeVisible();
  await expect(page.getByText("Export character", { exact: true })).toBeFocused();

  for (const [purpose, title] of [
    ["party checks", "Party rolls"], ["weather", "Scene weather and motion"],
    ["edit hotbar", "Edit hotbar"], ["card decks", "Card decks"],
  ] as const) {
    await launchTool(page, purpose, title);
    const panel = page.getByRole("dialog", { name: title, exact: true });
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  }
  await launchTool(page, "projector", "Table display");
  await expect(page.getByLabel("Table display controls", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open display", exact: true })).toBeFocused();
  expect(page.context().pages()).toHaveLength(1);
  expect(writes).toEqual([]);
});

test("a phone player can find private notes, preview odds and review local storage from the Tools menu", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await tableSeat(page, "player");
  const rolls: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/dice/roll")) rolls.push(request.url());
  });
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  const trigger = page.getByRole("button", { name: /Find tools/ });
  await expect(trigger).toBeInViewport({ ratio: 1 });
  await trigger.click();
  const search = page.getByRole("combobox", { name: "Command palette search" });
  const list = page.getByRole("listbox", { name: "Command results" });
  await expect(search).toBeFocused();
  // Mid-animation translation can make a 44px target measure a fraction of a pixel less.
  await page.getByRole("dialog", { name: "Command palette" }).evaluate(async (dialog) => {
    await Promise.allSettled(dialog.getAnimations().map((animation) => animation.finished));
  });
  for (const control of [search, page.getByRole("combobox", { name: "Filter commands" }), page.getByRole("button", { name: "Close command palette" })]) {
    const box = await control.boundingBox();
    expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(44);
  }
  await expect(list).not.toContainText(/Scene weather|Table display|Straighten photo|Party rolls|Trace map/);
  await search.fill("private notes");
  await expect(list.getByRole("option").first()).toContainText("My notes");
  await capture(page, info, "find-tools-phone");
  await list.getByRole("option").first().click();
  const notes = page.getByRole("dialog", { name: "My notes" });
  await expect(notes).toBeVisible();
  await notes.getByRole("button", { name: "Close my notes" }).click();
  await expect(page.locator(".command-palette-backdrop")).toHaveCount(0);

  await launchTool(page, "probability", "Explore dice odds");
  const odds = page.getByRole("dialog", { name: "Dice odds" });
  await expect(odds).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(odds).toBeHidden();
  expect(rolls).toEqual([]);
  await launchTool(page, "save", "On this device");
  const storage = page.locator("#device-storage");
  await expect(storage).toHaveAttribute("open", "");
  await expect(storage.locator("summary")).toBeFocused();
  await expect(storage.locator("summary")).toBeInViewport();
});
