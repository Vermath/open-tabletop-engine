import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { Scene, Token } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { tableApi, tableSeat } from "./table-seats.js";

const mutation = () => ({ "idempotency-key": randomUUID() });
const projection = "/campaigns/camp_demo/table-display";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function scene(page: Page, id: string): Promise<Scene> {
  const response = await page.request.get(tableApi + "/scenes/" + id);
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

async function place(page: Page, id: string, token: Partial<Token>): Promise<Token> {
  const { updatedAt } = await scene(page, id);
  const response = await page.request.post(tableApi + "/scenes/" + id + "/tokens", {
    headers: mutation(),
    data: { x: 200, y: 250, width: 50, height: 50, ...token, expectedUpdatedAt: updatedAt },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

test("a GM pairs a read-only table, aims it, calibrates miniatures and switches the active scene", async ({ page, activeTestScene }, info) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 1500, height: 950 });
  await tableSeat(page, "gm");
  const id = activeTestScene.id;
  const scout = await place(page, id, { name: "Brass scout", notes: "PRIVATE_DISPLAY_NOTES" });
  await place(page, id, { name: "PRIVATE_DISPLAY_HIDDEN", x: 400, hidden: true });
  await place(page, id, { name: "PRIVATE_DISPLAY_GM", x: 500, layer: "gm" });

  await button(page, "Table display").click();
  const feed = page.waitForResponse((response) => response.url().endsWith(projection));
  const [display] = await Promise.all([page.waitForEvent("popup"), button(page, "Open display").click()]);
  const requests: string[] = [];
  display.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/") && !(request.method() === "GET" && /^\/api\/v1\/assets\/[^/]+\/blob$/.test(path))) requests.push(path);
  });
  const response = await feed;
  expect(response.ok()).toBe(true);
  expect(await response.text()).not.toContain("PRIVATE_DISPLAY_");
  expect(new URL(display.url()).search).toBe("?table-display");
  await display.setViewportSize({ width: 1000, height: 750 });
  const board = display.locator(".scene-board");
  const viewport = display.locator(".scene-viewport");
  const controls = page.getByLabel("Table display controls", { exact: true });
  await expect(board).toHaveAttribute("data-scene-id", id);
  await expect(board).toHaveCSS("width", "1000px");
  await expect(board.locator(".token")).toHaveCount(1);
  await expect(board.locator(".token")).toHaveAttribute("data-token-id", scout.id);
  await expect(board.locator(".token")).toHaveAttribute("aria-disabled", "true");
  await expect(display.locator(".table-display-map")).toHaveAttribute("inert");
  await expect(display.locator(".rail, .inspector, .token-hp, .token-resize-corner, [data-agent-board-root]")).toHaveCount(0);
  expect(await display.evaluate(() => window.opener === null)).toBe(true);
  await expect(display.locator("body")).not.toContainText("PRIVATE_DISPLAY_");

  await button(page, "Zoom in display").click();
  await expect(board).toHaveCSS("width", "1250px");
  await expect.poll(() => viewport.evaluate((element) => element.scrollLeft)).toBe(125);
  await button(page, "Pan display camera").press("ArrowRight");
  await expect.poll(() => viewport.evaluate((element) => element.scrollLeft)).toBe(250);
  await controls.getByRole("button", { name: "Fit", exact: true }).click();
  await expect(board).toHaveCSS("width", "1000px");
  await button(page, "1-inch grid").click();
  await controls.getByLabel("Pixels per inch").fill("90.5");
  await expect(display.locator(".table-display-inch")).toHaveCSS("width", "90.5px");
  await expect(board).toHaveCSS("width", "1448px");
  await display.screenshot({ path: info.outputPath("physical-scale.png") });
  await button(page, "Set scale").click();
  await expect(display.locator(".table-display-inch")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("otte:tableDisplayPixelsPerInch"))).toBe("90.5");
  await display.setViewportSize({ width: 1120, height: 720 });
  await expect(board).toHaveCSS("width", "1448px");
  await controls.getByLabel("Reduce motion").check();
  await expect(display.locator("html")).toHaveAttribute("data-reduced-motion", "true");
  await button(page, "Hide map").click();
  await expect(display.getByText("Intermission")).toBeVisible();
  await expect(board).toHaveCount(0);
  await button(page, "Show map").click();
  await expect(board).toHaveAttribute("data-scene-id", id);

  await button(page, "Close display controls").click();
  await button(page, "Prep").click();
  const next = await scene(page, "scn_vault_entry");
  await page.locator(".scene-tab").filter({ hasText: next.name }).first().click();
  await expect(page.locator(".scene-board")).toHaveAttribute("data-scene-id", next.id);
  await expect(board).toHaveAttribute("data-scene-id", id);
  const activated = await page.request.patch(tableApi + "/scenes/" + next.id, {
    headers: mutation(), data: { active: true, expectedUpdatedAt: next.updatedAt },
  });
  expect(activated.ok(), await activated.text()).toBe(true);
  await expect(board).toHaveAttribute("data-scene-id", next.id, { timeout: 1000 });
  await button(page, "Table display").click();
  await expect(button(page, "1-inch grid")).toHaveAttribute("aria-pressed", "true");
  await controls.getByRole("button", { name: "Fit", exact: true }).click();
  await page.screenshot({ path: info.outputPath("gm-camera.png") });
  await display.screenshot({ path: info.outputPath("projected-board.png") });
  expect(requests).toEqual([]);
  await Promise.all([display.waitForEvent("close"), button(page, "Stop display").click()]);
  await expect(button(page, "Open display")).toBeVisible();
});

test("the display URL alone never opens a workspace or authorizes a feed", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => { if (new URL(request.url()).pathname.startsWith("/api/")) requests.push(request.url()); });
  await page.goto("/?table-display");
  await expect(page.getByText("Display disconnected")).toBeVisible();
  await expect(page.locator(".rail, .scene-board")).toHaveCount(0);
  expect(requests).toEqual([]);
  await tableSeat(page, "player");
  await expect(button(page, "Table display")).toHaveCount(0);
  const denied = await page.request.get(tableApi + projection);
  expect(denied.status()).toBe(403);
});
