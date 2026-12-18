import { expect, test } from "@playwright/test";
import { expectEmberTable, tableSeat, watchForSentText } from "./table-seats.js";

test("waiting for the character sheet keeps lower controls below the ability rows", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/systems/dnd-5e-srd/actors/act_valen/sheet", async (route) => {
    await pending;
    await route.continue();
  });
  try {
    await tableSeat(page, "player");
    await page.getByRole("button", { name: "Sheet · full screen" }).click();
    const stats = page.getByRole("region", { name: "Actor stats sheet" });
    await expect(stats.getByText("Loading core statistics...")).toBeVisible();
    const check = stats.getByRole("button", { name: /^Roll Strength check/ });
    await expect(check).toHaveCount(0);
    const exportControl = stats.getByText("Export character", { exact: true });
    await expect(exportControl).toBeVisible();
    const position = () => exportControl.evaluate((row) => row.getBoundingClientRect().top
      - row.closest("section")!.getBoundingClientRect().top);
    const before = await position();
    release();
    await expect(check).toBeEnabled();
    const after = await position();
    // A delayed answer must not replace an on-screen export with a roll.
    expect(Math.abs(after - before), JSON.stringify({ before, after })).toBeLessThan(44);
    await expect(stats.getByText("Loading core statistics...")).toHaveCount(0);
  } finally {
    release();
  }
});

test("a phone returns to the character's sheet tab and inventory filter without saving searches or actions", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const marker = "Unsent inventory search";
  const sent = watchForSentText(page, marker);
  await tableSeat(page, "player");
  const sheet = page.getByRole("button", { name: "Sheet · full screen" });
  const loadout = page.getByRole("tab", { name: "Loadout" });
  const search = page.getByRole("textbox", { name: "Inventory search" });
  const filter = page.getByRole("combobox", { name: "Inventory filter" });
  await sheet.click();
  await loadout.click();
  await filter.selectOption("consumable");
  await search.fill(marker);
  await page.getByRole("button", { name: "Chat · full screen" }).click();
  await expect(page.getByRole("textbox", { name: "Chat message" })).toBeVisible();
  await sheet.click();
  await expect(loadout).toHaveAttribute("aria-selected", "true");
  await expect(filter).toHaveValue("consumable");
  await page.reload();
  await expectEmberTable(page);
  await page.getByRole("button", { name: "Live Table", exact: true }).click();
  await sheet.click();
  await expect(loadout).toHaveAttribute("aria-selected", "true");
  await expect(filter).toHaveValue("consumable");
  await expect(search).toHaveValue("");
  const choices = await page.evaluate(() => Object.entries(localStorage)
    .filter(([key]) => key.startsWith("otte:preference:sheet-")).map(([, raw]) => JSON.parse(raw)));
  expect(choices.sort()).toEqual(["consumable", "loadout"]);
  expect(sent).toEqual([]);
});

test("sheet keyboard navigation, compendium paging and item costs work at phone width", async ({ page }, info) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await tableSeat(page, "gm");
  await page.getByRole("region", { name: "Party", exact: true }).getByRole("button", { name: "Valen Ash Fighter", exact: true }).click();
  const views = page.getByRole("tablist", { name: "Actor sheet views" });
  const stats = views.getByRole("tab", { name: "Stats" });
  const catalog = views.getByRole("tab", { name: "Compendium" });
  await stats.press("ArrowLeft");
  await expect(catalog).toBeFocused();
  const panel = page.getByRole("tabpanel", { name: "Compendium", exact: true });
  const catalogId = await catalog.getAttribute("aria-controls");
  expect(catalogId).toBeTruthy();
  await expect(panel).toHaveAttribute("id", catalogId!);
  const pages = panel.getByRole("navigation", { name: "Character compendium pages" });
  await expect(pages).toContainText("1–40", { timeout: 15_000 });
  await pages.getByRole("button", { name: "Next compendium page" }).click();
  await expect(pages).toBeFocused();
  await expect(pages).toContainText("41–");
  const search = panel.getByRole("textbox", { name: "Compendium search" });
  await search.fill("Arrows");
  const entry = panel.getByRole("article", { name: "Arrows", exact: true });
  const qty = entry.getByRole("spinbutton", { name: "Arrows purchase quantity" });
  const buy = entry.getByRole("button", { name: "Purchase" });
  await qty.fill("100");
  await expect(buy).toBeDisabled();
  await qty.fill("2");
  await expect(buy).toBeEnabled();
  await expect(entry).toContainText("2 gp total");
  await page.setViewportSize({ width: 320, height: 844 });
  const title = page.locator(".workspace-heading h1");
  const connection = page.locator(".workspace-heading .session-pulse");
  await expect(title).toBeInViewport();
  expect((await title.boundingBox())!.width).toBeGreaterThan(100);
  expect((await page.getByRole("button", { name: "Hide inspector", exact: true }).boundingBox())!.width).toBeLessThan(55);
  expect(await connection.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await entry.scrollIntoViewIfNeeded();
  await expect(buy).toBeInViewport();
  expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("catalog-phone.png") });
  await catalog.press("Home");
  await expect(stats).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: "Stats", exact: true })).toBeVisible();
  await stats.press("End");
  await expect(catalog).toBeFocused();
  await expect(search).toHaveValue("Arrows");
  await catalog.press("ArrowRight");
  await expect(stats).toBeFocused();
});
