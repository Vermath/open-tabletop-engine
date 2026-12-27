import { expect, test } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableSeat } from "./table-seats.js";

test.use({ hasTouch: true });

test("Prep fills the workspace through tablet breakpoints and Board never selects a drawing tool", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 820, height: 1180 });
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Prep", exact: true }).tap();
  await selectInspectorPanel(page, "Actors");
  const grid = page.locator(".table-grid.workspace-prep");
  const splitter = grid.getByRole("separator", { name: "Resize inspector" });
  const board = grid.getByRole("button", { name: "Board actions", exact: true });
  const select = grid.getByRole("button", { name: "Select", exact: true });
  await expect(board).toBeVisible({ timeout: 15_000 });
  await expect(splitter).toHaveAttribute("aria-orientation", "horizontal");
  await splitter.press("ArrowUp");
  await expect(splitter).toHaveAttribute("aria-valuenow", "40");
  await splitter.press("Enter");
  await expect(splitter).toHaveAttribute("aria-valuenow", "36");

  for (const [width, height] of [[640, 960], [641, 960], [768, 1024], [820, 1180], [834, 1194], [900, 1200], [901, 1200], [1024, 1366], [915, 412]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => grid.evaluate(element => {
      const frame = element.getBoundingClientRect();
      const map = element.querySelector(".scene-workspace")!.getBoundingClientRect();
      const inspector = element.querySelector(".inspector")!.getBoundingClientRect();
      return {
        fillsHeight: Math.abs(frame.bottom - Math.max(map.bottom, inspector.bottom)) < 1,
        stacked: Math.abs(frame.width - map.width) < 1 && Math.abs(frame.width - inspector.width) < 1 && map.bottom <= inspector.top,
      };
    }), "Prep layout at " + width).toEqual({ fillsHeight: true, stacked: width < height });
    await expect(board).toBeInViewport({ ratio: 1 });
    await board.tap();
    await expect(board).toHaveAttribute("aria-expanded", "true");
    await expect(select).toHaveAttribute("aria-pressed", "true");
    await board.press("Escape");
    await expect(board).toHaveAttribute("aria-expanded", "false");
  }
});

test("Plan move leaves the map tools toggle reachable on short tablets", async ({ page }) => {
  await page.setViewportSize({ width: 1099, height: 700 });
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Prep", exact: true }).tap();
  const hide = page.getByRole("button", { name: "Hide map tools", exact: true });
  const move = page.getByRole("button", { name: "Plan move", exact: true });
  for (const [width, height] of [[1099, 700], [1024, 700], [1194, 768]] as const) {
    await page.setViewportSize({ width, height });
    await expect(move).toBeInViewport({ ratio: 1 });
    await expect(hide).toBeInViewport({ ratio: 1 });
    await hide.tap();
    await page.getByRole("button", { name: "Show map tools", exact: true }).tap();
    await expect(hide).toBeVisible();
  }
});

test("the phone dock slides by whole actions and leaves Board in place", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Prep", exact: true }).tap();
  const board = page.getByRole("button", { name: "Board actions", exact: true });
  const next = page.getByRole("button", { name: "Next preparation actions" });
  const previous = page.getByRole("button", { name: "Previous preparation actions" });
  const actions = page.getByRole("group", { name: "Primary preparation actions" });
  await expect(next).toBeVisible({ timeout: 15_000 });
  for (const width of [390, 320, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(board).toBeInViewport({ ratio: 1 });
    await expect(previous).toBeDisabled();
    const first = actions.getByRole("button", { name: "Import map", exact: true });
    await expect(first).toBeInViewport({ ratio: 1 });
    await next.tap();
    await expect(first).not.toBeInViewport();
    await expect(previous).toBeEnabled();
    await previous.press("Enter");
    await expect(first).toBeInViewport({ ratio: 1 });
    await expect(board).toBeInViewport({ ratio: 1 });
  }
  await page.getByRole("button", { name: "Enter map focus mode" }).tap();
  await expect(actions).toBeHidden();
  await expect(board).toBeHidden();
  await page.getByRole("button", { name: "Exit map focus mode" }).tap();
  await expect(actions).toBeVisible();
  await expect(board).toBeInViewport({ ratio: 1 });
});

test("a narrow Compendium keeps the ruleset and placement controls fully visible after resizing", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Prep", exact: true }).tap();
  await selectInspectorPanel(page, "Compendium");
  const header = page.locator(".compendium-head");
  const system = header.getByRole("combobox", { name: "System", exact: true });
  await system.selectOption("dnd-5e-srd");
  const results = page.locator(".compendium-results");
  const place = results.getByRole("button", { name: "Place Aboleth on map" });
  await expect(place).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(place).toBeInViewport({ ratio: 1 });
  await expect.poll(() => results.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await expect(system).toBeInViewport({ ratio: 1 });
  await expect(header.getByRole("button", { name: "Add a rulebook" })).toBeInViewport({ ratio: 1 });
  await expect(header.getByRole("button", { name: "Refresh" })).toBeInViewport({ ratio: 1 });
  expect(await system.evaluate(async (element: HTMLSelectElement) => {
    await document.fonts.ready;
    const style = getComputedStyle(element);
    const text = document.createElement("canvas").getContext("2d")!;
    text.font = [style.fontWeight, style.fontSize, style.fontFamily].join(" ");
    const space = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return space - text.measureText(element.selectedOptions[0]!.text).width;
  })).toBeGreaterThanOrEqual(0);
});

test("libraries share a search and a single creation action, and journal filtering retains a draft", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  for (const [tab, create, search] of [
    ["Handouts", "Create handout", "Search handouts"],
    ["Sessions", "Plan session", "Search sessions"],
    ["Journal", "New journal record", "Search journal"],
  ] as const) {
    await selectInspectorPanel(page, tab);
    const header = page.getByRole("tabpanel", { name: tab, exact: true }).locator(".library-header");
    await expect(header.getByRole("button", { name: create, exact: true })).toBeInViewport({ ratio: 1 });
    await expect(header.getByLabel(search, { exact: true })).toBeInViewport({ ratio: 1 });
    if (tab === "Handouts") await expect(page.getByText("Create first handout", { exact: true })).toHaveCount(0);
  }
  const entry = page.locator(".journal-entry").first();
  await expect(entry).toBeVisible();
  await expect(entry.locator(".operator-heading").first()).not.toContainText(/gm_only|specific_(players|characters)/);
  await entry.getByRole("button", { name: "Edit", exact: true }).click();
  const title = entry.getByLabel("Edit journal title", { exact: true });
  await title.fill("A private draft");
  const search = page.getByLabel("Search journal", { exact: true });
  await search.fill("nothing-in-this-campaign-12345");
  await expect(entry).toBeHidden();
  await expect(page.getByText("No records match this search.")).toBeVisible();
  await search.fill("");
  await expect(title).toHaveValue("A private draft");
});

test("opening a filtered journal from the palette or history shows and focuses the record", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await selectInspectorPanel(page, "Journal");
  const entry = page.getByRole("article", { name: "Journal entry Session Hook" });
  const search = page.getByLabel("Search journal", { exact: true });
  await expect(entry).toBeVisible();
  await expect(page).toHaveURL(/\/panel\/journal$/);
  // The second visit targets the same URL. Reveal and focus it again without
  // adding a duplicate history entry or stealing focus during filtering.
  for (let visit = 0; visit < 2; visit++) {
    await search.fill("no-such-journal-record");
    await expect(entry).toBeHidden();
    await expect(search).toBeFocused();
    await page.getByRole("button", { name: /Open command palette/ }).click();
    await page.getByRole("combobox", { name: "Command palette search" }).fill("Session Hook");
    await page.getByRole("option", { name: /Open journal: Session Hook/ }).click();
    await expect(page).toHaveURL(/\/journal\/jnl_hook$/);
    await expect(search).toHaveValue("");
    await expect(entry).toBeFocused();
    await expect(entry).toBeInViewport();
  }

  await search.fill("Hook");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("Hook");
  await page.goBack();
  await expect(page).toHaveURL(/\/panel\/journal$/);
  await search.fill("another-missing-entry");
  await expect(entry).toBeHidden();
  await page.goForward();
  await expect(entry).toBeFocused();
  await expect(entry).toBeInViewport();
  await expect(search).toHaveValue("");
});

test("Manage uses one settings width and exposes the last server area on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const manage = page.getByRole("region", { name: "Manage workspace panel" });
  await manage.getByRole("button", { name: /^Account\b/ }).click();
  const profile = manage.locator(".profile-preferences");
  await expect(profile).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => manage.evaluate(panel => {
      const size = panel.querySelector(".text-size-preference")!.getBoundingClientRect();
      const profile = panel.querySelector(".profile-preferences")!.getBoundingClientRect();
      return size.left === profile.left && size.right === profile.right && profile.width <= 720;
    })).toBe(true);
  }
  await manage.getByRole("button", { name: /^Server Admin\b/ }).tap();
  const picker = manage.getByRole("combobox", { name: "Server area", exact: true });
  await expect(picker).toBeInViewport({ ratio: 1 });
  await picker.selectOption("storage");
  await picker.press("End");
  await expect(picker).toHaveValue("log");
  await expect(picker.locator("option:checked")).toContainText("Activity log");
  await expect(picker).toBeInViewport({ ratio: 1 });
  await expect(manage.locator(".section-title", { hasText: /^Activity log$/ })).toBeInViewport();
});
