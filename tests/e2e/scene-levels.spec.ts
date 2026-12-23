import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { openBoardActions } from "./hotbar";
import type { Scene, Token } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";

const api = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}/api/v1`;
const origin = `http://127.0.0.1:${process.env.OTTE_E2E_WEB_PORT ?? 5174}`;
const campaign = api + "/campaigns/camp_demo";
const sceneUrl = (id: string) => api + "/scenes/" + id;
const board = (page: Page, scene: Scene) => page.getByRole("group", { name: scene.name + " interactive battle map", exact: true });
const gm = { "x-user-id": "usr_demo_gm" };
const headers = () => ({ ...gm, "idempotency-key": randomUUID() });

test("link scenes, cross on a player's terms, then move the table and undo", async ({ page, browser, request, activeTestScene }) => {
  test.setTimeout(90_000);
  const first = activeTestScene;
  const floor = async (id: string): Promise<Scene> => {
    const response = await request.get(sceneUrl(id), { headers: gm });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const activate = async (id: string) => {
    const current = await floor(id);
    if (current.active) return;
    const response = await request.patch(sceneUrl(id), { headers: headers(), data: { active: true, expectedUpdatedAt: current.updatedAt } });
    expect(response.ok(), await response.text()).toBe(true);
  };
  const campaignInfo = await request.get(campaign, { headers: gm });
  expect(campaignInfo.ok()).toBe(true);
  const created = await request.post(campaign + "/scenes", { headers: headers(), data: {
    name: "Cellar " + randomUUID().slice(0, 8), width: 800, height: 600, gridType: "square", gridSize: 50, active: false,
    expectedUpdatedAt: (await campaignInfo.json()).updatedAt,
  } });
  expect(created.ok(), await created.text()).toBe(true);
  const cellar: Scene = await created.json();
  const guest = await browser.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: origin } });
  try {
    const piece = await request.post(sceneUrl(first.id) + "/tokens", { headers: headers(), data: {
      name: "Scout", x: 350, y: 250, width: 50, height: 50, ownerUserIds: ["usr_demo_player"], expectedUpdatedAt: (await floor(first.id)).updatedAt,
    } });
    expect(piece.ok(), await piece.text()).toBe(true);
    const scout: Token = await piece.json();
    const tokenSelector = `button[data-token-id="${scout.id}"]`;
    const gmMap = await openTable(page, first.name);
    const levels = page.getByRole("button", { name: "Levels", exact: true });
    const editor = page.getByRole("dialog", { name: "Levels", exact: true });
    await openBoardActions(page);
    await levels.click();
    await editor.getByRole("combobox", { name: "Other floor" }).selectOption(cellar.id);
    await editor.getByLabel("Entrance label").fill("Spiral stair");
    await editor.getByLabel("Landing label").fill("Back upstairs");
    await editor.getByLabel("Allow players to cross").check();
    const map = editor.getByRole("group", { name: "Place entrance on " + first.name });
    await expect(map).toBeVisible();
    const rect = (await map.boundingBox())!;
    const move = (x: number, y: number) => page.mouse.move(rect.x + rect.width * x / first.width, rect.y + rect.height * y / first.height);
    await move(220, 140);
    await page.mouse.down();
    const drafts = () => page.evaluate(() => Object.entries(localStorage)
      .filter(([key]) => key.includes("otte:draft:passage:")).map(([, entry]) => entry));
    const beforeRelease = await drafts();
    await move(500, 400);
    expect(await drafts()).toEqual(beforeRelease);
    await page.mouse.up();
    const saved = await drafts();
    expect(saved).toHaveLength(1);
    expect(saved).not.toEqual(beforeRelease);
    expect(saved[0]).toContain("Spiral stair");
    expect(saved[0]).not.toMatch(/Scout|Cellar|tokens|walls|backgroundAssetId|activate|travel|action/);
    expect((await floor(first.id)).levels?.links ?? []).toEqual([]);
    await openTable(page, first.name);
    await openBoardActions(page);
    await levels.click();
    await expect(editor.getByRole("button", { name: "Save passage" })).toHaveCount(0);
    await editor.getByRole("button", { name: "Resume passage" }).click();
    await expect(editor.getByRole("combobox", { name: "Other floor" })).toHaveValue(cellar.id);
    await expect(editor.getByLabel("Entrance label")).toHaveValue("Spiral stair");
    await expect(editor.getByLabel("Landing label")).toHaveValue("Back upstairs");
    await expect(editor.getByLabel("Allow players to cross")).toBeChecked();
    await editor.getByRole("button", { name: "Save passage" }).click();
    await expect.poll(drafts).toHaveLength(0);
    await editor.getByRole("button", { name: "View " + cellar.name }).click();
    await expect(board(page, cellar)).toBeVisible();
    expect((await floor(first.id)).active).toBe(true);
    const player = await guest.newPage();
    const theirMap = await openTable(player, first.name, true);
    await expect(theirMap.locator(tokenSelector)).toBeVisible();
    await expect(theirMap.locator(".level-marker")).toHaveCount(0);
    await expect(player.getByRole("button", { name: "Levels", exact: true })).toHaveCount(0);
    await expect(player.getByText(cellar.name, { exact: true })).toHaveCount(0);
    const take = player.getByRole("button", { name: "Take Spiral stair" });
    const upstairs = player.getByRole("button", { name: "Take Back upstairs" });
    await take.click();
    const otherMap = board(player, cellar);
    await expect(otherMap.locator(tokenSelector)).toBeVisible();
    await expect(board(page, cellar).locator(tokenSelector)).toBeVisible();
    await expect(theirMap).toHaveCount(0);
    expect((await floor(first.id)).active).toBe(true);
    await player.reload();
    await expect(upstairs).toBeVisible();
    await upstairs.click();
    await expect(theirMap.locator(tokenSelector)).toBeVisible();
    await expect(board(page, cellar).locator(tokenSelector)).toHaveCount(0);
    await openBoardActions(page);
    await levels.click();
    await editor.getByRole("button", { name: "View " + first.name }).click();
    await expect(gmMap.locator(tokenSelector)).toHaveCount(1);
    await openBoardActions(page);
    await levels.click();
    await editor.getByRole("button", { name: "Move party" }).click();
    await expect(editor.getByLabel("Switch the active table")).toBeChecked();
    expect(await drafts()).toHaveLength(0);
    await editor.getByRole("button", { name: "Move 1 character" }).click();
    await expect(otherMap.locator(tokenSelector)).toBeVisible();
    await expect(board(page, cellar).locator(tokenSelector)).toBeVisible();
    expect((await floor(cellar.id)).active).toBe(true);
    await openBoardActions(page);
    await levels.click();
    await editor.getByRole("button", { name: "Undo crossing" }).click();
    await expect(theirMap.locator(tokenSelector)).toBeVisible();
    await expect(gmMap.locator(tokenSelector)).toHaveCount(1);
    await expect(take).toBeVisible();
    expect((await floor(first.id)).active).toBe(true);
  } finally {
    await guest.close();
    // A failed assertion may leave the traveller on either floor. Activate
    // their actual floor before removing the last passage, then restore.
    const destination = await floor(cellar.id);
    const link = destination.levels?.links.find((item) => item.destinationSceneId === first.id);
    if (link) {
      await activate(destination.levels?.arrivals?.length ? cellar.id : first.id);
      const result = await request.post(sceneUrl(first.id) + "/levels", { headers: headers(), data: {
        action: "remove", linkId: link.id, expectedUpdatedAt: (await floor(first.id)).updatedAt,
        expectedDestinationUpdatedAt: (await floor(cellar.id)).updatedAt,
      } });
      expect(result.ok(), await result.text()).toBe(true);
    }
    await activate(first.id);
    const removed = await request.delete(sceneUrl(cellar.id), { headers: headers(), params: { expectedUpdatedAt: (await floor(cellar.id)).updatedAt } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});
