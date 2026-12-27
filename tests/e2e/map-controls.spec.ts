import { expect, type Locator, type Page } from "@playwright/test";
import { placeSceneToken, test } from "./active-scene-fixture.js";
import { dragByTouch } from "./map-drawing.js";
import { expectEmberTable, tableSeat, waitForTokenGlide } from "./table-seats.js";

async function openDemoTable(page: Page): Promise<Locator> {
  if (process.env.OTTE_TEST_BUILT_WEB === "true") {
    // The production client has no development-only demo sign-in button.
    await tableSeat(page, "gm");
  } else {
    await page.goto("/");
    await page.getByRole("button", { name: "Explore demo" }).click();
    await expectEmberTable(page);
  }
  const board = page.locator(".scene-board");
  await expect(board).toBeVisible();
  await (await board.elementHandle())!.waitForElementState("stable");
  return board;
}

/**
 * The token drawn on top at its own centre. Earlier tests in a run can leave tokens stacked on the seeded one,
 * and a real click only reaches whichever is on top.
 */
async function topmostToken(page: Page): Promise<Locator> {
  const board = page.locator(".scene-board");
  await expect(board.locator("button.token").first()).toBeVisible();
  const tokenId = await board.evaluate((element) => {
    const tokens = Array.from(element.querySelectorAll<HTMLElement>("button.token"));
    const top = tokens.find((token) => {
      const rect = token.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return hit !== null && token.contains(hit);
    });
    return top?.dataset.tokenId ?? null;
  });
  expect(tokenId).not.toBeNull();
  return page.locator(`.scene-board [data-token-id="${tokenId}"]`);
}

async function zoomPercent(page: Page): Promise<number> {
  return Number.parseInt((await page.locator(".map-zoom-value").innerText()).replace("%", ""), 10);
}

async function boardBox(board: Locator) {
  const box = await board.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

async function viewportScroll(page: Page) {
  return page.locator(".scene-viewport").evaluate((element) => ({ left: element.scrollLeft, top: element.scrollTop }));
}

/** Scrolls the wheel over a board point until the map is at least `target` percent. */
async function wheelZoomTo(page: Page, target: number) {
  for (let step = 0; step < 40 && (await zoomPercent(page)) < target; step += 1) {
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(30);
  }
  expect(await zoomPercent(page)).toBeGreaterThanOrEqual(target);
}

test("plain wheel zooms the map around the pointer", async ({ page }) => {
  const board = await openDemoTable(page);
  expect(await zoomPercent(page)).toBe(100);
  const fitted = await boardBox(board);
  const pointer = { x: fitted.x + 0.42 * fitted.width, y: fitted.y + 0.46 * fitted.height };
  await page.mouse.move(pointer.x, pointer.y);

  // While the whole map fits it stays centred, so anchoring starts once it overflows the view.
  await wheelZoomTo(page, 200);
  await (await board.elementHandle())!.waitForElementState("stable");
  const before = await boardBox(board);
  expect(before.width).toBeGreaterThan(fitted.width * 1.9);
  const fraction = { u: (pointer.x - before.x) / before.width, v: (pointer.y - before.y) / before.height };

  // Past the old 200% ceiling: the board point under the pointer stays under it.
  await wheelZoomTo(page, 400);
  await (await board.elementHandle())!.waitForElementState("stable");
  const after = await boardBox(board);
  expect(after.width).toBeGreaterThan(before.width * 1.9);
  expect(Math.abs(after.x + fraction.u * after.width - pointer.x)).toBeLessThanOrEqual(3);
  expect(Math.abs(after.y + fraction.v * after.height - pointer.y)).toBeLessThanOrEqual(3);

  for (let step = 0; step < 40 && (await zoomPercent(page)) > 100; step += 1) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(30);
  }
  expect(await zoomPercent(page)).toBeLessThanOrEqual(100);
});

test("Shift+wheel scrolls instead of zooming", async ({ page }) => {
  const board = await openDemoTable(page);
  const box = await boardBox(board);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, -360);
  await page.keyboard.up("Shift");
  await page.waitForTimeout(100);
  expect(await zoomPercent(page)).toBe(100);
});

test("right-drag pans the map without opening the token menu", async ({ page }) => {
  const board = await openDemoTable(page);
  const box = await boardBox(board);
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(centre.x, centre.y);
  await wheelZoomTo(page, 250);
  await (await board.elementHandle())!.waitForElementState("stable");

  const before = await viewportScroll(page);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(centre.x - 140, centre.y - 90, { steps: 6 });
  await page.mouse.up({ button: "right" });
  const after = await viewportScroll(page);
  expect(after.left - before.left).toBeGreaterThanOrEqual(130);
  expect(after.top - before.top).toBeGreaterThanOrEqual(80);
  await expect(page.getByRole("menu")).toHaveCount(0);

  // Left-drag on empty board still draws a selection box rather than panning.
  const scrollBeforeSelect = await viewportScroll(page);
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.down();
  await page.mouse.move(centre.x + 60, centre.y + 40, { steps: 4 });
  await page.mouse.up();
  expect(await viewportScroll(page)).toEqual(scrollBeforeSelect);
});

test("right-click opens a token menu that replaces the hidden layer shortcut", async ({ page }) => {
  await openDemoTable(page);
  const token = await topmostToken(page);
  await expect(token).toBeVisible();
  const originalLabel = await token.getAttribute("aria-label");
  expect(originalLabel).toBeTruthy();

  // A token whose turn it is pulses, so skip the wait for a still target; a person can right-click it regardless.
  await token.click({ button: "right", force: true });
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Show in inspector" })).toBeFocused();
  // Right-click alone no longer changes the token.
  expect(await token.getAttribute("aria-label")).toBe(originalLabel);

  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem").nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(token).toBeFocused();

  await page.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(menu).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  await page.keyboard.press("Shift+Tab");
  await expect(token).toBeFocused();

  await page.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(menu).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  await page.keyboard.press("Tab");
  await expect(token).toBeFocused();

  // Keyboard users reach the same menu through the context-menu key.
  await token.dispatchEvent("contextmenu", { button: 0, bubbles: true, cancelable: true });
  await expect(menu).toBeVisible();
  const layerAction = menu.getByRole("menuitem", { name: /^Move to / });
  await expect(layerAction).toBeVisible();
  const tokenId = await token.getAttribute("data-token-id");
  await layerAction.click();
  await expect(menu).toHaveCount(0);
  const sameToken = page.locator(`.scene-board [data-token-id="${tokenId}"]`);
  await expect.poll(() => sameToken.getAttribute("aria-label")).not.toBe(originalLabel);

  // Put the token back on its original layer so later tests see the seeded scene.
  for (let attempt = 0; attempt < 4 && (await sameToken.getAttribute("aria-label")) !== originalLabel; attempt += 1) {
    const current = await sameToken.getAttribute("aria-label");
    await sameToken.dispatchEvent("contextmenu", { button: 0, bubbles: true, cancelable: true });
    await menu.getByRole("menuitem", { name: /^Move to / }).click();
    await expect.poll(() => sameToken.getAttribute("aria-label")).not.toBe(current);
  }
  expect(await sameToken.getAttribute("aria-label")).toBe(originalLabel);
});

test("token menu shortcuts work without a native contextmenu and return focus to the opener", async ({ page }) => {
  const board = await openDemoTable(page);
  const id = await board.locator("button.token.active-layer").first().getAttribute("data-token-id");
  const token = board.locator(`button[data-token-id="${id}"]`);
  const menu = page.getByRole("menu");
  const inspect = menu.getByRole("menuitem", { name: "Show in inspector" });

  // A keydown alone must open the menu even if the engine supplies no native event.
  await token.focus();
  await token.dispatchEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true });
  await expect(inspect).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(token).toBeFocused();
  await expect(menu).toHaveCount(0);

  await token.press("Enter");
  await expect(token).toHaveAttribute("aria-pressed", "true");

  // A menu can belong to a different piece than the current selection.
  // Board shortcuts must not act on the selection behind the menu.
  await board.press("ContextMenu");
  await expect(inspect).toBeFocused();
  await page.keyboard.press("Delete");
  await page.keyboard.press("f");
  await expect(inspect).toBeFocused();
  await expect(page.locator(".shell")).not.toHaveAttribute("data-table-focus", "true");
  await expect(token).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowDown");
  // A second delivery from the browser must not reset navigation or the opener.
  await token.dispatchEvent("contextmenu", { button: 0, bubbles: true, cancelable: true });
  await expect(menu.getByRole("menuitem").nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(board).toBeFocused();
  await expect(menu).toHaveCount(0);
});

test("every wall on a scene shares one drawing layer", async ({ page }) => {
  await openDemoTable(page);
  const layers = page.locator(".scene-board svg.wall-layer");
  await expect(layers).toHaveCount(1);
  expect(await layers.locator("line").count()).toBeGreaterThan(0);
});

test("toolbar zoom-out preserves the view centre near both scroll limits", async ({ page }) => {
  const board = await openDemoTable(page);
  const box = await boardBox(board);
  await board.click({ position: { x: box.width * 0.85, y: box.height * 0.85 } });
  await expect(board.locator(".token.selected")).toHaveCount(0);
  for (let step = 0; step < 12; step += 1) await page.getByRole("button", { name: "Zoom battle map in", exact: true }).click();
  expect(await zoomPercent(page)).toBe(400);
  const viewport = page.locator(".scene-viewport");
  await viewport.evaluate((element) => {
    element.scrollLeft = element.scrollWidth - element.clientWidth - 40;
    element.scrollTop = element.scrollHeight - element.clientHeight - 40;
  });
  // Let the real scroll event record the position before the toolbar changes layout.
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const before = await viewport.evaluate((element) => {
    const board = element.querySelector<HTMLElement>(".scene-board")!;
    return { u: (element.scrollLeft + element.clientWidth / 2 - board.offsetLeft) / board.offsetWidth, v: (element.scrollTop + element.clientHeight / 2 - board.offsetTop) / board.offsetHeight };
  });
  await page.getByRole("button", { name: "Zoom battle map out", exact: true }).click();
  expect(await zoomPercent(page)).toBe(375);
  await expect.poll(() => viewport.evaluate((element, centre) => {
    const board = element.querySelector<HTMLElement>(".scene-board")!;
    const expectedX = Math.max(0, Math.min(element.scrollWidth - element.clientWidth, board.offsetLeft + centre.u * board.offsetWidth - element.clientWidth / 2));
    const expectedY = Math.max(0, Math.min(element.scrollHeight - element.clientHeight, board.offsetTop + centre.v * board.offsetHeight - element.clientHeight / 2));
    return Math.max(Math.abs(element.scrollLeft - expectedX), Math.abs(element.scrollTop - expectedY));
  }, before)).toBeLessThanOrEqual(2);
});

test.describe("touch token gestures", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 879, height: 552 } });

  test("a selected token moves from its centre and still resizes from a corner", async ({ page, activeTestScene }) => {
    const token = await placeSceneToken(page.request, activeTestScene.id, { name: "Scout", x: 250, y: 250, ownerUserIds: ["usr_demo_player"] });
    await tableSeat(page, "gm", "/#/c/camp_demo/live/" + activeTestScene.id);
    const piece = page.locator(`button[data-token-id="${token.id}"]`);
    const corner = piece.locator(".token-resize-corner.handle-se");
    await expect(piece).toBeVisible();
    if (!await corner.isVisible()) await piece.tap();
    await expect(corner).toBeVisible();
    await (await piece.elementHandle())!.waitForElementState("stable");
    const box = (await piece.boundingBox())!;
    expect(box.width).toBeLessThan(32);
    const [move] = await Promise.all([
      page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith(`/scenes/${activeTestScene.id}/tokens/move`)),
      dragByTouch(page, box, 2 * box.width),
    ]);
    expect(move.ok()).toBe(true);
    expect((await move.json()).tokens).toMatchObject([{ id: token.id, x: token.x + 100, y: token.y, width: token.width, height: token.height }]);

    await expect.poll(async () => (await piece.boundingBox())!.x).toBeGreaterThan(box.x + box.width);
    await waitForTokenGlide(piece);
    const [resize] = await Promise.all([
      page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith("/tokens/" + token.id)),
      dragByTouch(page, (await corner.boundingBox())!, 36, 36),
    ]);
    expect(resize.ok()).toBe(true);
    expect((await resize.json()).width).toBeGreaterThan(token.width);
  });
});

test.describe("touch map gestures", () => {
  test.use({ hasTouch: true });

  test("a pinch starting on empty board zooms the map without native page gestures", async ({ page }) => {
    const board = await openDemoTable(page);
    const box = await boardBox(board);
    const centre = { x: box.x + box.width * 0.65, y: box.y + box.height * 0.7 };
    const session = await page.context().newCDPSession(page);
    await page.evaluate(() => {
      document.querySelector(".scene-viewport")!.addEventListener("pointercancel", () => document.documentElement.dataset.mapPointerCancelled = "true", { capture: true });
    });
    const pageBefore = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY, scale: window.visualViewport!.scale }));
    const fingers = (distance: number) => [
      { id: 1, x: centre.x - distance / 2, y: centre.y },
      { id: 2, x: centre.x + distance / 2, y: centre.y }
    ];
    try {
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(60) });
      for (const distance of [72, 90, 115, 145]) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(distance) });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect.poll(() => zoomPercent(page)).toBeGreaterThan(200);
      expect(await page.evaluate(() => document.documentElement.dataset.mapPointerCancelled)).toBeUndefined();
      expect(await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY, scale: window.visualViewport!.scale }))).toEqual(pageBefore);
    } finally {
      await session.detach();
    }
  });
});

for (const scenario of ["another inspector tab", "map focus", "short phone"]) {
  test(`Show in inspector opens the actor from ${scenario}`, async ({ page }) => {
    await openDemoTable(page);
    const apiBase = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}`;
    const response = await page.request.get(`${apiBase}/api/v1/campaigns/camp_demo/snapshot`);
    expect(response.ok()).toBe(true);
    const snapshot = await response.json() as { tokens: Array<{ id: string; actorId?: string }>; actors: Array<{ id: string; name: string }> };
    const actorId = snapshot.tokens.find((token) => token.id === "tok_valen")!.actorId;
    const actor = snapshot.actors.find((candidate) => candidate.id === actorId)!;
    expect(actor).toBeDefined();
    await page.locator("#inspector-tab-chat").click();
    if (scenario === "map focus") await page.getByRole("button", { name: "Enter map focus mode", exact: true }).click();
    if (scenario === "short phone") {
      await page.setViewportSize({ width: 320, height: 568 });
      await page.getByRole("button", { name: "Show scene", exact: true }).click();
    }
    const token = page.locator('.scene-board [data-token-id="tok_valen"]');
    await token.focus();
    await page.keyboard.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Show in inspector", exact: true }).click();
    await expect(page.locator("#inspector-tab-actors")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".inspector").getByRole("heading", { name: actor.name, exact: true })).toBeVisible();
    await expect(page.locator(".shell")).not.toHaveAttribute("data-table-focus", "true");
  });
}
