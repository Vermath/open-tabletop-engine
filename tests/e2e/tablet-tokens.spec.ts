import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Locator } from "@playwright/test";
import type { Token, TokenMoveBatchRequest } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";
import { expectImmediateEscape } from "./inspector-navigation.js";
import { capture, spread } from "./map-drawing.js";

test.use({ hasTouch: true });
const api = "http://127.0.0.1:" + (process.env.OTTE_E2E_API_PORT ?? 4100) + "/api/v1";

const gm = { "x-user-id": "usr_demo_gm" };

async function addToken(request: APIRequestContext, url: string, name: string, options: Partial<Token>) {
  const revision = await request.get(url, { headers: gm });
  const result = await request.post(url + "/tokens", {
    headers: { ...gm, "idempotency-key": randomUUID() },
    data: { name, x: 250, y: 250, width: 50, height: 50, ...options, expectedUpdatedAt: (await revision.json()).updatedAt },
  });
  expect(result.ok(), await result.text()).toBe(true);
  return result.json() as Promise<Token>;
}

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
  const add = (name: string, options: Partial<Token>) => addToken(request, url, name, options);
  const scout = await add("Scout", { ownerUserIds: ["usr_demo_player"] });
  await add("Archer", {});
  await add("Sentry", { locked: true, ownerUserIds: ["usr_demo_player"] });
  await add("Hidden sentry", { hidden: true });
  const board = await openTable(page, activeTestScene.name, true);
  await page.setViewportSize({ width: 1024, height: 768 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const finder = button("Find token");
  const zoomOut = button("Zoom battle map out");
  await page.locator(".map-layer-dock-toggle").tap();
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
  await reachable(piece, 32);
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: "Plan move" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(piece).toBeFocused();

  const moves: TokenMoveBatchRequest[] = [];
  page.on("request", (event) => {
    if (event.method() === "POST" && new URL(event.url()).pathname === "/api/v1/scenes/" + activeTestScene.id + "/tokens/move") {
      moves.push(event.postDataJSON());
    }
  });
  await finder.tap();
  await button("Plan move for Scout").tap();
  const panel = page.getByRole("dialog", { name: "Plan move for Scout", exact: true });
  await expect(panel).toBeVisible({ timeout: 20_000 });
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

test("a pinch over a player token zooms without moving it and rotation keeps the same location", async ({ page, request, activeTestScene }) => {
  test.setTimeout(80_000);
  const url = api + "/scenes/" + activeTestScene.id;
  const token = await addToken(request, url, "Compass", { x: 350, y: 300, ownerUserIds: ["usr_demo_player"] });
  const board = await openTable(page, activeTestScene.name, true);
  await page.setViewportSize({ width: 1024, height: 768 });
  const piece = board.locator('[data-token-id="' + token.id + '"]');
  await reachable(piece, 8);
  const box = (await piece.boundingBox())!;
  const writes: string[] = [];
  page.on("request", (event) => {
    if (event.method() === "POST" && event.url().endsWith("/tokens/move")) writes.push(event.url());
  });
  await spread(page, box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator(".map-zoom-value")).toHaveText("300%");
  await expect(board).not.toHaveClass(/token-drag-active/);
  await expect(page.getByRole("menu")).toHaveCount(0);
  const viewport = page.locator(".scene-viewport");
  const centre = () => viewport.evaluate((element) => {
    const map = element.querySelector<HTMLElement>(".scene-board")!;
    return {
      x: (element.scrollLeft + element.clientWidth / 2 - map.offsetLeft) / map.offsetWidth,
      y: (element.scrollTop + element.clientHeight / 2 - map.offsetTop) / map.offsetHeight,
      width: map.offsetWidth,
    };
  });
  await viewport.evaluate((element) => {
    const map = element.querySelector<HTMLElement>(".scene-board")!;
    element.scrollTo(map.offsetLeft + .58 * map.offsetWidth - element.clientWidth / 2,
      map.offsetTop + .55 * map.offsetHeight - element.clientHeight / 2);
  });
  await expect.poll(async () => (await centre()).x).toBeCloseTo(.58, 2);
  const before = await centre();
  // Rotate after the pointer anchor has settled.
  await page.waitForTimeout(250);
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect.poll(async () => (await centre()).width).not.toBe(before.width);
  await expect.poll(async () => {
    const after = await centre();
    return Math.max(Math.abs(before.x - after.x), Math.abs(before.y - after.y));
  }).toBeLessThan(.015);
  expect(writes).toEqual([]);
});

test("pinching with Ping armed places nothing and the next tap places exactly one mark", async ({ page, activeTestScene }) => {
  test.setTimeout(65_000);
  const board = await openTable(page, activeTestScene.name);
  await page.getByRole("button", { name: "Ping", exact: true }).tap();
  await expect(board).toHaveClass(/brush-mode/);
  const box = (await board.boundingBox())!;
  const x = box.x + box.width * .54, y = box.y + box.height * .48;
  const pings: string[] = [];
  page.on("request", (event) => {
    if (event.method() === "POST" && event.url().endsWith("/annotations") && event.postDataJSON().kind === "ping") pings.push(event.url());
  });
  await spread(page, x, y);
  await expect(page.locator(".map-zoom-value")).toHaveText("300%");
  await expect(board.locator(".scene-annotation.ping")).toHaveCount(0);
  expect(pings).toEqual([]);
  const saved = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/annotations"));
  await page.touchscreen.tap(x, y);
  const scene = await (await saved).json();
  const [point] = scene.annotations.find((entry: { kind: string }) => entry.kind === "ping").points;
  await expect(board.locator(".scene-annotation.ping")).toHaveCount(1);
  const pulse = board.locator(".scene-annotation.ping circle").first();
  await expect(pulse).toHaveAttribute("cx", String(point.x));
  await expect(pulse).toHaveAttribute("cy", String(point.y));
  await expect.poll(() => pings.length).toBe(1);
});

test("compact board actions dismiss, retain editor work through rotation and keep the map reachable", async ({ page, activeTestScene }, info) => {
  test.setTimeout(75_000);
  const board = await openTable(page, activeTestScene.name);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const toggle = button("Board actions");
  const foreground = button("Foreground");
  // Rare tools stay behind one button on every screen size.
  await expect(toggle).toBeVisible();
  await expect(foreground).toBeHidden();
  await page.setViewportSize({ width: 320, height: 568 });
  // The inspector can cover the map once the phone layout finishes switching.
  await expect(page.locator(".table-grid")).toHaveAttribute("data-short-phone", "true");
  if (await button("Show scene").isVisible()) await button("Show scene").tap();
  await expect(board).toBeVisible();
  await reachable(toggle);
  await expect(foreground).toBeHidden();
  const slots = page.getByRole("button", { name: /^(Show hotbar slots|Actions for .+)$/ });
  await reachable(slots);
  await reachable(page.locator(".tool-more > summary"));
  await capture(page, info, "short-board");
  await slots.tap();
  await reachable(button("Show map tools"));
  await expect(page.getByRole("group", { name: "Map tools", exact: true })).toBeHidden();
  await reachable(button("Edit hotbar"));
  await expect.poll(async () => {
    const icon = (await toggle.boundingBox())!;
    const bar = (await page.locator(".personal-hotbar").boundingBox())!;
    return icon.y + icon.height <= bar.y;
  }).toBe(true);
  await capture(page, info, "short-board-slots");
  await button("Show map tools").tap();
  await reachable(slots);
  await toggle.tap();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  for (const name of ["Place map pin", "Foreground", "Levels"]) await reachable(button(name));
  await capture(page, info, "short-board-actions");
  await foreground.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(foreground).toBeHidden();
  await toggle.tap();
  await page.touchscreen.tap(2, 2);
  await expect(foreground).toBeHidden();
  const more = page.locator(".tool-more > summary");
  await expectImmediateEscape(more);
  await more.tap();
  await expect(page.locator(".tool-more-panel")).toBeVisible();
  await more.press("Escape");
  await expect(page.locator(".tool-more-panel")).toBeHidden();
  await expect(more).toBeFocused();
  await toggle.tap();
  await foreground.tap();
  const editor = page.getByRole("dialog", { name: "Foreground", exact: true });
  const name = editor.getByLabel("Area name");
  await name.fill("Unfinished chapel roof");
  await page.setViewportSize({ width: 1400, height: 900 });
  await expect(name).toHaveValue("Unfinished chapel roof");
  await name.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(foreground).toBeHidden();
  await page.setViewportSize({ width: 1024, height: 768 });
  await reachable(toggle);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("direct player actions stay separate from the short map toolbar through rotation", async ({ page, request, activeTestScene }) => {
  const url = api + "/scenes/" + activeTestScene.id;
  const hero = await addToken(request, url, "Pathfinder", { ownerUserIds: ["usr_demo_player"] });
  await addToken(request, url, "Warden", {});
  const board = await openTable(page, activeTestScene.name, true);
  const finder = page.getByRole("button", { name: "Find token", exact: true });
  const planner = page.getByRole("button", { name: "Plan move", exact: true });
  await finder.tap();
  const picker = page.getByRole("dialog", { name: "Find token", exact: true });
  await picker.locator(".token-finder-focus").filter({ hasText: hero.name }).tap();
  await expect(board.locator(`[data-token-id="${hero.id}"]`)).toHaveAttribute("aria-pressed", "true");
  for (const [width, height] of [[901, 390], [915, 412], [932, 430], [1040, 412], [1041, 412], [1280, 480]] as const) {
    await page.setViewportSize({ width, height });
    await reachable(finder);
    await reachable(planner);
    await reachable(page.getByRole("button", { name: "Ruler", exact: true }));
  }
  await finder.tap();
  await expect(picker).toBeVisible();
  await page.keyboard.press("Escape");
  await planner.tap();
  await expect(page.getByRole("dialog", { name: "Plan move for Pathfinder" })).toBeVisible();
});
