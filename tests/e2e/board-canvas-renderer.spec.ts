import { routeOnce } from "./route-once.js";
import { expectEmberTable, tableSeat, waitForTokenGlide } from "./table-seats.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Campaign, Scene, Token } from "../../packages/core/src/types.js";

/**
 * The board draws its map image and light glows on a canvas that covers only
 * the visible area. These tests pin what that must not change: the picture,
 * the DOM elements other code reads, token interaction, and the opt-out.
 */
const apiBaseUrl = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}`;
const webBaseUrl = `http://127.0.0.1:${process.env.OTTE_E2E_WEB_PORT ?? 5174}`;
const campaignId = "camp_demo";
const mapFixture = resolve("tests/e2e/fixtures/offset-grid.png");
const canvasMargin = 256;
const gmHeaders = { authorization: "Bearer otte-cookie-session", origin: webBaseUrl };

async function api<T>(page: Page, method: "GET" | "POST" | "PATCH", path: string, data?: unknown): Promise<T> {
  const response = await page.request.fetch(`${apiBaseUrl}${path}`, {
    method, data,
    headers: { ...gmHeaders, ...(method === "GET" ? {} : { "idempotency-key": `board-canvas:${crypto.randomUUID()}` }) },
  });
  const body = await response.text();
  expect(response.ok(), `${method} ${path}: ${body}`).toBe(true);
  return JSON.parse(body) as T;
}

async function login(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await tableSeat(page, "gm");
}

async function uploadMap(page: Page, scene: Scene) {
  const upload = await page.request.post(
    `${apiBaseUrl}/api/v1/campaigns/${campaignId}/assets/upload?sceneId=${scene.id}&setAsBackground=true&expectedSceneUpdatedAt=${encodeURIComponent(scene.updatedAt)}`,
    { headers: { ...gmHeaders, "idempotency-key": `board-canvas-map:${crypto.randomUUID()}`, "content-type": "image/png", "x-asset-name": encodeURIComponent("canvas-renderer-map.png") }, data: readFileSync(mapFixture) },
  );
  expect(upload.ok(), await upload.text()).toBe(true);
}

/** A scene of its own with a light, a darkness source and one token. */
async function createMapScene(page: Page, { height = 760, withMap = true } = {}): Promise<{ scene: Scene; token: Token }> {
  const campaign = await api<Campaign>(page, "GET", `/api/v1/campaigns/${campaignId}`);
  const created = await api<Scene>(page, "POST", `/api/v1/campaigns/${campaignId}/scenes`, {
    name: `Canvas renderer ${Date.now().toString(36)}`, width: 1020, height, gridType: "square", gridSize: 50, expectedUpdatedAt: campaign.updatedAt,
  });
  if (withMap) await uploadMap(page, created);
  const revision = async () => (await api<Scene>(page, "GET", `/api/v1/scenes/${created.id}`)).updatedAt;
  await api(page, "POST", `/api/v1/scenes/${created.id}/lights`, { x: 300, y: 300, radius: 220, color: "#7ad1ff", intensity: 0.5, expectedUpdatedAt: await revision() });
  await api(page, "POST", `/api/v1/scenes/${created.id}/lights`, { x: 760, y: 420, radius: 180, color: "#101018", intensity: 0.7, kind: "darkness", expectedUpdatedAt: await revision() });
  const token = await api<Token>(page, "POST", `/api/v1/scenes/${created.id}/tokens`, { name: "Canvas scout", x: 500, y: 350, ownerUserIds: ["usr_demo_gm"], expectedUpdatedAt: await revision() });
  const scene = await api<Scene>(page, "GET", `/api/v1/scenes/${created.id}`);
  expect(Boolean(scene.backgroundAssetId)).toBe(withMap);
  expect(scene).toMatchObject({ width: 1020, height });
  expect(scene.lights).toHaveLength(2);
  return { scene, token };
}

async function openScene(page: Page, scene: Scene): Promise<Locator> {
  await page.reload();
  await expectEmberTable(page);
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  const tab = page.locator(".scene-tab").filter({ hasText: scene.name });
  await expect(tab).toBeVisible();
  await tab.click();
  const showScene = page.getByRole("button", { name: "Show scene", exact: true });
  if (await showScene.isVisible()) await showScene.click();
  const board = page.getByRole("group", { name: `${scene.name} interactive battle map`, exact: true });
  await expect(board).toBeVisible();
  if (scene.backgroundAssetId) {
    await expect.poll(() => board.locator(".scene-map").evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(1020);
  }
  return board;
}

/** Canvas placement against the visible part of the board, all in board-local CSS pixels. */
function canvasState(board: Locator) {
  return board.evaluate((element) => {
    const canvas = element.querySelector<HTMLCanvasElement>(".board-map-canvas");
    const viewport = element.closest(".scene-viewport")!.getBoundingClientRect();
    // The board's children are laid out inside its border.
    const outer = element.getBoundingClientRect();
    const bounds = { left: outer.left + element.clientLeft, top: outer.top + element.clientTop, width: outer.width - 2 * element.clientLeft, height: outer.height - 2 * element.clientTop };
    const visible = {
      left: Math.max(0, viewport.left - bounds.left), top: Math.max(0, viewport.top - bounds.top),
      right: Math.min(bounds.width, viewport.right - bounds.left), bottom: Math.min(bounds.height, viewport.bottom - bounds.top),
    };
    if (!canvas) return null;
    const left = parseFloat(canvas.style.left), top = parseFloat(canvas.style.top), width = parseFloat(canvas.style.width), height = parseFloat(canvas.style.height);
    return {
      left, top, width, height, right: left + width, bottom: top + height,
      backingWidth: canvas.width, backingHeight: canvas.height,
      draws: Number(canvas.dataset.drawCount ?? 0),
      visible, board: { width: bounds.width, height: bounds.height }, viewport: { width: viewport.width, height: viewport.height },
      ratio: window.devicePixelRatio,
    };
  });
}

async function expectCanvasCoversView(board: Locator) {
  await expect.poll(async () => {
    const state = (await canvasState(board))!;
    return state.left <= state.visible.left + 0.5 && state.top <= state.visible.top + 0.5 && state.right >= state.visible.right - 0.5 && state.bottom >= state.visible.bottom - 0.5;
  }, { message: "the canvas should cover the visible part of the board" }).toBe(true);
}

/** The same settled state for either renderer: vision loaded, the token selected, the pointer out of the way. */
async function settledScreenshot(page: Page, board: Locator): Promise<Buffer> {
  await board.locator("button.token").click();
  await expect(board.locator("button.token.selected")).toHaveCount(1);
  await expect(board.locator(".lighting-layer")).toBeVisible();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
  return page.locator(".scene-viewport").screenshot();
}

/** Mean absolute difference per colour channel between two screenshots of the same size. */
async function meanPixelDifference(page: Page, first: Buffer, second: Buffer): Promise<number> {
  return page.evaluate(async ([a, b]) => {
    const pixels = async (base64: string) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    };
    const [left, right] = await Promise.all([pixels(a!), pixels(b!)]);
    if (left.length !== right.length) return Number.POSITIVE_INFINITY;
    let total = 0;
    for (let index = 0; index < left.length; index += 4) total += Math.abs(left[index]! - right[index]!) + Math.abs(left[index + 1]! - right[index + 1]!) + Math.abs(left[index + 2]! - right[index + 2]!);
    return total / (left.length / 4) / 3;
  }, [first.toString("base64"), second.toString("base64")]);
}

test("the canvas renderer draws the same board as the DOM renderer and keeps the elements other code reads", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  const { scene } = await createMapScene(page);
  let board = await openScene(page, scene);

  await expect(board).toHaveAttribute("data-map-renderer", "canvas");
  await expect(board.locator("canvas.board-map-canvas")).toHaveCount(1);
  await expect(board.locator("canvas")).toHaveCount(1);
  await expect.poll(async () => (await canvasState(board))!.draws).toBeGreaterThan(0);
  // The map image and the light elements stay in the document; the canvas replaces only their pixels.
  await expect(board.locator("img.scene-map")).toBeVisible();
  await expect(board.locator(".light-source")).toHaveCount(2);
  await expect(board.locator(".light-source.darkness")).toHaveCount(1);
  await expect(board.locator(".light-source").first()).toBeHidden();

  await expect(board.locator("button.token")).toHaveCount(1);
  expect(await board.locator("canvas.board-map-canvas").evaluate((canvas) => getComputedStyle(canvas).pointerEvents)).toBe("none");

  // The AI board capture snapshots the DOM: for its duration the original elements show and the canvas is left out.
  const duringCapture = await board.evaluate((element) => {
    const board = element as HTMLElement;
    board.dataset.boardCapture = "true";
    const styles = {
      mapClip: getComputedStyle(board.querySelector(".scene-map")!).clipPath,
      lightDisplay: getComputedStyle(board.querySelector(".light-source")!).display,
      canvasDisplay: getComputedStyle(board.querySelector(".board-map-canvas")!).display,
    };
    delete board.dataset.boardCapture;
    return styles;
  });
  expect(duringCapture).toEqual({ mapClip: "none", lightDisplay: "block", canvasDisplay: "none" });

  // Both screenshots follow the same steps: reopen the scene, select the token, wait for vision.
  board = await openScene(page, scene);
  const canvasShot = await settledScreenshot(page, board);
  await expect(board.locator(".lighting-layer .light-polygon").first()).toHaveCSS("filter", /url\(.+\).*saturate\(/);

  // Same scene, same view, original DOM renderer.
  await page.evaluate(() => window.localStorage.setItem("otte:boardRenderer", "dom"));
  board = await openScene(page, scene);
  await expect(board).toHaveAttribute("data-map-renderer", "dom");
  await expect(board.locator("canvas")).toHaveCount(0);
  await expect(board.locator(".light-source").first()).toBeVisible();
  const mapStyle = await board.locator("img.scene-map").evaluate((image) => ({ opacity: getComputedStyle(image).opacity, clipPath: getComputedStyle(image).clipPath }));
  expect(mapStyle).toEqual({ opacity: "0.88", clipPath: "none" });
  const domShot = await settledScreenshot(page, board);

  // Blank boards would also match each other, so first check that the map is really in the picture.
  await board.evaluate((element) => { (element.querySelector(".scene-map") as HTMLElement).style.visibility = "hidden"; });
  const withoutMap = await page.locator(".scene-viewport").screenshot();
  await board.evaluate((element) => { (element.querySelector(".scene-map") as HTMLElement).style.visibility = ""; });
  expect(await meanPixelDifference(page, domShot, withoutMap), "the map should make a visible difference").toBeGreaterThan(8);
  // Not pixel-identical: the canvas glows sit under the grid overlay's tint rather than over it, and image scaling
  // rounds differently. Measured at about 1 level in 255; a misplaced or mis-scaled map measures 4 or more.
  expect(await meanPixelDifference(page, canvasShot, domShot), "canvas and DOM renderers should draw the same board").toBeLessThan(1.6);
  await page.evaluate(() => window.localStorage.removeItem("otte:boardRenderer"));
});

test("a prepared map and the worker fallback keep the same colours and lights across zooms", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Compares Chromium's worker and main-thread canvas filters");
  test.setTimeout(120_000);
  await login(page);
  const { scene } = await createMapScene(page);

  // Install before either reload. The demo can also launch workers, so wait
  // for the uploaded map's filtered bitmap before requesting its first redraw.
  await page.addInitScript(({ width, height }) => {
    window.Worker = new Proxy(window.Worker, {
      construct(target, args) {
        const mapColor = args[1]?.name === "map-color" || String(args[0]).includes("board-color.worker");
        if (mapColor && sessionStorage.getItem("test:deny-map-color")) {
          document.documentElement.dataset.mapColorProbe = "denied";
          throw new DOMException("Map worker blocked for this test", "SecurityError");
        }
        const worker = Reflect.construct(target, args) as Worker;
        if (mapColor) worker.addEventListener("message", ({ data }) => {
          if (data?.filter && data.bitmap?.width === width && data.bitmap.height === height) {
            document.documentElement.dataset.mapColorProbe = "ready";
          }
        });
        return worker;
      },
    });
  }, { width: scene.width, height: scene.height });

  const capture = async (prepared: boolean) => {
    const board = await openScene(page, scene);
    const canvas = board.locator("canvas.board-map-canvas");
    await expect(board).toHaveAttribute("data-map-renderer", "canvas");
    await board.locator("img.scene-map").evaluate((image) => (image as HTMLImageElement).decode());
    await expect(page.locator("html")).toHaveAttribute("data-map-color-probe", prepared ? "ready" : "denied", { timeout: 20_000 });
    await expect(board.locator(".lighting-layer .light-polygon").first()).toBeVisible();
    const reset = page.getByRole("button", { name: /^Reset battle map zoom from / });
    await reset.click();
    await expect(reset).toHaveAccessibleName("Reset battle map zoom from 100%");
    const shots = new Map<number, Buffer>();
    for (const zoom of [125, 150]) {
      const before = (await canvasState(board))!;
      await page.getByRole("button", { name: "Zoom battle map in", exact: true }).click();
      await expect(reset).toHaveAccessibleName(`Reset battle map zoom from ${zoom}%`);
      await page.mouse.move(0, 0);
      const viewport = page.locator(".scene-viewport");
      await viewport.evaluate((view) => view.scrollTo({
        left: (view.scrollWidth - view.clientWidth) / 2, top: (view.scrollHeight - view.clientHeight) / 2, behavior: "instant",
      }));
      // A stretched copy of the previous frame is visible while zooming.
      await expect.poll(async () => {
        const state = (await canvasState(board))!;
        return state.draws > before.draws && state.board.width > before.board.width &&
          Math.abs(state.backingWidth - Math.round(state.width * state.ratio)) <= 1 &&
          Math.abs(state.backingHeight - Math.round(state.height * state.ratio)) <= 1;
      }, { message: `full-resolution redraw at ${zoom}%` }).toBe(true);
      await expectCanvasCoversView(board);
      await expect(canvas).toHaveAttribute("data-draws-lights");
      if (prepared) await expect(canvas).toHaveAttribute("data-prepared-map");
      else await expect(canvas).not.toHaveAttribute("data-prepared-map");
      // Compare the map and its lights. A selected piece and its controls may differ.
      shots.set(zoom, await viewport.screenshot({ animations: "disabled", style: ".token, .scene-canvas-tools, .toolbar { visibility: hidden !important; }" }));
    }
    return shots;
  };

  const prepared = await capture(true);
  await page.evaluate(() => sessionStorage.setItem("test:deny-map-color", "1"));
  const fallback = await capture(false);
  for (const [zoom, shot] of prepared) {
    expect(await meanPixelDifference(page, shot, fallback.get(zoom)!), `map and lights at ${zoom}%`).toBeLessThan(1);
  }
});

test("lights blend against the board background on mapless and letterboxed boards", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  const { scene } = await createMapScene(page, { height: 1000, withMap: false });
  const expectBlendedGlows = async (board: Locator) => {
    await expect(board).toHaveAttribute("data-map-renderer", "canvas");
    await expect.poll(async () => (await canvasState(board))!.draws).toBeGreaterThan(0);
    const light = board.locator(".light-source.light");
    const darkness = board.locator(".light-source.darkness");
    await expect(light).toBeVisible();
    await expect(light).toHaveCSS("mix-blend-mode", "screen");
    await expect(darkness).toBeVisible();
    await expect(darkness).toHaveCSS("mix-blend-mode", "multiply");
  };

  const mapless = await openScene(page, scene);
  await expect(mapless.locator(".scene-map")).toHaveCount(0);
  await expectBlendedGlows(mapless);

  await uploadMap(page, scene);
  const updated = await api<Scene>(page, "GET", `/api/v1/scenes/${scene.id}`);
  expect(updated).toMatchObject({ width: 1020, height: 1000 });
  const letterboxed = await openScene(page, updated);
  await expect(letterboxed.locator(".scene-map")).toHaveCSS("clip-path", "inset(100%)");
  await expectBlendedGlows(letterboxed);
});

async function expectPieceCentered(piece: Locator) {
  await expect.poll(() => piece.evaluate(node => {
    const view = node.closest(".scene-viewport")!;
    const box = view.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    return Math.max(
      Math.abs(rect.left + rect.width / 2 - box.left - view.clientWidth / 2),
      Math.abs(rect.top + rect.height / 2 - box.top - view.clientHeight / 2),
    );
  })).toBeLessThan(2);
}

async function selectZoomedScout(page: Page) {
  await login(page);
  const { scene } = await createMapScene(page);
  const board = await openScene(page, scene);
  const piece = board.getByRole("button", { name: /token Canvas scout$/ });
  await page.getByRole("button", { name: /^Reset battle map zoom from / }).click();
  const zoomIn = page.getByRole("button", { name: "Zoom battle map in", exact: true });
  for (let step = 0; step < 4; step += 1) await zoomIn.click();
  await piece.click();
  await expect(piece).toHaveAttribute("aria-pressed", "true");
  // Selection schedules a camera update for the next frame.
  await expectPieceCentered(piece);
  return { board, piece, scene };
}

test("move feedback stays in reach without displacing a zoomed map", async ({ page }) => {
  const { board, piece, scene } = await selectZoomedScout(page);
  const camera = () => board.evaluate(node => {
    const viewport = node.closest(".scene-viewport")!;
    return { scroll: viewport.scrollTop, top: node.getBoundingClientRect().top };
  });
  const start = await camera();
  expect(start.scroll).toBeGreaterThan(100);
  const path = `/api/v1/scenes/${scene.id}/tokens/move`;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await routeOnce(page, `**${path}`, async route => {
    await pending;
    await route.abort("failed");
  });

  const notice = page.locator(".scene-action-failure");
  try {
    await piece.press("ArrowRight");
    await expect(notice).toHaveAttribute("role", "status");
    // Check both the scroll offset and the picture. Some browsers compensate
    // for inserted rows by scrolling and others move the picture instead.
    await expect(notice).toBeInViewport({ ratio: 1 });
    expect(await camera()).toEqual(start);
  } finally {
    release();
  }
  await expect(notice).toHaveAttribute("role", "alert");
  expect(await camera()).toEqual(start);
  await board.evaluate(node => {
    const view = node.closest(".scene-viewport")!;
    view.scrollTo({ left: view.scrollWidth, top: view.scrollHeight, behavior: "instant" });
  });
  await expect(notice).toBeInViewport({ ratio: 1 });
  const moved = page.waitForResponse(response => response.request().method() === "POST"
    && new URL(response.url()).pathname === path);
  await notice.getByRole("button", { name: "Retry" }).click();
  expect((await moved).ok()).toBe(true);
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: /^Canvas scout moved$/ }).first()).toBeAttached();
  await expect(piece).toBeFocused();
});

test("retry respects a newer token move from the table", async ({ page }) => {
  await login(page);
  const { scene, token } = await createMapScene(page);
  const board = await openScene(page, scene);
  const piece = board.getByRole("button", { name: /token Canvas scout$/ });
  const path = `/api/v1/scenes/${scene.id}/tokens/move`;
  const x = () => piece.evaluate(element => parseFloat(element.style.left));
  const original = await x();
  const attempts: number[] = [];
  await page.route(`**${path}`, route => {
    attempts.push(route.request().postDataJSON().changes[0].x);
    return attempts.length === 1 ? route.abort("failed") : route.continue();
  });
  await piece.press("ArrowRight");
  const alert = page.locator('.scene-action-failure[role="alert"]');
  await expect(alert).toBeVisible();
  expect(await x()).toBe(original);

  // A second client moves left while the first still offers Retry.
  const other = { tokenId: token.id, expectedUpdatedAt: token.updatedAt, x: token.x - 100, y: token.y };
  await api(page, "POST", path, { expectedSceneUpdatedAt: scene.updatedAt, changes: [other] });
  await expect.poll(x).toBeLessThan(original);
  const confirmed = await x();
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(alert).toContainText("A token changed");
  expect(attempts).toHaveLength(1);
  expect(await x()).toBe(confirmed);

  // A fresh step starts at the confirmed position and still works.
  await alert.getByRole("button", { name: "Dismiss" }).click();
  await expect(piece).toBeFocused();
  const saved = page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === "POST");
  await page.keyboard.press("ArrowRight");
  expect((await saved).ok()).toBe(true);
  expect(attempts).toEqual([token.x + 50, other.x + 50]);
  expect(await x()).toBeGreaterThan(confirmed);
  expect(await x()).toBeLessThan(original);
});

test("keyboard steps keep a centered token in view and follow it near the edge", async ({ page }) => {
  const { board, piece, scene } = await selectZoomedScout(page);
  const place = (fraction: number) => piece.evaluate((element, position) => {
    const view = element.closest(".scene-viewport")!;
    const rect = element.getBoundingClientRect();
    const box = view.getBoundingClientRect();
    view.scrollBy({
      left: rect.left + rect.width / 2 - box.left - box.width * position,
      top: rect.top + rect.height / 2 - box.top - box.height / 2, behavior: "instant"
    });
  }, fraction);
  const view = () => piece.evaluate(element => {
    const scroller = element.closest(".scene-viewport")!;
    const rect = element.getBoundingClientRect();
    const box = scroller.getBoundingClientRect();
    return { left: scroller.scrollLeft, fraction: (rect.left + rect.width / 2 - box.left) / box.width };
  });
  const stepRight = async () => {
    const moved = page.waitForResponse(response => response.request().method() === "POST"
      && new URL(response.url()).pathname === `/api/v1/scenes/${scene.id}/tokens/move`);
    await piece.press("ArrowRight");
    expect((await moved).ok()).toBe(true);
    await expect(page.getByRole("status").filter({ hasText: /^Canvas scout moved$/ }).first()).toBeAttached();
    // Camera follow is scheduled for the frame after the server confirms a move.
    await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await waitForTokenGlide(piece);
  };

  await place(0.5);
  const start = await view();
  expect(start.fraction).toBeCloseTo(0.5, 1);
  await stepRight();
  const middle = await view();
  expect(middle.left).toBe(start.left);
  expect(middle.fraction).toBeGreaterThan(start.fraction);

  await place(0.8);
  expect((await view()).fraction).toBeCloseTo(0.8, 1);
  await stepRight();
  await expectPieceCentered(piece);
  if (await board.getAttribute("data-map-renderer") === "dom") {
    // Browsers without canvas filters use the image at full board size.
    const image = board.locator("img.scene-map");
    await expect(image).toBeInViewport();
    await expect(image).toHaveCSS("clip-path", "none");
    expect(await image.evaluate(node => {
      const surface = node.closest(".scene-board")!;
      return node.clientWidth === surface.clientWidth && node.clientHeight === surface.clientHeight;
    })).toBe(true);
  } else {
    await expectCanvasCoversView(board);
  }
});

test("one centered high-zoom wheel step keeps the anchor and redraws the map once", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await page.setViewportSize({ width: 1920, height: 1200 });
  const { scene } = await createMapScene(page);
  const board = await openScene(page, scene);
  await expect(board.locator(".board-map-canvas")).toHaveAttribute("data-draws-lights");
  const reset = page.getByRole("button", { name: /^Reset battle map zoom from / });
  await reset.click();
  await expect(reset).toHaveAccessibleName("Reset battle map zoom from 100%");
  const zoomIn = page.getByRole("button", { name: "Zoom battle map in", exact: true });
  for (let step = 0; step < 15; step += 1) await zoomIn.click();
  await expect(reset).toHaveAccessibleName("Reset battle map zoom from 475%");
  await (await board.elementHandle())!.waitForElementState("stable");

  // Force a fresh window around the centre, independent of the last toolbar
  // click's stretch or the initial token selection.
  const viewport = page.locator(".scene-viewport");
  await viewport.evaluate((view) => view.scrollTo({ left: 0, top: 0, behavior: "instant" }));
  await expectCanvasCoversView(board);
  const corner = (await canvasState(board))!;
  const pointer = await viewport.evaluate((view) => {
    const rect = view.getBoundingClientRect();
    const map = view.querySelector(".scene-board")!.getBoundingClientRect();
    const x = Math.round(rect.left + rect.width / 2), y = Math.round(rect.top + rect.height / 2);
    view.scrollBy({ left: map.left + map.width / 2 - x, top: map.top + map.height / 2 - y, behavior: "instant" });
    return { x, y };
  });
  await page.mouse.move(pointer.x, pointer.y);
  await expect.poll(async () => (await canvasState(board))!.draws).toBeGreaterThan(corner.draws);
  await expectCanvasCoversView(board);
  const before = (await canvasState(board))!;
  const start = (await board.boundingBox())!;
  const u = (pointer.x - start.x) / start.width, v = (pointer.y - start.y) / start.height;
  expect(Math.abs(u - 0.5) * start.width).toBeLessThanOrEqual(1);
  expect(Math.abs(v - 0.5) * start.height).toBeLessThanOrEqual(1);

  // At this scale the anchor moves farther than the canvas margin. A draw
  // at the old scroll position would need a second one after anchoring.
  await page.mouse.wheel(0, -160);
  await expect.poll(async () => {
    const state = (await canvasState(board))!;
    return state.board.width > before.board.width && state.draws > before.draws &&
      Math.abs(state.width - state.viewport.width - 2 * canvasMargin) <= 2;
  }, { message: "full redraw after the wheel step" }).toBe(true);
  await expectCanvasCoversView(board);
  const end = (await board.boundingBox())!;
  expect((end.width - start.width) * u).toBeGreaterThan(canvasMargin);
  expect(Math.abs(end.x + u * end.width - pointer.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(end.y + v * end.height - pointer.y)).toBeLessThanOrEqual(2);
  expect((await canvasState(board))!.draws - before.draws).toBe(1);
});

test("the canvas stays the size of the view while zooming and panning, and token moves do not redraw it", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  const { scene, token } = await createMapScene(page);
  const board = await openScene(page, scene);
  await expect(board).toHaveAttribute("data-map-renderer", "canvas");
  await expectCanvasCoversView(board);

  // Zoom far in: the board grows well past the view, the canvas does not.
  const zoomIn = page.getByRole("button", { name: "Zoom battle map in", exact: true });
  for (let step = 0; step < 8 && await zoomIn.isEnabled(); step += 1) await zoomIn.click();
  await expectCanvasCoversView(board);
  await expect.poll(async () => {
    const state = (await canvasState(board))!;
    // Once the zoom settles the canvas is redrawn at its displayed size.
    return Math.abs(state.backingWidth - Math.round(state.width * state.ratio)) <= 1 && Math.abs(state.backingHeight - Math.round(state.height * state.ratio)) <= 1;
  }, { message: "the canvas should be redrawn at the new zoom" }).toBe(true);
  const zoomed = (await canvasState(board))!;
  expect(zoomed.board.width).toBeGreaterThan(zoomed.viewport.width * 1.5);
  expect(zoomed.width).toBeLessThanOrEqual(zoomed.viewport.width + 2 * canvasMargin + 2);
  expect(zoomed.height).toBeLessThanOrEqual(zoomed.viewport.height + 2 * canvasMargin + 2);
  expect(zoomed.width).toBeLessThan(zoomed.board.width);

  // Pan to the far corner: the canvas moves with the view.
  await page.locator(".scene-viewport").evaluate((element) => element.scrollTo({ left: element.scrollWidth, top: element.scrollHeight, behavior: "instant" }));
  await expectCanvasCoversView(board);
  const panned = (await canvasState(board))!;
  expect(panned.draws).toBeGreaterThan(zoomed.draws);
  expect(panned.left).toBeGreaterThan(zoomed.left);
  expect(panned.right).toBeLessThanOrEqual(panned.board.width + 1);
  expect(panned.bottom).toBeLessThanOrEqual(panned.board.height + 1);

  // Moving a token changes the scene but not the map or its lights, so the canvas is left alone.
  const piece = board.getByRole("button", { name: /token Canvas scout$/ });
  await piece.evaluate((element) => element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }));
  await expectCanvasCoversView(board);
  await page.waitForTimeout(400);
  const before = (await canvasState(board))!;
  await piece.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await api<{ tokens: Token[] }>(page, "GET", `/api/v1/campaigns/${campaignId}/snapshot?sceneId=${scene.id}`)).tokens.find((entry) => entry.id === token.id)?.x).toBeGreaterThan(token.x);
  await page.waitForTimeout(400);
  const after = (await canvasState(board))!;
  expect(after.draws).toBe(before.draws);
});

test("fading manual fog never renders tokens outside the player's visible area", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await login(page);
  const originallyActive = (await api<Scene[]>(page, "GET", `/api/v1/campaigns/${campaignId}/scenes`)).find((scene) => scene.active);
  const { scene } = await createMapScene(page);
  const sceneUrl = `/api/v1/scenes/${scene.id}`;
  const revision = async () => (await api<Scene>(page, "GET", sceneUrl)).updatedAt;
  await api(page, "POST", `${sceneUrl}/tokens`, { name: "Fog boundary witness", x: 440, y: 350, expectedUpdatedAt: await revision() });
  await api(page, "POST", `${sceneUrl}/fog`, { x: 300, y: 375, radius: 215, mode: "reveal", expectedUpdatedAt: await revision() });
  const context = await browser.newContext({ baseURL: webBaseUrl, reducedMotion: "no-preference", extraHTTPHeaders: { Origin: webBaseUrl } });
  try {
    await api(page, "PATCH", sceneUrl, { active: true, expectedUpdatedAt: await revision() });
    const player = await context.newPage();
    await player.goto("/");
    await player.evaluate(async (apiOrigin) => {
      const response = await fetch(`${apiOrigin}/api/v1/auth/login`, {
        method: "POST", credentials: "include", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "player@example.test" })
      });
      if (!response.ok) throw new Error(await response.text());
      const login = await response.json() as { user: { id: string } };
      localStorage.setItem("otte:userId", login.user.id);
      localStorage.setItem("otte:sessionTransport", "cookie");
    }, apiBaseUrl);
    await player.reload();

    const board = player.getByRole("group", { name: `${scene.name} interactive battle map`, exact: true });
    const witness = board.getByRole("button", { name: /token Fog boundary witness$/ });
    const outside = board.getByRole("button", { name: /token Canvas scout$/ });
    await expect(witness).toBeVisible({ timeout: 20_000 });
    await expect(board.locator('.vision-mask-layer[data-visibility-mode="fog"]')).toHaveCount(1);
    await expect(outside).toHaveCount(0);
    await player.evaluate(() => {
      let visibleDuringFade: string[] | undefined;
      Object.defineProperty(window, "visibleDuringFade", { get: () => visibleDuringFade });
      const observer = new MutationObserver(() => {
        if (!document.querySelector(".vision-mask-layer .fog-shade-transition")) return;
        visibleDuringFade = Array.from(document.querySelectorAll('.token[aria-label]'), (token) => token.getAttribute("aria-label")!);
        observer.disconnect();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
    await api(page, "POST", `${sceneUrl}/fog`, { x: 465, y: 375, radius: 55, mode: "hide", expectedUpdatedAt: await revision() });
    await expect(witness).toHaveCount(0);
    await expect(outside).toHaveCount(0);
    await expect.poll(() => player.evaluate(() => Reflect.get(window, "visibleDuringFade"))).toEqual([]);
    await expect(board.locator(".fog-shade-transition")).toHaveCount(0);
  } finally {
    await context.close();
    if (originallyActive) {
      const previousUrl = `/api/v1/scenes/${originallyActive.id}`;
      const previous = await api<Scene>(page, "GET", previousUrl);
      await api(page, "PATCH", previousUrl, { active: true, expectedUpdatedAt: previous.updatedAt });
    }
  }
});

test("a selected door can be locked and unlocked on the board", async ({ page }) => {
  await login(page);
  const { scene } = await createMapScene(page);
  const path = `/api/v1/scenes/${scene.id}`;
  await api(page, "POST", path + "/walls", { kind: "door", open: true, x1: 290, y1: 220, x2: 400, y2: 220, expectedUpdatedAt: scene.updatedAt });
  const board = await openScene(page, scene);
  const handle = board.getByRole("button", { name: "Select door", exact: true });
  await expect(board.locator(".door-glyph.open")).toHaveCount(1);
  await handle.click();
  await board.getByRole("button", { name: "Lock door", exact: true }).click();
  await expect(board.locator(".door-glyph.locked")).toHaveCount(1);
  await handle.dblclick();
  await expect(board.locator(".door-glyph.locked")).toHaveCount(1);
  await board.getByRole("button", { name: "Unlock door", exact: true }).click();
  await expect(board.locator(".door-glyph.closed")).toHaveCount(1);
  await handle.dblclick();
  await expect(board.locator(".door-glyph.open")).toHaveCount(1);
});

test("animated lights reuse their canvas during small pans and are edited on the board", async ({ page }) => {
  await login(page);
  const { scene } = await createMapScene(page);
  const board = await openScene(page, scene);
  await board.getByRole("button", { name: "Select light", exact: true }).first().click();
  const picker = board.getByRole("combobox", { name: "Light animation", exact: true });
  await expect(picker).toHaveValue("none");
  await picker.selectOption("pulse");
  await expect(picker).toHaveValue("pulse");
  const canvas = board.locator("canvas.board-light-animation");
  await expect(canvas).toBeVisible();
  const zoom = page.getByRole("button", { name: "Zoom battle map in", exact: true });
  for (let index = 0; index < 5; index += 1) await zoom.click();
  const pan = await canvas.evaluate(async (canvas) => {
    const viewport = canvas.closest<HTMLElement>(".scene-viewport")!;
    const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    viewport.scrollLeft = Math.min(60, Math.floor((viewport.scrollWidth - viewport.clientWidth) / 2));
    await nextFrame();
    await nextFrame();
    const before = viewport.scrollLeft;
    let canvasChanges = 0;
    const observer = new MutationObserver((entries) => { canvasChanges += entries.length; });
    observer.observe(canvas, { attributes: true, attributeFilter: ["width", "height", "style"] });
    for (let step = 0; step < 8; step += 1) {
      viewport.scrollLeft += 2;
      await nextFrame();
    }
    observer.disconnect();
    return { distance: viewport.scrollLeft - before, canvasChanges };
  });
  expect(pan.distance).toBeGreaterThan(0);
  expect(pan.canvasChanges).toBe(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(canvas).toBeHidden();
});


for (const touch of [false, true]) test.describe(touch ? "touch light controls" : "pointer light controls", () => {
  test.use({ hasTouch: touch });
  test("light and token on the same point remain independently selectable", async ({ page }) => {
    await login(page);
    const { scene, token } = await createMapScene(page, { withMap: false });
    await api(page, "POST", `/api/v1/scenes/${scene.id}/lights`, {
      x: token.x + token.width / 2, y: token.y + token.height / 2, radius: 125,
      color: "#ffb335", intensity: 0.7, expectedUpdatedAt: scene.updatedAt,
    });
    const board = await openScene(page, scene);
    if (touch) await page.setViewportSize({ width: 390, height: 844 });
    const handles = board.getByRole("button", { name: "Select light", exact: true });
    await expect(handles).toHaveCount(3);
    const piece = board.getByRole("button", { name: /token Canvas scout$/ });
    const layers = page.locator(".map-layer-dock-toggle");
    const openLayers = async () => {
      if (await layers.getAttribute("aria-expanded") !== "true") await layers.click();
    };
    const activate = (control: Locator) => touch ? control.tap() : control.click();
    for (const zoom of [false, true]) {
      if (zoom) {
        await openLayers();
        await page.getByRole("button", { name: "Zoom battle map in", exact: true }).click();
        if (await layers.getAttribute("aria-expanded") === "true") await layers.click();
      }
      const light = handles.last();
      // A resize or zoom can shift both controls between Playwright calls.
      // Measure their centers in the same layout frame.
      const marker = await light.evaluate((button, id) => {
        const piece = button.closest(".scene-board")?.querySelector(`button[data-token-id="${CSS.escape(id)}"]`);
        if (!piece) throw new Error("The light's overlapping token is missing");
        const a = button.getBoundingClientRect();
        const b = piece.getBoundingClientRect();
        return {
          width: a.width, height: a.height, dot: getComputedStyle(button, "::before").width,
          dx: a.x + a.width / 2 - b.x - b.width / 2,
          dy: a.y + a.height / 2 - b.y - b.height / 2,
        };
      }, token.id);
      expect(marker.width).toBeGreaterThanOrEqual(touch ? 44 : 36);
      expect(marker.height).toBe(marker.width);
      expect(marker.dot).toBe("16px");
      expect(Math.abs(marker.dx)).toBeLessThan(1);
      expect(Math.abs(marker.dy)).toBeLessThan(1);
      await activate(handles.first());
      await expect(handles.first()).toHaveClass(/selected/);
      await activate(piece);
      await expect(piece).toHaveAttribute("aria-pressed", "true");
      await openLayers();
      const picker = page.getByRole("combobox", { name: "Choose light", exact: true });
      await picker.selectOption({ index: 3 });
      await expect(light).toHaveClass(/selected/);
      await expect(piece).toHaveAttribute("aria-pressed", "false");
      await handles.first().press("Enter");
      await expect(handles.first()).toHaveClass(/selected/);
      await light.press("Enter");
      await expect(light).toHaveClass(/selected/);
    }
    if (touch) {
      // Opening the inspector can move the token between pointerup and the
      // compatibility click. Replay that click on the light now under the tap.
      const retargeted = await handles.last().evaluateHandle(light => {
        const result = { fired: false };
        window.addEventListener("click", event => {
          event.preventDefault();
          event.stopImmediatePropagation();
          result.fired = true;
          light.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
        }, { once: true, capture: true });
        return result;
      });
      await piece.tap();
      await expect.poll(() => retargeted.evaluate(result => result.fired)).toBe(true);
      await expect(piece).toHaveAttribute("aria-pressed", "true");
      await handles.first().tap();
      await expect(handles.first()).toHaveClass(/selected/);
    }
  });
});
