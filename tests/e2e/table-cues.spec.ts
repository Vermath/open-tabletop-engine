import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { Scene, Token } from "../../packages/core/src/types.js";
import { openTable, placeSceneToken, test } from "./active-scene-fixture.js";
import { observeInterfaceAudio } from "./interface-audio.js";
import { tableApi } from "./table-seats.js";

/** Remember each mark even if the animation ends between checks. */
async function record(page: Page) {
  await page.addInitScript(() => {
    const seen = { marks: [] as string[] };
    Object.assign(window, { otteCues: seen });
    new MutationObserver((rows) => {
      for (const { target } of rows) if (target instanceof HTMLElement && target.dataset.cast) seen.marks.push(target.dataset.cast);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-cast"] });
  });
  return () => page.evaluate(() => (window as unknown as { otteCues: { marks: string[] } }).otteCues);
}

test("steps, doors and conditions show on the map and make a sound", async ({ page, activeTestScene }, info) => {
  test.slow();
  const url = tableApi + "/scenes/" + activeTestScene.id;
  const headers = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() });
  const door = { id: "gate", kind: "door", x1: 500, y1: 200, x2: 500, y2: 300, blocksVision: true, blocksMovement: true, open: false };
  async function change(path: string, data: object) {
    const read = async <T,>(from: string) => (await page.request.get(from, { headers: headers() })).json() as Promise<T>;
    const { updatedAt } = path === url ? await read<Scene>(url) : (await read<Token[]>(url + "/tokens")).find(({ id }) => path.endsWith(id))!;
    const response = await page.request.patch(path, { headers: headers(), data: { ...data, expectedUpdatedAt: updatedAt } });
    expect(response.ok(), await response.text()).toBe(true);
  }
  await change(url, { walls: [door] });
  const scout = await placeSceneToken(page.request, activeTestScene.id, { name: "Scout", x: 200, y: 250, disposition: "friendly" });
  const cues = await record(page);
  const audio = await observeInterfaceAudio(page);
  const map = await openTable(page, activeTestScene.name);
  const piece = map.locator(`button[data-token-id="${scout.id}"]`);
  await expect(piece).toBeVisible();
  // Opening a table is not news.
  await page.waitForTimeout(800);
  expect((await cues()).marks).toEqual([]);
  const settled = () => expect(map.locator(".signal-layer")).not.toHaveAttribute("data-cast", /./);
  const shot = async (name: string) => {
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath(name + ".png") });
    await settled();
  };

  await piece.focus();
  await expect.poll(audio).toMatchObject({ ready: true });
  const quiet = await audio();
  await piece.press("ArrowRight");
  await expect.poll(async () => (await cues()).marks).toContain("steps");
  await expect.poll(audio).toMatchObject({ samples: quiet.samples + 2 });
  await shot("steps");

  await change(url, { walls: [{ ...door, open: true }] });
  await expect.poll(async () => (await cues()).marks).toContain("open");
  await expect.poll(audio).toMatchObject({ samples: quiet.samples + 3 });
  await shot("door");

  const beforeCondition = await audio();
  await change(tableApi + "/tokens/" + scout.id, { conditions: [{ id: "poisoned", label: "Poisoned" }] });
  await expect.poll(async () => (await cues()).marks).toContain("afflict");
  await expect.poll(audio).toMatchObject({ notes: beforeCondition.notes + 2 });
  await shot("condition");

  await page.reload();
  await expect(piece).toBeVisible();
  await page.waitForTimeout(800);
  expect((await cues()).marks).toEqual([]);
});

// The production service worker can satisfy a fetch before Playwright can block it.
const routedTest = test.extend({ serviceWorkers: "block" });
routedTest("a failed effects download still plays synthesized footsteps", async ({ page, activeTestScene }) => {
  let blocked = false;
  await page.route(/table-effects[^/]*\.mp3/, route => {
    if (route.request().resourceType() !== "fetch") return route.continue();
    blocked = true;
    return route.abort();
  });
  const scout = await placeSceneToken(page.request, activeTestScene.id, { name: "Scout", x: 200, y: 250, disposition: "friendly" });
  const cues = await record(page);
  const audio = await observeInterfaceAudio(page);
  const map = await openTable(page, activeTestScene.name);
  const piece = map.locator(`button[data-token-id="${scout.id}"]`);
  await expect.poll(() => blocked).toBe(true);
  await piece.focus();
  const fallback = await audio();
  await piece.press("ArrowLeft");
  await expect.poll(async () => (await cues()).marks).toContain("steps");
  await expect.poll(audio).toEqual({ ready: false, samples: 0, notes: fallback.notes + 2 });
});
