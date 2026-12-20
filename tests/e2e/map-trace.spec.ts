import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { button, capture, spread } from "./map-drawing.js";
import { expectEmberTable, tableApi, tableSeat } from "./table-seats.js";

const gm = { "x-user-id": "usr_demo_gm" };
const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });

async function prep(page: Page, request: APIRequestContext, scene: Scene, path: string, updates: Partial<Scene>) {
  const url = tableApi + "/scenes/" + scene.id;
  const read = async () => {
    const response = await request.get(url, { headers: gm });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json() as Promise<Scene>;
  };
  const upload = await request.post(tableApi + "/campaigns/camp_demo/assets/upload", {
    headers: { ...mutation(), "content-type": path.endsWith(".webp") ? "image/webp" : "image/png", "x-asset-name": path.split("/").pop()! },
    params: { sceneId: scene.id, setAsBackground: true, expectedSceneUpdatedAt: scene.updatedAt }, data: readFileSync(path),
  });
  expect(upload.ok(), await upload.text()).toBe(true);
  const updated = await request.patch(url, { headers: mutation(), data: { ...updates, expectedUpdatedAt: (await read()).updatedAt } });
  expect(updated.ok(), await updated.text()).toBe(true);
  const initial = await read();
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await page.locator(".scene-tab").filter({ hasText: initial.name }).click();
  const show = page.getByRole("button", { name: "Show scene", exact: true });
  if (await show.isVisible()) await show.click();
  await expect(page.getByRole("group", { name: initial.name + " interactive battle map", exact: true })).toBeVisible();
  const launch = page.getByRole("button", { name: "Trace map", exact: true });
  const dialog = page.getByRole("dialog", { name: "Trace map", exact: true });
  const open = async () => {
    await launch.click();
    await expect(dialog.locator(".trace-map-image canvas")).toBeVisible({ timeout: 25_000 });
  };
  return { read, url, initial, open, launch, dialog, apply: dialog.getByRole("button", { name: "Apply map trace" }) };
}

test("a local painted-map trace finds openings and lamps, adds reviewed features as one undoable edit", async ({ page, request, activeTestScene }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const { read, url, initial, open, launch, dialog, apply } = await prep(page, request, activeTestScene, "apps/api/demo-art/ember-vault.webp", {
    width: 2800, height: 2100, gridSize: 100, gridOrigin: { x: 21.5, y: 17.25 }, metadata: { mapCalibrationComplete: true },
    walls: [{ id: "wall_private", kind: "door", open: true, x1: 12, y1: 480, x2: 12, y2: 680, blocksVision: true, blocksMovement: true }],
    lights: [{ id: "light_private", x: 28, y: 38, radius: 180, color: "#ffeecc", intensity: 0.2 }],
  });
  await open();
  const lines = dialog.locator('.trace-proposal[data-kind="wall"] .trace-line');
  const gaps = dialog.locator('.trace-proposal[data-kind="door"] .trace-line');
  const lights = dialog.locator('.trace-proposal[data-kind="light"] .trace-core');
  expect(await lines.count()).toBeGreaterThanOrEqual(8);
  const middle = await gaps.evaluateAll((nodes) => nodes.map((node) => {
    const line = node as SVGLineElement;
    return { x: (line.x1.baseVal.value + line.x2.baseVal.value) / 2, y: line.y1.baseVal.value };
  }));
  for (const y of [472, 1450]) expect(middle.some((p) => Math.abs(p.y - y) < 34 && Math.abs(p.x - 1445) < 38)).toBe(true);
  const glows = await lights.evaluateAll((nodes) => nodes.map((node) => {
    const dot = node as SVGCircleElement;
    return { x: dot.cx.baseVal.value, y: dot.cy.baseVal.value };
  }));
  const fixture = [[630, 136], [1945, 135], [1316, 228], [1052, 1814], [295, 1563], [2056, 1816], [527, 1927],
    [530, 1562], [295, 1931], [2463, 659], [473, 660], [2465, 1183], [474, 1184], [2407, 115], [2598, 264], [2212, 254]] as const;
  const matches = fixture.filter(([x, y]) => glows.some((p) => Math.hypot(x - p.x, y - p.y) < 26));
  expect(matches.length / fixture.length).toBeGreaterThanOrEqual(0.8);
  expect(matches.length / glows.length).toBeGreaterThanOrEqual(0.6);
  await expect(dialog.getByRole("checkbox", { name: "Door gaps" })).not.toBeChecked();
  await dialog.getByRole("checkbox", { name: "Door gaps" }).check();
  await dialog.getByRole("button", { name: "Close map trace" }).click();
  await expect(launch).toBeFocused();
  expect((await read()).updatedAt).toBe(initial.updatedAt);

  await open();
  await dialog.getByRole("checkbox", { name: "Lights", exact: true }).uncheck();
  await dialog.getByRole("checkbox", { name: "Door gaps" }).check();
  const reviewed = await lines.count() + await gaps.count();
  const concurrent = await request.patch(url, { headers: mutation(), data: {
    expectedUpdatedAt: initial.updatedAt, metadata: { ...initial.metadata, preservedNote: "Keep this" },
  } });
  expect(concurrent.ok(), await concurrent.text()).toBe(true);
  const latest = await read();
  await expect(apply).toBeDisabled({ timeout: 15_000 });
  await dialog.getByRole("button", { name: "Review latest" }).click();
  const saved = page.waitForResponse((response) => response.url().endsWith("/scenes/" + initial.id) && response.request().method() === "PATCH");
  await apply.click();
  const response = await saved;
  expect(response.ok(), await response.text()).toBe(true);
  expect(Object.keys(response.request().postDataJSON()).sort()).toEqual(["expectedUpdatedAt", "walls"]);
  await expect(dialog).toBeHidden();
  const after = await read();
  expect(after.walls).toHaveLength(latest.walls.length + reviewed);
  expect(after.walls[0]).toEqual(initial.walls[0]);
  expect(after.walls.slice(1).filter((wall) => wall.kind === "door" && wall.open)).toHaveLength(middle.length);
  expect(after.lights).toEqual(initial.lights);
  expect(after).toMatchObject({ width: 2800, height: 2100, gridSize: 100, gridOrigin: initial.gridOrigin, metadata: latest.metadata });
  const undo = await request.post(url + "/undo", { headers: mutation(), data: { expectedUpdatedAt: after.updatedAt } });
  expect(undo.ok(), await undo.text()).toBe(true);
  expect(await read()).toMatchObject({ walls: latest.walls, lights: latest.lights, metadata: latest.metadata, gridOrigin: latest.gridOrigin });
});

test("a newer wall draft blocks refinement without losing the reviewed trace in another tab", async ({ page, request, activeTestScene: scene }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1420, height: 920 });
  const { initial, read, open, dialog, launch } = await prep(page, request, scene, "apps/api/demo-art/ember-vault.webp", {
    width: 2800, height: 2100, gridSize: 100, metadata: { mapCalibrationComplete: true },
  });
  const copy = () => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.includes("otte:draft:map-geometry:"))?.[1]);
  const refine = button(dialog, "Refine in Walls & lights");
  const selected = dialog.locator('.trace-proposal[data-kind="wall"]');
  await open();
  await dialog.getByRole("checkbox", { name: "Lights", exact: true }).uncheck();
  const count = await selected.count();
  expect(count).toBeGreaterThan(5);
  expect(await copy()).toBeUndefined();

  const second = await page.context().newPage();
  try {
    await second.setViewportSize({ width: 1420, height: 920 });
    await second.goto(page.url());
    await expectEmberTable(second);
    await button(second, "Prep").click();
    await second.locator(".scene-tab").filter({ hasText: scene.name }).click();
    if (await button(second, "Show scene").isVisible()) await button(second, "Show scene").click();
    const other = second.getByRole("dialog", { name: "Walls and lights" });
    await button(second, "Walls & lights").click();
    await button(other, "Light").click();
    await other.getByRole("application", { name: "Map drawing surface" }).press("Enter");
    await button(other, "Close walls and lights").click();
    await button(other, "Keep draft").click();
    const protectedCopy = await copy();
    expect(protectedCopy).toContain("light_");
    await refine.click();
    await expect(dialog).toContainText("Walls & lights draft already exists");
    await expect(selected).toHaveCount(count);
    expect(await copy()).toBe(protectedCopy);
    await button(second, "Walls & lights").click();
    await expect(other.locator("[data-light]")).toHaveCount(1);
    await button(other, "Close walls and lights").click();
    await button(other, "Discard changes").click();
  } finally { await second.close(); }
  await refine.click();
  const editor = page.getByRole("dialog", { name: "Walls and lights" });
  await expect(editor.locator("[data-wall]")).toHaveCount(count, { timeout: 20_000 });
  await expect(editor.locator("[data-light]")).toHaveCount(0);
  const selectedOnly = await copy();
  expect(selectedOnly).toContain("wall_");
  expect(selectedOnly).not.toMatch(/score|candidate|include|prepared|pixels/);
  await button(editor, "Undo map edit").click();
  await expect(editor.locator("[data-wall]")).toHaveCount(0);
  await button(editor, "Close walls and lights").click();
  await expect(launch).toBeFocused();
  expect(await copy()).toBeUndefined();
  expect((await read()).updatedAt).toBe(initial.updatedAt);
});

test("a printed grid yields editable calibration points and no spurious walls, with phone-friendly manual refinement", async ({ page, request, activeTestScene }) => {
  test.setTimeout(100_000);
  await page.setViewportSize({ width: 1344, height: 882 });
  const { read, initial, open, dialog, apply } = await prep(page, request, activeTestScene, "tests/e2e/fixtures/offset-grid.png", {
    name: activeTestScene.name + " · South Bank stairs and bell tower", width: 1020, height: 760, gridSize: 50,
  });
  await page.getByRole("button", { name: "Calibrate grid", exact: true }).click();
  await page.getByRole("button", { name: "Find printed grid" }).click();
  await expect(page.locator(".grid-calibration-review")).toContainText("47.5 px", { timeout: 20_000 });
  expect((await read()).updatedAt).toBe(initial.updatedAt);
  await page.getByRole("button", { name: "Apply square grid" }).click();
  await expect(page.locator(".grid-calibration-panel")).toBeHidden();
  const calibrated = await read();
  expect(calibrated.gridSize).toBeCloseTo(47.5, 1);
  expect(calibrated.gridOrigin?.x).toBeCloseTo(23, 0);
  expect(calibrated.gridOrigin?.y).toBeCloseTo(17, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await open();
  await expect(dialog.locator(".trace-proposal")).toHaveCount(0);
  await expect(apply).toBeDisabled();
  await expect(dialog.locator("header p")).toContainText(initial.name);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => dialog.evaluate((root) => {
      const panels = [root, ...root.querySelectorAll("header, .trace-body, .trace-tools, .trace-inspector, footer")];
      return panels.filter((panel) => panel.scrollWidth > panel.clientWidth)
        .map((panel) => [panel.className || panel.tagName, panel.scrollWidth, panel.clientWidth]);
    }), { message: "Trace panels fit a " + width + "px phone" }).toEqual([]);
    await expect(dialog.getByRole("button", { name: "Close map trace" })).toBeInViewport({ ratio: 1 });
  }
  await dialog.getByRole("button", { name: "Draw wall" }).click();
  const drawing = dialog.locator(".trace-drawing svg");
  const bounds = (await drawing.boundingBox())!;
  await drawing.click({ position: { x: bounds.width * 0.15, y: bounds.height * 0.5 } });
  await drawing.click({ position: { x: bounds.width * 0.85, y: bounds.height * 0.5 } });
  await dialog.getByRole("button", { name: "Insert door" }).click();
  await dialog.getByRole("checkbox", { name: "Door starts open" }).uncheck();
  await dialog.getByRole("button", { name: "Draw light" }).click();
  await dialog.getByRole("button", { name: "Place light at center" }).click();
  await dialog.getByRole("spinbutton", { name: "Radius" }).fill("190");
  await dialog.getByRole("spinbutton", { name: "Radius" }).press("Enter");
  await dialog.getByRole("button", { name: "Undo trace edit" }).click();
  await expect(dialog.getByRole("spinbutton", { name: "Radius" })).not.toHaveValue("190");
  await dialog.getByRole("spinbutton", { name: "Light Y" }).fill("150");
  await dialog.getByRole("spinbutton", { name: "Light Y" }).press("Enter");
  expect((await read()).updatedAt).toBe(calibrated.updatedAt);
  await button(dialog, "Refine in Walls & lights").click();
  await expect(dialog).toBeHidden();
  const editor = page.getByRole("dialog", { name: "Walls and lights" });
  await expect(editor.getByLabel("Light Y")).toHaveValue("150", { timeout: 20_000 });
  await editor.getByRole("combobox", { name: "Glow", exact: true }).selectOption("pulse");
  expect((await read()).updatedAt).toBe(calibrated.updatedAt);
  await button(editor, "Save map edits").click();
  await expect(editor).toBeHidden({ timeout: 15_000 });
  const result = await read();
  expect(result).toMatchObject({
    width: 1020, height: 760, gridOrigin: calibrated.gridOrigin, gridSize: calibrated.gridSize,
    walls: [{ kind: "wall" }, { kind: "door", open: false }, { kind: "wall" }],
    lights: [{ x: 510, y: 150, animation: "pulse" }],
  });
  expect(result.walls[0]!.x2).toBe(result.walls[1]!.x1);
  expect(result.walls[2]!.x1).toBe(result.walls[1]!.x2);
});

test("dragging a three-cell block previews the new lattice and precise keyboard adjustment before approval", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const { read, initial } = await prep(page, request, activeTestScene, "tests/e2e/fixtures/offset-grid.png", {
    width: 1020, height: 760, gridSize: 50,
  });
  await button(page, "Calibrate grid").click();
  const panel = page.locator(".grid-calibration-panel");
  const surface = page.locator(".grid-alignment-surface");
  const preview = surface.locator(".grid-swatch");
  const numeric = (name: string) => panel.getByRole("spinbutton", { name, exact: true });
  await button(panel, "Block").click();
  await button(panel, "Minimize grid calibration").click();
  const bounds = (await surface.boundingBox())!;
  const move = (x: number, y: number) => page.mouse.move(bounds.x + x * bounds.width / 1020, bounds.y + y * bounds.height / 760, { steps: 4 });
  await move(545.5, 207);
  await page.mouse.down();
  await move(688, 349.5);
  await expect(preview).toHaveAttribute("data-grid", "square");
  await page.mouse.up();
  expect(Math.abs(Number(await preview.locator("pattern").getAttribute("width")) - 47.5)).toBeLessThan(1);
  await button(panel, "Expand grid calibration").click();
  const secondX = numeric("Second calibration point X");
  const x = Number(await secondX.inputValue());
  await button(surface, "Second grid anchor").press("Shift+ArrowRight");
  await expect.poll(async () => Number(await secondX.inputValue())).toBeCloseTo(x + .1, 2);
  await capture(page, info, "grid-block");
  await panel.getByRole("checkbox", { name: "Preview grid on map" }).uncheck();
  await expect(preview).toHaveCount(0);
  await expect(page.locator(".scene-board .grid-lines")).toHaveCount(0);

  await panel.getByRole("combobox", { name: "Calibration grid shape" }).selectOption("hex-flat");
  await button(panel, "Spacing").click();
  await numeric("Calibration cell size").fill("47.5");
  await numeric("First calibration point X").fill("270");
  await numeric("First calibration point Y").fill("208");
  await panel.getByRole("checkbox", { name: "Show grid during play" }).uncheck();
  await expect(preview).toHaveAttribute("data-grid", "hex-flat");
  await capture(page, info, "grid-flat-top");
  expect((await read()).updatedAt).toBe(initial.updatedAt);
  await button(panel, "Apply Flat-top hex").click();
  await expect(panel).toBeHidden();
  await expect(page.locator(".scene-board .grid-lines")).toHaveCount(0);
  const after = await read();
  expect(after).toMatchObject({
    width: 1020, height: 760, gridSize: 47.5, gridType: "hex-flat", backgroundAssetId: initial.backgroundAssetId,
    metadata: { gridOverlayVisible: false, mapCalibrationComplete: true },
  });
  expect(after.gridOrigin?.x).toBeCloseTo(270 - 47.5 / Math.sqrt(3), 5);
  expect(after.gridOrigin?.y).toBeCloseTo(184.25, 5);
});

test.describe("touch grid alignment", () => {
  test.use({ hasTouch: true });

  test("entering the second anchor first, pinching and cancelling a phone measurement never change the map", async ({ page, request, activeTestScene }, info) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1400, height: 900 });
    const { read, initial } = await prep(page, request, activeTestScene, "tests/e2e/fixtures/offset-grid.png", {
      width: 1020, height: 760, gridSize: 50,
    });
    await button(page, "Calibrate grid").tap();
    await page.setViewportSize({ width: 390, height: 844 });
    const panel = page.locator(".grid-calibration-panel");
    const surface = page.locator(".grid-alignment-surface");
    const show = button(page, "Show scene");
    if (await show.isVisible()) await show.tap();
    await panel.getByRole("spinbutton", { name: "Second calibration point X" }).fill("47.5");
    await expect(surface.locator("[data-grid-point]")).toHaveCount(2);
    expect(await panel.locator(".grid-calibration-fields").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await capture(page, info, "grid-phone-panel");
    await button(panel, "Clear points").tap();
    await button(panel, "Minimize grid calibration").tap();
    const zoom = page.getByRole("group", { name: "Battle map zoom controls" });
    await button(zoom, "Zoom battle map out").tap({ trial: true });
    await zoom.getByRole("button", { name: /Reset battle map zoom/ }).tap({ trial: true });
    await button(zoom, "Zoom battle map in").tap({ trial: true });
    const bounds = (await surface.boundingBox())!;
    const x = bounds.x + bounds.width * .4, y = bounds.y + bounds.height * .5;
    await spread(page, x, y);
    await expect(page.locator(".map-zoom-value")).toHaveText("300%");
    await expect(surface.locator("[data-grid-point]")).toHaveCount(0);
    await page.touchscreen.tap(x, y);
    await expect(surface.locator("[data-grid-point]")).toHaveCount(1);
    await capture(page, info, "grid-phone-anchor");
    await button(panel, "Close grid calibration").tap();
    await expect(surface).toBeHidden();
    expect((await read()).updatedAt).toBe(initial.updatedAt);
  });
});
