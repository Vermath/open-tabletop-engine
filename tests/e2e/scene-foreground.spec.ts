import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { openBoardActions } from "./hotbar";
import type { Token } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";

const api = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}/api/v1`;
const origin = `http://127.0.0.1:${process.env.OTTE_E2E_WEB_PORT ?? 5174}`;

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
  await openBoardActions(page);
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
  const drafts = () => page.evaluate(() => Object.entries(localStorage)
    .filter(([key]) => key.includes("otte:draft:foreground:")).map(([, entry]) => entry));
  await editor.getByRole("button", { name: "Close foreground editor" }).click();
  await expect(editor).toHaveCount(0);
  const saved = await drafts();
  expect(saved).toHaveLength(1);
  expect(saved[0]).toContain(message);
  expect(saved[0]).not.toMatch(/Lamp keeper|Scout|tokens|walls|backgroundAssetId|remove/);
  await expect(board.locator(".foreground-tile")).toHaveCount(0);
  await openBoardActions(page);
  await tool.click();
  await expect(editor.getByRole("button", { name: "Save area" })).toHaveCount(0);
  await editor.getByRole("button", { name: "Resume area" }).click();
  await expect(editor.getByLabel("Area name")).toHaveValue("Loft");
  await expect(editor.getByLabel(/Message on entry/)).toHaveValue(message);
  await editor.getByRole("button", { name: "Save area" }).click();
  await expect(editor).toHaveCount(0);
  expect(await drafts()).toHaveLength(0);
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
    await openBoardActions(page);
    await tool.click();
    await editor.getByRole("combobox", { name: "Area", exact: true }).selectOption({ index: 1 });
    await editor.getByLabel("Area name").fill("Abandoned edit");
    await editor.getByRole("button", { name: "Discard draft" }).click();
    await expect(editor.getByLabel("Area name")).toHaveValue("Loft");
    expect(await drafts()).toHaveLength(0);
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
