import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./active-scene-fixture.js";
import { tableApi, tableRoute, tableSeat } from "./table-seats.js";

const weatherName = "Scene weather and motion";
function weatherButton(page: Page) {
  return page.getByRole("button", { name: weatherName, exact: true });
}

async function openGmMap(page: Page, name: string) {
  await tableSeat(page, "gm");
  // The GM can still be inspecting the first prepared scene after activation.
  await page.locator(".scene-tab").filter({ hasText: name }).click();
  const board = page.getByRole("group", { name: name + " interactive battle map", exact: true });
  await expect(board).toBeVisible();
  return board;
}

async function expectVideo(video: Locator, paused: boolean) {
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => ({
    paused: element.paused, loaded: element.readyState >= 2, muted: element.muted, loop: element.loop,
    width: element.videoWidth, height: element.videoHeight, fit: getComputedStyle(element).objectFit,
    clipped: getComputedStyle(element).clipPath !== "none",
  })), { timeout: 12_000 }).toEqual({ paused, loaded: true, muted: true, loop: true, width: 256, height: 144, fit: "contain", clipped: false });
  if (!paused) {
    const start = await video.evaluate((element: HTMLVideoElement) => element.currentTime);
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).not.toBe(start);
  }
}

async function uploadMap(page: Page, name: string, format: "mp4" | "webm") {
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await panel.locator(".manage-category-button", { hasText: "Scenes" }).click();
  await expect(page.getByRole("form", { name: "Edit scene " + name, exact: true })).toBeVisible();
  const file = page.locator("#map-upload-file");
  await expect(file).toHaveAttribute("accept", new RegExp("video/" + format));
  await file.setInputFiles({ name: "river." + format, mimeType: "video/" + format, buffer: readFileSync("tests/e2e/fixtures/river." + format) });
}

test("WebM maps loop silently, share weather without the preview and pause per seat", async ({ page, browser, baseURL, activeTestScene }) => {
  test.setTimeout(100_000);
  const peer = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const player = await peer.newPage();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    const board = await openGmMap(page, activeTestScene.name);
    const boardName = activeTestScene.name + " interactive battle map";
    await uploadMap(page, activeTestScene.name, "webm");
    await page.getByRole("button", { name: "Close grid calibration" }).click();
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    const video = board.locator("video.scene-map");
    await expectVideo(video, false);
    const url = tableApi + "/scenes/" + activeTestScene.id;
    const read = async () => (await page.request.get(url, { headers: { authorization: "Bearer otte-cookie-session" } })).json();
    expect(await read()).toMatchObject({ width: 256, height: 144 });

    await tableSeat(player, "player");
    const guest = player.getByRole("group", { name: boardName, exact: true });
    const guestVideo = guest.locator("video.scene-map");
    await expectVideo(guestVideo, false);
    await expect(weatherButton(player)).toHaveCount(0);
    await page.bringToFront();
    const editor = page.getByRole("dialog", { name: weatherName });
    await weatherButton(page).click();
    for (const name of ["Rain", "Snow", "Mist", "Embers", "Storm"]) {
      await editor.getByRole("button", { name, exact: true }).click();
      await expect(editor.locator("canvas.scene-weather")).toHaveAttribute("data-weather", name.toLowerCase());
    }
    await editor.getByRole("slider", { name: "Weather intensity" }).fill("76");
    await expect(editor.locator("output")).toHaveText("76%");
    await expect(guest.locator("canvas.scene-weather")).toHaveCount(0);
    expect((await read()).weather).toBeUndefined();
    await editor.getByRole("button", { name: "Apply weather" }).click();
    await expect(editor).toBeHidden();
    await expect(weatherButton(page)).toBeFocused();
    const storm = board.locator("canvas.scene-weather");
    const guestStorm = guest.locator("canvas.scene-weather");
    await expect(storm).toHaveAttribute("data-weather", "storm");
    await expect(guestStorm).toHaveAttribute("data-intensity", "76", { timeout: 15_000 });
    expect(await storm.evaluate((canvas: HTMLCanvasElement) => {
      const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
      return getComputedStyle(canvas).pointerEvents === "none" && canvas.width * canvas.height <= 960_000
        && data.some((value, i) => i % 4 === 3 && value > 100);
    })).toBe(true);
    await player.bringToFront();
    await player.getByRole("button", { name: "Pause map motion for me" }).click();
    await expectVideo(guestVideo, true);
    await expect(guestStorm).toHaveAttribute("data-map-motion", "paused");
    await player.reload();
    await expectVideo(guestVideo, true);
    await expect(guestStorm).toHaveAttribute("data-map-motion", "paused");
    await player.getByRole("button", { name: "Resume map motion for me" }).click();
    await expectVideo(guestVideo, false);
    await player.emulateMedia({ reducedMotion: "reduce" });
    await expectVideo(guestVideo, true);
    await expect(guestStorm).toHaveAttribute("data-map-motion", "paused");
    await player.emulateMedia({ reducedMotion: "no-preference" });
    await expectVideo(guestVideo, false);
    await page.bringToFront();
    await expectVideo(video, false);
    await weatherButton(page).click();
    await editor.getByRole("button", { name: "Clear", exact: true }).click();
    await editor.getByRole("button", { name: "Apply weather" }).click();
    await expect(storm).toHaveCount(0);
    await expect(guestStorm).toHaveCount(0, { timeout: 15_000 });
    await uploadMap(page, activeTestScene.name, "mp4");
    const placement = page.getByRole("dialog", { name: "Place river.mp4" });
    await expect(placement).toContainText("Video: 256 × 144 px.");
    if (await page.evaluate(() => !!document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"'))) {
      await expectVideo(placement.locator("video"), true);
    }
    await placement.getByRole("button", { name: "Keep video in library only" }).click();
    await expect(placement).toBeHidden();
  } finally { await peer.close(); }
});

test("a delayed weather response cannot overwrite a more recent change from another editor", async ({ page, request, activeTestScene: scene }) => {
  test.setTimeout(110_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openGmMap(page, scene.name);
  await expect(page.locator('.session-pulse[data-connection-state="connected"]')).toBeVisible();
  const url = tableApi + "/scenes/" + scene.id;
  const gm = { "x-user-id": "usr_demo_gm" };
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  await page.route(tableRoute(url), async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    const response = await route.fetch();
    await wait;
    await route.fulfill({ response });
  });
  const editor = page.getByRole("dialog", { name: weatherName });
  const live = page.locator(".scene-board canvas.scene-weather");
  const apply = editor.getByRole("button", { name: "Apply weather" });
  try {
    await weatherButton(page).click();
    await editor.getByRole("button", { name: "Rain" }).click();
    await apply.click();
    await expect(live).toHaveAttribute("data-weather", "rain", { timeout: 15_000 });
    const current = await request.get(url, { headers: gm });
    const remote = await request.patch(url, { headers: { ...gm, "idempotency-key": randomUUID() },
      data: { expectedUpdatedAt: (await current.json()).updatedAt, weather: { kind: "snow", intensity: 42 } } });
    expect(remote.ok(), await remote.text()).toBe(true);
    await expect(live).toHaveAttribute("data-weather", "snow", { timeout: 15_000 });
  } finally { release(); }
  await editor.getByRole("button", { name: "Load current settings" }).click();
  await expect(editor.getByRole("button", { name: "Snow" })).toHaveAttribute("aria-pressed", "true");
  await expect(editor.locator("output")).toHaveText("42%");
  await expect(apply).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(live).toHaveAttribute("data-weather", "snow");
});

test("phone weather controls fit, preserve keyboard focus and work on a blank board", async ({ page, activeTestScene }) => {
  test.setTimeout(45_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const board = await openGmMap(page, activeTestScene.name);
  const button = weatherButton(page);
  await expect(button).toBeHidden();
  await page.getByRole("button", { name: "Expand layer panel" }).press("Enter");
  await expect(button).toBeInViewport({ ratio: 1 });
  // Weather precedes the zoom controls and the Layers toggle in tab order.
  for (let step = 0; step < 5; step++) {
    if (await button.evaluate(node => node.matches(":focus"))) break;
    await page.keyboard.press("Shift+Tab");
  }
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  const editor = page.getByRole("dialog", { name: weatherName });
  await editor.getByRole("button", { name: "Snow" }).click();
  expect(await editor.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await expect(board.locator("canvas.scene-weather")).toHaveCount(0);
  await button.press("Enter");
  await editor.getByRole("button", { name: "Mist" }).click();
  await editor.getByRole("button", { name: "Pause map motion for me" }).click();
  await editor.getByRole("button", { name: "Apply weather" }).click();
  const mist = board.locator('canvas[data-weather="mist"]');
  await expect(mist).toHaveAttribute("data-map-motion", "paused");
  await expect(button).toBeFocused();
  await button.click();
  await editor.getByRole("button", { name: "Resume map motion for me" }).click();
  await page.keyboard.press("Escape");
  await expect(mist).toHaveAttribute("data-map-motion", "playing");
});

test.describe("weather on a touch tablet", () => {
  test.use({ hasTouch: true, viewport: { width: 820, height: 1180 } });

  test("weather opens by touch and returns focus to folded Layers after a palette command", async ({ page, activeTestScene }) => {
    await openGmMap(page, activeTestScene.name);
    const layers = page.getByRole("button", { name: "Expand layer panel" });
    const button = weatherButton(page);
    const editor = page.getByRole("dialog", { name: weatherName });
    await expect(button).toBeHidden();
    await layers.tap();
    await expect(button).toBeInViewport({ ratio: 1 });
    await button.tap();
    await editor.getByRole("button", { name: "Close scene weather" }).tap();
    await expect(button).toBeFocused();
    await page.getByRole("button", { name: "Collapse layer panel" }).tap();
    await expect(button).toBeHidden();
    await page.keyboard.press("Control+k");
    const search = page.getByRole("combobox", { name: "Command palette search" });
    await search.fill("weather");
    const list = page.getByRole("listbox", { name: "Command results" });
    await expect(list.getByRole("option").first()).toContainText(weatherName);
    await search.press("Enter");
    await expect(editor).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(editor).toBeHidden();
    await expect(layers).toBeFocused();
  });
});
