import { expect, test, type Page } from "@playwright/test";
import type { Actor, Combat, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { routeOnce } from "./route-once.js";
import { expectCurrentCampaign, tableApi, tableRoute } from "./table-seats.js";

test("a GM splits defeated XP and gives treasure on a phone, recovering a lost distribution response", async ({ page, browser }, info) => {
  test.slow();
  const name = "Aftermath " + crypto.randomUUID().slice(0, 6);
  const table = await temporaryChat(page, name);
  const player = await browser.newPage();
  const post = async <T>(path: string, data: object) => {
    const response = await page.request.post(path, { data, headers: { "idempotency-key": crypto.randomUUID() } });
    await expect(response).toBeOK();
    return response.json() as Promise<T>;
  };
  const version = async () => (await (await page.request.get(table.url)).json()).updatedAt;
  const launch = (page: Page) => page.getByRole("button", { name: "Encounter rewards", exact: true });
  const open = async (page: Page) => {
    await page.goto(table.live);
    await expectCurrentCampaign(page, name);
    await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await selectInspectorPanel(page, "Combat");
  };
  try {
    await table.invitePlayer(player);
    const map = (await (await page.request.get(table.url + "/scenes")).json() as Scene[]).find((row) => row.active)!;
    const combatants: Combat["combatants"] = [];
    const heroes: Actor[] = [];
    for (const [index, character] of ["Pearl", "Rye", "Spider"].entries()) {
      const enemy = index === 2;
      const actor = await post<Actor>(table.url + "/actors", {
        name: character, type: enemy ? "monster" : "character", systemId: "dnd-5e-srd",
        ownerUserId: enemy ? "usr_demo_gm" : "usr_demo_player", expectedUpdatedAt: await version(),
        data: enemy ? { monster: { statBlock: { xp: 75 } }, hp: { current: 0, max: 10 } } :
          { class: "Rogue", level: 1, xp: 280, currency: { gp: 4 }, hp: { current: 10, max: 10 } },
      });
      if (!enemy) heroes.push(actor);
      const token = await placeSceneToken(page.request, map.id, { name: character, actorId: actor.id,
        disposition: enemy ? "hostile" : "friendly", x: 150 + index * 100, y: 150 });
      combatants.push({ id: "seat-" + index, tokenId: token.id, actorId: actor.id, name: character, initiative: 15 - index, defeated: enemy });
    }
    const combat = await post<Combat>(table.url + "/combats", { expectedUpdatedAt: await version(), combatants });
    await Promise.all([open(page), open(player)]);
    await expect(launch(player)).toHaveCount(0);
    await launch(page).click();
    const panel = page.getByRole("dialog", { name: /Encounter rewards|Review rewards|Rewards distributed/ });
    const click = (name: string) => panel.getByRole("button", { name, exact: true }).click();
    await expect(panel).toContainText("Suggested 75 XP");
    await expect(panel).toContainText("Ready for level 2");
    await panel.getByLabel("Total gold (gp)").fill("41");
    await click("Add item");
    await panel.getByLabel("Item name").fill("Silver telescope");
    await panel.getByLabel("Give to").selectOption(heroes[0]!.id);
    await panel.getByLabel("Shared reward note").fill("The old watchtower");
    await expect(panel).toContainText("Draft saved on this device");
    await click("Close rewards");
    await launch(page).click();
    await expect(panel.getByLabel("Item name")).toHaveValue("Silver telescope");
    await page.setViewportSize({ width: 360, height: 760 });
    await click("Review split");
    await expect(panel).toContainText("Left over · 1 XP and 1 gp");
    await expect(panel).toContainText("Silver telescope");
    expect(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("treasure-phone.png") });
    const match = tableRoute(tableApi + "/combats/" + combat.id + "/dnd/settlement");
    await routeOnce(page, match, async (route) => {
      expect(route.request().postDataJSON().action).toBe("distribute");
      const response = await route.fetch();
      await expect(response).toBeOK();
      await route.abort("failed");
    });
    await click("Distribute rewards");
    await click("Retry distribution");
    await expect(panel).toContainText("Rewards distributed");
    await expect.poll(async () => (await (await player.request.get(tableApi + "/actors/" + heroes[0]!.id)).json()).data.xp).toBe(317);
    await expect(player.getByRole("region", { name: "Combat reward history" })).toContainText("Silver telescope");
    const check = await (await page.request.get(table.url + "/combats")).json() as Combat[];
    expect(check.find((row) => row.id === combat.id)!.rewards).toHaveLength(1);
    await click("Open Pearl");
    await expect(panel).toHaveCount(0);
    await selectInspectorPanel(page, "Combat");
    await expect(launch(page)).toHaveCount(0);
  } finally {
    await player.close();
    await table.remove();
  }
});
