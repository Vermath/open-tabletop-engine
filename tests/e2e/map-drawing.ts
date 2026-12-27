import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { tableSeat } from "./table-seats.js";

export const button = (root: Page | Locator, name: string) => root.getByRole("button", { name, exact: true });
const settings = (page: Page) => page.getByRole("region", { name: "Annotation layers and history" });
export const board = (page: Page) => page.locator(".scene-board");
export const gm = { "x-user-id": "usr_demo_gm" };
export const player = { "x-user-id": "usr_demo_player" };

export async function openBoard(page: Page, scene: Scene, role: "player" | "gm") {
  await tableSeat(page, role);
  if (role === "gm") await page.locator(".scene-tab").filter({ hasText: scene.name }).click();
  await expect(board(page)).toHaveAccessibleName(scene.name + " interactive battle map");
  await expect(page.locator('.session-pulse[data-connection-state="connected"]')).toBeVisible();
}

export async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE === "true") {
    // Freezing finite animations jumps to their final frame. Capture the live ink before it fades.
    await page.screenshot({ path: info.outputPath(name + ".png"), animations: name === "sketch-route" ? "allow" : "disabled" });
  }
}

export async function palette(page: Page, name = "Drawing") {
  await button(page, name).click();
  const panel = settings(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("combobox", { name: "Template shape" })).toHaveCount(0);
  await expect.poll(() => panel.evaluate((node) => {
    const box = node.getBoundingClientRect();
    return box.x >= -1 && box.right <= innerWidth + 1 && box.y >= -1 && box.bottom <= innerHeight + 1 && node.scrollWidth <= node.clientWidth + 1;
  })).toBe(true);
  return panel;
}

/** Start at the centre and let Chromium pick the touch target, including any nearby handles. */
export async function dragByTouch(page: Page, box: Pick<DOMRect, "x" | "y" | "width" | "height">, dx: number, dy = 0) {
  const session = await page.context().newCDPSession(page);
  const point = (t: number) => [{ x: box.x + box.width / 2 + dx * t, y: box.y + box.height / 2 + dy * t }];
  try {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0) });
    for (const t of [.25, .5, .75, 1]) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(t) });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}

export async function spread(page: Page, x: number, y: number) {
  const session = await page.context().newCDPSession(page);
  const pair = (delta: number) => [{ id: 1, x: x - delta, y }, { id: 2, x: x + 60 + delta, y }];
  try {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pair(0).slice(0, 1) });
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pair(0) });
    for (const delta of [10, 25, 45, 60]) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pair(delta) });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}

export async function draw(page: Page, start: [number, number], end: [number, number], preview?: () => Promise<void>) {
  const box = (await board(page).boundingBox())!;
  const move = ([x, y]: [number, number], steps = 1) =>
    page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps });
  await move(start);
  await page.mouse.down();
  await move(end, 6);
  await preview?.();
  await page.mouse.up();
}
