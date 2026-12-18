import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import type { Token } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";
import { retireTokenImage, tokenSettings, uploadTokenImage as image } from "./token-settings.js";
import { tableApi } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const gm = { "x-user-id": "usr_demo_gm" };
const player = { "x-user-id": "usr_demo_player" };
const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });
const button = (root: Page | Locator, name: string) => root.getByRole("button", { name, exact: true });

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

    // The secret face is first. Editing a GM label must not flip the default marker to it.
    const artwork = controls.getByRole("combobox", { name: "Token image asset" });
    await artwork.selectOption({ label: "Default marker" });
    await expect(artwork).toHaveValue("");
    await expect(seen).toHaveCount(0);
    await button(controls, "Edit token faces").click();
    await expect(button(dialog, "Show face 1")).toHaveAttribute("aria-pressed", "false");
    await expect(button(dialog, "Save faces")).toBeDisabled();
    await dialog.getByLabel("Private label 2").fill("Morning light");
    const renamed = page.waitForResponse(response => response.request().method() === "PATCH" && response.url().endsWith("/tokens/" + token.id));
    await button(dialog, "Save faces").click();
    const saved = await renamed;
    expect(saved.ok(), await saved.text()).toBe(true);
    expect(saved.request().postDataJSON().faceChange).not.toHaveProperty("imageAssetId");
    expect(await saved.json()).not.toHaveProperty("imageAssetId");
    await expect(dialog).toHaveCount(0);
    await expect(owner).toBeVisible();
    await expect(seen).toHaveCount(0);
    await button(controls, "Edit token faces").click();
    await expect(dialog.getByLabel("Private label 2")).toHaveValue("Morning light");
    await button(dialog, "Show face 2").click();
    await button(dialog, "Save faces").click();
    await expect(dialog).toHaveCount(0);
    await expect(seen).toHaveAttribute("src", new RegExp(day.id));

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
    for (const asset of [day, night]) await retireTokenImage(request, asset);
  } finally { await context.close(); }
});
