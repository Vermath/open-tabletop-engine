import { expect } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { button, capture, clean, cueResponse, matchesCue, observePlayback, playback, tracks } from "./audio-fixture.js";
import { tableApi, tableRoute, tableSeat } from "./table-seats.js";

test("a private cue can furnish a scene for another GM device without starting playback or sharing its destination", async ({
  page, browser, baseURL, activeTestScene,
}, info) => {
  test.setTimeout(130_000);
  const listener = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" });
  const second = await browser.newContext({ baseURL, viewport: { width: 1150, height: 860 }, reducedMotion: "reduce" });
  const phone = await listener.newPage(), laptop = await second.newPage();
  const url = tableApi + "/scenes/" + activeTestScene.id;
  const sceneRoute = tableRoute(url);
  const privateName = "The queen is hiding below";
  const errors: string[] = [];
  const commands: string[] = [];
  for (const seat of [page, phone, laptop]) {
    seat.on("pageerror", (error) => errors.push(error.message));
    seat.on("request", (req) => {
      if (matchesCue(req.url()) && req.method() === "POST") commands.push(req.postData() ?? "");
    });
  }
  await page.setViewportSize({ width: 1366, height: 850 });
  await observePlayback(phone);
  await Promise.all([tableSeat(page, "gm"), tableSeat(phone, "player")]);
  const original = await tracks(page);
  const desk = page.getByRole("complementary", { name: "Soundboard" });
  const player = phone.getByRole("complementary", { name: "Table audio" });
  const secondDesk = laptop.getByRole("complementary", { name: "Soundboard" });
  try {
    await page.locator(".scene-tab").filter({ hasText: activeTestScene.name }).click();
    await expect(phone.locator(".scene-board")).toHaveAttribute("data-scene-id", activeTestScene.id);
    await button(phone, "Table audio").tap();
    await button(player, "Mute").tap();
    await button(page, "Soundboard").click();
    await button(desk, "New cue").click();
    await desk.getByLabel("Cue name").fill(privateName);
    await desk.getByLabel("Music source").selectOption("otte:sound/harp");
    await desk.getByLabel("Ambience source").selectOption("otte:sound/stream");
    await desk.getByLabel("Scene destination").selectOption("scn_vault_entry");
    await desk.getByLabel("Cue weather").selectOption("storm");
    await button(desk, "Save cue").click();
    await expect(button(desk, "Play cue " + privateName)).toBeEnabled();
    await button(desk, "Map").click();
    await desk.locator(".scene-mix summary").click();
    await desk.getByLabel("Prepare scene mix").selectOption({ label: "My cue · " + privateName });
    await expect(desk.locator(".scene-mix")).toContainText("Lantern harp 50% · Running water 50%");
    await button(desk, "Preview scene mix").click();
    await expect(desk).toContainText("Private preview · Scene mix");
    const written = page.waitForResponse((res) => sceneRoute(res.url()) && res.request().method() === "PATCH");
    await button(desk, "Save scene mix").click();
    const response = await written;
    expect(response.ok(), await response.text()).toBe(true);
    expect(response.request().postDataJSON()).toEqual({
      expectedUpdatedAt: activeTestScene.updatedAt,
      sceneMix: [{ kind: "music", sound: "harp", volume: .5 }, { kind: "ambient", sound: "stream", volume: .5 }],
    });
    await expect(button(desk, "Play scene mix")).toBeEnabled();
    await capture(page, info, "prepared-scene-mix");
    const visitor = await phone.request.get(url);
    expect(visitor.ok()).toBe(true);
    expect((await visitor.json() as Scene).sceneMix).toBeUndefined();
    expect(await tracks(page)).toEqual(original);

    await tableSeat(laptop, "gm");
    await laptop.locator(".scene-tab").filter({ hasText: activeTestScene.name }).click();
    await button(laptop, "Soundboard").click();
    await expect(button(secondDesk, "Play cue " + privateName)).toHaveCount(0);
    await button(secondDesk, "Map").click();
    await secondDesk.locator(".scene-mix summary").click();
    await expect(secondDesk.locator(".scene-mix")).toContainText("Lantern harp 50% · Running water 50%");
    expect(commands).toHaveLength(0);
    expect((await playback(phone)).starts).toBe(0);
    const receipt = cueResponse(laptop);
    await button(secondDesk, "Play scene mix").click();
    expect((await receipt).ok()).toBe(true);
    expect(commands).toHaveLength(1);
    expect(commands[0]).not.toMatch(/queen|scn_vault_entry|weather/);
    await expect(player).toContainText("Running water");
    await expect(phone.locator(".scene-board")).toHaveAttribute("data-scene-id", activeTestScene.id);
    await expect(phone.locator("canvas.scene-weather")).toHaveCount(0);
    expect((await playback(phone)).starts).toBe(0);
    await button(player, "Unmute").tap();
    await expect.poll(async () => (await playback(phone)).loops.length, { timeout: 20_000 }).toBe(2);
    const started = await tracks(laptop);
    await secondDesk.getByLabel("Prepare scene mix").selectOption("remove");
    await button(secondDesk, "Remove scene mix").click();
    await expect(secondDesk.locator(".scene-mix summary")).toContainText("Prepare for GMs");
    expect(await tracks(laptop)).toEqual(started);
    expect(commands).toHaveLength(1);
    expect(errors).toEqual([]);
  } finally {
    await listener.close();
    await second.close();
    await clean(page, original);
  }
});
