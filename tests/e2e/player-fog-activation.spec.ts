import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { openTable, placeSceneToken, test } from "./active-scene-fixture.js";
import { tableApi } from "./table-seats.js";

for (const delegated of [false, true]) test(
  "a player receives a new active map and its fog together during a slow scene switch" + (delegated ? " with delegated access to the old map" : ""),
  async ({ page, request, activeTestScene }) => {
  const campaign = tableApi + "/campaigns/" + activeTestScene.campaignId;
  const headers = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": crypto.randomUUID() });
  const revision = async (url: string): Promise<string> => {
    const result = await request.get(url, { headers: headers() });
    await expect(result).toBeOK();
    return (await result.json()).updatedAt;
  };
  const patch = async (url: string, change: Partial<Scene>) => {
    const result = await request.patch(url, { headers: headers(), data: { ...change, expectedUpdatedAt: await revision(url) } });
    await expect(result).toBeOK();
  };
  // Both maps use the same art. A missing mask would expose an already decoded image.
  const upload = await request.post(campaign + "/assets/upload", {
    headers: { ...headers(), "content-type": "image/png", "x-asset-name": "fog-switch.png" },
    data: readFileSync("tests/e2e/fixtures/offset-grid.png"),
  });
  await expect(upload).toBeOK();
  const backgroundAssetId = (await upload.json()).asset.id;
  const previous = tableApi + "/scenes/" + activeTestScene.id;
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
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  try {
    const inside = await placeSceneToken(request, next.id, { name: "Guide", x: 150 });
    const outside = await placeSceneToken(request, next.id, { name: "Lookout", x: 550 });
    const board = await openTable(page, activeTestScene.name, true);
    await board.locator("img.scene-map").evaluate((image: HTMLImageElement) => image.decode());
    await expect(board.locator(".vision-mask-layer")).toHaveCount(0);
    await expect(board.locator("[data-token-id]")).toHaveCount(2);
    // Catch even a single unmasked render before a corrective vision request.
    const watch = await page.evaluateHandle(({ destination, allowed }) => {
      const leaks = new Set<string>();
      const observer = new MutationObserver(() => {
        const board = document.querySelector('.scene-board[data-scene-id="' + destination + '"]');
        if (!board) return;
        if (!board.querySelector(".vision-mask-layer > .vision-dim")) leaks.add("missing fog");
        if (board.querySelector('[data-token-id]:not([data-token-id="' + allowed + '"])')) leaks.add("unexpected token");
      });
      observer.observe(document.body, { subtree: true, childList: true, attributeFilter: ["data-scene-id", "data-token-id"] });
      return () => { observer.disconnect(); return [...leaks]; };
    }, { destination: next.id, allowed: inside.id });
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
