import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { Token } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";

const api = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}/api/v1`;
const origin = `http://127.0.0.1:${process.env.OTTE_E2E_WEB_PORT ?? 5174}`;

async function openTable(page: Page, sceneName: string, player = false) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const login = await page.request.post(api + "/auth/login", { data: { email: player ? "player@example.test" : "gm@example.test" } });
  expect(login.ok(), await login.text()).toBe(true);
  await page.addInitScript((userId: string) => {
    localStorage.setItem("otte:userId", userId);
    localStorage.setItem("otte:sessionTransport", "cookie");
  }, (await login.json()).user.id);
  await page.goto("/");
  await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText("The Ember Vault");
  await page.getByRole("button", { name: "Live Table", exact: true }).click();
  const show = page.getByRole("button", { name: "Show scene", exact: true });
  if (await show.isVisible()) await show.click();
  if (!player) await page.locator(".scene-tab").filter({ hasText: sceneName }).click();
  const map = page.getByRole("group", { name: sceneName + " interactive battle map", exact: true });
  await expect(map).toBeVisible();
  await expect(page.locator('.session-pulse[data-connection-state="connected"]')).toBeVisible();
  return map;
}

test("draw a roof, discover a room per player and lift it for the table", async ({ page, browser, request, activeTestScene }) => {
  test.setTimeout(75_000);
  const sceneUrl = api + "/scenes/" + activeTestScene.id;
  const gm = { "x-user-id": "usr_demo_gm" };
  async function piece(name: string, x: number, ownerUserIds: string[] = []) {
    const revision = await request.get(sceneUrl, { headers: gm });
    const response = await request.post(sceneUrl + "/tokens", {
      headers: { ...gm, "idempotency-key": randomUUID() },
      data: { name, x, y: 300, width: 50, height: 50, ownerUserIds, expectedUpdatedAt: (await revision.json()).updatedAt },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json() as Promise<Token>;
  }
  const scout = await piece("Scout", 250, ["usr_demo_player"]);
  const keeper = await piece("Lamp keeper", 450);
  const board = await openTable(page, activeTestScene.name);
  const tool = page.getByRole("button", { name: "Foreground", exact: true });
  await tool.click();
  const editor = page.getByRole("dialog", { name: "Foreground" });
  await editor.getByLabel("Area name").fill("Loft");
  const message = "A lamp flickers behind the barrels.";
  await editor.getByLabel(/Message on entry/).fill(message);
  await editor.getByRole("button", { name: "Draw on map" }).click();
  const placement = board.getByRole("group", { name: "Position foreground" });
  await expect(placement).toBeVisible();
  const rect = (await placement.boundingBox())!;
  const move = (x: number, y: number) => page.mouse.move(rect.x + x * rect.width / activeTestScene.width, rect.y + y * rect.height / activeTestScene.height);
  await move(300, 200);
  await page.mouse.down();
  await move(400, 400);
  await page.mouse.up();
  // Extend the far corner to cover the lamp keeper.
  await placement.locator('[data-edit-foreground="se"]').hover();
  await page.mouse.down();
  await move(550, 400);
  await page.mouse.up();
  await page.getByRole("button", { name: "Use area" }).click();
  await editor.getByRole("button", { name: "Save area" }).click();
  await expect(editor).toHaveCount(0);
  await expect(board.locator(".foreground-tile")).toHaveCount(1);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: origin } });
  try {
    const player = await context.newPage();
    const map = await openTable(player, activeTestScene.name, true);
    const roof = map.locator(".foreground-tile");
    const token = map.locator(`button[data-token-id="${scout.id}"]`);
    const witness = map.locator(`button[data-token-id="${keeper.id}"]`);
    const entry = player.getByRole("status", { name: "Area messages" });
    await expect(player.getByRole("button", { name: "Foreground", exact: true })).toHaveCount(0);
    await expect(roof).toHaveCSS("pointer-events", "none");
    await expect(roof).toHaveAttribute("data-raised", "false");
    await expect(witness).toHaveCount(0);
    await expect(entry).toHaveCount(0);
    for (let visit = 0; visit < 2; ++visit) {
      await token.press("ArrowRight");
      await expect(roof).toHaveAttribute("data-raised", "true");
      await expect(witness).toBeVisible();
      await expect(entry).toContainText(message);
      await entry.getByRole("button", { name: "Collapse Loft" }).click();
      await expect(entry).not.toContainText(message);
      await token.press("ArrowLeft");
      await expect(roof).toHaveAttribute("data-raised", "false");
      await expect(witness).toHaveCount(0);
      await expect(entry).toHaveCount(0);
    }
    await tool.click();
    await editor.getByRole("combobox", { name: "Area", exact: true }).selectOption({ index: 1 });
    await editor.getByLabel("Keep raised for everyone").check();
    await editor.getByRole("button", { name: "Save area" }).click();
    await expect(editor).toHaveCount(0);
    await expect(roof).toHaveAttribute("data-raised", "true");
    await expect(witness).toBeVisible();
    await expect(entry).toHaveCount(0);
  } finally {
    await context.close();
  }
});
