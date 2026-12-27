import { expect, type Page } from "@playwright/test";
import { selectTestScene, test } from "./active-scene-fixture.js";
import { button, capture, clean, cueResponse, matchesCue, observePlayback, playback, tracks } from "./audio-fixture.js";
import { blockNextDraftRemoval } from "./device-drafts.js";
import { expectEmberTable, tableSeat } from "./table-seats.js";

test("the soundboard keeps a draft during playback browsing and retries cleanup without repeating a cue change", async ({ page }) => {
  test.setTimeout(60_000);
  await tableSeat(page, "gm");
  const panel = page.getByRole("complementary", { name: "Soundboard" });
  const name = panel.getByLabel("Cue name");
  const stored = () => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.includes("otte:draft:audio-cue:"))?.[1]);
  const playbackRequests: string[] = [];
  page.on("request", (request) => {
    if (matchesCue(request.url()) && request.method() === "POST") playbackRequests.push(request.url());
  });
  await button(page, "Soundboard").click();
  await button(panel, "Edit Fireside").click();
  await name.fill("Unfinished music");
  const original = await stored();
  await button(panel, "Back to cues").click();
  await expect(button(panel, "Play cue Fireside")).toBeVisible();
  await expect(button(panel, "Play cue Fireside")).toContainText("Fireside");
  await expect(button(panel, "Edit Fireside")).toHaveCount(0);
  await expect(button(panel, "New cue")).toHaveCount(0);
  expect(await stored()).toBe(original);
  await button(panel, "Resume cue draft").click();
  await expect(name).toHaveValue("Unfinished music");
  await blockNextDraftRemoval(page, "audio-cue");
  await button(panel, "Discard draft").click();
  await expect(name).toHaveValue("Unfinished music");
  await expect(panel).toContainText("Couldn’t remove the draft from this device");
  expect(await stored()).toContain("Unfinished music");
  await button(panel, "Back to cues").click();
  await button(panel, "Resume cue draft").click();
  await expect(name).toHaveValue("Unfinished music");
  await button(panel, "Discard draft").click();
  await expect(name).toHaveCount(0);
  expect(await stored()).toBeUndefined();

  await button(panel, "Edit Fireside").click();
  await name.fill("Evening fire");
  await blockNextDraftRemoval(page, "audio-cue");
  await button(panel, "Save cue").click();
  await expect(panel).toContainText("Cue saved. Could not clear the draft on this device.");
  await expect(button(panel, "Play cue Evening fire")).toHaveCount(1);
  expect(await stored()).toContain("Evening fire");
  await button(panel, "Retry clearing draft").click();
  await expect(button(panel, "Retry clearing draft")).toHaveCount(0);
  expect(await stored()).toBeUndefined();
  await page.reload();
  await expectEmberTable(page);
  await button(page, "Soundboard").click();
  await expect(button(panel, "Play cue Evening fire")).toHaveCount(1);

  await button(panel, "Edit Evening fire").click();
  await name.fill("Revised fire");
  await button(panel, "Delete cue").click();
  await blockNextDraftRemoval(page, "audio-cue");
  await button(panel, "Remove cue from this device").click();
  await expect(panel).toContainText("Cue removed. Could not clear the draft on this device.");
  await button(panel, "Retry clearing draft").click();
  await expect(button(panel, "Play cue Evening fire")).toHaveCount(0);
  expect(await stored()).toBeUndefined();
  expect(playbackRequests).toEqual([]);
});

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
    if (matchesCue(request.url()) && request.method() === "POST") payloads.push(request.postData() ?? "");
  });
  const gm = page.getByRole("complementary", { name: "Soundboard" });
  const listener = player.getByRole("complementary", { name: "Table audio" });
  try {
    await selectTestScene(page, activeTestScene);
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
    await button(gm, "Close soundboard").click();
    await expect(gm).toHaveCount(0);
    await button(page, "Soundboard").click();
    await expect(gm.getByText("Draft restored from this device.")).toBeVisible();
    await expect(gm.getByLabel("Cue name")).toHaveValue(privateName);
    await expect(gm.getByLabel("Scene destination")).toHaveValue("scn_vault_entry");
    await expect(gm.getByLabel("Music source")).toHaveValue("otte:sound/harp");
    await expect(gm.getByLabel("Effect source")).toHaveValue("otte:sound/bell");
    expect(payloads).toHaveLength(1);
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
    const upload = panel.getByLabel("Upload audio file");
    for (const [i, name] of names.entries()) {
      // A saved track appears on acknowledgement, while the follow-up
      // refresh still has the upload control disabled. setInputFiles skips
      // actionability checks, so wait until a user could choose the next file.
      await expect(upload).toBeEnabled();
      await upload.setInputFiles({ name: name + ".wav", mimeType: "audio/wav", buffer: wave(220 + 110 * i) });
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
    await page.reload();
    await expectEmberTable(page);
    await button(page, "Soundboard").click();
    await expect(button(panel, "Playlists")).toHaveAttribute("aria-pressed", "true");
    await expect(panel.getByLabel("Playlist name")).toHaveValue(playlist);
    await expect(panel.getByRole("list", { name: "Track order" }).locator("li").first()).toContainText("Nightfall");
    const draft = await page.evaluate(() => Object.entries(localStorage).find(([key]) => key.includes("otte:draft:audio-playlist:"))?.[1]);
    expect(draft).toContain(playlist);
    expect(draft).not.toMatch(/https?:|blob:|\/media|\/assets|Nightfall|Low tide/);
    await capture(page, info, "playlist-edit");
    await button(panel, "Save playlist").click();
    await expect(panel.getByLabel("Playlist name")).toHaveCount(0);
    expect(await page.evaluate(() => Object.keys(localStorage).some((key) => key.includes("otte:draft:audio-playlist:")))).toBe(false);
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

test("listening permissions and mute follow the same account across tabs without changing table playback", async ({ page }) => {
  test.setTimeout(75_000);
  // A returning account previously allowed external files. No linked source
  // is started and this test never contacts a third-party host.
  await page.addInitScript(() => {
    localStorage.setItem("otte:audio:" + JSON.stringify(["camp_demo", "usr_demo_player"]) + ":listen",
      JSON.stringify({ masterVolume: .7, muted: true, linked: true, files: true }));
  });
  await tableSeat(page, "player");
  const peer = await page.context().newPage();
  try {
    const commands: string[] = [];
    for (const tab of [page, peer]) tab.on("request", (request) => {
      if (request.url().includes("/api/v1/") && request.url().includes("/audio") && request.method() !== "GET") commands.push(request.url());
    });
    await peer.goto("/");
    await expectEmberTable(peer);
    await button(peer, "Live Table").click();
    const listen = async (tab: Page) => {
      await button(tab, "Table audio").click();
      const panel = tab.getByRole("complementary", { name: "Table audio" });
      await panel.locator(".audio-device summary").click();
      await expect(panel.getByLabel("Allow audio from linked sites")).toBeChecked();
      await expect(button(panel, "Unmute")).toBeVisible();
      return panel;
    };
    const [first, second] = await Promise.all([listen(page), listen(peer)]);
    await second.getByLabel("Allow audio from linked sites").click();
    await expect(first.getByLabel("Allow audio from linked sites").and(first.locator(":checked"))).toHaveCount(0);
    await first.getByLabel("Play audio files").uncheck();
    await expect(second.getByLabel("Play audio files")).not.toBeChecked();
    await button(second, "Unmute").click();
    await expect(button(first, "Mute")).toBeVisible();
    await first.getByLabel("Master volume").press("End");
    await expect(second.getByLabel("Master volume")).toHaveValue("1");
    await button(first, "Mute").click();
    await expect(button(second, "Unmute")).toBeVisible();
    await expect(second.getByLabel("Allow audio from linked sites").and(second.locator(":checked"))).toHaveCount(0);
    expect(commands).toEqual([]);
  } finally { await peer.close(); }
});
