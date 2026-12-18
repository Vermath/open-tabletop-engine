import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Token } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { tableApi, tableSeat } from "./table-seats.js";

test("a GM previews dusk privately and toggles daylight for a second seat without exposing the other side of a wall", async ({ page, browser, request, baseURL, activeTestScene }) => {
  test.setTimeout(100_000);
  const headers = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() });
  const url = tableApi + "/scenes/" + activeTestScene.id;
  const setup = await request.patch(url, { headers: headers(), data: {
    visibilityMode: "dynamic", expectedUpdatedAt: activeTestScene.updatedAt,
    walls: [{ id: "cliff", x1: 400, x2: 400, y1: 0, y2: 600, blocksVision: true, blocksMovement: true }],
  } });
  expect(setup.ok(), await setup.text()).toBe(true);
  async function piece(name: string, x: number, owned = false) {
    const state = await request.get(url, { headers: headers() });
    const response = await request.post(url + "/tokens", { headers: headers(), data: {
      expectedUpdatedAt: (await state.json()).updatedAt, name, x, y: 250, width: 50, height: 50,
      ownerUserIds: owned ? ["usr_demo_player"] : [], visionEnabled: owned, visionRadius: owned ? 450 : 0,
    } });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json() as Promise<Token>;
  }
  const scout = await piece("Ranger", 200, true);
  const friend = await piece("Tea seller", 300);
  const stranger = await piece("Bandit", 450);
  const peer = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" });
  try {
    const guest = await peer.newPage();
    await Promise.all([tableSeat(page, "gm"), tableSeat(guest, "player")]);
    await page.locator(".scene-tab").filter({ hasText: activeTestScene.name }).click();
    const board = guest.locator(".scene-board");
    const token = (item: Token) => board.locator('button[data-token-id="' + item.id + '"]');
    await expect(board).toHaveAttribute("data-scene-id", activeTestScene.id);
    await expect(token(scout)).toBeAttached();
    await expect(token(friend)).toHaveCount(0);
    const control = { name: "Scene weather and motion", exact: true };
    const launch = page.getByRole("button", control);
    const dialog = page.getByRole("dialog", control);
    const tint = board.locator(".scene-daylight");
    await expect(guest.getByRole("button", control)).toHaveCount(0);
    await launch.click();
    await dialog.getByRole("button", { name: "Dusk", exact: true }).click();
    await expect(dialog.locator(".scene-daylight")).toHaveAttribute("data-daylight", "dusk");
    await expect(dialog).toContainText("including interiors");
    await expect(tint).toHaveCount(0);
    await expect(token(friend)).toHaveCount(0);
    await dialog.getByRole("button", { name: "Apply lighting" }).click();
    await expect(tint).toHaveAttribute("data-daylight", "dusk");
    await expect(token(friend)).toBeAttached();
    await expect(token(stranger)).toHaveCount(0);
    await launch.click();
    await dialog.getByRole("button", { name: "Night", exact: true }).click();
    await dialog.getByRole("button", { name: "Snow", exact: true }).click();
    await dialog.getByRole("button", { name: "Apply both" }).click();
    await expect(tint).toHaveAttribute("data-daylight", "night");
    await expect(board.locator("canvas.scene-weather")).toHaveAttribute("data-map-motion", "paused");
    await expect(token(friend)).toHaveCount(0);
    await expect(token(stranger)).toHaveCount(0);
    await launch.click();
    await dialog.getByRole("button", { name: "Original", exact: true }).click();
    await dialog.getByRole("button", { name: "Apply lighting" }).click();
    await expect(tint).toHaveCount(0);
    await expect(board.locator("canvas.scene-weather")).toHaveAttribute("data-weather", "snow");
    await expect(token(friend)).toHaveCount(0);
  } finally {
    await peer.close();
  }
});
