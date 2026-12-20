import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { button } from "./audio-fixture.js";
import { routeOnce } from "./route-once.js";
import { expectCurrentCampaign, tableRoute, temporaryCampaign } from "./table-seats.js";

test("a delayed sound cue follows the activated map after its own broadcast refresh without playing twice", async ({ page }) => {
  test.setTimeout(75_000);
  const name = "Cue rehearsal " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  let waitForDestination = false;
  let deliver!: () => void;
  const destinationStarted = new Promise<void>(resolve => { deliver = resolve; });
  await page.routeWebSocket(/\/api\/v1\/realtime\?/, client => {
    const server = client.connectToServer();
    server.onMessage(async message => {
      if (waitForDestination) await destinationStarted;
      client.send(message);
    });
  });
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

    // Deliver the real cue events after the destination read starts. Keep
    // that response open until the broadcast has triggered a newer read.
    const snapshot = campaign.url + "/snapshot";
    const cue = tableRoute(campaign.url + "/audio/cue");
    let writes = 0;
    page.on("request", request => { if (request.method() === "POST" && cue(request.url())) writes++; });
    let held = false;
    await routeOnce(page, tableRoute(snapshot + "?sceneId=" + encodeURIComponent(destination.id)), async route => {
      const response = await route.fetch();
      await expect(response).toBeOK();
      held = true;
      deliver();
      await hold;
      await route.fulfill({ response });
    });
    waitForDestination = true;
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
    deliver();
    release();
    await campaign.remove();
  }
});
