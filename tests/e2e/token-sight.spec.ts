import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import type { Token } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi as api } from "./table-seats.js";

const origin = "http://127.0.0.1:" + (process.env.OTTE_E2E_WEB_PORT ?? 5174);
const gm = { "x-user-id": "usr_demo_gm" };
const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });

async function openSight(page: Page, eye: Locator) {
  await selectInspectorPanel(page, "Actors");
  await eye.click();
  const settings = page.locator(".inspector details.actor-token-editor");
  await expect(settings).toBeVisible();
  if (!await settings.evaluate((node) => (node as HTMLDetailsElement).open)) await settings.locator(":scope > summary").click();
  const sight = settings.locator(".token-sight");
  await sight.locator(":scope > summary").press("Enter");
  await expect(sight.getByRole("checkbox", { name: "Token vision" })).toBeVisible();
  return sight;
}

test("a GM rehearses an eye in the dark, takes its range from the sheet and turns a player's field of view", async ({ page, request, browser, activeTestScene }, info) => {
  test.setTimeout(115_000);
  const url = api + "/scenes/" + activeTestScene.id;
  const revision = async () => (await (await request.get(url, { headers: gm })).json()).updatedAt;
  const change = await request.patch(url, { headers: mutation(), data: { expectedUpdatedAt: await revision(), visibilityMode: "dynamic" } });
  expect(change.ok(), await change.text()).toBe(true);
  const created = await request.post(api + "/campaigns/camp_demo/systems/dnd-5e-srd/characters", {
    headers: mutation(), data: { templateId: "fighter", name: "Lookout", ownerUserId: "usr_demo_player", speciesId: "dwarf" },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { actor } = await created.json();
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: origin }, reducedMotion: "reduce" });
  try {
    async function place(name: string, x: number, y: number, linked = false) {
      const response = await request.post(url + "/tokens", {
        headers: mutation(), data: { name, x, y, width: 50, height: 50, actorId: linked ? actor.id : undefined,
          ownerUserIds: linked ? ["usr_demo_player"] : [], expectedUpdatedAt: await revision(), visionEnabled: linked, visionRadius: linked ? 300 : 0 },
      });
      expect(response.ok(), await response.text()).toBe(true);
      return (await response.json()) as Token;
    }
    const eye = await place("Lookout", 350, 300, true);
    const north = await place("Northern guard", 350, 150);
    const east = await place("Eastern guard", 500, 300);
    const piece = (board: Locator, token: Token) => board.locator('button[data-token-id="' + token.id + '"]');
    const table = await openTable(page, activeTestScene.name);
    const player = await context.newPage();
    const board = await openTable(player, activeTestScene.name, true);
    await expect(piece(board, eye)).toBeVisible();
    await expect(piece(board, north)).toHaveCount(0);
    await expect(piece(board, east)).toHaveCount(0);
    const edits: Record<string, unknown>[] = [];
    page.on("request", (request) => {
      if (request.method() === "PATCH" && request.url().endsWith("/tokens/" + eye.id)) edits.push(request.postDataJSON());
    });
    const editor = await openSight(page, piece(table, eye));
    const preview = editor.getByRole("region", { name: "GM sentry preview" });
    const status = preview.getByRole("status");
    await expect(status).toContainText("0 in sight");
    await editor.getByRole("button", { name: "Use sheet · Darkvision 120 ft" }).click();
    await expect(editor.getByRole("spinbutton", { name: "Darkvision range (ft)" })).toHaveValue("120");
    await expect(status).toContainText("2 in sight");
    await editor.getByRole("combobox", { name: "Field of view" }).selectOption("90");
    await expect(status).toContainText("Northern guard");
    await expect(status).not.toContainText("Eastern guard");
    await expect(piece(board, north)).toHaveCount(0);
    expect(edits).toHaveLength(0);
    await preview.scrollIntoViewIfNeeded();
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("sentry.png"), animations: "disabled" });
    const save = editor.getByRole("button", { name: "Save sight" });
    await save.click();
    await expect(save).toHaveCount(0);
    await expect(piece(board, north)).toBeVisible();
    await expect(piece(board, east)).toHaveCount(0);
    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({ visionCone: { angle: 90, facing: 0 }, senses: [{ type: "darkvision", range: 1200 }] });
    const target = preview.locator("svg.sight-bearings");
    await target.scrollIntoViewIfNeeded();
    const point = await target.evaluate((node) => {
      const bearing = new DOMPoint(650, 325).matrixTransform((node as SVGSVGElement).getScreenCTM()!);
      return { x: bearing.x, y: bearing.y };
    });
    await page.mouse.click(point.x, point.y);
    await expect(status).toContainText("Eastern guard");
    await expect(status).not.toContainText("Northern guard");
    await expect(piece(board, north)).toBeVisible();
    await expect(piece(board, east)).toHaveCount(0);
    await save.click();
    await expect(save).toHaveCount(0);
    await expect(piece(board, east)).toBeVisible();
    await expect(piece(board, north)).toHaveCount(0);
    const ownerEditor = await openSight(player, piece(board, eye));
    await expect(ownerEditor.getByRole("checkbox", { name: "Token vision" })).toBeDisabled();
    await expect(ownerEditor.locator(".sight-preview")).toHaveCount(0);
    await editor.getByRole("slider", { name: "Sight facing" }).press("Home");
    await expect(status).toContainText("Northern guard");
    await editor.getByRole("button", { name: "Discard" }).click();
    await expect(status).toContainText("Eastern guard");
    expect(edits).toHaveLength(2);
    await editor.getByRole("combobox", { name: "Field of view" }).selectOption("360");
    await save.click();
    await expect(piece(board, north)).toBeVisible();
    await expect(piece(board, east)).toBeVisible();
    expect(edits[2]).toMatchObject({ visionCone: null });
  } finally {
    await context.close();
    const actorUrl = api + "/actors/" + actor.id;
    const current = await request.get(actorUrl, { headers: gm });
    const removed = await request.delete(actorUrl, { headers: mutation(), params: { expectedUpdatedAt: (await current.json()).updatedAt } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});
