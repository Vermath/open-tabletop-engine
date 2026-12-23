import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Token, TokenMoveBatchRequest, TokenMoveBatchResult } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";
import { blockNextDraftRemoval } from "./device-drafts.js";
import { tableApi, tableRoute } from "./table-seats.js";

test.use({ hasTouch: true, reducedMotion: "reduce" });

test("a player threads a party through a narrow gate, undoes both and reviews a new formation by touch", async ({ page, request, activeTestScene }) => {
  test.setTimeout(90_000);
  const url = tableApi + "/scenes/" + activeTestScene.id;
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
  await add("walls", { kind: "wall", x1: 200, x2: 200, y1: 150, y2: 550, blocksMovement: true, blocksVision: true });
  const owned = { x: 100, width: 50, height: 50, ownerUserIds: ["usr_demo_player"] };
  const leader = await add("tokens", { ...owned, y: 100, name: "Scout" }) as Token;
  const ally = await add("tokens", { ...owned, y: 200, name: "Guide" }) as Token;
  await add("tokens", { ...owned, y: 150, name: "Sentry", locked: true });
  await add("tokens", { ...owned, y: 250, name: "Merchant", ownerUserIds: [] });
  const map = await openTable(page, activeTestScene.name, true);
  const piece = (token: Token) => map.locator('button[data-token-id="' + token.id + '"]');
  await piece(leader).click();
  await piece(ally).click({ modifiers: ["Shift"] });
  const actions = page.getByRole("button", { name: "Board actions" });
  if (await actions.isVisible()) await actions.click();
  await page.getByRole("button", { name: "Plan group move", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Plan move for Scout" });
  const board = map.locator(".movement-destination");
  const confirm = panel.getByRole("button", { name: "Confirm group move" });
  await expect(panel).toBeVisible({ timeout: 20_000 });
  await panel.getByRole("spinbutton", { name: "Movement budget in ft" }).fill("15");
  for (let index = 0; index < 3; index++) await board.press("ArrowRight");
  await expect(panel.getByRole("alert")).toContainText("Guide has no visible route within budget");
  await expect(confirm).toBeDisabled();
  await panel.getByRole("button", { name: "Single file" }).click();
  await expect(panel.getByRole("button", { name: "Lead with Guide" })).toContainText("15 ft");
  await expect(confirm).toBeEnabled();
  await expect(map.locator(".movement-group-end")).toHaveCount(2);
  const privateDraft = () => page.evaluate(() => Object.keys(localStorage)
    .filter((key) => key.includes("otte:draft:movement:")).map((key) => localStorage.getItem(key)));
  const saved = await privateDraft();
  expect(saved).toHaveLength(1);
  expect(saved[0]).toContain("single-file");
  expect(saved[0]).not.toMatch(/Guide|Scout|Merchant|route|approved|walls|polygons/);
  // Reload without cancelling. The leader can reopen the full private draft
  // but the table has seen no movement, and a new confirmation is required.
  await openTable(page, activeTestScene.name, true);
  async function openLeaderPlan() {
    await piece(leader).press("Shift+F10");
    await page.getByRole("menuitem", { name: "Plan move", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Confirm move", exact: true })).toBeDisabled();
  }
  await openLeaderPlan();
  const leave = panel.getByRole("button", { name: "Close without deleting" });
  await expect(leave).toHaveCount(0);
  await blockNextDraftRemoval(page, "movement");
  await panel.getByRole("button", { name: "Discard draft" }).click();
  await expect(panel.getByRole("alert")).toContainText("Couldn’t remove the draft");
  await expect(panel.getByRole("button", { name: "Confirm move", exact: true })).toBeDisabled();
  await expect(leave).toHaveAccessibleDescription(/may lose changes/);
  await leave.click();
  await expect(panel).toBeHidden();
  expect(await privateDraft()).toEqual(saved);
  await openLeaderPlan();
  await panel.getByRole("button", { name: "Resume plan" }).click();
  await expect(panel.getByRole("button", { name: "Single file" })).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByRole("spinbutton", { name: "Movement budget in ft" })).toHaveValue("15");
  await expect(map.locator(".movement-group-end")).toHaveCount(2);
  const matchesMove = tableRoute(url + "/tokens/move");
  const result = () => page.waitForResponse((response) => matchesMove(response.url()) && response.request().method() === "POST");
  const moving = result();
  await confirm.click();
  const committed = await moving;
  expect(committed.ok(), await committed.text()).toBe(true);
  const command = committed.request().postDataJSON() as TokenMoveBatchRequest;
  expect(command.movementPlan).toMatchObject({
    budget: 15, cost: 15,
    group: { mode: "single-file", leaderTokenId: leader.id, followers: [{ tokenId: ally.id, cost: 15 }] },
  });
  const moved = await committed.json() as TokenMoveBatchResult;
  const positions = (tokens: Token[]) => [leader, ally].map(({ id }) => tokens.find((token) => token.id === id));
  expect(positions(moved.tokens)).toMatchObject([{ x: 250, y: 100 }, { x: 200, y: 100 }]);
  const reversing = result();
  await expect.poll(privateDraft).toHaveLength(0);
  await page.getByRole("button", { name: "Undo move", exact: true }).click();
  const reversed = await reversing;
  expect(reversed.request().postDataJSON()).toEqual(moved.undo);
  expect(positions((await reversed.json()).tokens)).toMatchObject([{ x: 100, y: 100 }, { x: 100, y: 200 }]);

  await page.setViewportSize({ width: 390, height: 844 });
  if (await actions.isVisible()) await actions.tap();
  await page.getByRole("button", { name: "Find token" }).tap();
  await page.getByRole("button", { name: "Plan move for Scout" }).tap();
  const addFollower = panel.getByRole("combobox", { name: "Add a follower" });
  await expect(addFollower.locator("option")).toHaveCount(2);
  await addFollower.selectOption(ally.id);
  await expect(panel.getByRole("button", { name: "Keep shape" })).toHaveAttribute("aria-pressed", "true");
  await panel.getByRole("button", { name: "Adjust destination right" }).tap();
  await expect(panel.getByRole("button", { name: "Lead with Guide" })).toContainText("5 ft");
  await expect(confirm).toBeEnabled();
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await panel.getByRole("button", { name: "Remove Guide from group" }).tap();
  await expect(panel.getByRole("button", { name: "Confirm move" })).toBeDisabled();
  await panel.getByRole("button", { name: "Adjust destination right" }).tap();
  expect(await privateDraft()).toHaveLength(1);
  await panel.getByRole("button", { name: "Cancel move" }).tap();
  expect(await privateDraft()).toHaveLength(0);
  await expect(board).toHaveCount(0);
});
