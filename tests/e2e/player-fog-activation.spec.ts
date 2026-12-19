import { readFileSync } from "node:fs";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { openTable, placeSceneToken, test } from "./active-scene-fixture.js";
import { tableApi } from "./table-seats.js";

function mapSetup(request: APIRequestContext, activeTestScene: Scene) {
  const campaign = tableApi + "/campaigns/" + activeTestScene.campaignId;
  const previous = tableApi + "/scenes/" + activeTestScene.id;
  const headers = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": crypto.randomUUID() });
  const revision = async (url: string): Promise<string> => {
    const result = await request.get(url, { headers: headers() });
    await expect(result).toBeOK();
    return (await result.json()).updatedAt;
  };
  const patch = async (url: string, change: Partial<Scene>) => {
    const result = await request.patch(url, { headers: headers(), data: { ...change, expectedUpdatedAt: await revision(url) } });
    await expect(result).toBeOK();
    return await result.json() as Scene;
  };
  const upload = async (file: string): Promise<string> => {
    const result = await request.post(campaign + "/assets/upload", {
      headers: { ...headers(), "content-type": "image/png", "x-asset-name": file },
      data: readFileSync("tests/e2e/fixtures/" + file),
    });
    await expect(result).toBeOK();
    return (await result.json()).asset.id;
  };
  return { campaign, previous, headers, revision, patch, upload };
}

function holdRequest() {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  return { held, release };
}

// Catch even a single unmasked render before a corrective vision request.
function watchArrival(page: Page, destination: string, allowed: string, art?: string) {
  return page.evaluateHandle(({ destination, allowed, art }) => {
    const leaks = new Set<string>();
    const observer = new MutationObserver(() => {
      const board = document.querySelector('.scene-board[data-scene-id="' + destination + '"]');
      if (!board || (art && !board.querySelector('img.scene-map[src*="' + art + '"]'))) return;
      if (!board.querySelector(".vision-mask-layer > .vision-dim")) leaks.add("missing fog");
      if (board.querySelector('[data-token-id]:not([data-token-id="' + allowed + '"])')) leaks.add("unexpected token");
    });
    observer.observe(document.body, { subtree: true, childList: true, attributeFilter: ["data-scene-id", "data-token-id", "src"] });
    return () => { observer.disconnect(); return [...leaks]; };
  }, { destination, allowed, art });
}

test("a player receives replacement art and the matching fog on the same active scene", async ({ page, request, activeTestScene }) => {
  const { previous, patch, upload } = mapSetup(request, activeTestScene);
  const known = await upload("offset-grid.png");
  const privateArt = await upload("map-portrait.png");
  await patch(previous, { backgroundAssetId: known });
  // The guide keeps the original image readable even after the background changes.
  const guide = await placeSceneToken(request, activeTestScene.id, { name: "Guide", x: 150, imageAssetId: known });
  await placeSceneToken(request, activeTestScene.id, { name: "Lookout", x: 550 });
  const board = await openTable(page, activeTestScene.name, true);
  const decode = async (id: string) => {
    const map = board.locator('img.scene-map[src*="' + id + '"]');
    await expect(map).toHaveCount(1);
    await map.evaluate((image: HTMLImageElement) => image.decode());
  };
  await decode(known);
  await expect(board.locator("[data-token-id]")).toHaveCount(2);

  // This art was not attached to anything when the player joined.
  await patch(previous, { backgroundAssetId: privateArt });
  await decode(privateArt);
  await expect(board.locator(".vision-mask-layer")).toHaveCount(0);

  const watch = await watchArrival(page, activeTestScene.id, guide.id, known);
  await patch(previous, {
    backgroundAssetId: known,
    fog: [{ id: "entrance", x: 175, y: 275, radius: 90, hidden: false, mode: "reveal" }],
  });
  await decode(known);
  await expect(board.locator(".vision-mask-layer > .vision-dim")).toBeVisible();
  await expect(board.locator("[data-token-id]")).toHaveCount(1);
  await expect(board.locator('[data-token-id="' + guide.id + '"]')).toBeVisible();
  expect(await watch.evaluate(stop => stop())).toEqual([]);
  await watch.dispose();
});

test("a late vision read cannot lift fog from the previous artwork while replacement art loads", async ({ page, request, activeTestScene }) => {
  const { campaign, previous, patch, upload } = mapSetup(request, activeTestScene);
  const original = await upload("offset-grid.png");
  const replacement = await upload("map-portrait.png");
  await patch(previous, {
    backgroundAssetId: original,
    fog: [{ id: "entrance", x: 175, y: 275, radius: 90, hidden: false, mode: "reveal" }],
  });
  const guide = await placeSceneToken(request, activeTestScene.id, { name: "Guide", x: 150 });
  await placeSceneToken(request, activeTestScene.id, { name: "Lookout", x: 550 });
  const board = await openTable(page, activeTestScene.name, true);
  const mask = board.locator(".vision-mask-layer > .vision-dim");
  const pieces = board.locator("[data-token-id]");
  const map = board.locator("img.scene-map");
  await map.evaluate((image: HTMLImageElement) => image.decode());
  await expect(mask).toBeVisible();
  await expect(pieces).toHaveCount(1);
  const watch = await watchArrival(page, activeTestScene.id, guide.id, original);
  const vision = holdRequest();
  const snapshot = holdRequest();
  const visionPath = new URL(previous).pathname + "/vision";
  const snapshotPath = new URL(campaign).pathname + "/snapshot";
  let pending = false;
  try {
    // Let the scoped read reach the host only once the artwork has changed.
    await page.route(url => url.pathname === visionPath, async route => {
      if (route.request().method() !== "GET") return route.continue();
      pending = true;
      await vision.held;
      await route.continue();
    });
    await page.route(url => url.pathname === snapshotPath, async route => {
      if (route.request().method() !== "GET") return route.continue();
      vision.release();
      await snapshot.held;
      await route.continue();
    });
    await patch(previous, { weather: { kind: "snow", intensity: 42 } });
    await expect.poll(() => pending).toBe(true);
    const reply = page.waitForResponse(response => new URL(response.url()).pathname === visionPath && response.request().method() === "GET");
    void reply.catch(() => undefined);
    const changed = await patch(previous, { backgroundAssetId: replacement, fog: [] });
    const projection = await (await reply).json();
    expect(projection).toMatchObject({ sceneId: activeTestScene.id, sceneUpdatedAt: changed.updatedAt, fogActive: false });
    expect(projection.visibleTokens).toHaveLength(2);
    await expect(map).toHaveAttribute("src", new RegExp(original));
    await expect(mask).toBeVisible();
    await expect(pieces).toHaveCount(1);
    snapshot.release();
    await expect(map).toHaveAttribute("src", new RegExp(replacement));
    await expect(mask).toHaveCount(0);
    await expect(pieces).toHaveCount(2);
    expect(await watch.evaluate(stop => stop())).toEqual([]);
  } finally {
    vision.release();
    snapshot.release();
    await page.unrouteAll({ behavior: "wait" });
    await watch.dispose();
  }
});

for (const delegated of [false, true]) test(
  "a player receives a new active map and its fog together during a slow scene switch" + (delegated ? " with delegated access to the old map" : ""),
  async ({ page, request, activeTestScene }) => {
  const { campaign, previous, headers, revision, patch, upload } = mapSetup(request, activeTestScene);
  // Both maps use the same art. A missing mask would expose an already decoded image.
  const backgroundAssetId = await upload("offset-grid.png");
  await patch(previous, { backgroundAssetId });
  if (delegated) {
    const granted = await request.patch(previous + "/delegations/usr_demo_player", {
      headers: headers(), data: { permissions: ["scene.read"], expectedUpdatedAt: await revision(previous) },
    });
    await expect(granted).toBeOK();
  }
  await placeSceneToken(request, activeTestScene.id, { name: "Gate guard", x: 150 });
  await placeSceneToken(request, activeTestScene.id, { name: "Herald", x: 550 });
  const created = await request.post(campaign + "/scenes", { headers: headers(), data: {
    name: "Fogged vault", width: 800, height: 600, gridSize: 50, backgroundAssetId,
    fog: [{ id: "entrance", x: 175, y: 275, radius: 90, hidden: false, mode: "reveal" }],
    expectedUpdatedAt: await revision(campaign),
  } });
  await expect(created).toBeOK();
  const next: Scene = await created.json();
  const destination = tableApi + "/scenes/" + next.id;
  const { held, release } = holdRequest();
  try {
    const inside = await placeSceneToken(request, next.id, { name: "Guide", x: 150 });
    const outside = await placeSceneToken(request, next.id, { name: "Lookout", x: 550 });
    const board = await openTable(page, activeTestScene.name, true);
    await board.locator("img.scene-map").evaluate((image: HTMLImageElement) => image.decode());
    await expect(board.locator(".vision-mask-layer")).toHaveCount(0);
    await expect(board.locator("[data-token-id]")).toHaveCount(2);
    const watch = await watchArrival(page, next.id, inside.id);
    const waiting = new Map<string, boolean>();
    const snapshotPath = new URL(campaign).pathname + "/snapshot";
    await page.route(url => url.pathname === snapshotPath, async route => {
      if (route.request().method() !== "GET") return route.continue();
      const response = await route.fetch();
      const snapshot: { scenes: Scene[] } = await response.json();
      const active = snapshot.scenes.find(scene => scene.active);
      if (active?.id === next.id) {
        waiting.set(active.name, snapshot.scenes.some(scene => scene.id === activeTestScene.id));
        await held;
      }
      await route.fulfill({ response });
    });
    await patch(destination, { active: true });
    await expect.poll(() => waiting.get(next.name)).toBe(delegated);
    await expect(board).toBeVisible();
    // An ordinary update to the new active map must not reveal it either.
    await patch(destination, { name: "Vault entrance" });
    await expect.poll(() => waiting.get("Vault entrance")).toBe(delegated);
    await expect(board).toBeVisible();
    release();
    const opened = page.locator('.scene-board[data-scene-id="' + next.id + '"]');
    const fog = opened.locator(".vision-mask-layer > .vision-dim");
    await expect(fog).toBeVisible();
    await expect(fog).toHaveCSS("fill", "rgb(0, 0, 0)");
    await expect(fog).toHaveCSS("fill-opacity", "1");
    await expect(opened.locator("[data-token-id]")).toHaveCount(1);
    await expect(opened.locator('[data-token-id="' + inside.id + '"]')).toBeVisible();
    await expect(opened.locator('[data-token-id="' + outside.id + '"]')).toHaveCount(0);
    expect(await watch.evaluate(stop => stop())).toEqual([]);
    await watch.dispose();
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
    await patch(previous, { active: true });
    await expect(await request.delete(destination, { headers: headers(), params: { expectedUpdatedAt: await revision(destination) } })).toBeOK();
  }
});
