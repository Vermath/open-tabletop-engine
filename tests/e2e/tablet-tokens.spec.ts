import { randomUUID } from "node:crypto";
import { expect, type Locator } from "@playwright/test";
import type { Token, TokenMoveBatchRequest } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";
import { capture } from "./map-drawing.js";

test.use({ hasTouch: true });
const api = "http://127.0.0.1:" + (process.env.OTTE_E2E_API_PORT ?? 4100) + "/api/v1";

async function reachable(control: Locator, minimum = 44) {
  await expect(control).toBeVisible();
  await expect.poll(() => control.evaluate((button) => {
    const box = button.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return hit && button.contains(hit) ? Math.min(box.width, box.height) : 0;
  })).toBeGreaterThanOrEqual(minimum);
}

test("a tablet player can find a stacked token and move it with taps at overview zoom", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(90_000);
  const url = api + "/scenes/" + activeTestScene.id;
  const gm = { "x-user-id": "usr_demo_gm" };
  async function add(name: string, options: Partial<Token>) {
    const revision = await request.get(url, { headers: gm });
    const result = await request.post(url + "/tokens", {
      headers: { ...gm, "idempotency-key": randomUUID() },
      data: { name, x: 250, y: 250, width: 50, height: 50, ...options, expectedUpdatedAt: (await revision.json()).updatedAt },
    });
    expect(result.ok(), await result.text()).toBe(true);
    return result.json() as Promise<Token>;
  }
  const scout = await add("Scout", { ownerUserIds: ["usr_demo_player"] });
  await add("Archer", {});
  await add("Sentry", { locked: true, ownerUserIds: ["usr_demo_player"] });
  await add("Hidden sentry", { hidden: true });
  const board = await openTable(page, activeTestScene.name, true);
  await page.setViewportSize({ width: 1024, height: 768 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const finder = button("Find token");
  const zoomOut = button("Zoom battle map out");
  await reachable(zoomOut);
  await zoomOut.tap();
  await zoomOut.tap();
  await expect(page.locator(".map-zoom-value")).toHaveText("50%");
  await reachable(finder);
  await reachable(button("Ruler"));
  await capture(page, info, "tablet-overview");

  const piece = board.locator('[data-token-id="' + scout.id + '"]');
  const width = (await piece.boundingBox())!.width;
  await finder.tap();
  const picker = page.getByRole("dialog", { name: "Find token", exact: true });
  await expect(picker).toBeVisible();
  await expect(picker).not.toContainText("Hidden sentry");
  await expect(picker).toContainText("Archer");
  await expect(picker).toContainText("Sentry");
  await expect(picker.getByRole("button", { name: /^Plan move for / })).toHaveCount(1);
  const locate = picker.locator(".token-finder-focus").filter({ hasText: "Scout" });
  await reachable(locate);
  await capture(page, info, "tablet-finder");
  await locate.tap();
  await expect(picker).toHaveCount(0);
  await expect(piece).toBeFocused();
  await expect(piece).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await piece.boundingBox())!.width).toBeGreaterThan(width * 1.5);

  const moves: TokenMoveBatchRequest[] = [];
  page.on("request", (event) => {
    if (event.method() === "POST" && new URL(event.url()).pathname === "/api/v1/scenes/" + activeTestScene.id + "/tokens/move") {
      moves.push(event.postDataJSON());
    }
  });
  await finder.tap();
  await button("Plan move for Scout").tap();
  const panel = page.getByRole("dialog", { name: "Plan move for Scout", exact: true });
  const adjust = button("Adjust destination right");
  await reachable(adjust);
  await adjust.tap();
  await expect(panel).toContainText("5 / 30 ft");
  await adjust.tap();
  await expect(panel).toContainText("10 / 30 ft");
  expect(moves).toHaveLength(0);
  const confirm = button("Confirm move");
  await reachable(confirm);
  await capture(page, info, "tablet-destination");
  await confirm.tap();
  await expect(button("Undo move")).toBeVisible();
  expect(moves).toHaveLength(1);
  expect(moves[0]?.movementPlan?.route).toEqual([{ x: 275, y: 275 }, { x: 325, y: 275 }, { x: 375, y: 275 }]);
  await button("Undo move").tap();
  await expect.poll(() => moves.length).toBe(2);
  await expect(button("Undo move")).toHaveCount(0);
  const tokens = await request.get(url + "/tokens", { headers: gm });
  expect((await tokens.json() as Token[]).find((entry) => entry.id === scout.id)).toMatchObject({ x: 250, y: 250 });
});
