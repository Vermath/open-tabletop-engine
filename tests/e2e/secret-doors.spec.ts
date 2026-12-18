import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Scene, Token } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";
import { tableApi } from "./table-seats.js";

const origin = "http://127.0.0.1:" + (process.env.OTTE_E2E_WEB_PORT ?? 5174);

test("a secret door looks like unbroken masonry until the GM reveals it and a scout opens it", async ({ page, request, browser, activeTestScene }, info) => {
  test.setTimeout(135_000);
  const url = tableApi + "/scenes/" + activeTestScene.id;
  const headers = (user = "usr_demo_gm") => ({ "x-user-id": user, "idempotency-key": randomUUID() });
  const read = async (user?: string) => (await (await request.get(url, { headers: headers(user) })).json()) as Scene;
  const line = { id: "masonry", kind: "wall", x1: 400, y1: 100, x2: 400, y2: 500, blocksVision: true, blocksMovement: true };
  const setup = await request.patch(url, { headers: headers(), data: {
    expectedUpdatedAt: activeTestScene.updatedAt, visibilityMode: "dynamic", walls: [line],
  } });
  expect(setup.ok(), await setup.text()).toBe(true);
  async function place(x: number, own: boolean) {
    const response = await request.post(url + "/tokens", { headers: headers(), data: {
      name: own ? "Dwarven scout" : "Smuggler", x, y: 275, width: 50, height: 50, ownerUserIds: own ? ["usr_demo_player"] : [],
      visionEnabled: own, visionRadius: own ? 300 : 0, expectedUpdatedAt: (await read()).updatedAt,
      senses: own ? [{ type: "darkvision", range: 300 }] : [],
    } });
    expect(response.ok(), await response.text()).toBe(true);
    return 'button[data-token-id="' + (await response.json() as Token).id + '"]';
  }
  const scout = await place(350, true);
  const smuggler = await place(475, false);
  const table = await openTable(page, activeTestScene.name);
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await page.locator(".scene-tab").filter({ hasText: activeTestScene.name }).click();
  const show = page.getByRole("button", { name: "Show scene", exact: true });
  if (await show.isVisible()) await show.click();
  await page.getByRole("button", { name: "Walls & lights", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Walls and lights" });
  await editor.getByRole("combobox", { name: "Selected feature" }).selectOption("0");
  await editor.getByRole("button", { name: "Insert door" }).click();
  await editor.getByRole("checkbox", { name: "Secret door" }).check();
  await editor.getByRole("combobox", { name: "Once revealed" }).selectOption("operate");
  await expect(editor.locator(".door-glyph.secret")).toHaveCount(1);
  await expect(editor.getByRole("checkbox", { name: "Open door" })).toHaveCount(0);
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("secret-door-inspector.png"), animations: "disabled" });
  await editor.getByRole("button", { name: "Sight", exact: true }).click();
  await expect(editor.locator(".geometry-surface [data-wall]")).toHaveCount(1);
  await expect(editor.locator(".geometry-surface .door-glyph, .geometry-surface .geometry-latch")).toHaveCount(0);
  await editor.getByRole("button", { name: "Save map edits" }).click();
  await expect(editor).toBeHidden();
  const door = (await read()).walls[1]!;
  expect(door).toMatchObject({ concealed: true, playerAccess: "operate", open: false });
  const masked = await read("usr_demo_player");
  expect(masked.walls).toEqual([{ ...line, id: expect.any(String) }]);
  expect(JSON.stringify(masked)).not.toContain(door.id);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: origin }, reducedMotion: "reduce" });
  try {
    const player = await context.newPage();
    const board = await openTable(player, activeTestScene.name, true);
    await expect(board.locator(scout)).toBeVisible();
    await expect(board.locator(smuggler)).toHaveCount(0);
    await expect(board.locator(".wall-layer line.wall")).toHaveCount(1);
    await expect(board.locator(".door-marker, .door-glyph")).toHaveCount(0);
    const handle = table.getByRole("button", { name: "Select secret door", exact: true });
    await handle.press("Enter");
    const reveal = table.getByRole("button", { name: "Reveal door", exact: true });
    await expect(reveal).toBeVisible();
    await expect(board.locator(".door-marker, .door-glyph")).toHaveCount(0);
    await reveal.press("Enter");
    await expect(table.locator(".door-glyph.secret")).toHaveCount(0);
    await expect(board.locator(".door-glyph.closed")).toHaveCount(1);
    await expect(board.locator(smuggler)).toHaveCount(0);
    await player.getByRole("button", { name: "Open door", exact: true }).press("Enter");
    await expect(board.locator(smuggler)).toBeVisible();
    await expect(table.locator(".door-glyph.open")).toHaveCount(1);
    expect((await read()).walls[1]).toMatchObject({ id: door.id, open: true, playerAccess: "operate" });
  } finally { await context.close(); }
});
