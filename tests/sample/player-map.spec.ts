import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectEmberTable } from "../e2e/table-seats.js";

const phone = { width: 390, height: 844 };
test.use({ viewport: phone, hasTouch: true, reducedMotion: "reduce" });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function join(page: Page) {
  await page.goto("/");
  await button(page, "Join as player").tap();
  await expectEmberTable(page);
  const viewport = page.locator(".scene-viewport");
  const hero = viewport.getByRole("button", { name: /token Valen Ash$/ });
  await expect.poll(() => hero.evaluate(piece => piece.clientWidth)).toBeGreaterThan(24);
  await expect(hero).toBeInViewport({ ratio: .99 });
  await expect(hero).toHaveAttribute("aria-pressed", "true");
  return { viewport, hero, back: button(page, "Back to Valen Ash"), zoom: page.locator(".map-zoom-value") };
}

function position(viewport: Locator) {
  return viewport.evaluate(view => {
    const box = view.getBoundingClientRect();
    const map = view.querySelector(".scene-board")!.getBoundingClientRect();
    return {
      x: (box.left + view.clientWidth / 2 - map.left) / map.width,
      y: (box.top + view.clientHeight / 2 - map.top) / map.height,
    };
  });
}

async function expectPosition(viewport: Locator, point: { x: number; y: number }) {
  await expect.poll(() => position(viewport)).toEqual({ x: expect.closeTo(point.x, 2), y: expect.closeTo(point.y, 2) });
}

test("map focus preserves the opening camera, even across a reload while vertically clamped", async ({ page }) => {
  const { viewport, hero, back, zoom } = await join(page);
  const enter = button(page, "Enter map focus mode");
  const exit = button(page, "Exit map focus mode");
  const start = await position(viewport);
  const size = await zoom.innerText();
  await expect(back).toHaveCount(0);
  await enter.tap();
  await expect.poll(() => viewport.evaluate(view => view.clientHeight)).toBeGreaterThan(800);
  await expect(hero).toBeInViewport({ ratio: .99 });
  await exit.press("Enter");
  await expectPosition(viewport, start);
  await expect(zoom).toHaveText(size);
  await expect(hero).toBeInViewport({ ratio: .99 });
  await enter.press("Enter");
  await expect(exit).toBeVisible();
  await expect.poll(async () => (await position(viewport)).y).toBeLessThan(start.y - .1);
  await page.reload();
  await expectEmberTable(page);
  await expect(enter).toBeVisible();
  await expectPosition(viewport, start);
  await expect(zoom).toHaveText(size);
  await expect(hero).toBeInViewport({ ratio: .99 });
  await expect(back).toHaveCount(0);
});

test("a deliberate pan wins, a one-tap return keeps zoom and the named finder works after rotation", async ({ page }) => {
  const { viewport, hero, back, zoom } = await join(page);
  const enter = button(page, "Enter map focus mode");
  const exit = button(page, "Exit map focus mode");
  await button(page, "Find token").tap();
  const finder = page.getByRole("dialog", { name: "Find token" });
  await expect(finder.getByText("Cinder Sentry")).toHaveCount(0);
  await finder.getByRole("button", { name: /^Valen Ash/ }).press("Enter");
  await expect(hero).toBeFocused();
  await expect.poll(() => hero.evaluate(piece => piece.clientWidth)).toBeGreaterThan(48);
  await expect(hero).toBeInViewport({ ratio: .99 });
  const enlarged = await zoom.innerText();
  await enter.tap();
  await expect(exit).toBeVisible();
  await viewport.evaluate(view => view.scrollTo(view.scrollWidth * .1, view.scrollHeight * .08));
  await expect(back).toBeVisible();
  const chosen = await position(viewport);
  await exit.tap();
  await expectPosition(viewport, chosen);
  await expect(hero).not.toBeInViewport();
  await back.tap();
  await expect(back).toHaveCount(0);
  await expect(hero).toBeInViewport({ ratio: .99 });
  await expect(zoom).toHaveText(enlarged);
  const home = await position(viewport);
  await enter.tap();
  await page.setViewportSize({ width: phone.height, height: phone.width });
  await expect.poll(() => viewport.evaluate(view => view.clientWidth)).toBeGreaterThan(800);
  await expect(hero).toBeInViewport({ ratio: .99 });
  await page.setViewportSize(phone);
  await expect.poll(() => viewport.evaluate(view => view.clientHeight)).toBeGreaterThan(800);
  await exit.tap();
  await expectPosition(viewport, home);
  await expect(hero).toBeInViewport({ ratio: .99 });
  await expect(back).toHaveCount(0);
  await expect(zoom).toHaveText(enlarged);
  await viewport.evaluate(view => view.scrollTo(0, 0));
  await expect(back).toBeVisible();
  await button(page, "Find token").tap();
  await finder.getByRole("button", { name: /^Valen Ash/ }).tap();
  await expect(hero).toBeInViewport({ ratio: .99 });
  await expect(back).toHaveCount(0);
});

test("phone split leaves room for play and pages through complete action controls", async ({ page }) => {
  const { viewport } = await join(page);
  await expect.poll(() => viewport.evaluate(view => view.clientHeight)).toBeGreaterThan(350);
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await expect(page.locator(".phone-panel-link:visible")).toHaveCount(1);
  await inspector.getByRole("button", { name: "Sheet · full screen" }).tap();
  await expect(viewport).toBeHidden();
  await inspector.getByRole("button", { name: "Split view with Sheet" }).tap();
  await expect(viewport).toBeVisible();
  const actions = button(page, "Actions for Valen Ash");
  await expect(actions).toHaveText("Actions");
  await actions.tap();
  const rolls = page.getByRole("group", { name: "Ready actions" });
  const attack = rolls.getByRole("button", { name: /^Longsword,/ });
  const damage = rolls.getByRole("button", { name: /^Longsword damage,/ });
  const next = button(page, "Next actions");
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const control of [attack, damage, next]) await expect(control).toBeInViewport({ ratio: .99 });
    await expect.poll(() => rolls.evaluate(row => {
      const strip = row.getBoundingClientRect();
      return Array.from(row.children).every(child => {
        const box = child.getBoundingClientRect();
        return box.left >= strip.right - 1 || (box.left >= strip.left - 1 && box.right <= strip.right + 1);
      });
    })).toBe(true);
  }
  await next.tap();
  await expect(attack).not.toBeInViewport();
  await expect(rolls.getByRole("button", { name: /^Second Wind,/ })).toBeInViewport({ ratio: .99 });
  await next.press("Escape");
  await expect(actions).toBeFocused();
  await expect(page.getByRole("group", { name: "Map tools", exact: true })).toBeVisible();
});

test("switching from pinned slots to ready actions leaves map and return controls tappable", async ({ page }) => {
  const { viewport, back, hero } = await join(page);
  await button(page, "Actions for Valen Ash").press("Shift+2");
  await button(page, "Edit hotbar").tap();
  const dialog = page.getByRole("dialog", { name: "Edit hotbar" });
  await dialog.getByRole("combobox", { name: "Shortcut type" }).selectOption("chat");
  await dialog.getByRole("button", { name: "Pin to slot 1" }).tap();
  const picker = page.getByRole("combobox", { name: "Hotbar page" });
  await expect(picker).toHaveValue("Combat");
  await picker.selectOption("Play");
  await expect(page.getByRole("group", { name: "Ready actions" })).toBeVisible();
  await viewport.evaluate(view => view.scrollTo(0, 0));
  await expect(back).toBeVisible();
  await button(page, "Find token").tap({ trial: true });
  await button(page, "Plan move").tap({ trial: true });
  await back.tap();
  await expect(hero).toBeInViewport({ ratio: .99 });
  // A live banner can shrink the map to a single row of controls. Keep
  // the return button clear of both groups even at that height.
  await page.setViewportSize({ width: 568, height: 320 });
  const show = button(page, "Show scene");
  if (await show.isVisible()) await show.tap();
  await expect.poll(() => viewport.evaluate(view => view.clientWidth)).toBeGreaterThan(500);
  await viewport.evaluate(view => view.scrollTo(0, 0));
  await expect(back).toBeVisible();
  await expect.poll(() => back.evaluate(element => {
    const box = element.getBoundingClientRect();
    const tools = document.querySelector(".scene-canvas-tools")!.getBoundingClientRect();
    const dock = document.querySelector(".map-layer-dock")!.getBoundingClientRect();
    const map = document.querySelector(".scene-viewport")!.getBoundingClientRect();
    return Math.min(box.left - tools.right, dock.left - box.right, map.left + map.width / 2 - box.right);
  })).toBeGreaterThan(0);
  await back.tap();
  await expect(hero).toBeInViewport({ ratio: .99 });
});
