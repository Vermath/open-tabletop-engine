import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Scene, Token } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";
import { tableApi } from "./table-seats.js";

const origin = "http://127.0.0.1:" + (process.env.OTTE_E2E_WEB_PORT ?? 5174);

test("a GM tests both sides of a balcony and flips the live player's view without changing movement", async ({ page, request, browser, activeTestScene }, info) => {
  test.setTimeout(115_000);
  const url = tableApi + "/scenes/" + activeTestScene.id;
  const headers = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() });
  const read = async () => (await (await request.get(url, { headers: headers() })).json()) as Scene;
  const change = await request.patch(url, { headers: headers(), data: {
    expectedUpdatedAt: activeTestScene.updatedAt, visibilityMode: "dynamic",
    walls: [{ id: "balcony", kind: "wall", x1: 400, y1: 100, x2: 400, y2: 500, blocksVision: true, blocksMovement: true }],
  } });
  expect(change.ok(), await change.text()).toBe(true);
  async function place(x: number, own: boolean) {
    const response = await request.post(url + "/tokens", { headers: headers(), data: {
      name: own ? "Balcony lookout" : "Intruder below", x, y: 275, width: 50, height: 50, ownerUserIds: own ? ["usr_demo_player"] : [],
      visionEnabled: own, visionRadius: own ? 300 : 0, expectedUpdatedAt: (await read()).updatedAt,
      senses: own ? [{ type: "darkvision", range: 300 }] : [],
    } });
    expect(response.ok(), await response.text()).toBe(true);
    return 'button[data-token-id="' + (await response.json() as Token).id + '"]';
  }
  const lookout = await place(275, true);
  const intruder = await place(475, false);
  const table = await openTable(page, activeTestScene.name);
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await page.locator(".scene-tab").filter({ hasText: activeTestScene.name }).click();
  const show = page.getByRole("button", { name: "Show scene", exact: true });
  if (await show.isVisible()) await show.click();
  const editor = page.getByRole("dialog", { name: "Walls and lights" });
  const open = async () => {
    await page.getByRole("button", { name: "Walls & lights", exact: true }).click();
    await editor.getByRole("combobox", { name: "Selected feature" }).selectOption("0");
  };
  const field = editor.getByRole("combobox", { name: "Sight and light" });
  const flip = editor.getByRole("button", { name: "Flip direction" });
  const save = editor.getByRole("button", { name: "Save map edits" });
  const sight = editor.locator(".geometry-sight polygon");
  const sees = (x: number) => sight.evaluate((node, sample) => (node as SVGPolygonElement).isPointInFill(new DOMPoint(sample, 300)), x);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: origin }, reducedMotion: "reduce" });
  try {
    const player = await context.newPage();
    const board = await openTable(player, activeTestScene.name, true);
    await expect(board.locator(lookout)).toBeVisible();
    await expect(board.locator(intruder)).toHaveCount(0);
    await open();
    await expect(field).toHaveValue("both");
    await field.selectOption({ label: "West → East only" });
    await expect(editor.locator("[data-sight-arrow]")).toHaveAttribute("data-sight-arrow", "left");
    await editor.getByRole("button", { name: "Test west" }).press("Enter");
    await expect(sight).toBeVisible();
    expect(await sees(500)).toBe(true);
    await editor.getByRole("button", { name: "Test east" }).click();
    expect(await sees(300)).toBe(false);
    await flip.press("Enter");
    await expect(field).toHaveValue("right");
    expect(await sees(300)).toBe(true);
    await editor.getByRole("button", { name: "Undo map edit" }).click();
    await expect(field).toHaveValue("left");
    await editor.getByRole("button", { name: "Test west" }).click();
    expect(await sees(500)).toBe(true);
    await expect(editor.getByRole("checkbox", { name: "Blocks movement" })).toBeChecked();
    await expect(board.locator(intruder)).toHaveCount(0);
    expect((await read()).walls[0]?.blocksVisionFrom).toBeUndefined();
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("balcony.png"), animations: "disabled" });
    await save.click();
    await expect(editor).toBeHidden();
    await expect(board.locator(intruder)).toBeVisible();
    await expect(table.locator("[data-sight-arrow]")).toHaveCount(1);
    await expect(board.locator("[data-sight-arrow]")).toHaveCount(0);
    await open();
    await flip.click();
    await save.click();
    await expect(editor).toBeHidden();
    await expect(board.locator(intruder)).toHaveCount(0);
    expect((await read()).walls[0]).toMatchObject({ blocksVisionFrom: "right", blocksMovement: true });
  } finally { await context.close(); }
});
