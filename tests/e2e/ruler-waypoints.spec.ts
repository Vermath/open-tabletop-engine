import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { board, button, capture, draw, gm, openBoard, spread } from "./map-drawing.js";
import { tableApi } from "./table-seats.js";

test("waypoints total both legs of a keyboard move and leave ordinary drags temporary", async ({ page, request, activeTestScene: scene }, info) => {
  test.setTimeout(120_000);
  const url = tableApi + "/scenes/" + scene.id;
  const response = await request.post(url + "/difficult-terrain", {
    headers: { ...gm, "idempotency-key": randomUUID() },
    data: { expectedUpdatedAt: scene.updatedAt, label: "Marsh", surface: "water",
      points: [{ x: 450, y: 180 }, { x: 550, y: 180 }, { x: 550, y: 430 }, { x: 450, y: 430 }] },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const initial = await response.json() as Scene;
  await page.setViewportSize({ width: 1450, height: 940 });
  await openBoard(page, scene, "gm");
  const map = board(page);
  const ruler = map.locator(".annotation-layer.draft .ruler");
  const controls = page.getByRole("group", { name: "Ruler waypoints" });
  await button(page, "Ruler").click();
  await draw(page, [.27, .47], [.75, .47], async () => { await expect(ruler).toContainText(/ft cost/); });
  await expect(ruler).toHaveCount(0);
  await expect(controls).toHaveCount(0);

  await map.press("Enter");
  for (let i = 0; i < 4; i++) await map.press("ArrowRight");
  await map.press("Shift+Enter");
  await map.press("ArrowDown");
  await map.press("ArrowDown");
  await expect(ruler.locator("text")).toHaveText("30 ft · 40 ft cost");
  await map.press("Enter");
  await expect(map.locator(".keyboard-preview.complete")).toBeVisible();
  await expect(page.locator(".scene-viewport .sr-only[role='status']")).toContainText("measurement complete");
  await expect(ruler.locator("line[clip-path]")).toHaveCount(2);
  await capture(page, info, "ruler-detour");
  await map.press("Backspace");
  await expect(ruler.locator("text")).toHaveText("20 ft · 30 ft cost");
  await map.press("Escape");
  await expect(controls).toHaveCount(0);
  await expect(button(page, "Ruler")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.down("Shift");
  try { await draw(page, [.23, .43], [.59, .57]); } finally { await page.keyboard.up("Shift"); }
  await expect(ruler).toHaveAttribute("data-waypoints", "2");
  await button(page, "Select").click();
  await expect(ruler).toHaveCount(0);
  await expect(controls).toHaveCount(0);
  const latest = await request.get(url, { headers: gm });
  expect((await latest.json() as Scene).updatedAt).toBe(initial.updatedAt);
});

test("a player taps a route on a phone, snaps it, then explicitly shares a temporary party sketch", async ({ page, browser, baseURL, request, activeTestScene: scene }, info) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1400, height: 940 });
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const phone = await context.newPage();
  try {
    await Promise.all([openBoard(page, scene, "gm"), openBoard(phone, scene, "player")]);
    const hide = button(phone, "Hide inspector");
    if (await hide.isVisible()) await hide.tap();
    await button(phone, "Ruler").tap();
    const map = board(phone);
    const controls = phone.getByRole("group", { name: "Ruler waypoints" });
    const ruler = map.locator(".annotation-layer.draft .ruler");
    const shared = board(page).getByRole("img", { name: "Demo Player sketched on the map" });
    const box = (await map.boundingBox())!;
    const tap = (x: number, y: number) => phone.touchscreen.tap(box.x + box.width * x, box.y + box.height * y);
    await tap(.26, .42);
    await expect(controls).toBeVisible();
    const share = button(controls, "Share route for 12 seconds");
    await expect(share).toBeDisabled();
    await tap(.51, .42);
    await tap(.51, .68);
    await button(controls, "Snap route to grid").tap();
    await expect(ruler).toHaveAttribute("data-waypoints", "3");
    await expect(ruler.locator("text")).toHaveText("35 ft");
    await expect(shared).toHaveCount(0);
    expect(await controls.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await capture(phone, info, "ruler-phone");
    await share.tap();
    await expect(shared).toBeVisible();
    await expect(shared.locator(".sketch-outline")).toHaveAttribute("points", "200,250 400,250 400,400");
    await button(controls, "Undo waypoint").tap();
    await expect(ruler).toHaveAttribute("data-waypoints", "2");
    await spread(phone, box.x + box.width * .4, box.y + box.height * .5);
    await expect(phone.locator(".map-zoom-value")).toHaveText("300%");
    await expect(ruler).toHaveAttribute("data-waypoints", "2");
    await button(controls, "Clear route").tap();
    await expect(ruler).toHaveCount(0);
    const latest = await request.get(tableApi + "/scenes/" + scene.id, { headers: gm });
    expect((await latest.json() as Scene).updatedAt).toBe(scene.updatedAt);
  } finally { await context.close(); }
});
