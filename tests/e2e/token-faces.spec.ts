import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { MapAsset, Token } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const gm = { "x-user-id": "usr_demo_gm" };
const player = { "x-user-id": "usr_demo_player" };
const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });
const button = (root: Page | Locator, name: string) => root.getByRole("button", { name, exact: true });

// Unique local fixtures, so cleanup can never retire existing campaign art.
async function image(page: Page, request: APIRequestContext, name: string, day: boolean) {
  const id = randomUUID().slice(0, 6);
  const data = await page.evaluate(({ day, id }) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 180;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = day ? "#8c4629" : "#182346";
    ctx.fillRect(0, 0, 180, 180);
    ctx.fillStyle = "#" + id;
    ctx.fillRect(1, 1, 3, 3);
    ctx.fillStyle = day ? "#ffdc73" : "#d0f3ff";
    ctx.font = "120px serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(day ? "☀" : "☾", 90, 96);
    return canvas.toDataURL().split(",")[1]!;
  }, { id, day });
  const response = await request.post(campaign + "/assets/upload", {
    headers: { ...mutation(), "content-type": "image/png", "x-asset-name": name + "-" + id + ".png" }, data: Buffer.from(data, "base64"),
  });
  expect(response.ok(), await response.text()).toBe(true);
  const upload = await response.json();
  expect(upload.deduplicated).toBe(false);
  return upload.asset as MapAsset;
}

async function tokenSettings(page: Page, token: Locator) {
  await selectInspectorPanel(page, "Actors");
  await token.click();
  const settings = page.locator(".inspector details.actor-token-editor");
  await expect(settings).toBeVisible();
  if (!await settings.evaluate((element) => (element as HTMLDetailsElement).open)) await settings.locator(":scope > summary").click();
  return settings;
}

test("a GM changes one token between day and night, undo and redo refresh another seat without revealing private choices", async ({ page, request, browser, baseURL, activeTestScene }, info) => {
  test.setTimeout(120_000);
  const day = await image(page, request, "Sun", true);
  const night = await image(page, request, "Moon", false);
  const scene = tableApi + "/scenes/" + activeTestScene.id;
  const created = await request.post(scene + "/tokens", {
    headers: mutation(), data: { name: "The hour", x: 350, y: 250, width: 100, height: 100, ownerUserIds: [player["x-user-id"]],
      expectedUpdatedAt: activeTestScene.updatedAt, imageAssetId: day.id },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const token = await created.json() as Token;
  const selector = 'button[data-token-id="' + token.id + '"]';
  const context = await browser.newContext({ baseURL, reducedMotion: "reduce" });
  try {
    const viewer = await context.newPage();
    const [table, board] = await Promise.all([openTable(page, activeTestScene.name), openTable(viewer, activeTestScene.name, true)]);
    const owner = board.locator(selector);
    const seen = owner.locator("img.token-image");
    await expect(seen).toHaveAttribute("src", new RegExp(day.id));
    const controls = await tokenSettings(page, table.locator(selector));
    await button(controls, "Set up token faces").click();
    const dialog = page.getByRole("dialog", { name: "Token faces" });
    await dialog.getByRole("searchbox").fill(night.name);
    await button(dialog, "Add " + night.name).click();
    await dialog.getByLabel("Private label 1").fill("Daybreak");
    await dialog.getByLabel("Private label 2").fill("Secret ritual");
    await button(dialog, "Move face 2 up").click();
    await expect(dialog.getByLabel("Private label 1")).toHaveValue("Secret ritual");
    await button(dialog, "Show face 2").click();
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("token-faces.png"), animations: "disabled" });
    await button(dialog, "Save faces").click();
    await expect(dialog).toHaveCount(0);
    const playerSettings = await tokenSettings(viewer, owner);
    await expect(playerSettings.locator(".token-faces")).toHaveCount(0);
    const snapshot = await request.get(campaign + "/snapshot", { headers: player });
    expect(snapshot.ok(), await snapshot.text()).toBe(true);
    expect(await snapshot.text()).not.toContain(night.id);
    expect(await snapshot.text()).not.toContain("Secret ritual");
    await button(controls, "Next face").click();
    await expect(seen).toHaveAttribute("src", new RegExp(night.id), { timeout: 12_000 });
    await expect(seen).toBeVisible();
    await table.locator(selector).focus();
    await page.keyboard.press("Control+z");
    await expect(seen).toHaveAttribute("src", new RegExp(day.id));
    await page.keyboard.press("Control+Shift+z");
    await expect(seen).toHaveAttribute("src", new RegExp(night.id));
    const rolled = page.waitForResponse((response) => response.request().method() === "PATCH" && response.url().endsWith("/tokens/" + token.id));
    await button(controls, "Roll face").click();
    const roll = await rolled;
    expect(roll.ok(), await roll.text()).toBe(true);
    const result = await roll.json() as Token;
    expect(result).toMatchObject({ id: token.id, x: token.x, y: token.y, ownerUserIds: token.ownerUserIds });
    expect([day.id, night.id]).toContain(result.imageAssetId);
    await expect(seen).toHaveAttribute("src", new RegExp(result.imageAssetId!));
    await button(controls, "Edit token faces").click();
    await expect(dialog).toBeVisible();
    await page.setViewportSize({ width: 375, height: 760 });
    await expect(dialog).toBeInViewport();
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth &&
      element.querySelector(".face-picker-body")!.scrollWidth <= element.clientWidth)).toBe(true);
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("token-faces-phone.png"), animations: "disabled" });
    await button(dialog, "Remove list").click();
    await button(dialog, "Confirm removal").click();
    await expect(dialog).toHaveCount(0);
    await expect(seen).toHaveAttribute("src", new RegExp(result.imageAssetId!));
    for (const asset of [day, night]) {
      const retired = await request.patch(tableApi + "/assets/" + asset.id + "/lifecycle", {
        headers: mutation(), data: { expectedUpdatedAt: asset.updatedAt, status: "deleted" },
      });
      expect(retired.ok(), await retired.text()).toBe(true);
    }
  } finally { await context.close(); }
});
