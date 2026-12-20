import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Token } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";

const api = "http://127.0.0.1:" + (process.env.OTTE_E2E_API_PORT ?? 4100) + "/api/v1";
const origin = "http://127.0.0.1:" + (process.env.OTTE_E2E_WEB_PORT ?? 5174);

test("a GM hands over a bullseye lantern and the player sweeps the dark without revealing both sentries", async ({ page, request, browser, activeTestScene }) => {
  test.setTimeout(105_000);
  const url = api + "/scenes/" + activeTestScene.id;
  const headers = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() });
  const revision = async () => (await (await request.get(url, { headers: headers() })).json()).updatedAt;
  const change = await request.patch(url, { headers: headers(), data: { expectedUpdatedAt: await revision(), visibilityMode: "dynamic" } });
  expect(change.ok(), await change.text()).toBe(true);
  async function add(name: string, x: number, y: number, own = false) {
    const response = await request.post(url + "/tokens", {
      headers: headers(), data: { name, x, y, width: 50, height: 50, ownerUserIds: own ? ["usr_demo_player"] : [],
        expectedUpdatedAt: await revision(), visionEnabled: own, visionRadius: own ? 300 : 0 },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return 'button[data-token-id="' + (await response.json() as Token).id + '"]';
  }
  const lamp = await add("Beacon", 350, 300, true);
  const north = await add("Northern guard", 350, 150);
  const east = await add("Eastern guard", 500, 300);
  const table = await openTable(page, activeTestScene.name);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: origin }, reducedMotion: "reduce" });
  try {
    const player = await context.newPage();
    const board = await openTable(player, activeTestScene.name, true);
    const bearer = board.locator(lamp);
    const first = board.locator(north), second = board.locator(east);
    await expect(bearer).toBeVisible();
    await expect(first).toHaveCount(0);
    await expect(second).toHaveCount(0);
    await table.locator(lamp).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Carried light" }).click();
    const editor = page.getByRole("dialog", { name: "Carried light for Beacon" });
    await editor.getByRole("button", { name: "Bullseye" }).click();
    await editor.getByRole("combobox", { name: "Glow" }).selectOption("pulse");
    await expect(editor.getByRole("checkbox", { name: /Allow owners/ })).toBeChecked();
    await expect(editor.getByRole("slider", { name: "Aim beam" })).toHaveAttribute("aria-valuenow", "0");
    await editor.getByRole("button", { name: "Attach light" }).click();
    await expect(editor).toHaveCount(0);
    await expect(first).toBeVisible();
    await expect(second).toHaveCount(0);
    await expect(board.locator('.lighting-layer [data-carried-light="none"]')).toHaveCount(2);

    await first.press("Shift+F10");
    await expect(player.getByRole("menu")).toBeVisible();
    await expect(player.getByRole("menuitem", { name: "Carried light" })).toHaveCount(0);
    await player.keyboard.press("Escape");
    await bearer.press("Shift+F10");
    await player.getByRole("menuitem", { name: "Carried light" }).click();
    const controls = player.getByRole("dialog", { name: "Carried light for Beacon" });
    await expect(controls.getByRole("combobox")).toHaveCount(0);
    await expect(controls.getByRole("button", { name: "Remove light" })).toHaveCount(0);
    await player.setViewportSize({ width: 390, height: 800 });
    const compass = controls.getByRole("slider", { name: "Aim beam" });
    for (let turn = 0; turn < 6; turn++) await compass.press("ArrowRight");
    await expect(compass).toHaveAttribute("aria-valuenow", "90");
    expect(await controls.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await controls.getByRole("button", { name: "Apply light" }).click();
    await expect(controls).toHaveCount(0);
    await player.setViewportSize({ width: 1600, height: 1000 });
    await expect(first).toHaveCount(0);
    await expect(second).toBeVisible();
    await bearer.press("Shift+F10");
    await player.getByRole("menuitem", { name: "Turn light off" }).click();
    await expect(second).toHaveCount(0);
    await expect(table.locator("[data-carried-light]")).toHaveCount(0);
    await bearer.press("Shift+F10");
    await player.getByRole("menuitem", { name: "Turn light on" }).click();
    await expect(second).toBeVisible();
    await expect(first).toHaveCount(0);
    await expect(table.locator("[data-carried-light]")).toHaveCount(2);
  } finally { await context.close(); }
});
