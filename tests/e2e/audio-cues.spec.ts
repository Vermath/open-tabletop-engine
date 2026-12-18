import { expect } from "@playwright/test";
import { test } from "./active-scene-fixture.js";
import { button, capture, clean, cueResponse, endpoint, observePlayback, playback, tracks } from "./audio-fixture.js";
import { tableSeat } from "./table-seats.js";

test("a GM previews privately, moves the table and respects a phone player's local mute", async ({ page, browser, baseURL, activeTestScene }, info) => {
  test.setTimeout(120_000);
  const device = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" });
  const player = await device.newPage();
  await page.setViewportSize({ width: 1366, height: 830 });
  const failures: string[] = [];
  for (const seat of [page, player]) seat.on("pageerror", (error) => failures.push(error.message));
  await Promise.all([observePlayback(page), observePlayback(player)]);
  await Promise.all([tableSeat(page, "gm"), tableSeat(player, "player")]);
  const original = await tracks(page);
  const payloads: string[] = [];
  page.on("request", (request) => {
    if (request.url() === endpoint + "/cue" && request.method() === "POST") payloads.push(request.postData() ?? "");
  });
  const gm = page.getByRole("complementary", { name: "Soundboard" });
  const listener = player.getByRole("complementary", { name: "Table audio" });
  try {
    await page.locator(".scene-tab").filter({ hasText: activeTestScene.name }).click();
    await expect(player.locator(".scene-board")).toHaveAttribute("data-scene-id", activeTestScene.id);
    await button(player, "Table audio").tap();
    await expect(button(player, "Soundboard")).toHaveCount(0);
    await expect(button(listener, "Stop all")).toHaveCount(0);
    await button(listener, "Mute").tap();
    await listener.getByLabel("Master volume").press("Home");
    for (let i = 0; i < 5; i++) await listener.getByLabel("Master volume").press("ArrowRight");
    await expect(listener.getByLabel("Master volume")).toHaveValue("0.25");
    await button(page, "Soundboard").click();
    await gm.getByLabel("Match weather").check();
    await button(gm, "Preview Thunder pass").click();
    await expect(gm.getByText("Private preview · Thunder pass")).toBeVisible();
    await expect.poll(async () => (await playback(page)).local, { timeout: 20_000 }).toBe(3);
    expect(payloads).toEqual([]);
    expect((await playback(player)).starts).toBe(0);
    await expect(player.locator("canvas.scene-weather")).toHaveCount(0);
    await capture(page, info, "private-preview");
    const applied = cueResponse(page);
    await button(gm, "Play cue Thunder pass").click();
    expect((await applied).ok()).toBe(true);
    await expect(player.locator("canvas.scene-weather")).toHaveAttribute("data-weather", "storm");
    await expect(listener).toContainText("Steady rain");
    expect((await playback(player)).starts).toBe(0);
    await capture(player, info, "phone-listener");
    await player.reload();
    await button(player, "Table audio").tap();
    await expect(listener.getByLabel("Master volume")).toHaveValue("0.25");
    await button(listener, "Unmute").tap();
    await expect.poll(async () => (await playback(player)).loops, { timeout: 20_000 }).toEqual([0.125, 0.125]);
    expect((await playback(player)).effects).toBe(0);

    await button(gm, "New cue").click();
    const privateName = "Archive arrival";
    await gm.getByLabel("Cue name").fill(privateName);
    await gm.getByLabel("Scene destination").selectOption("scn_vault_entry");
    await gm.getByLabel("Music source").selectOption("otte:sound/harp");
    await gm.getByLabel("Effect source").selectOption("otte:sound/bell");
    await button(gm, "Tracks").click();
    await button(gm, "Cues").click();
    await expect(gm.getByLabel("Cue name")).toHaveValue(privateName);
    await expect(gm.getByLabel("Scene destination")).toHaveValue("scn_vault_entry");
    await capture(page, info, "cue-editor");
    await button(gm, "Save cue").click();
    await expect(button(gm, "Play cue " + privateName)).toBeEnabled();
    expect(payloads).toHaveLength(1);
    await page.reload();
    await button(page, "Soundboard").click();
    await expect(button(gm, "Play cue " + privateName)).toBeEnabled();
    await capture(page, info, "quick-cues");
    const activated = cueResponse(page);
    await button(gm, "Play cue " + privateName).click();
    const result = await activated;
    expect(result.ok(), await result.text()).toBe(true);
    expect(await result.json()).toMatchObject({ activated: true, playing: 3 });
    await expect(player.locator(".scene-board")).toHaveAttribute("data-scene-id", "scn_vault_entry");
    await expect.poll(async () => (await playback(player)).effects, { timeout: 20_000 }).toBe(1);
    await expect(listener).toContainText("Lantern harp");
    await expect(player.locator("body")).not.toContainText(privateName);
    expect(payloads.join("")).not.toContain(privateName);
    expect(payloads.join("")).not.toContain("url");
    await button(gm, "Mute").click();
    const stopped = cueResponse(page);
    await button(gm, "Stop all").click();
    expect((await stopped).ok()).toBe(true);
    await expect(listener).toContainText("No audio playing");
    await expect.poll(async () => (await playback(player)).loops).toEqual([]);
    expect((await tracks(player))).toHaveLength(0);
    expect(failures).toEqual([]);
  } finally {
    await device.close();
    await clean(page, original);
  }
});

function wave(hz: number) {
  const bytes = Buffer.alloc(44 + 16000);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24);
  bytes.writeUInt32LE(16000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(16000, 40);
  for (let i = 0; i < 8000; i++) bytes.writeInt16LE(Math.round(800 * Math.sin(i * 2 * Math.PI * hz / 8000)), 44 + 2 * i);
  return bytes;
}

test("a GM orders uploaded songs, advances by hand and keeps the current ambience", async ({ page }, info) => {
  test.setTimeout(90_000);
  await observePlayback(page);
  await tableSeat(page, "gm");
  const original = await tracks(page);
  const panel = page.getByRole("complementary", { name: "Soundboard" });
  const playlist = "A moonlit road";
  const names = ["Low tide", "Nightfall"];
  const uploads: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/blob") && request.method() === "GET" && request.resourceType() === "media") uploads.push(request.url());
  });
  try {
    await button(page, "Soundboard").click();
    await button(panel, "Tracks").click();
    await panel.getByText("Link an audio file", { exact: true }).click();
    await panel.getByLabel("Track name").fill("Retain this draft");
    await panel.getByLabel("Track URL").fill("unsupported:example");
    await button(panel, "Add").click();
    await expect(panel.getByRole("alert")).toContainText("Add audio track failed");
    await expect(panel.getByLabel("Track name")).toHaveValue("Retain this draft");
    await expect(panel.getByLabel("Track URL")).toHaveValue("unsupported:example");
    await button(panel, "Dismiss").click();
    await panel.getByLabel("Track name").fill("");
    await panel.getByLabel("Track URL").fill("");
    await panel.getByLabel("Track kind").selectOption("music");
    for (const [i, name] of names.entries()) {
      await panel.getByLabel("Upload audio file").setInputFiles({ name: name + ".wav", mimeType: "audio/wav", buffer: wave(220 + 110 * i) });
      await expect(button(panel, "Play " + name)).toBeVisible({ timeout: 12_000 });
    }
    expect(uploads).toHaveLength(0);
    await button(panel, "Playlists").click();
    await button(panel, "New playlist").click();
    await panel.getByLabel("Playlist name").fill(playlist);
    for (const name of names) {
      await panel.getByLabel("Playlist track").selectOption({ label: "Music · " + name });
      await button(panel, "Add track").click();
    }
    await button(panel, "Move Nightfall up").click();
    await button(panel, "Tracks").click();
    await button(panel, "Playlists").click();
    await expect(panel.getByLabel("Playlist name")).toHaveValue(playlist);
    await capture(page, info, "playlist-edit");
    await button(panel, "Save playlist").click();
    await button(panel, "Cues").click();
    await button(panel, "Play cue Fireside").click();
    await expect(panel.locator(".audio-now")).toContainText("Crackling fire");
    await button(panel, "Playlists").click();
    for (const name of ["Nightfall", "Low tide"]) {
      const applied = cueResponse(page);
      await button(panel, "Play next · " + name).click();
      const result = await applied;
      expect(result.ok(), await result.text()).toBe(true);
      await expect(panel.locator(".audio-now")).toContainText(name);
      await expect(panel.locator(".audio-now")).toContainText("Crackling fire");
      await expect.poll(async () => (await playback(page)).loops.length, { timeout: 20_000 }).toBe(2);
      await capture(page, info, "playlist-live");
    }
    await expect(button(panel, "Play next · Nightfall")).toBeEnabled();
    await button(panel, "Stop all").click();
    await expect(panel).toContainText("No audio playing");
    await page.reload();
    await button(page, "Soundboard").click();
    await button(panel, "Playlists").click();
    await expect(panel).toContainText(playlist);
    await expect(button(panel, "Play next · Nightfall")).toBeEnabled();
  } finally {
    await clean(page, original);
  }
});
