import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { JournalEntry, Scene, UniversalVttImportResult } from "../../packages/core/src/types.js";
import { tableApi, tableSeat } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const importUrl = campaign + "/scenes/import-universal-vtt";
const gm = { "x-user-id": "usr_demo_gm" };
const player = { "x-user-id": "usr_demo_player" };

async function checkPreview(page: Page, dialog: Locator, info: TestInfo, name: string) {
  await expect(dialog.locator(".dungeon-paper img")).toBeVisible({ timeout: 25_000 });
  expect(await dialog.evaluate((root) => {
    const rect = root.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight &&
      [root, ...root.querySelectorAll(".dungeon-body, .dungeon-settings, .dungeon-preview")].every((node) => node.scrollWidth <= node.clientWidth + 1);
  })).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

test("generate a keyed dungeon, export safe art, recover a lost confirmation and play an editable door", async ({ page, request }, info) => {
  test.setTimeout(135_000);
  await page.setViewportSize({ width: 1450, height: 940 });
  await tableSeat(page, "gm");
  const scenes = async () => (await (await request.get(campaign + "/scenes", { headers: gm })).json()) as Scene[];
  const active = (await scenes()).find((scene) => scene.active);
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await panel.locator(".manage-category-button", { hasText: "Scenes" }).click();
  const drawer = panel.locator("details.create-drawer", { hasText: "New scene" });
  if (!await drawer.evaluate((root) => (root as HTMLDetailsElement).open)) await drawer.locator(":scope > summary").click();
  const launch = drawer.getByRole("button", { name: "Build dungeon" });
  const dialog = page.getByRole("dialog", { name: "Dungeon builder" });
  let writes = 0;
  page.on("request", (event) => { if (event.url() === importUrl && event.method() === "POST") writes++; });
  await launch.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Reroll" }).click();
  await page.keyboard.press("Escape");
  await expect(launch).toBeFocused();
  expect(writes).toBe(0);
  await launch.click();
  await dialog.getByLabel("Dungeon seed").fill("NIGHTJAR");
  await expect(dialog.getByRole("button", { name: "Create dungeon" })).toBeEnabled({ timeout: 25_000 });
  await expect(dialog).toContainText("42 × 35 cells", { timeout: 12_000 });
  await checkPreview(page, dialog, info, "dungeon-archive");
  await expect(dialog.getByRole("checkbox", { name: "Save a private room key with GM pins" })).toBeChecked();
  await expect(dialog.locator(".dungeon-pin")).toHaveCount(9);
  await dialog.getByRole("button", { name: "9. Heart of the tide" }).click();
  await expect(dialog).toContainText("blind archivist");
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  await expect(dialog.getByRole("button", { name: "9. Heart of the tide" })).toBeInViewport();
  await dialog.getByRole("button", { name: "Fit dungeon to window" }).click();
  await dialog.getByRole("button", { name: "Geometry" }).click();
  const walls = await dialog.locator(".dungeon-geometry line").count();
  const lights = await dialog.locator(".dungeon-geometry circle").count();
  const doors = await dialog.locator(".dungeon-door").count();
  expect(walls).toBeGreaterThan(60);
  expect(lights).toBeGreaterThanOrEqual(9);
  expect(doors).toBeGreaterThanOrEqual(3);
  await dialog.getByRole("button", { name: "Geometry" }).click();
  await dialog.getByRole("button", { name: "Ashen Foundry" }).click();
  await expect(dialog.getByRole("button", { name: "9. Heart hammer" })).toBeVisible({ timeout: 25_000 });
  const title = "The copper pendulum " + randomUUID().slice(0, 6);
  await dialog.getByLabel("Dungeon scene name").fill(title);
  await checkPreview(page, dialog, info, "dungeon-foundry");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download UVTT" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.uvtt$/);
  const raw = await readFile(await file.path(), "utf8");
  expect(raw).not.toContain("NIGHTJAR");
  expect(raw).not.toContain("ironwright");
  expect(JSON.parse(raw).portals).toHaveLength(doors);
  expect(writes).toBe(0);

  let firstKey = "";
  await page.route(importUrl, async (route) => {
    if (route.request().method() !== "POST" || firstKey) return route.continue();
    firstKey = route.request().headers()["idempotency-key"]!;
    const created = await route.fetch();
    expect(created.status(), await created.text()).toBe(201);
    await route.abort("connectionreset");
  });
  await dialog.getByRole("button", { name: "Create dungeon" }).click();
  const retry = dialog.getByRole("button", { name: "Retry creation" });
  await expect(retry).toBeEnabled({ timeout: 25_000 });
  await expect(dialog.getByLabel("Dungeon seed")).toBeDisabled();
  const replayed = page.waitForResponse((r) => r.url() === importUrl && r.request().method() === "POST");
  await retry.click();
  const response = await replayed;
  expect(response.status(), await response.text()).toBe(201);
  expect(response.request().headers()["idempotency-key"]).toBe(firstKey);
  expect(response.request().postDataJSON().document).toBe(raw);
  const { scene, asset } = await response.json() as UniversalVttImportResult;
  const sceneUrl = tableApi + "/scenes/" + scene.id;
  const journalUrl = tableApi + "/journal/" + scene.mapPins![0]!.targetId;
  const read = async () => (await (await request.get(sceneUrl, { headers: gm })).json()) as Scene;
  try {
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "Prep", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(writes).toBe(2);
    const after = await scenes();
    expect(after.filter((record) => record.name === title)).toHaveLength(1);
    expect(after.find((record) => record.active)?.id).toBe(active?.id);
    expect(scene).toMatchObject({ name: title, active: false, visibilityMode: "dynamic", gridType: "square",
      width: 42 * scene.gridSize, height: 35 * scene.gridSize, backgroundAssetId: asset.id });
    expect(scene.walls).toHaveLength(walls);
    expect(scene.lights).toHaveLength(lights);
    expect(scene.mapPins).toHaveLength(9);
    const viewer = await request.get(campaign + "/snapshot", { headers: player });
    expect(viewer.ok()).toBe(true);
    expect(await viewer.text()).not.toContain(scene.id);
    expect([403, 404]).toContain((await request.get(journalUrl, { headers: player })).status());
    const board = page.getByRole("group", { name: title + " interactive battle map" });
    await expect(board).toBeVisible();
    const handles = board.getByRole("button", { name: "Select door", exact: true });
    await expect(handles).toHaveCount(doors);
    await handles.first().dblclick();
    await expect.poll(async () => (await read()).walls.filter((w) => w.kind === "door" && w.open).length).toBe(1);
    await page.getByRole("button", { name: "Open map pin 1. Coal steps" }).click();
    await expect(page.getByRole("dialog")).toContainText("NIGHTJAR");
    await expect(page.getByRole("dialog")).toContainText("ironwright");
  } finally {
    const journal = await (await request.get(journalUrl, { headers: gm })).json() as JournalEntry;
    await request.delete(sceneUrl, { headers: { ...gm, "idempotency-key": randomUUID() }, params: { expectedUpdatedAt: (await read()).updatedAt } });
    await request.delete(journalUrl, { headers: { ...gm, "idempotency-key": randomUUID() }, params: { expectedUpdatedAt: journal.updatedAt } });
  }
});

test("phone dungeon preview and Blank Canvas creation stay local to the tab", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Try Blank Canvas" }).click();
  await expect(page.getByRole("button", { name: "Prep", exact: true })).toHaveAttribute("aria-pressed", "true");
  const show = page.getByRole("button", { name: "Show scene", exact: true });
  if (await show.isVisible()) await show.click();
  const calls: string[] = [];
  page.on("request", (event) => { if (event.method() === "POST" && event.url().includes("/api/v1/campaigns/")) calls.push(event.url()); });
  const management = page.locator(".scene-management-disclosure");
  if (!await management.evaluate((element) => (element as HTMLDetailsElement).open)) await management.locator(":scope > summary").click();
  await management.getByRole("button", { name: "Build dungeon" }).click();
  const dialog = page.getByRole("dialog", { name: "Dungeon builder" });
  await dialog.getByLabel("Dungeon seed").fill("AURORA");
  await dialog.getByRole("button", { name: "Moonlit Cloister" }).click();
  await expect(dialog).toContainText("43 × 32 cells", { timeout: 12_000 });
  await dialog.getByLabel("Dungeon scene name").fill("Star sanctuary");
  await dialog.getByRole("button", { name: "Rooms", exact: true }).click();
  await checkPreview(page, dialog, info, "dungeon-phone");
  await dialog.getByRole("button", { name: "Create dungeon" }).click();
  await expect(dialog).toBeHidden({ timeout: 18_000 });
  const board = page.getByRole("group", { name: "Star sanctuary interactive battle map" });
  await expect(board).toBeVisible();
  await expect(board.locator("img.scene-map")).toHaveAttribute("src", /^blob:/);
  expect(calls).toEqual([]);
});
