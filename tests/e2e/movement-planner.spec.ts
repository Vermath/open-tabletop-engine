import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Token, TokenMoveBatchRequest, TokenMoveBatchResult } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";

const api = "http://127.0.0.1:" + (process.env.OTTE_E2E_API_PORT ?? 4100) + "/api/v1";

test("a player plans a detour, pays for mud and undoes every waypoint in one step", async ({ page, request, activeTestScene }) => {
  test.setTimeout(75_000);
  const url = api + "/scenes/" + activeTestScene.id;
  const gm = { "x-user-id": "usr_demo_gm" };
  async function add(path: string, data: object) {
    const revision = await request.get(url, { headers: gm });
    const response = await request.post(url + "/" + path, {
      headers: { ...gm, "idempotency-key": randomUUID() },
      data: { ...data, expectedUpdatedAt: (await revision.json()).updatedAt },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  }

  await add("walls", { kind: "door", x1: 350, y1: 200, x2: 350, y2: 300, open: false, blocksMovement: true, blocksVision: true });
  await add("difficult-terrain", { label: "Deep mud", points: [{ x: 400, y: 0 }, { x: 450, y: 0 }, { x: 450, y: 600 }, { x: 400, y: 600 }] });
  const mover = await add("tokens", { name: "Pathfinder", x: 250, y: 250, width: 50, height: 50, ownerUserIds: ["usr_demo_player"] }) as Token;
  const bystander = await add("tokens", { name: "Courier", x: 500, y: 250, width: 50, height: 50 }) as Token;
  const locked = await add("tokens", { name: "Watch", x: 600, y: 250, width: 50, height: 50, locked: true, ownerUserIds: ["usr_demo_player"] }) as Token;
  const map = await openTable(page, activeTestScene.name, true);
  const token = map.locator('button[data-token-id="' + mover.id + '"]');
  const menu = page.getByRole("menu");
  const plan = menu.getByRole("menuitem", { name: "Plan move" });
  const fixed = map.locator('button[data-token-id="' + locked.id + '"]');
  await expect(fixed).toHaveAttribute("title", "Movement locked by the GM");
  await fixed.press("ArrowUp");
  await expect(page.getByText("The GM locked a selected token.", { exact: false })).toHaveCount(1);
  await fixed.press("Shift+F10");
  await expect(menu).toBeVisible();
  await expect(plan).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await map.locator('button[data-token-id="' + bystander.id + '"]').press("Shift+F10");
  await expect(menu).toBeVisible();
  await expect(plan).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await token.click({ button: "right" });
  await plan.click();
  const panel = page.getByRole("dialog", { name: "Plan move for Pathfinder" });
  const board = map.locator(".movement-destination");
  const confirm = panel.getByRole("button", { name: "Confirm move" });
  const budget = panel.getByRole("spinbutton", { name: "Movement budget in ft" });
  const place = async (x: number, y: number) => {
    const bounds = (await board.boundingBox())!;
    await board.click({ position: { x: x * bounds.width / 800, y: y * bounds.height / 600 } });
  };
  // The first visit compiles the deferred route planner in a dev server.
  await expect(panel).toBeVisible({ timeout: 20_000 });
  await expect(board).toBeFocused();
  await expect(map.locator(".movement-band").first()).toHaveAttribute("d", /^M/);
  await budget.fill("12");
  await place(425, 275);
  await expect(panel.getByRole("alert")).toContainText("No visible route");
  await expect(confirm).toBeDisabled();
  await panel.getByRole("button", { name: "Dash" }).click();
  await expect(panel).toContainText("22.68 / 24 ft");
  await place(325, 325);
  const undoStop = panel.getByRole("button", { name: "Remove last waypoint" });
  await expect(undoStop).toBeDisabled();
  const beforeStop = await panel.boundingBox();
  await panel.getByRole("button", { name: "Add waypoint" }).click();
  await expect(undoStop).toBeEnabled();
  // If the controls grow when undo appears, the map shrinks under the next click.
  expect(await panel.boundingBox()).toEqual(beforeStop);
  await place(425, 275);
  await expect(panel).toContainText("3.54 ft difficult terrain");
  await expect(confirm).toBeEnabled();
  const result = () => page.waitForResponse((response) => response.url().endsWith("/" + activeTestScene.id + "/tokens/move") && response.request().method() === "POST");
  const moving = result();
  await confirm.click();
  const committed = await moving;
  expect(committed.ok(), await committed.text()).toBe(true);
  const command = committed.request().postDataJSON() as TokenMoveBatchRequest;
  expect(command.movementPlan).toMatchObject({
    budget: 12, dash: true, cost: 22.68, via: [{ x: 325, y: 325 }],
    route: [{ x: 275, y: 275 }, { x: 325, y: 325 }, { x: 375, y: 325 }, { x: 425, y: 275 }],
  });
  const moved = await committed.json() as TokenMoveBatchResult;
  expect(moved.tokens).toMatchObject([{ id: mover.id, x: 400, y: 250 }]);
  await expect(board).toHaveCount(0);
  const reverting = result();
  await page.getByRole("button", { name: "Undo move", exact: true }).click();
  const reversed = await reverting;
  expect(reversed.request().postDataJSON()).toEqual(moved.undo);
  expect((await reversed.json()).tokens).toMatchObject([{ id: mover.id, x: 250, y: 250 }]);

  // A keyboard-only review can also be cancelled without committing a step.
  await token.press("Shift+F10");
  await plan.click();
  await expect(board).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(panel).toContainText("5 / 30 ft");
  await page.keyboard.press("Escape");
  await expect(board).toHaveCount(0);
  await expect(token).toBeFocused();
});
