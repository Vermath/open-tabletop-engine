import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { blockNextDraftRemoval } from "./device-drafts.js";
import { expectEmberTable, openGmDeviceStorage, tableApi, tableRoute, tableSeat } from "./table-seats.js";

const gm = { "x-user-id": "usr_demo_gm" };
const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });

async function position(surface: Locator, x: number, y: number) {
  return surface.evaluate((element, point) => {
    const transform = (element as SVGSVGElement).getScreenCTM()!;
    const hit = new DOMPoint(point.x, point.y).matrixTransform(transform);
    return { x: hit.x, y: hit.y };
  }, { x, y });
}

async function selectPoint(page: Page, surface: Locator, x: number, y: number) {
  const point = await position(surface, x, y);
  await page.mouse.click(point.x, point.y);
}

async function drag(page: Page, surface: Locator, start: [number, number], end: [number, number]) {
  const a = await position(surface, ...start), b = await position(surface, ...end);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}

async function inspect(page: Page, editor: Locator, info: TestInfo, name: string) {
  expect(await editor.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight &&
      [element, ...element.querySelectorAll(".trace-body, .trace-stage, .trace-inspector")].every((node) => node.scrollWidth <= node.clientWidth + 1);
  })).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

test("a GM draws a room, cuts a working door, edits shared corners and previews light before one revision-bound save", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1450, height: 940 });
  const url = tableApi + "/scenes/" + activeTestScene.id;
  const read = async () => (await (await request.get(url, { headers: gm })).json()) as Scene;
  const upload = await request.post(tableApi + "/campaigns/camp_demo/assets/upload", {
    headers: { ...mutation(), "content-type": "image/webp", "x-asset-name": "vault.webp" },
    params: { sceneId: activeTestScene.id, setAsBackground: true, expectedSceneUpdatedAt: activeTestScene.updatedAt },
    data: readFileSync("apps/api/demo-art/ember-vault.webp"),
  });
  expect(upload.ok(), await upload.text()).toBe(true);
  const initial = await request.patch(url, { headers: mutation(), data: {
    expectedUpdatedAt: (await read()).updatedAt, width: 800, height: 600, gridSize: 50,
    gridOrigin: { x: 18.5, y: 16.25 }, metadata: { mapCalibrationComplete: true },
  } });
  expect(initial.ok(), await initial.text()).toBe(true);
  const before = await read();
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await page.locator(".scene-tab").filter({ hasText: before.name }).click();
  const show = page.getByRole("button", { name: "Show scene", exact: true });
  if (await show.isVisible()) await show.click();
  const board = page.getByRole("group", { name: before.name + " interactive battle map" });
  await expect(board).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => board.locator("img.scene-map").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const open = page.getByRole("button", { name: "Walls & lights", exact: true });
  await open.click();
  const editor = page.getByRole("dialog", { name: "Walls and lights" });
  const surface = editor.getByRole("application", { name: "Map drawing surface" });
  const save = editor.getByRole("button", { name: "Save map edits" });
  const tool = (name: string) => editor.getByRole("button", { name, exact: true }).click();
  await expect(surface).toBeVisible({ timeout: 15_000 });
  await expect(save).toBeDisabled();
  await tool("Room");
  await drag(page, surface, [115, 112], [616, 467]);
  await expect(editor.locator("[data-wall]")).toHaveCount(4);
  await tool("Door");
  await selectPoint(page, surface, 370, 116);
  await expect(editor.locator("[data-wall]")).toHaveCount(6);
  await expect(editor.getByRole("checkbox", { name: "Open door" })).not.toBeChecked();
  await tool("Select");
  await editor.getByRole("combobox", { name: "Selected feature" }).selectOption("0");
  await drag(page, surface, [118.5, 116.25], [167, 164]);
  await expect(editor.getByLabel("Start X")).toHaveValue("168.5");
  await expect(editor.locator('[data-wall="5"] .trace-line')).toHaveAttribute("x2", "168.5");
  await tool("Undo map edit");
  await expect(editor.locator('[data-wall="5"] .trace-line')).toHaveAttribute("x2", "118.5");
  await tool("Redo map edit");
  await tool("Light");
  await selectPoint(page, surface, 380, 255);
  await editor.getByLabel("Total radius").fill("300");
  await editor.getByLabel("Total radius").press("Enter");
  await editor.getByRole("combobox", { name: "Glow", exact: true }).selectOption("flicker");
  await expect(editor.locator(".light-polygon")).toHaveCount(2);
  await expect(editor.locator("radialGradient")).toHaveCount(2);
  await inspect(page, editor, info, "lamp");
  await tool("Sight");
  await selectPoint(page, surface, 352, 195);
  await expect(editor.locator(".geometry-sight polygon")).toBeVisible();
  await inspect(page, editor, info, "sight");
  await tool("Zoom map in");
  await tool("Fit map to window");
  expect((await read()).updatedAt).toBe(before.updatedAt);
  const concurrent = await request.patch(url, { headers: mutation(), data: {
    expectedUpdatedAt: before.updatedAt, metadata: { ...before.metadata, keep: "independent change" },
  } });
  expect(concurrent.ok(), await concurrent.text()).toBe(true);
  const latest = await read();
  await expect(save).toBeDisabled({ timeout: 15_000 });
  await tool("Review latest");
  await expect(save).toBeEnabled();
  const sceneRoute = tableRoute(url);
  const saved = page.waitForResponse((reply) => sceneRoute(reply.url()) && reply.request().method() === "PATCH");
  await save.click();
  const response = await saved;
  expect(response.ok(), await response.text()).toBe(true);
  expect(Object.keys(response.request().postDataJSON()).sort()).toEqual(["expectedUpdatedAt", "lights", "walls"]);
  await expect(editor).toBeHidden();
  const after = await read();
  expect(after).toMatchObject({ metadata: latest.metadata, backgroundAssetId: before.backgroundAssetId, gridSize: 50, gridOrigin: before.gridOrigin });
  expect(after.walls).toHaveLength(6);
  expect(after.walls[1]).toMatchObject({ kind: "door", open: false, blocksMovement: true, blocksVision: true });
  expect(after.lights).toMatchObject([{ x: 393.5, y: 241.25, radius: 300, animation: "flicker" }]);
  await expect(page.getByRole("button", { name: "Select wall", exact: true })).toHaveCount(5);
  await page.getByRole("button", { name: "Live Table", exact: true }).click();
  await expect(page.getByRole("button", { name: "Select wall", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Select door", exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Undo scene edit", exact: true }).click();
  await expect.poll(async () => (await read()).walls.length).toBe(0);
  expect(await read()).toMatchObject({ lights: [], metadata: latest.metadata });
});

test("wall and light edits survive a reload privately, require fresh review and respect a device reset", async ({ page, request, activeTestScene: scene }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 940 });
  const url = tableApi + "/scenes/" + scene.id;
  const read = async () => (await (await request.get(url, { headers: gm })).json()) as Scene;
  const editor = page.getByRole("dialog", { name: "Walls and lights" });
  const surface = editor.getByRole("application", { name: "Map drawing surface" });
  const tool = (name: string) => editor.getByRole("button", { name, exact: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const drafts = () => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.includes("otte:draft:map-geometry:")));
  async function prep() {
    await expectEmberTable(page);
    await button("Prep").click();
    await page.locator(".scene-tab").filter({ hasText: scene.name }).click();
    if (await button("Show scene").isVisible()) await button("Show scene").click();
    await expect(page.getByRole("group", { name: scene.name + " interactive battle map", exact: true })).toBeVisible();
    await button("Walls & lights").click();
    await expect(surface).toBeVisible({ timeout: 20_000 });
  }
  async function keep() {
    await tool("Close walls and lights").click();
    await tool("Keep draft").click();
    await expect(editor).toBeHidden();
  }
  await tableSeat(page, "gm");
  await prep();
  await tool("Light").click();
  await surface.press("Enter");
  await expect(editor).toContainText("Draft saved on this device.");
  expect(await drafts()).toHaveLength(1);
  await page.reload();
  await prep();
  await expect(editor).toContainText("Draft restored from this device.");
  await expect(editor.locator("[data-light]")).toHaveCount(1);
  const saved = await drafts();
  await tool("Close walls and lights").click();
  const leave = tool("Close without deleting");
  await expect(leave).toHaveCount(0);
  await blockNextDraftRemoval(page, "map-geometry");
  await tool("Discard changes").click();
  await expect(editor).toContainText("Couldn’t remove the draft");
  await expect(leave).toHaveAccessibleDescription(/may lose changes/);
  await leave.click();
  await expect(editor).toBeHidden();
  expect(await drafts()).toEqual(saved);
  await button("Walls & lights").click();
  await expect(editor).toContainText("Draft restored from this device.");
  await expect(editor.locator("[data-light]")).toHaveCount(1);
  await tool("Undo map edit").click();
  expect(await drafts()).toHaveLength(0);
  await tool("Redo map edit").click();
  await keep();
  expect((await read()).updatedAt).toBe(scene.updatedAt);
  const other = await request.patch(url, { headers: mutation(), data: {
    expectedUpdatedAt: scene.updatedAt, metadata: { independent: "kept" },
  } });
  expect(other.ok(), await other.text()).toBe(true);
  await page.reload();
  await prep();
  await expect(tool("Save map edits")).toBeDisabled();
  await tool("Review latest").click();
  await tool("Save map edits").click();
  await expect(editor).toBeHidden({ timeout: 15_000 });
  expect(await drafts()).toHaveLength(0);
  expect(await read()).toMatchObject({ metadata: { independent: "kept" }, lights: [{ kind: "light" }] });

  await button("Walls & lights").click();
  await tool("Wall").click();
  await surface.press("Enter");
  await surface.press("ArrowRight");
  await surface.press("Enter");
  await keep();
  expect(await drafts()).toHaveLength(1);
  const device = await openGmDeviceStorage(page);
  await device.getByRole("button", { name: "Clear Unsent drafts", exact: true }).click();
  await device.getByRole("button", { name: "Clear from device", exact: true }).click();
  expect(await drafts()).toHaveLength(0);
  await page.reload();
  await prep();
  await expect(editor.locator("[data-wall]")).toHaveCount(0);
  await expect(editor.locator("[data-light]")).toHaveCount(1);
  await expect(tool("Save map edits")).toBeDisabled();
});

test("phone keyboard placement, discard, door toggle and undo stay local in Blank Canvas", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Try Blank Canvas" }).click();
  await expect(page.getByRole("button", { name: "Prep", exact: true })).toHaveAttribute("aria-pressed", "true");
  const show = page.getByRole("button", { name: "Show scene", exact: true });
  if (await show.isVisible()) await show.click();
  const writes: string[] = [];
  page.on("request", (event) => {
    if (["POST", "PATCH", "DELETE", "PUT"].includes(event.method()) && event.url().includes("/api/v1/scenes/")) writes.push(event.url());
  });
  const open = page.getByRole("button", { name: "Walls & lights", exact: true });
  const editor = page.getByRole("dialog", { name: "Walls and lights" });
  const surface = editor.getByRole("application", { name: "Map drawing surface" });
  await open.click();
  await editor.getByRole("button", { name: "Wall", exact: true }).click();
  await surface.press("Enter");
  await surface.press("ArrowRight");
  await surface.press("Enter");
  await expect(editor.locator("[data-wall]")).toHaveCount(1);
  await editor.getByRole("button", { name: "Close walls and lights" }).click();
  await expect(editor.getByRole("button", { name: "Keep draft" })).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.includes("otte:draft:map-geometry:")))).toBe(false);
  await editor.getByRole("button", { name: "Discard changes" }).click();
  await expect(open).toBeFocused();
  await open.click();
  await expect(editor.locator("[data-wall]")).toHaveCount(0);
  await editor.getByRole("button", { name: "Door", exact: true }).click();
  await surface.press("Enter");
  await surface.press("ArrowDown");
  await surface.press("ArrowDown");
  await surface.press("Enter");
  await expect(editor.locator("[data-wall]")).toHaveCount(1);
  await inspect(page, editor, info, "phone");
  await editor.getByRole("button", { name: "Save map edits" }).click();
  await expect(editor).toBeHidden();
  await page.setViewportSize({ width: 1450, height: 940 });
  const door = page.getByRole("button", { name: "Select door", exact: true });
  await door.dblclick();
  await expect(door).toHaveClass(/open/);
  await page.getByRole("button", { name: "Undo scene edit", exact: true }).click();
  await expect(door).toHaveClass(/closed/);
  expect(writes).toEqual([]);
});

test("a player cannot open the map editor or replace walls", async ({ page, request, activeTestScene }) => {
  await tableSeat(page, "player");
  const board = page.getByRole("group", { name: activeTestScene.name + " interactive battle map" });
  await expect(board).toBeVisible();
  await page.getByRole("button", { name: "Expand layer panel" }).click();
  await expect(page.getByRole("button", { name: /Walls & lights|Wall and light handles/ })).toHaveCount(0);
  const denied = await request.patch(tableApi + "/scenes/" + activeTestScene.id, {
    headers: { "x-user-id": "usr_demo_player", "idempotency-key": randomUUID() },
    data: { expectedUpdatedAt: activeTestScene.updatedAt, walls: [] },
  });
  expect(denied.status()).toBe(403);
});
