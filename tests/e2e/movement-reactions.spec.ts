import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Combat, Token, TokenMoveBatchRequest } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";
import { tableApi, tableRoute } from "./table-seats.js";

test("a player reviews the exact step at risk, finds an affordable detour and undoes it", async ({ page, request, activeTestScene }) => {
  test.setTimeout(75_000);
  const url = tableApi + "/scenes/" + activeTestScene.id;
  const campaign = tableApi + "/campaigns/" + activeTestScene.campaignId;
  const combats = campaign + "/combats";
  const gm = { "x-user-id": "usr_demo_gm" };
  const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });
  async function add(data: Partial<Token>) {
    const scene = await request.get(url, { headers: gm });
    const response = await request.post(url + "/tokens", {
      headers: mutation(), data: { width: 50, height: 50, ...data, expectedUpdatedAt: (await scene.json()).updatedAt },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return await response.json() as Token;
  }
  const scout = await add({ name: "Scout", x: 100, y: 200, disposition: "friendly", ownerUserIds: ["usr_demo_player"] });
  await add({ name: "Bandit", x: 200, y: 150, disposition: "hostile" });
  await add({ name: "Ambusher", x: 200, y: 300, disposition: "hostile", hidden: true });
  const active = await request.get(combats, { headers: gm });
  expect(active.ok()).toBe(true);
  let created: Combat | undefined;
  if (!(await active.json() as Combat[]).some((combat) => combat.active)) {
    // No references to this disposable scene in campaign combat history.
    const current = await request.get(campaign, { headers: gm });
    expect(current.ok()).toBe(true);
    const started = await request.post(combats, {
      headers: mutation(), data: { combatants: [], expectedUpdatedAt: (await current.json()).updatedAt },
    });
    expect(started.ok(), await started.text()).toBe(true);
    created = await started.json() as Combat;
  }
  try {
    const map = await openTable(page, activeTestScene.name, true);
    await map.locator('button[data-token-id="' + scout.id + '"]').press("Shift+F10");
    await page.getByRole("menuitem", { name: "Plan move" }).click();
    const panel = page.getByRole("dialog", { name: "Plan move for Scout" });
    const board = map.locator(".movement-destination");
    const confirm = panel.getByRole("button", { name: "Confirm move" });
    const budget = panel.getByRole("spinbutton", { name: "Movement budget in ft" });
    const avoid = panel.getByRole("button", { name: "Avoid reactions" });
    await expect(panel).toBeVisible({ timeout: 20_000 });
    await expect(avoid).toHaveAttribute("aria-pressed", "false");
    for (let i = 0; i < 5; i++) await board.press("ArrowRight");
    await expect(panel).toContainText("25 / 30 ft");
    await expect(panel.getByRole("checkbox", { name: /Bandit on step 4/ })).toBeVisible();
    await expect(panel).not.toContainText("Ambusher");
    await expect(map.locator(".movement-exit")).toHaveCount(1);
    await expect(confirm).toBeDisabled();
    await avoid.click();
    await expect(avoid).toHaveAttribute("aria-pressed", "true");
    await expect(panel).toContainText("29.14 / 30 ft");
    await expect(map.locator(".movement-exit")).toHaveCount(0);
    await expect(panel.getByRole("checkbox", { name: /reactions/ })).toHaveCount(0);
    await budget.fill("25");
    await expect(panel.getByRole("alert")).toContainText("No visible route avoids reactions within budget");
    await expect(confirm).toBeDisabled();
    await budget.fill("30");
    const matchesMove = tableRoute(url + "/tokens/move");
    const moved = () => page.waitForResponse((response) => matchesMove(response.url()) && response.request().method() === "POST");
    const moving = moved();
    await confirm.click();
    const committed = await moving;
    expect(committed.ok(), await committed.text()).toBe(true);
    const { movementPlan } = committed.request().postDataJSON() as TokenMoveBatchRequest;
    expect(movementPlan).toMatchObject({ avoidReactions: true, cost: 29.14 });
    expect(movementPlan).not.toHaveProperty("reviewedReactions");
    expect(movementPlan?.route.some(({ y }) => y === 275)).toBe(true);
    expect((await committed.json()).tokens).toMatchObject([{ id: scout.id, x: 350, y: 200 }]);
    const reverting = moved();
    await page.getByRole("button", { name: "Undo move", exact: true }).click();
    expect((await (await reverting).json()).tokens).toMatchObject([{ id: scout.id, x: 100, y: 200 }]);
  } finally {
    if (created) {
      const ended = await request.delete(tableApi + "/combats/" + created.id, {
        headers: mutation(), params: { expectedUpdatedAt: created.updatedAt },
      });
      expect(ended.ok(), await ended.text()).toBe(true);
    }
  }
});
