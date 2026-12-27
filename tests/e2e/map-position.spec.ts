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
  const scout = await placeSceneToken(request, activeTestScene.id, { name: "Scout", x: 350, y: 350 });
  const mage = await placeSceneToken(request, activeTestScene.id, { name: "Mage", x: 420, y: 350 });
  const map = await openTable(page, activeTestScene.name);
  const primary = map.locator(`button.token[data-token-id="${mage.id}"]`);
  await map.locator(`button.token[data-token-id="${scout.id}"]`).click();
  await primary.click({ modifiers: ["Shift"] });
  await expect(map.locator("button.token.selected")).toHaveCount(2);
  await page.getByRole("button", { name: "Hide inspector", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => map.evaluate(node => node.clientWidth)).toBeLessThan(390);
  // Adjacent selected pieces both keep their names at the phone's fitted size.
  await expect.poll(() => map.locator(".token.selected .token-nameplate").evaluateAll(nodes => {
    const [a, b] = nodes.map(node => node.getBoundingClientRect());
    return !!(a?.width && a.height && b?.width && b.height) && (a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
  })).toBe(true);
  const zoom = page.getByRole("button", { name: "Zoom to Mage", exact: true });
  await expect(zoom).toBeInViewport();
  await zoom.press("Enter");
  await expect(page.locator(".map-zoom-control")).toHaveAttribute("data-zoomed", "true");
  await expect(primary).toBeFocused();
  await expect(map.locator("button.token.selected")).toHaveCount(2);
  await expect(page.locator("#workspace-inspector")).toBeHidden();

  // At short mouse widths the weather control shares the dock with the
  // zoom steps. If it escapes the dock, it can sit under the turn order.
  await page.setViewportSize({ width: 667, height: 375 });
  const weather = page.getByRole("button", { name: "Scene weather and motion", exact: true });
  await expect.poll(() => weather.evaluate(button => {
    const dock = button.closest(".map-layer-dock")!.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    return box.left >= dock.left && box.right <= dock.right;
  })).toBe(true);
  await weather.click({ trial: true });
});

test("desktop focus enlarges a fitted map and leaves its zoomed bottom edge reachable", async ({ page, activeTestScene }) => {
  test.slow();
  const map = await openTable(page, activeTestScene.name);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const height = () => map.evaluate(node => node.getBoundingClientRect().height);
  const fitIssues = () => map.evaluate(node => {
    const board = node.getBoundingClientRect();
    const view = node.closest(".scene-viewport")!;
    const frame = view.getBoundingClientRect();
    // The old fitted board may still be visible for a frame after resizing.
    const style = getComputedStyle(view);
    const width = view.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = view.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (Math.abs(width - board.width) > 1 && Math.abs(height - board.height) > 1) return [{ fit: [width, height, board.width, board.height] }];
    if (board.top < frame.top || board.bottom > frame.bottom || board.left < frame.left || board.right > frame.right) return [{ clipped: [board.toJSON(), frame.toJSON()] }];
    return Array.from(document.querySelectorAll(".map-layer-dock, .toolbar, .board-actions, .workspace-view-actions, .live-table-actions"))
      .flatMap(group => {
        const box = group.getBoundingClientRect();
        const w = Math.min(box.right, board.right) - Math.max(box.left, board.left);
        const h = Math.min(box.bottom, board.bottom) - Math.max(box.top, board.top);
        return w > 0 && h > 0 ? [{ group: group.className, overlap: [w, h], at: [box.x, box.y, board.x, board.y] }] : [];
      });
  });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 3840, height: 2160 }]) {
    await page.setViewportSize(viewport);
    await expect.poll(fitIssues, { message: "Fitted board at " + viewport.width }).toEqual([]);
    const before = await height();
    await button("Enter map focus mode").click();
    await expect.poll(height).toBeGreaterThan(before);
    await expect.poll(fitIssues, { message: "Fitted board at " + viewport.width }).toEqual([]);
    await button("Exit map focus mode").click();
    await expect.poll(height).toBe(before);
    await button("Hide banner").click();
    await expect.poll(fitIssues, { message: "Fitted board at " + viewport.width }).toEqual([]);
    await button("Show banner").click();
    await expect.poll(height).toBe(before);
  }

  // On wide screens the controls fit beside the artwork at 100%.
  await expect.poll(() => map.evaluate(node => node.closest(".scene-viewport")!.clientHeight - node.clientHeight)).toBeLessThan(40);
  await zoomIn(page, 3);
  await expect.poll(() => map.evaluate(node => {
    const frame = node.closest(".scene-viewport")!;
    frame.scrollTo(frame.scrollWidth, frame.scrollHeight);
    return node.getBoundingClientRect().bottom <= document.querySelector(".map-layer-dock")!.getBoundingClientRect().top;
  })).toBe(true);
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
