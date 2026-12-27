import { expect, test, type Page } from "@playwright/test";
import { button, capture, clean, cueResponse, observePlayback, playback, tracks } from "./audio-fixture.js";
import { expectEmberTable, tableSeat } from "./table-seats.js";

function observeVoices(page: Page) {
  const files: string[] = [];
  const writes: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/assets/ember-vault/")) files.push(path);
    if (path.includes("/audio") && request.method() === "POST") writes.push(path);
  });
  return { files, writes };
}

test("a solo adventurer chooses a line without writing or broadcasting", async ({ page }, info) => {
  const requests = observeVoices(page);
  await observePlayback(page);
  await page.goto("/");
  await button(page, "Play the adventure").click();
  await button(page, "Hero voices").click();
  const panel = page.getByRole("complementary", { name: "Hero voices" });
  const caption = page.locator(".audio-caption");
  // An empty grid item used to shrink the map while the inspector loaded.
  await expect(caption).toBeEmpty();
  await expect(caption).toHaveCSS("position", "fixed");
  await expect(button(panel, "Stay behind me.")).toBeVisible();
  await expect(button(panel, "Add to tracks")).toHaveCount(0);
  await expect(button(panel, "Play for table")).toHaveCount(0);
  await button(panel, "Stay behind me.").click();
  await button(panel, "Mute").click();
  await expect(button(panel, "Play voice")).toBeDisabled();
  await button(panel, "Unmute").click();
  await panel.locator(".audio-device summary").click();
  const files = panel.getByLabel("Play audio files");
  await files.uncheck();
  await expect(button(panel, "Play voice")).toBeDisabled();
  await files.check();
  expect(requests.files).toEqual([]);
  await button(panel, "Play voice").click();
  await expect(caption).toHaveText("Valen Ash Stay behind me.");
  await expect(page.getByRole("status").filter({ hasText: "Valen Ash Stay behind me." })).toHaveCount(1);
  const placement = await panel.evaluate(root => {
    const header = root.querySelector("header")!.getBoundingClientRect();
    const line = root.querySelector(".audio-caption")!.getBoundingClientRect();
    const body = root.querySelector(".audio-desk-body")!.getBoundingClientRect();
    return line.top >= header.bottom && line.bottom <= body.top &&
      line.left >= header.left && line.right <= header.right && line.height > 0 && body.height > 0;
  });
  expect(placement).toBe(true);
  await expect.poll(async () => (await playback(page)).effects).toBe(1);
  expect(new Set(requests.files)).toEqual(new Set(["/assets/ember-vault/valen-guard.mp3"]));
  await capture(page, info, "voices-private");
  await button(panel, "Close hero voices").click();
  expect(requests.writes).toEqual([]);
});

// Only these tests intercept media. WebKit can bypass page.route through the installed worker.
const routedTest = test.extend({ serviceWorkers: "block" });
routedTest("a cold private preview waits for playback and finishes with the whole line", async ({ page }) => {
  await observePlayback(page);
  await page.clock.install();
  await page.goto("/");
  await button(page, "Play the adventure").click();
  await button(page, "Hero voices").click();
  const panel = page.getByRole("complementary", { name: "Hero voices" });
  await button(panel, "Mira Vale").click();
  await button(panel, "What? I barely touched it!").click();
  const path = "**/assets/ember-vault/mira-touch.mp3";
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(path, async route => { await pending; await route.continue(); });
  const request = page.waitForRequest(path);
  await button(panel, "Play voice").click();
  await request;
  try {
    await page.clock.fastForward(4_000);
    await expect(button(panel, "End preview")).toBeVisible();
    await expect(page.locator(".audio-caption")).toBeEmpty();
    expect((await playback(page)).effects).toBe(0);
  } finally {
    release();
  }
  await expect.poll(async () => (await playback(page)).effects).toBe(1);
  const line = "Mira Vale What? I barely touched it!";
  await expect(panel.locator(".audio-caption")).toHaveText(line);
  // A minimized desk still plays the line. Keep its caption on the map.
  const header = panel.locator(".audio-soundboard-header");
  await header.dblclick();
  await expect(panel.locator(".audio-caption")).toHaveCount(0);
  await expect(page.locator(".audio-caption")).toHaveText(line);
  await expect(page.locator(".audio-caption")).toBeInViewport();
  await header.dblclick();
  await expect(panel.locator(".audio-caption")).toHaveText(line);
  await expect(page.getByRole("status").filter({ hasText: line })).toHaveCount(1);
  await expect(button(panel, "End preview")).toHaveCount(0, { timeout: 7_000 });
});

routedTest("a failed private preview can be retried and turning off files stops it", async ({ page }) => {
  await observePlayback(page);
  await page.goto("/");
  await button(page, "Play the adventure").click();
  await button(page, "Hero voices").click();
  const panel = page.getByRole("complementary", { name: "Hero voices" });
  const path = "**/assets/ember-vault/valen-tripwire.mp3";
  await page.route(path, route => route.abort());
  await button(panel, "Play voice").click();
  await expect(button(panel, "Retry audio")).toBeVisible();
  expect((await playback(page)).effects).toBe(0);
  await page.unroute(path);
  await button(panel, "Retry audio").click();
  await expect.poll(async () => (await playback(page)).effects).toBe(1);
  await panel.locator(".audio-device summary").click();
  await panel.getByLabel("Play audio files").uncheck();
  await expect(button(panel, "End preview")).toHaveCount(0);
  await expect(button(panel, "Play voice")).toBeDisabled();
});

test("only explicit play broadcasts a hero line once, with captions for a muted player", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(70_000);
  const device = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true });
  const player = await device.newPage();
  const gmRequests = observeVoices(page);
  const listenerRequests = observeVoices(player);
  await Promise.all([observePlayback(page), observePlayback(player)]);
  await Promise.all([tableSeat(page, "gm"), tableSeat(player, "player")]);
  const original = await tracks(page);
  try {
    const panel = page.getByRole("complementary", { name: "Soundboard" });
    const listener = player.getByRole("complementary", { name: "Table audio" });
    await button(player, "Table audio").click();
    await button(listener, "Mute").click();
    await expect(listener.locator(".audio-heroes")).toHaveCount(0);
    await button(page, "Soundboard").click();
    await panel.locator(".audio-heroes summary").click();
    await button(panel, "Mira Vale").click();
    await button(panel, "Storm, answer me!").click();
    await capture(page, info, "voices-hosted");
    expect(gmRequests.files).toEqual([]);
    await button(panel, "Preview privately").click();
    await expect.poll(async () => (await playback(page)).effects).toBe(1);
    expect(gmRequests.writes).toEqual([]);
    await button(panel, "Add to tracks").click();
    await expect(button(panel, "Play for table")).toBeEnabled();
    expect(gmRequests.writes).toHaveLength(1);
    expect(listenerRequests.files).toEqual([]);
    await expect(player.locator(".audio-caption")).toBeEmpty();
    const first = cueResponse(page);
    await button(panel, "Play for table").click();
    expect((await first).ok()).toBe(true);
    await expect(player.locator(".audio-caption")).toHaveText("Mira Vale Storm, answer me!");
    await expect.poll(async () => (await playback(page)).effects).toBe(2);
    await button(listener, "Unmute").click();
    await expect(button(listener, "Mute")).toBeVisible();
    expect(listenerRequests.files).toEqual([]);
    const second = cueResponse(page);
    await button(panel, "Play for table").click();
    expect((await second).ok()).toBe(true);
    await expect.poll(async () => (await playback(player)).effects).toBe(1);
    expect(new Set(listenerRequests.files)).toEqual(new Set(["/assets/ember-vault/mira-storm.mp3"]));
    await player.reload();
    await expectEmberTable(player);
    await expect(player.locator(".audio-caption")).toBeEmpty();
    expect((await playback(player)).effects).toBe(0);
  } finally {
    await device.close();
    await clean(page, original);
  }
});
