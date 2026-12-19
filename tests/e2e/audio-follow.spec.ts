import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { button } from "./audio-fixture.js";
import { expectCurrentCampaign, tableRoute, temporaryCampaign } from "./table-seats.js";

test("a delayed sound cue follows the activated map after its own broadcast refresh without playing twice", async ({ page }) => {
  test.setTimeout(75_000);
  const name = "Cue rehearsal " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  try {
    const current = await page.request.get(campaign.url);
    await expect(current).toBeOK();
    const created = await page.request.post(campaign.url + "/scenes", {
      headers: { "idempotency-key": randomUUID() },
      data: { name: "Bell tower", width: 800, height: 600, gridType: "square", gridSize: 50,
        active: false, expectedUpdatedAt: (await current.json()).updatedAt },
    });
    await expect(created).toBeOK();
    const destination = await created.json() as Scene;
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    const board = page.locator(".scene-board");
    await expect(board).toBeVisible();
    await expect(board).not.toHaveAttribute("data-scene-id", destination.id);
    const desk = page.getByRole("complementary", { name: "Soundboard" });
    await button(page, "Soundboard").click();
    await button(desk, "Edit Fireside").click();
    await desk.getByLabel("Scene destination").selectOption(destination.id);
    const play = button(desk, "Play cue Fireside");

    // Keep the sender's first read open until the same cue's realtime
    // notification has made the client fetch a newer campaign snapshot.
    const snapshot = campaign.url + "/snapshot";
    const cue = tableRoute(campaign.url + "/audio/cue");
    let writes = 0;
    page.on("request", request => { if (request.method() === "POST" && cue(request.url())) writes++; });
    let held = false;
    await page.route(tableRoute(snapshot + "?sceneId=" + encodeURIComponent(destination.id)), async route => {
      held = true;
      const response = await route.fetch();
      await hold;
      await route.fulfill({ response });
    }, { times: 1 });
    const [posted, broadcast] = await Promise.all([
      page.waitForResponse(response => response.request().method() === "POST" && cue(response.url())),
      page.waitForResponse(response => held && response.request().method() === "GET" &&
        new URL(response.url()).pathname === new URL(snapshot).pathname),
      play.click(),
    ]);
    expect(posted.ok()).toBe(true);
    expect(await posted.json()).toMatchObject({ activated: true });
    expect(broadcast.ok()).toBe(true);
    expect((await broadcast.json()).scenes).toContainEqual(expect.objectContaining({ id: destination.id, active: true }));
    release();
    await expect(board).toHaveAttribute("data-scene-id", destination.id, { timeout: 15_000 });
    await expect(play).toBeEnabled();
    expect(writes).toBe(1);
  } finally {
    release();
    await campaign.remove();
  }
});
