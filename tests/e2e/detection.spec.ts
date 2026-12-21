import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { Actor, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign } from "./table-seats.js";

test("the GM compares a hidden creature against a private Search and reveals it only on confirmation", async ({ page: gm, browser }, info) => {
  test.slow();
  const title = "Secret tracks " + randomUUID().slice(0, 8);
  const table = await temporaryChat(gm, title);
  const player = await browser.newPage();
  const create = async (resource: string, data: object) => {
    const response = await gm.request.post(table.url + "/systems/dnd-5e-srd/" + resource,
      { headers: { "idempotency-key": randomUUID() }, data });
    await expect(response).toBeOK();
    return (await response.json()).actor as Actor;
  };
  const dialog = (page: Page) => page.getByRole("dialog", { name: "Hide & Search", exact: true });
  const piece = (page: Page, tokenId: string) => page.locator('button[data-token-id="' + tokenId + '"]');
  async function open(page: Page, tokenId: string) {
    await page.goto(table.live);
    await expectCurrentCampaign(page, title);
    await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await selectInspectorPanel(page, "Actors");
    await piece(page, tokenId).click();
    await page.getByRole("button", { name: "Hide & Search", exact: true }).click();
    await expect(dialog(page)).toContainText("Passive Perception");
  }
  try {
    await table.invitePlayer(player);
    const hero = await create("characters", { templateId: "monk", name: "Nightingale", ownerUserId: "usr_demo_player" });
    const creature = await create("monsters", { threatId: "giant-spider", name: "Sentinel", ownerUserId: "usr_demo_gm" });
    const scenes = await gm.request.get(table.url + "/scenes");
    await expect(scenes).toBeOK();
    const scene = (await scenes.json() as Scene[]).find(row => row.active)!;
    const scout = await placeSceneToken(gm.request, scene.id, {
      actorId: hero.id, name: hero.name, ownerUserIds: ["usr_demo_player"], x: 250, y: 250,
    });
    const secret = await placeSceneToken(gm.request, scene.id, {
      actorId: creature.id, name: "Under the bridge", x: 350, y: 250, layer: "player", disposition: "hostile", hidden: true,
    });
    const campaign = await gm.request.get(table.url);
    await expect(campaign).toBeOK();
    const started = await gm.request.post(table.url + "/combats/start", {
      headers: { "idempotency-key": randomUUID() },
      data: {
        sceneId: scene.id, expectedUpdatedAt: (await campaign.json()).updatedAt,
        participants: [{ tokenId: scout.id, initiativeMode: "manual", initiative: 17 }],
      },
    });
    await expect(started).toBeOK();
    await Promise.all([open(gm, secret.id), open(player, scout.id)]);
    await dialog(gm).getByLabel("Fixed Hide DC").fill("1");
    await dialog(gm).getByRole("button", { name: "Set Hide DC" }).click();
    const observers = dialog(gm).getByRole("region", { name: "Other observers" });
    await expect(observers).toContainText(hero.name);
    await expect(observers).toContainText("Passive meets DC");
    await expect(dialog(player).getByLabel("Fixed Hide DC")).toHaveCount(0);
    await expect(piece(player, secret.id)).toHaveCount(0);
    await dialog(player).getByRole("button", { name: /^Search · / }).click();
    await expect(dialog(player)).toContainText(/Search \d+/);
    await expect(observers).toContainText("Passive and Search meet DC");
    const costs = dialog(player).locator("summary").filter({ hasText: "Spend an action with a check" });
    await costs.click();
    await dialog(player).getByRole("button", { name: "Spend Action and Search" }).click();
    await expect(dialog(player).getByText("Action spent", { exact: true })).toBeVisible();
    await costs.click();
    await expect(dialog(player).getByText(/Standard Action already used/)).toBeVisible();
    await costs.click();
    await expect(dialog(player)).not.toContainText(secret.name);
    await expect(piece(player, secret.id)).toHaveCount(0);
    await player.setViewportSize({ width: 390, height: 844 });
    await expect(dialog(player)).toBeVisible();
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await gm.screenshot({ path: info.outputPath("detection-review.png") });
      await player.screenshot({ path: info.outputPath("detection-phone.png") });
    }
    await player.setViewportSize({ width: 1366, height: 900 });
    await dialog(player).getByRole("button", { name: "Close private checks" }).click();
    await dialog(gm).getByRole("button", { name: /Reveal on map/ }).click();
    await expect(piece(player, secret.id)).toHaveCount(0);
    await dialog(gm).getByRole("button", { name: "Confirm reveal" }).click();
    await expect(piece(player, secret.id)).toBeVisible();
    await dialog(gm).getByRole("button", { name: "End Hide" }).click();
    await expect(observers).toHaveCount(0);
  } finally {
    await player.close();
    await table.remove();
  }
});
