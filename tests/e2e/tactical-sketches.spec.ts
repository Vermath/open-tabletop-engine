import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { tableApi, tableSeat } from "./table-seats.js";

const button = (root: Page | Locator, name: string) => root.getByRole("button", { name, exact: true });
const settings = (page: Page) => page.getByRole("region", { name: "Annotation layers and history" });
const board = (page: Page) => page.locator(".scene-board");
const gm = { "x-user-id": "usr_demo_gm" };
const player = { "x-user-id": "usr_demo_player" };

async function openBoard(page: Page, scene: Scene, role: "player" | "gm") {
  await tableSeat(page, role);
  if (role === "gm") await page.locator(".scene-tab").filter({ hasText: scene.name }).click();
  await expect(board(page)).toHaveAccessibleName(scene.name + " interactive battle map");
  await expect(page.locator('.session-pulse[data-connection-state="connected"]')).toBeVisible();
}

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE === "true") {
    await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
  }
}

async function palette(page: Page, name = "Drawing") {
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

async function draw(page: Page, start: [number, number], end: [number, number]) {
  const box = (await board(page).boundingBox())!;
  const move = ([x, y]: [number, number], steps = 1) =>
    page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps });
  await move(start);
  await page.mouse.down();
  await move(end, 6);
  await page.mouse.up();
}

test("a phone player can share a temporary keyboard route, mute sketches and keep map history untouched", async ({ page, browser, baseURL, request, activeTestScene: scene }, info) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1450, height: 940 });
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const phone = await context.newPage();
  const url = tableApi + "/scenes/" + scene.id;
  const read = async () => (await (await request.get(url, { headers: gm })).json()) as Scene;
  const before = await read();
  const errors: string[] = [];
  for (const seat of [phone, page]) seat.on("pageerror", (error) => errors.push(error.message));
  try {
    await Promise.all([openBoard(page, scene, "gm"), openBoard(phone, scene, "player")]);
    const panel = await palette(phone, "Party sketch");
    await expect(button(panel, "Erase")).toHaveCount(0);
    await expect(panel.getByLabel("Map label")).toHaveCount(0);
    await expect(panel.getByLabel("Annotation visibility")).toHaveCount(0);
    await button(panel, "Route").tap();
    await button(panel, "Sky ink").tap();
    await capture(phone, info, "sketch-phone");
    await button(panel, "Close annotation settings").tap();
    const surface = board(phone);
    await surface.press("Enter");
    for (const key of ["ArrowLeft", "ArrowLeft", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowRight"]) await surface.press(key);
    await expect(surface.locator(".keyboard-preview .drawing")).toBeVisible();
    await surface.press("Enter");
    const guestMark = (seat: Page) => board(seat).getByRole("img", { name: "Demo Player sketched on the map" });
    await expect(guestMark(page)).toBeVisible();
    await expect(guestMark(phone)).toBeVisible();
    await expect(surface.locator(".party-sketches")).toHaveAttribute("data-still", "true");
    await expect(guestMark(phone)).toHaveCSS("animation-name", "none");
    await expect(guestMark(page).locator(".drawing")).toHaveCSS("color", "rgb(56, 189, 248)");
    await capture(page, info, "sketch-route");
    await button(phone, "Reactions and effects").tap();
    await phone.getByRole("dialog", { name: "Reactions and effects" }).getByRole("checkbox").check();
    await button(phone, "Close reactions and effects").tap();
    await expect(guestMark(phone)).toHaveCount(0);
    const tools = await palette(page);
    await button(tools, "Party · 12s").click();
    await button(tools, "Box").click();
    await button(tools, "Close annotation settings").click();
    await draw(page, [.42, .35], [.7, .66]);
    const own = board(page).getByRole("img", { name: "Demo GM sketched on the map" });
    await expect(own).toBeVisible();
    await expect(surface.locator(".party-sketches")).toHaveCount(0);
    await expect(board(page).locator(".party-sketches")).toHaveCount(0, { timeout: 17_000 });
    expect((await read()).updatedAt).toBe(before.updatedAt);
    const denied = await request.post(url + "/annotations", { headers: { ...player, "idempotency-key": randomUUID() },
      data: { expectedUpdatedAt: before.updatedAt, kind: "drawing", points: [{ x: 40, y: 60 }, { x: 180, y: 40 }] } });
    expect(denied.status()).toBe(403);
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test("a GM can label private and public strokes, erase one and undo the removal", async ({ page, request, activeTestScene: scene }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1450, height: 940 });
  const url = tableApi + "/scenes/" + scene.id;
  const read = async (headers = gm) => (await (await request.get(url, { headers })).json()) as Scene;
  await openBoard(page, scene, "gm");
  const panel = await palette(page);
  await button(panel, "Ring").click();
  await button(panel, "Violet ink").click();
  await panel.getByLabel("Map label").fill("Ambush");
  await panel.getByRole("combobox", { name: "Annotation visibility" }).selectOption("gm");
  await capture(page, info, "sketch-palette");
  await button(panel, "Close annotation settings").click();
  await draw(page, [.59, .44], [.72, .45]);
  const saved = board(page).locator(".annotation-layer:not(.draft,.party-sketches) .drawing");
  await expect(saved).toHaveCount(1);
  await expect(saved).toContainText("Ambush");
  const privateMark = (await read()).annotations[0]!;
  expect(privateMark).toMatchObject({ color: "#a78bfa", layer: "drawings", snapToGrid: false, visibility: "gm", label: "Ambush" });
  expect(privateMark.points).toHaveLength(49);
  expect(JSON.stringify(await read(player))).not.toContain("Ambush");
  await palette(page);
  await button(panel, "Arrow").click();
  await button(panel, "Mint ink").click();
  await panel.getByLabel("Map label").fill("Meet here");
  await panel.getByRole("combobox", { name: "Annotation visibility" }).selectOption("public");
  await button(panel, "Close annotation settings").click();
  await draw(page, [.32, .71], [.66, .71]);
  await expect(saved).toHaveCount(2);
  const visible = (await read(player)).annotations;
  expect(visible).toHaveLength(1);
  expect(visible[0]).toMatchObject({ label: "Meet here", visibility: "public", color: "#34d399" });
  await capture(page, info, "sketch-saved");
  await palette(page);
  await button(panel, "Erase").click();
  await button(panel, "Close annotation settings").click();
  await draw(page, [.48, .71], [.48, .71]);
  await expect(saved).toHaveCount(1);
  expect((await read()).annotations).toEqual([privateMark]);
  await button(page, "Select").click();
  await button(page, "Undo scene edit").click();
  await expect(saved).toHaveCount(2);
  expect((await read(player)).annotations).toHaveLength(1);
});

test("Blank Canvas labels and their undo stay local", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 820 });
  await page.goto("/");
  await button(page, "Try Blank Canvas").click();
  const writes: string[] = [];
  page.on("request", (event) => {
    if (event.method() !== "GET" && event.url().includes("/api/v1/scenes/")) writes.push(event.url());
  });
  const panel = await palette(page);
  await expect(button(panel, "Party · 12s")).toHaveCount(0);
  await button(panel, "Label").click();
  await panel.getByLabel("Map label").fill("Old bridge");
  await button(panel, "Close annotation settings").click();
  await board(page).press("Enter");
  await expect(board(page).locator(".drawing text")).toHaveText("Old bridge");
  await button(page, "Undo scene edit").click();
  await expect(board(page).locator(".drawing")).toHaveCount(0);
  expect(writes).toEqual([]);
});
