import { randomUUID } from "node:crypto";
import { expect, test as base, type APIRequestContext, type Page } from "@playwright/test";
import type { Scene, Token } from "../../packages/core/src/types.js";
import { expectEmberTable, sceneTab } from "./table-seats.js";

const api = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}/api/v1`;
const gm = { "x-user-id": "usr_demo_gm" };
const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });

export async function placeSceneToken(request: APIRequestContext, sceneId: string, value: Partial<Token>): Promise<Token> {
  const base = api + "/scenes/" + sceneId;
  const scene = await request.get(base, { headers: gm });
  expect(scene.ok()).toBe(true);
  const placed = await request.post(base + "/tokens", { headers: mutation(), data: {
    x: 350, y: 250, width: 50, height: 50, ...value, expectedUpdatedAt: (await scene.json()).updatedAt,
  } });
  expect(placed.ok(), await placed.text()).toBe(true);
  return placed.json();
}

/** The GM can still be looking at the previous board after players have arrived. */
export async function selectTestScene(page: Page, scene: Pick<Scene, "id" | "name">) {
  await sceneTab(page, scene.name).click();
  await expect(page.locator(".scene-board")).toHaveAttribute("data-scene-id", scene.id);
}

export async function openTable(page: Page, sceneName: string, player = false) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const login = await page.request.post(api + "/auth/login", { data: { email: player ? "player@example.test" : "gm@example.test" } });
  expect(login.ok(), await login.text()).toBe(true);
  await page.addInitScript((userId: string) => {
    localStorage.setItem("otte:userId", userId);
    localStorage.setItem("otte:sessionTransport", "cookie");
  }, (await login.json()).user.id);
  await page.goto("/");
  await expectEmberTable(page);
  await page.getByRole("button", { name: "Live Table", exact: true }).click();
  const show = page.getByRole("button", { name: "Show scene", exact: true });
  if (await show.isVisible()) await show.click();
  if (!player) await page.locator(".scene-tab").filter({ hasText: sceneName }).click();
  const map = page.getByRole("group", { name: sceneName + " interactive battle map", exact: true });
  // The previous board can still be mounted while the selected scene loads.
  await expect(map).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.session-pulse[data-connection-state="connected"]')).toBeVisible();
  return map;
}

// A GM can inspect any scene. Players can only join the active scene,
// which earlier browser journeys may have changed.
export const test = base.extend<{ activeTestScene: Scene }>({
  activeTestScene: async ({ request }, use) => {
    const campaignUrl = `${api}/campaigns/camp_demo`;
    const scenes = await request.get(`${campaignUrl}/scenes`, { headers: gm });
    expect(scenes.ok()).toBe(true);
    const previous = (await scenes.json() as Scene[]).find((scene) => scene.active);
    const campaign = await request.get(campaignUrl, { headers: gm });
    expect(campaign.ok()).toBe(true);
    const created = await request.post(`${campaignUrl}/scenes`, {
      headers: mutation(),
      data: { name: `Test table ${randomUUID().slice(0, 8)}`, width: 800, height: 600, gridType: "square", gridSize: 50, active: true, expectedUpdatedAt: (await campaign.json()).updatedAt },
    });
    expect(created.ok(), await created.text()).toBe(true);
    const scene = await created.json() as Scene;
    try {
      await use(scene);
    } finally {
      if (previous) {
        const url = `${api}/scenes/${previous.id}`;
        const current = await request.get(url, { headers: gm });
        expect(current.ok()).toBe(true);
        const restored = await request.patch(url, { headers: mutation(), data: { active: true, expectedUpdatedAt: (await current.json()).updatedAt } });
        expect(restored.ok(), await restored.text()).toBe(true);
      }
      const url = `${api}/scenes/${scene.id}`;
      const current = await request.get(url, { headers: gm });
      expect(current.ok()).toBe(true);
      const removed = await request.delete(url, { headers: mutation(), params: { expectedUpdatedAt: (await current.json()).updatedAt } });
      expect(removed.ok(), await removed.text()).toBe(true);
    }
  },
});
