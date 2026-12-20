import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Scene, Token } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { board, button, capture, gm, openBoard } from "./map-drawing.js";
import { tableApi } from "./table-seats.js";

test("a player measures a flying target privately and loses its range when the GM conceals it", async ({ page, request, activeTestScene: scene }, info) => {
  test.setTimeout(120_000);
  const url = tableApi + "/scenes/" + scene.id;
  const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });
  async function latest() {
    const result = await request.get(url, { headers: gm });
    expect(result.ok(), await result.text()).toBe(true);
    return await result.json() as Scene;
  }
  async function add(token: Partial<Token>) {
    const result = await request.post(url + "/tokens", {
      headers: mutation(), data: { width: 50, height: 50, y: 150, ...token, expectedUpdatedAt: (await latest()).updatedAt },
    });
    expect(result.ok(), await result.text()).toBe(true);
    return await result.json() as Token;
  }
  async function update(token: Token, changes: Partial<Token>) {
    const result = await request.patch(tableApi + "/tokens/" + token.id, {
      headers: mutation(), data: { ...changes, expectedUpdatedAt: token.updatedAt },
    });
    expect(result.ok(), await result.text()).toBe(true);
    return await result.json() as Token;
  }

  const scout = await add({ name: "Scout", x: 100, elevation: -5, ownerUserIds: ["usr_demo_player"] });
  const raven = await add({ name: "Raven", x: 250, elevation: 15 });
  await add({ name: "Unseen owl", x: 350, elevation: 80, hidden: true });
  const initial = await latest();

  await page.setViewportSize({ width: 1450, height: 940 });
  await openBoard(page, scene, "player");
  const map = board(page);
  const panel = page.getByRole("group", { name: "Token range" });
  const line = map.locator(".height-measurement text");
  await button(page, "Ruler").click();
  await button(page, "3D range").click();
  await panel.getByLabel("Range origin").selectOption(scout.id);
  await expect(panel.getByLabel("Range target")).toHaveValue(raven.id);
  await expect(panel).not.toContainText("Unseen owl");
  await expect(panel).toContainText("15 ft across · 20 ft up");
  await expect(line).toHaveText("25 ft direct");
  await expect(button(page, "Share route for 12 seconds")).toHaveCount(0);
  await capture(page, info, "measuring-a-flying-target");
  await button(panel, "Swap range direction").click();
  await expect(panel).toContainText("20 ft down");
  await map.press("Enter");
  await expect(panel).toContainText("20 ft up");

  await button(page, "Select").click();
  await expect(line).toHaveCount(0);
  await button(page, "Ruler").click();
  await expect(panel).toBeVisible();
  const preferences = await page.evaluate(() => Object.entries(localStorage)
    .filter(([key]) => key.includes("otte:preference:ruler:")).map(([, value]) => JSON.parse(value)));
  expect(preferences).toEqual([{ snap: false, compare: true }]);
  expect((await latest()).updatedAt).toBe(initial.updatedAt);

  const landed = await update(raven, { elevation: -5 });
  await expect(panel).toContainText("Same height", { timeout: 15_000 });
  await expect(line).toHaveText("15 ft direct");
  await page.setViewportSize({ width: 390, height: 844 });
  const hide = button(page, "Hide inspector");
  if (await hide.isVisible()) await hide.click();
  await expect.poll(() => panel.evaluate((node) => {
    const box = node.getBoundingClientRect();
    return box.x >= -1 && box.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth + 1;
  })).toBe(true);
  await capture(page, info, "height-ruler-phone");

  await update(landed, { hidden: true });
  await expect(panel).toContainText("Choose two visible tokens", { timeout: 15_000 });
  await expect(panel).not.toContainText("Raven");
  await expect(line).toHaveCount(0);
  await button(panel, "Back to flat ruler").click();
  await expect(panel).toHaveCount(0);
  await expect(button(page, "3D range")).toHaveCount(0);
});
