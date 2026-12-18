import { expect, type Page } from "@playwright/test";
import { test } from "./active-scene-fixture.js";
import { tableSeat } from "./table-seats.js";

const palette = "Reactions and effects";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function panel(page: Page) {
  await button(page, palette).click();
  const dialog = page.getByRole("dialog", { name: palette });
  await expect(dialog).toBeVisible();
  return dialog;
}
const messages = (page: Page) => page.locator(".signal-toasts");

test("two seats can react, aim by drag or keyboard and quiet a table without marking the map", async ({ page, browser, baseURL, activeTestScene }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 810 });
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const player = await context.newPage();
  const failures: string[] = [];
  for (const client of [page, player]) client.on("pageerror", (error) => failures.push(error.message));
  const cast = (client: Page) => client.locator(".signal-layer");
  async function evidence(client: Page, name: string) {
    if (process.env.OTTE_E2E_EVIDENCE) await client.screenshot({ path: info.outputPath(name + ".png") });
  }
  try {
    await Promise.all([tableSeat(page, "gm"), tableSeat(player, "player")]);
    // A GM can reopen a different prepared scene. Players follow the live one.
    await page.locator(".scene-tab").filter({ hasText: activeTestScene.name }).click();
    for (const client of [page, player]) {
      await expect(client.locator(".scene-board")).toHaveAccessibleName(activeTestScene.name + " interactive battle map");
      await expect(client.locator('.session-pulse[data-connection-state="connected"]')).toBeVisible();
      await expect(cast(client)).toBeAttached();
    }
    const board = page.locator(".scene-board");
    const original = await board.locator(".token").count();
    const choices = await panel(player);
    await expect(choices.getByRole("button", { name: "Cheer" })).toBeEnabled();
    await evidence(player, "player-effects");
    await choices.getByRole("button", { name: "Cheer" }).tap();
    await expect(messages(page)).toContainText("cheers!");
    await expect(messages(player)).toContainText("cheers!");
    await evidence(page, "reaction");
    const gmPanel = await panel(page);
    await evidence(page, "effects");
    await gmPanel.getByRole("button", { name: "Lightning" }).click();
    const target = button(page, "Aim map effect");
    await expect(target).toBeFocused();
    const bounds = (await target.boundingBox())!;
    const x = bounds.x + bounds.width * .4;
    const y = bounds.y + bounds.height * .4;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + bounds.width * .25, y + bounds.height * .17, { steps: 3 });
    await expect(target.locator("line")).toBeAttached();
    await evidence(page, "aim");
    await page.mouse.up();
    await expect(target).toHaveCount(0);
    await expect(cast(player)).toHaveAttribute("data-still", "true");
    await expect(cast(player)).toHaveAttribute("data-cast", "lightning");
    await expect(messages(player)).toContainText("casts Lightning");
    await evidence(player, "still-lightning");
    await expect(cast(player)).not.toHaveAttribute("data-cast", "lightning");
    await (await panel(player)).getByRole("button", { name: "Healing" }).tap();
    const playerAim = button(player, "Aim map effect");
    await expect(playerAim).toBeFocused();
    await playerAim.press("ArrowLeft");
    await playerAim.press("Space");
    await playerAim.press("ArrowRight");
    await playerAim.press("Enter");
    await expect(cast(page)).toHaveAttribute("data-cast", "bloom");
    await expect(messages(page)).toContainText("casts Healing");
    await expect(cast(page)).not.toHaveAttribute("data-cast", "bloom");
    await (await panel(page)).getByRole("button", { name: "Fireball" }).click();
    await target.press("Escape");
    await expect(target).toHaveCount(0);
    await expect(board.locator(".token")).toHaveCount(original);
    const quiet = await panel(player);
    await quiet.getByRole("checkbox").check();
    await expect(quiet.getByRole("button", { name: "Wow" })).toBeDisabled();
    await button(player, "Close reactions and effects").tap();
    await (await panel(page)).getByRole("button", { name: "Love" }).click();
    await expect(messages(page)).toContainText("sends love");
    await expect(messages(player)).toBeEmpty();
    await player.reload();
    await expect((await panel(player)).getByRole("checkbox")).toBeChecked();
    expect(failures).toEqual([]);
  } finally {
    await context.close();
  }
});

test("a private view stays local and a player can visit and leave a spotlight without losing their place", async ({ page, browser, baseURL, activeTestScene }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1450, height: 900 });
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const player = await context.newPage();
  const board = (client: Page) => client.locator(".scene-board");
  const position = (client: Page) => client.locator(".scene-viewport").evaluate((element) => {
    const region = element.getBoundingClientRect();
    const map = element.querySelector(".scene-board")!.getBoundingClientRect();
    return [map.width, map.height, region.left - map.left, region.top - map.top].map(Math.round);
  });
  const traffic: string[] = [];
  page.on("websocket", (socket) => socket.on("framesent", (frame) => traffic.push(String(frame.payload))));
  const privateName = "Vault ambush position";
  try {
    await Promise.all([tableSeat(page, "gm"), tableSeat(player, "player")]);
    await page.locator(".scene-tab").filter({ hasText: activeTestScene.name }).click();
    for (const seat of [page, player]) {
      await expect(board(seat)).toHaveAccessibleName(activeTestScene.name + " interactive battle map");
      await expect(seat.locator('.session-pulse[data-connection-state="connected"]')).toBeVisible();
    }
    await panel(player);
    await expect(button(player, "Spotlight a place")).toHaveCount(0);
    await button(player, "Close reactions and effects").tap();
    const start = await position(player);
    const original = await position(page);
    const gm = await panel(page);
    await gm.locator("summary").click();
    await gm.getByRole("textbox", { name: "Map view name" }).fill(privateName);
    await button(page, "Save view").click();
    await expect(button(page, "Go to " + privateName)).toBeVisible();
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("saved-views.png") });
    await button(page, "Spotlight a place").click();
    const target = button(page, "Aim spotlight");
    await expect(target).toBeFocused();
    await target.press("ArrowLeft");
    await target.press("ArrowLeft");
    await target.press("Enter");
    const mark = board(player).locator(".map-spotlight");
    await expect(mark).toHaveAttribute("data-still", "true");
    // Dismissing the GM's marker must leave the player's invitation intact.
    await button(page, "Dismiss spotlight").click();
    await expect(button(player, "Show me")).toBeVisible();
    expect(await position(player)).toEqual(start);
    await button(player, "Show me").tap();
    await expect(mark).toBeInViewport();
    await expect.poll(async () => (await position(player))[0]!).toBeGreaterThan(start[0]! * 1.5);
    if (process.env.OTTE_E2E_EVIDENCE) await player.screenshot({ path: info.outputPath("spotlight.png") });
    await button(player, "Return to my view").tap();
    await expect(mark).toHaveCount(0);
    await expect.poll(() => position(player)).toEqual(start);

    await page.reload();
    await expect(board(page)).toBeVisible({ timeout: 20_000 });
    await page.locator(".scene-tab").filter({ hasText: activeTestScene.name }).click();
    const back = await panel(page);
    await back.locator("summary").click();
    await button(page, "Spotlight " + privateName).click();
    await expect(mark).toBeAttached();
    await expect(player.locator("body")).not.toContainText(privateName);
    expect(traffic.some((message) => message.includes('"spotlight"'))).toBe(true);
    expect(traffic.some((message) => message.includes(privateName))).toBe(false);
    await button(player, "Dismiss spotlight").tap();
    await button(page, "Dismiss spotlight").click();
    const quiet = await panel(player);
    await quiet.getByRole("checkbox").check();
    await button(player, "Close reactions and effects").tap();
    await button(page, "Zoom battle map in").click();
    await expect.poll(async () => (await position(page))[0]).toBeGreaterThan(original[0]!);
    await panel(page);
    await button(page, "Go to " + privateName).click();
    await expect.poll(async () => {
      const restored = await position(page);
      return Math.max(...restored.map((value, i) => Math.abs(value - original[i]!)));
    }).toBeLessThanOrEqual(1);
    await panel(page);
    await button(page, "Remove " + privateName).click();
    await expect(button(page, "Go to " + privateName)).toHaveCount(0);
    await button(page, "Spotlight a place").click();
    await target.click();
    await expect(board(page).locator(".map-spotlight")).toBeVisible();
    await expect(mark).toHaveCount(0);
  } finally {
    await context.close();
  }
});
