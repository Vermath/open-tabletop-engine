import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { board, button, capture, draw, gm, openBoard, palette, player } from "./map-drawing.js";
import { tableApi } from "./table-seats.js";

async function terrainPalette(page: Page) {
  const panel = await palette(page);
  await button(panel, "Terrain").click();
  await expect(panel.getByRole("group", { name: "Difficult terrain" })).toBeVisible();
  await expect.poll(() => panel.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  return panel;
}

test("a GM can open terrain controls from Layers by keyboard without changing the scene", async ({ page, activeTestScene }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openBoard(page, activeTestScene, "gm");
  const scenePath = "/api/v1/scenes/" + activeTestScene.id;
  const writes: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith(scenePath) && !["GET", "HEAD", "OPTIONS"].includes(request.method())) writes.push(request.method());
  });
  const open = button(page, "Expand layer panel");
  const terrain = page.locator("summary").filter({ hasText: "Terrain & cover" });
  await expect(terrain).toHaveCount(0);
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(terrain).toBeVisible();
  await expect(button(page, "Collapse layer panel")).toBeFocused();
  for (let i = 0; i < 10 && !await terrain.evaluate(node => node === document.activeElement); i++) {
    await page.keyboard.press("Tab");
  }
  await expect(terrain).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(button(page, "Paint terrain")).toBeFocused();
  await page.keyboard.press("Enter");
  const close = button(page, "Close annotation settings");
  await expect(close).toBeFocused();
  await expect(page.getByRole("group", { name: "Difficult terrain" })).toBeVisible();
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Tab");
  await expect(button(page, "Save to map")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(open).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(terrain).toBeVisible();
  await expect(button(page, "Collapse layer panel")).toBeFocused();
  expect(writes).toEqual([]);
});

test("a GM paints, measures, restyles and redraws difficult terrain without replacing other map edits", async ({ page, request, activeTestScene: scene }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1450, height: 940 });
  const url = tableApi + "/scenes/" + scene.id;
  const read = async (headers = gm) => (await (await request.get(url, { headers })).json()) as Scene;
  await openBoard(page, scene, "gm");
  const map = board(page);
  const areas = map.locator(".difficult-terrain-layer .painted-terrain");
  const panel = await terrainPalette(page);
  await button(panel, "Water surface").click();
  await button(panel, "Box").click();
  await panel.getByLabel("Terrain label").fill("Salt pond");
  await panel.getByRole("checkbox", { name: "Snap to grid" }).check();
  await capture(page, info, "terrain-palette");
  const close = button(panel, "Close annotation settings");
  await close.click();
  await draw(page, [.38, .34], [.62, .65], async () => {
    await expect(map.locator('.draft [data-preview="add"]')).toHaveAttribute("data-surface", "water");
  });
  await expect(areas).toHaveAttribute("data-surface", "water");
  const first = await read();
  const area = first.difficultTerrain![0]!;
  expect(area).toMatchObject({ label: "Salt pond", color: "#197d97", surface: "water" });
  expect(area.points).toHaveLength(4);
  for (const { x, y } of area.points) {
    expect(x % 50).toEqual(0);
    expect(y % 50).toEqual(0);
  }
  expect((await read(player)).difficultTerrain).toEqual(first.difficultTerrain);
  const denied = await request.post(url + "/difficult-terrain", {
    headers: { ...player, "idempotency-key": randomUUID() },
    data: { expectedUpdatedAt: first.updatedAt, surface: "ice", points: area.points },
  });
  expect(denied.status()).toBe(403);
  await button(page, "Ruler").click();
  await draw(page, [.25, .5], [.75, .5], async () => {
    const ruler = map.locator(".annotation-layer.draft .ruler");
    await expect(ruler.locator("text")).toHaveText(/ft · .* ft cost/);
    await expect(ruler.locator("line[clip-path]")).toHaveCount(1);
    await capture(page, info, "terrain-cost");
  });
  expect((await read()).updatedAt).toBe(first.updatedAt);

  await terrainPalette(page);
  const select = panel.getByRole("combobox", { name: "Terrain area" });
  await select.selectOption(area.id);
  await button(panel, "Rubble surface").click();
  await button(panel, "Apply style").click();
  await expect(areas).toHaveAttribute("data-surface", "rubble");
  expect((await read()).difficultTerrain![0]).toMatchObject({ id: area.id, label: "Salt pond", points: area.points });
  await select.selectOption(area.id);
  await button(panel, "Redraw area").click();
  await button(panel, "Ring").click();
  await close.click();
  await draw(page, [.65, .6], [.77, .6]);
  await expect.poll(async () => (await read()).difficultTerrain?.[0]?.points.length).toBe(48);
  expect((await read()).difficultTerrain![0]!.id).toBe(area.id);

  await terrainPalette(page);
  await button(panel, "Erase").click();
  await close.click();
  await draw(page, [.65, .6], [.65, .6], async () => {
    await expect(map.locator('.draft [data-preview="erase"]')).toHaveAttribute("data-surface", "rubble");
  });
  await expect(areas).toHaveCount(0);
  await button(page, "Select").click();
  await button(page, "Undo scene edit").click();
  await expect(areas).toHaveAttribute("data-surface", "rubble");
  expect((await read()).difficultTerrain![0]!.points).toHaveLength(48);
});

test("phone keyboard terrain placement, cancel and undo stay local on Blank Canvas", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await button(page, "Try Blank Canvas").click();
  await expect(button(page, "Prep")).toHaveAttribute("aria-pressed", "true");
  const show = button(page, "Show scene");
  if (await show.isVisible()) await show.click();
  const writes: string[] = [];
  page.on("request", (event) => {
    if (event.method() !== "GET" && event.url().includes("/api/v1/scenes/")) writes.push(event.url());
  });
  await page.locator('summary[aria-label="Advanced tools"]').click();
  const panel = await terrainPalette(page);
  await button(panel, "Roots surface").click();
  await button(panel, "Ring").click();
  await capture(page, info, "terrain-phone");
  await button(panel, "Close annotation settings").click();
  const map = board(page);
  const roots = map.locator('.difficult-terrain-layer [data-surface="roots"]');
  await map.press("Enter");
  await map.press("ArrowRight");
  await expect(map.locator('.keyboard-preview [data-surface="roots"]')).toBeVisible();
  await map.press("Escape");
  await expect(roots).toHaveCount(0);
  await map.press("Enter");
  await map.press("ArrowRight");
  await map.press("ArrowRight");
  await map.press("Enter");
  await expect(roots).toBeVisible();
  await capture(page, info, "terrain-roots");
  await page.setViewportSize({ width: 1450, height: 940 });
  await button(page, "Undo scene edit").click();
  await expect(roots).toHaveCount(0);
  expect(writes).toEqual([]);
});
