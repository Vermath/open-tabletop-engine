import { expect, type Locator } from "@playwright/test";
import { openTable, test } from "./active-scene-fixture.js";
import { expectEmberTable } from "./table-seats.js";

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

test("a player resumes a private zoom and pan after a reload without changing the map", async ({ page, activeTestScene }) => {
  test.setTimeout(75_000);
  const map = await openTable(page, activeTestScene.name, true);
  const zoom = page.getByRole("button", { name: "Zoom battle map in", exact: true });
  const changes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes("/scenes/" + activeTestScene.id)) changes.push(request.method());
  });
  for (let step = 0; step < 5; step++) await zoom.click();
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
  await percentage.click();
  await expect.poll(async () => (await read())[0]?.zoom).toBe(1);
  expect(changes).toEqual([]);
});
