import { randomUUID } from "node:crypto";
import { expect, test as base, type Locator, type Page } from "@playwright/test";
import type { Scene, Token } from "../../packages/core/src/types.js";
import { expectCurrentCampaign, tableApi, temporaryCampaign, waitForTokenGlide } from "./table-seats.js";

// Activating an empty map must not displace the players' map in the demo.
const test = base.extend<{ campaignId: string }>({
  campaignId: async ({ page }, use) => {
    const name = "Grid workshop " + randomUUID().slice(0, 8);
    const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
    try {
      await page.goto(campaign.live);
      await expectCurrentCampaign(page, name);
      await use(campaign.id);
    } finally {
      await campaign.remove();
    }
  },
});
test.describe.configure({ timeout: 90_000 });

async function addScene(page: Page, form: Locator, campaignId: string) {
  const created = page.waitForResponse((response) => response.request().method() === "POST"
    && response.url().endsWith(`/api/v1/campaigns/${campaignId}/scenes`));
  await form.getByRole("button", { name: "Add Scene" }).click();
  const response = await created;
  expect(response.status()).toBe(200);
  const scene = await response.json() as Scene;
  expect(scene.campaignId).toBe(campaignId);
  return scene;
}

async function openScenes(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await panel.locator(".manage-category-button", { hasText: "Scenes" }).click();
  await expect(panel.getByText("Scene Manager", { exact: true })).toBeVisible();
  return panel;
}

async function newSceneForm(panel: Locator): Promise<Locator> {
  const details = panel.locator("details.create-drawer", { hasText: "New scene" });
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) await details.locator(":scope > summary").click();
  return details.locator("form");
}

async function closeManage(panel: Locator): Promise<void> {
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(panel).toBeHidden();
}

test("GM creates, reloads, and plays on gridless and square scenes", async ({ page, campaignId }) => {
  let panel = await openScenes(page);
  let form = await newSceneForm(panel);
  await form.getByRole("textbox", { name: "Scene name" }).fill("Gridless E2E Field");
  await form.getByRole("combobox", { name: "Scene grid type" }).selectOption("gridless");
  await expect(form.getByRole("spinbutton", { name: "Scene grid size" })).toHaveCount(0);
  await expect(form.locator(".scene-size-presets")).toHaveCount(0);
  await expect(form.getByRole("note").filter({ hasText: "Distance, reach, and area placement" })).toContainText("Distance, reach, and area placement require a manual ruling");
  await form.locator('input[type="checkbox"]').check();
  // The URL must target the new scene before the reconciling snapshot
  // arrives, even when a different map was active at creation.
  const snapshot = (url: URL) => url.pathname === `/api/v1/campaigns/${campaignId}/snapshot`;
  let release!: () => void;
  const held = new Set<string | null>();
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route(snapshot, async (route) => {
    held.add(new URL(route.request().url()).searchParams.get("sceneId"));
    await pending;
    await route.continue();
  });
  try {
    const gridless = await addScene(page, form, campaignId);
    expect(gridless).toMatchObject({ active: true, gridType: "gridless" });
    await expect.poll(() => held.has(gridless.id), { timeout: 15_000 }).toBe(true);
    await expect(page).toHaveURL((url) => url.hash === `#/c/${campaignId}/manage/${gridless.id}`);
    await expect(panel.getByRole("form", { name: "Edit scene Gridless E2E Field" })).toBeVisible();
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }

  await page.reload();
  panel = await openScenes(page);
  await expect(panel.getByRole("combobox", { name: "Edit scene grid type" })).toHaveValue("gridless");
  await expect(panel.getByRole("spinbutton", { name: "Edit scene grid size" })).toHaveCount(0);
  await expect(panel.getByRole("note").filter({ hasText: "free token placement" })).toContainText("free token placement");
  await closeManage(panel);
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await expect(page.getByRole("button", { name: "Calibrate grid" })).toHaveCount(0);

  const showScene = page.getByRole("button", { name: "Show scene", exact: true });
  if (await showScene.isVisible()) await showScene.click();
  const quickCreate = page.locator("form.quick-create-form");
  if (!(await quickCreate.getByRole("textbox", { name: "Token name" }).isVisible())) {
    await page.getByRole("button", { name: "Token", exact: true }).click();
  }
  await quickCreate.getByRole("textbox", { name: "Token name" }).fill("Gridless Scout");
  const tokenCreate = page.waitForResponse((response) => response.request().method() === "POST" && /\/scenes\/[^/]+\/tokens$/.test(response.url()));
  await quickCreate.getByRole("button", { name: "Token", exact: true }).click();
  const tokenResponse = await tokenCreate;
  expect(tokenResponse.status()).toBe(200);
  const tokenRecord = await tokenResponse.json() as { id: string; x: number; y: number };
  const token = page.getByRole("button", { name: /token Gridless Scout$/ });
  await expect(token).toBeVisible();
  const box = await token.boundingBox();
  expect(box).toBeTruthy();
  const movedResponse = page.waitForResponse((response) => response.request().method() === "POST" && /\/api\/v1\/scenes\/[^/]+\/tokens\/move$/.test(response.url()));
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 37, box!.y + box!.height / 2 + 23, { steps: 5 });
  await page.mouse.up();
  const movedBatch = await (await movedResponse).json() as { tokens: Array<{ id: string; x: number; y: number }> };
  const moved = movedBatch.tokens.find((candidate) => candidate.id === tokenRecord.id);
  expect(moved).toBeTruthy();
  expect(moved!.x).not.toBe(tokenRecord.x);
  expect(moved!.x % 50 === 0 && moved!.y % 50 === 0).toBe(false);

  panel = await openScenes(page);
  form = await newSceneForm(panel);
  await form.getByRole("textbox", { name: "Scene name" }).fill("Square E2E Field");
  await form.getByRole("combobox", { name: "Scene grid type" }).selectOption("square");
  await expect(form.locator(".scene-size-presets")).toBeVisible();
  await form.getByRole("spinbutton", { name: "Scene grid size" }).fill("60");
  await form.locator('input[type="checkbox"]').check();
  const square = await addScene(page, form, campaignId);
  expect(square).toMatchObject({ active: true, gridType: "square" });
  await expect(page).toHaveURL((url) => url.hash === `#/c/${campaignId}/manage/${square.id}`);

  await page.reload();
  panel = await openScenes(page);
  await expect(panel.getByRole("combobox", { name: "Edit scene grid type" })).toHaveValue("square");
  await expect(panel.getByRole("spinbutton", { name: "Edit scene grid size" })).toHaveValue("60");
  await expect(panel.getByText("Show VTT grid overlay", { exact: true })).toBeVisible();
  await closeManage(panel);
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await expect(page.getByRole("button", { name: "Calibrate grid" })).toBeVisible();
});

test("hex calibration, drag, and the sixth movement key share one lattice", async ({ page, campaignId }) => {
  const panel = await openScenes(page);
  const form = await newSceneForm(panel);
  await form.getByRole("textbox", { name: "Scene name" }).fill("Hexagonal crossing");
  const type = form.getByRole("combobox", { name: "Scene grid type" });
  for (const kind of ["isometric", "dimetric", "hex-flat", "hex-pointy"]) {
    await type.selectOption(kind);
    await expect(form.locator(".grid-swatch")).toHaveAttribute("data-grid", kind);
  }
  await form.getByRole("spinbutton", { name: "Scene grid size" }).fill("44");
  await form.locator('input[type="checkbox"]').check();
  const scene = await addScene(page, form, campaignId);
  expect(scene).toMatchObject({ gridType: "hex-pointy", gridSize: 44, active: true });
  await closeManage(panel);
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  const showScene = page.getByRole("button", { name: "Show scene", exact: true });
  if (await showScene.isVisible()) await showScene.click();
  await expect(page.locator(".projected-grid")).toHaveAttribute("data-grid", "hex-pointy");
  await page.getByRole("button", { name: "Calibrate grid", exact: true }).click();
  const calibration = page.locator(".grid-calibration-panel");
  for (const [label, value] of [["First calibration point X", "40"], ["First calibration point Y", "35"], ["Second calibration point X", "277.5"], ["Second calibration point Y", "35"], ["Grid cells between calibration points", "5"]] as const) {
    await calibration.getByRole("spinbutton", { name: label }).fill(value);
  }
  await expect(calibration.getByRole("status")).toContainText("47.5 px");
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().endsWith("/scenes/" + scene.id));
  await calibration.getByRole("button", { name: "Apply Pointy-top hex" }).click();
  expect((await saved).ok()).toBe(true);
  await expect(calibration).toBeHidden({ timeout: 15_000 });
  const current = await page.request.get(tableApi + "/scenes/" + scene.id);
  await expect(current).toBeOK();
  const calibrated = await current.json() as Scene;
  expect(calibrated).toMatchObject({ gridType: "hex-pointy", gridSize: 47.5 });
  expect(calibrated.gridOrigin?.x).toBeCloseTo(40 - 47.5 / 2);
  expect(calibrated.gridOrigin?.y).toBeCloseTo(35 - 47.5 / Math.sqrt(3));

  const quick = page.locator("form.quick-create-form");
  const name = quick.getByRole("textbox", { name: "Token name" });
  if (!await name.isVisible()) await page.getByRole("button", { name: "Token", exact: true }).click();
  await name.fill("Hex runner");
  const creating = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(scene.id + "/tokens"));
  await quick.getByRole("button", { name: "Token", exact: true }).click();
  const initial = await (await creating).json() as Token;
  const token = page.getByRole("button", { name: /token Hex runner$/ });
  await expect(token).toBeVisible();
  const onMove = async () => {
    const response = await page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(scene.id + "/tokens/move"));
    expect(response.ok()).toBe(true);
    return ((await response.json()).tokens as Token[]).find(({ id }) => id === initial.id)!;
  };
  const stepping = onMove();
  await token.press("PageDown");
  const step = await stepping;
  expect(step.x - initial.x).toBeCloseTo(-23.75);
  expect(step.y - initial.y).toBeCloseTo(47.5 * Math.sqrt(3) / 2);
  await expect(page.getByRole("status").filter({ hasText: /^Hex runner moved$/ }).first()).toBeAttached();
  await waitForTokenGlide(token);
  const box = (await token.boundingBox())!;
  const dragging = onMove();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 1.59, box.y + box.height * .54, { steps: 6 });
  await page.mouse.up();
  const end = await dragging;
  expect(end.x - step.x).toBeCloseTo(47.5);
  expect(end.y - step.y).toBeCloseTo(0);
  await page.reload();
  await expect(page.locator(".projected-grid")).toHaveAttribute("data-grid", "hex-pointy");
});
