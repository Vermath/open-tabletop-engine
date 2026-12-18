import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Scene, Token } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { button, capture, clean, cueResponse, observePlayback, playback, tracks } from "./audio-fixture.js";
import { tableApi, tableSeat } from "./table-seats.js";

test("a GM places a stream and a phone hears distance and closed doors from its own token", async ({ page, browser, request, baseURL, activeTestScene }, info) => {
  test.setTimeout(140_000);
  const url = tableApi + "/scenes/" + activeTestScene.id;
  const headers = (user = "usr_demo_gm") => ({ "x-user-id": user, "idempotency-key": randomUUID() });
  const scene = async (user?: string) => (await (await request.get(url, { headers: headers(user) })).json()) as Scene;
  const door = { kind: "door", id: "water-gate", x1: 425, x2: 425, y1: 100, y2: 500, open: false, blocksMovement: true, blocksVision: true };
  const wall = await request.patch(url, { headers: headers(), data: { expectedUpdatedAt: activeTestScene.updatedAt, walls: [door] } });
  expect(wall.ok(), await wall.text()).toBe(true);
  const tokenResponse = await request.post(url + "/tokens", { headers: headers(), data: {
    name: "Scout", x: 375, y: 275, width: 50, height: 50, ownerUserIds: ["usr_demo_player"], expectedUpdatedAt: (await scene()).updatedAt,
  } });
  expect(tokenResponse.ok(), await tokenResponse.text()).toBe(true);
  const scout = await tokenResponse.json() as Token;
  const device = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" });
  const player = await device.newPage();
  const failures: string[] = [];
  for (const seat of [page, player]) seat.on("pageerror", (error) => failures.push(error.message));
  await Promise.all([observePlayback(page), observePlayback(player)]);
  await Promise.all([tableSeat(page, "gm"), tableSeat(player, "player")]);
  const original = await tracks(page);
  const desk = page.getByRole("complementary", { name: "Soundboard" });
  const listener = player.getByRole("complementary", { name: "Table audio" });
  const heard = listener.locator(".audio-nearby");
  const gains = async () => (await playback(player)).loops.map((gain) => Math.round(gain * 10000));
  try {
    await page.locator(".scene-tab").filter({ hasText: activeTestScene.name }).click();
    await expect(player.locator(".scene-board")).toHaveAttribute("data-scene-id", activeTestScene.id);
    await button(player, "Table audio").tap();
    await button(listener, "Mute").tap();
    await expect(button(listener, "Map")).toHaveCount(0);
    await button(page, "Soundboard").click();
    await button(desk, "Map").click();
    await button(desk, "Add sound").click();
    await desk.getByLabel("Sound type").selectOption("stream");
    await desk.getByRole("application", { name: "Map sound placement" }).press("ArrowRight");
    const deviceDraft = () => page.evaluate(() => Object.keys(localStorage)
      .filter((key) => key.includes("otte:draft:map-sounds:")).map((key) => localStorage.getItem(key)));
    await button(desk, "Close soundboard").click();
    await expect(desk).toHaveCount(0);
    const saved = await deviceDraft();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toContain("stream");
    expect(saved[0]).not.toMatch(/tokens|player|assetId|url|base|playing/);
    expect((await scene()).soundZones ?? []).toEqual([]);
    await button(page, "Soundboard").click();
    await button(desk, "Map").click();
    await expect(desk).toContainText("Draft restored from this device");
    await expect(desk.getByLabel("Sound type")).toHaveValue("stream");
    await button(desk, "Listen here").click();
    await desk.getByRole("application", { name: "Map listening point" }).press("ArrowLeft");
    await expect(desk.locator(".map-sound-check")).toContainText("Running water 15%");
    await button(desk, "Listen privately").click();
    await expect(desk).toContainText("Private preview · Map sounds");
    await expect.poll(async () => (await playback(page)).local, { timeout: 20_000 }).toBe(1);
    await expect(heard).toHaveCount(0);
    await capture(page, info, "private-listening-point");
    await button(desk, "Save map sounds").click();
    await expect(button(desk, "Play map ambience")).toBeEnabled();
    expect(await deviceDraft()).toHaveLength(0);
    expect((await scene()).soundZones).toEqual([{ sound: "stream", volume: .65, radius: 250, x: 450, y: 300, walls: "muffle" }]);
    expect((await scene("usr_demo_player")).soundZones).toBeUndefined();
    const started = cueResponse(page);
    await button(desk, "Play map ambience").click();
    expect((await started).ok()).toBe(true);
    await expect(heard).toHaveText("Nearby · Running water 15%");
    expect((await playback(player)).starts).toBe(0);
    await button(listener, "Unmute").tap();
    await expect.poll(gains, { timeout: 20_000 }).toEqual([960]);
    const opened = await request.patch(url + "/walls/" + door.id, { headers: headers(), data: {
      expectedUpdatedAt: (await scene()).updatedAt, open: true,
    } });
    expect(opened.ok(), await opened.text()).toBe(true);
    await expect(heard).toHaveText("Nearby · Running water 58%");
    await expect.poll(gains).toEqual([3712]);
    expect((await playback(player)).starts).toBe(1);
    await capture(player, info, "nearby-stream");
    await listener.getByText("Listening on this device").tap();
    await listener.getByLabel("Hear nearby map sounds").uncheck();
    await expect.poll(gains).toEqual([]);
    await player.reload();
    await button(player, "Table audio").tap();
    await expect(heard).toHaveText("Map sounds off on this device");
    await listener.getByText("Listening on this device").tap();
    await listener.getByLabel("Hear nearby map sounds").check();
    await expect.poll(gains, { timeout: 20_000 }).toEqual([3712]);
    const moved = await request.post(url + "/tokens/move", { headers: headers("usr_demo_player"), data: {
      expectedSceneUpdatedAt: (await scene()).updatedAt,
      changes: [{ tokenId: scout.id, x: 75, y: 275, expectedUpdatedAt: scout.updatedAt }],
    } });
    expect(moved.ok(), await moved.text()).toBe(true);
    await expect(heard).toHaveText("No sounds nearby");
    await expect.poll(gains).toEqual([]);
    await button(desk, "Stop map ambience").click();
    await expect(listener).toContainText("No audio playing");
    await expect(heard).toHaveCount(0);
    expect(failures).toEqual([]);
  } finally {
    await clean(page, original);
    await device.close();
  }
});
