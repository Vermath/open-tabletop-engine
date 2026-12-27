import { expect, type Locator, type Page } from "@playwright/test";
import { openTable, placeSceneToken, test } from "./active-scene-fixture.js";
import { expectEmberTable, tableApi } from "./table-seats.js";

async function zoomIn(page: Page, steps: number) {
  const zoom = page.getByRole("button", { name: "Zoom battle map in", exact: true });
  const value = page.locator(".map-zoom-value");
  for (let step = 1; step <= steps; step++) {
    await zoom.click();
    await expect(value).toHaveText(`${100 + step * 25}%`);
  }
}

function centre(map: Locator) {
  return map.evaluate((element) => {
    const viewer = element.closest(".scene-viewport")!;
    const viewport = viewer.getBoundingClientRect();
    const board = element.getBoundingClientRect();
    return {
      x: (viewport.left + viewer.clientWidth / 2 - board.left) / board.width,
      y: (viewport.top + viewer.clientHeight / 2 - board.top) / board.height,
    };
  });
}

test("zooming to the selected token on a phone keeps the group selected and the inspector closed", async ({ page, request, activeTestScene }) => {
  const scout = await placeSceneToken(request, activeTestScene.id, { name: "Scout", x: 250 });
  const mage = await placeSceneToken(request, activeTestScene.id, { name: "Mage", x: 450 });
  const map = await openTable(page, activeTestScene.name);
  const primary = map.locator(`button.token[data-token-id="${mage.id}"]`);
  await map.locator(`button.token[data-token-id="${scout.id}"]`).click();
  await primary.click({ modifiers: ["Shift"] });
  await expect(map.locator("button.token.selected")).toHaveCount(2);
  await page.getByRole("button", { name: "Hide inspector", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => map.evaluate(node => node.clientWidth)).toBeLessThan(390);
  const zoom = page.getByRole("button", { name: "Zoom to Mage", exact: true });
  await expect(zoom).toBeInViewport();
  await zoom.press("Enter");
  await expect(page.locator(".map-zoom-control")).toHaveAttribute("data-zoomed", "true");
  await expect(primary).toBeFocused();
  await expect(map.locator("button.token.selected")).toHaveCount(2);
  await expect(page.locator("#workspace-inspector")).toBeHidden();
});

test("a player resumes a private zoom and pan after a reload without changing the map", async ({ page, activeTestScene }) => {
  test.setTimeout(75_000);
  const map = await openTable(page, activeTestScene.name, true);
  const changes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes("/scenes/" + activeTestScene.id)) changes.push(request.method());
  });
  await zoomIn(page, 5);
  const percentage = page.getByRole("button", { name: "Reset battle map zoom from 225%", exact: true });
  await expect(percentage).toBeVisible();
  const viewport = page.locator(".scene-viewport");
  await viewport.evaluate((node) => node.scrollTo(node.scrollWidth * .38, node.scrollHeight * .1));
  await expect.poll(async () => (await centre(map)).x).toBeGreaterThan(.54);
  const expected = await centre(map);
  const read = () => page.evaluate(() => Object.keys(localStorage)
    .filter((key) => key.startsWith("otte:preference:camera:")).map((key) => JSON.parse(localStorage.getItem(key)!)));
  await expect.poll(read).toEqual([{
    at: { x: expect.closeTo(expected.x * activeTestScene.width, 0), y: expect.closeTo(expected.y * activeTestScene.height, 0) },
    zoom: 2.25,
  }]);
  await page.reload();
  await expectEmberTable(page);
  await expect(map).toBeVisible();
  await expect(percentage).toBeVisible();
  await expect.poll(() => centre(map)).toEqual({ x: expect.closeTo(expected.x, 2), y: expect.closeTo(expected.y, 2) });
  // A late toolbar can move the viewport between the initial fit and the
  // restored zoom. Reproduce the 13px shift without depending on load speed.
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = '.scene-viewport:has(.scene-board[style*="--map-zoom: 1;"]) { top: -13px; }';
      document.head.append(style);
    }, { once: true });
  });
  await page.reload();
  await expectEmberTable(page);
  await expect(percentage).toBeVisible();
  await expect.poll(() => centre(map)).toEqual({ x: expect.closeTo(expected.x, 2), y: expect.closeTo(expected.y, 2) });
  await percentage.click();
  await expect.poll(async () => (await read())[0]?.zoom).toBe(1);
  expect(changes).toEqual([]);
});

test("switching the active scene in focus mode keeps private positions and return targets separate", async ({ page, request, activeTestScene }) => {
  test.setTimeout(75_000);
  const gm = { "x-user-id": "usr_demo_gm" };
  const scenes = await request.get(tableApi + "/campaigns/camp_demo/scenes", { headers: gm });
  await expect(scenes).toBeOK();
  const other = (await scenes.json() as { id: string }[]).find(scene => scene.id !== activeTestScene.id)!;
  async function activate(id: string) {
    const url = tableApi + "/scenes/" + id;
    const scene = await request.get(url, { headers: gm });
    await expect(scene).toBeOK();
    await expect(await request.patch(url, {
      headers: { ...gm, "idempotency-key": crypto.randomUUID() },
      data: { active: true, expectedUpdatedAt: (await scene.json()).updatedAt },
    })).toBeOK();
    await expect(page.locator(".scene-board")).toHaveAttribute("data-scene-id", id);
  }
  await placeSceneToken(request, activeTestScene.id, {
    name: "Wayfarer", disposition: "friendly", ownerUserIds: ["usr_demo_player"], x: 680, y: 480,
  });
  const map = await openTable(page, activeTestScene.name, true);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await zoomIn(page, 8);
  await page.setViewportSize({ width: 390, height: 844 });
  const viewport = page.locator(".scene-viewport");
  await expect.poll(() => viewport.evaluate(view => view.clientWidth)).toBeLessThan(390);
  // WebKit can expose the phone viewport a frame before ResizeObserver
  // replaces the desktop board. Pan only after the 300% board fits that width.
  await expect.poll(() => map.evaluate(board => board.clientWidth / board.closest(".scene-viewport")!.clientWidth)).toBeLessThanOrEqual(3);
  await viewport.evaluate(view => view.scrollTo(view.scrollWidth * .12, view.scrollHeight * .22));
  const back = button("Back to Wayfarer");
  const hero = map.getByRole("button", { name: /token Wayfarer$/ });
  await expect(hero).not.toBeInViewport();
  await expect(back).toBeVisible();
  const saved = await centre(map);
  await button("Enter map focus mode").click();
  await activate(other.id);
  await expect(back).toHaveCount(0);
  const exit = button("Exit map focus mode");
  if (await exit.isVisible()) await exit.click();
  await viewport.evaluate(view => view.scrollTo(view.scrollWidth, view.scrollHeight));
  await activate(activeTestScene.id);
  await expect(page.locator(".map-zoom-value")).toHaveText("300%");
  await expect.poll(() => centre(map)).toEqual({ x: expect.closeTo(saved.x, 2), y: expect.closeTo(saved.y, 2) });
  await expect(hero).not.toBeInViewport();
  await expect(back).toBeVisible();
  await back.click();
  await expect(hero).toBeInViewport({ ratio: .99 });
  await expect(back).toHaveCount(0);
});
