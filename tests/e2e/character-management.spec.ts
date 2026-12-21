import { expect, test, type Page } from "@playwright/test";
import type { Actor, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { routeOnce } from "./route-once.js";
import { expectCurrentCampaign, tableApi, tableRoute } from "./table-seats.js";

test("the owner prints a level, the GM copies it once and undoes the original without changing the copy", async ({ page: gm, browser }, info) => {
  test.slow();
  const table = "Trail records " + crypto.randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, table);
  const player = await browser.newPage();
  const post = async (path: string, data: object) => {
    const response = await gm.request.post(path, { data, headers: { "idempotency-key": crypto.randomUUID() } });
    await expect(response).toBeOK();
    return response.json();
  };
  const tool = (page: Page, name: string) => page.getByRole("group", { name: "Character tools" }).getByRole("button", { name, exact: true });
  const close = (page: Page) => page.getByRole("button", { name: "Close character tools" }).click();
  try {
    await campaign.invitePlayer(player);
    const system = campaign.url + "/systems/dnd-5e-srd";
    const { actor } = await post(system + "/characters", {
      templateId: "monk", name: "Lantern keeper", ownerUserId: "usr_demo_player",
    }) as { actor: Actor };
    const source = system + "/actors/" + actor.id;
    const scenes = await gm.request.get(campaign.url + "/scenes");
    await expect(scenes).toBeOK();
    const scene = (await scenes.json() as Scene[]).find((row) => row.active)!;
    await placeSceneToken(gm.request, scene.id, { name: actor.name, actorId: actor.id, ownerUserIds: ["usr_demo_player"], x: 200, y: 200 });
    const preview = await post(source + "/rules-preview", {
      operation: "advancement", prepare: true, optionId: "level-up", hitPointMode: "fixed",
    });
    expect(preview.status, JSON.stringify(preview.blockers)).toBe("ready");
    await post(source + "/advance", {
      preparedPreviewKey: preview.preparation.preparedPreviewKey, expectedUpdatedAt: preview.preparation.actorUpdatedAt,
    });
    async function open(page: Page, reload = false) {
      if (reload) await page.reload();
      else await page.goto(campaign.live);
      await expectCurrentCampaign(page, table);
      await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
      await page.getByRole("region", { name: "Party", exact: true }).getByRole("button").filter({ hasText: actor.name }).click();
      await expect(tool(page, "Print character")).toBeEnabled();
    }
    await Promise.all([open(gm), open(player)]);
    await expect(tool(player, "Duplicate")).toHaveCount(0);
    await tool(player, "Print character").click();
    const paper = player.getByRole("article", { name: "Printable character" });
    await expect(paper).toContainText("Monk 2");
    await expect(paper).toContainText("Dexterity");
    await player.emulateMedia({ media: "print" });
    await expect(paper).toBeVisible();
    await expect(player.locator("#workspace-inspector")).toBeHidden();
    await expect(player.getByRole("button", { name: "Print or save PDF" })).toBeHidden();
    if (process.env.OTTE_E2E_EVIDENCE === "true") await player.screenshot({ path: info.outputPath("paper.png"), fullPage: true });
    await player.emulateMedia({ media: "screen" });
    const desktop = player.viewportSize()!;
    await player.setViewportSize({ width: 375, height: 750 });
    await expect(paper).toBeVisible();
    expect(await paper.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await player.setViewportSize(desktop);
    await close(player);
    await tool(player, "Level history").click();
    const history = (page: Page) => page.getByRole("dialog", { name: "Level history" });
    await expect(history(player)).toContainText("Monk 2");
    await expect(history(player)).toContainText("Only a GM");
    await expect(history(player).getByRole("button", { name: "Undo last advancement" })).toHaveCount(0);
    await close(player);

    await tool(gm, "Duplicate").click();
    const dialog = gm.getByRole("dialog", { name: "Duplicate character" });
    const name = "Pathfinder";
    await dialog.getByLabel("New character name").fill(name);
    const duplicate = tableRoute(source + "/duplicate");
    let copiedId = "";
    await routeOnce(gm, duplicate, async (route) => {
      expect(route.request().method()).toBe("POST");
      const response = await route.fetch();
      await expect(response).toBeOK();
      copiedId = (await response.json()).actorId;
      await route.abort("failed");
    });
    await dialog.getByRole("button", { name: "Create independent copy" }).click();
    const replay = gm.waitForResponse((r) => r.request().method() === "POST" && duplicate(r.url()));
    await dialog.getByRole("button", { name: "Retry request" }).click();
    expect((await replay).headers()["idempotency-replayed"]).toBe("true");
    await expect(dialog.getByRole("button", { name: "Open copy" })).toBeVisible();
    await close(gm);
    await tool(gm, "Level history").click();
    await expect(history(gm)).toContainText("Monk 2");
    await history(gm).getByRole("button", { name: "Undo last advancement" }).click();
    if (process.env.OTTE_E2E_EVIDENCE === "true") await gm.screenshot({ path: info.outputPath("undo.png") });
    await history(gm).getByRole("button", { name: "Confirm undo" }).click();
    await expect(history(gm)).toContainText("Advancement undone");
    await close(gm);
    await tool(player, "Print character").click();
    await expect(paper).toContainText("Monk 1");
    await close(player);
    await open(gm, true);
    await tool(gm, "Level history").click();
    await expect(history(gm)).toContainText("Undone");
    await expect(history(gm).getByRole("button", { name: "Undo last advancement" })).toHaveCount(0);
    const records = await gm.request.get(campaign.url + "/actors");
    await expect(records).toBeOK();
    expect((await records.json() as Actor[]).filter((row) => row.name === name)).toMatchObject([
      { id: copiedId, ownerUserId: "usr_demo_gm", data: { level: 2 } },
    ]);
    expect((await player.request.get(system + "/actors/" + copiedId + "/advancement/history")).status()).toBe(403);
    const current = await gm.request.get(tableApi + "/actors/" + actor.id);
    await expect(current).toBeOK();
    expect((await current.json()).data).toMatchObject({ level: 1 });
  } finally {
    await player.close();
    await campaign.remove();
  }
});
