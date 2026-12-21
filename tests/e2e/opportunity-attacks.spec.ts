import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse, type Page } from "@playwright/test";
import type { Actor, Campaign, Combat, Scene, Token } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { expectCurrentCampaign, tableApi, tableRoute } from "./table-seats.js";

async function read<T>(request: Promise<APIResponse>): Promise<T> {
  const response = await request;
  await expect(response).toBeOK();
  return response.json();
}

test("a player can withdraw a planned move review, then wait for a GM to spend the exact reviewed Reaction", async ({ page: gm, browser, baseURL }) => {
  test.setTimeout(120_000);
  const viewport = { width: 1450, height: 940 };
  await gm.setViewportSize(viewport);
  const title = "The crossing " + randomUUID().slice(0, 8);
  const table = await temporaryChat(gm, title);
  const context = await browser.newContext({ baseURL, viewport });
  try {
    const player = await context.newPage();
    await table.invitePlayer(player);
    const scene = (await read<Scene[]>(gm.request.get(table.url + "/scenes"))).find(row => row.active)!;
    const sceneUrl = tableApi + "/scenes/" + scene.id;
    const post = async <T>(path: string, values: object) => read<T>(gm.request.post(table.url + path, {
      headers: { "idempotency-key": randomUUID() },
      data: { ...values, expectedUpdatedAt: (await read<Campaign>(gm.request.get(table.url))).updatedAt },
    }));
    const combatants: Combat["combatants"] = [];
    for (const [index, name] of ["Runner", "Watcher"].entries()) {
      const ownerUserId = index ? "usr_demo_gm" : "usr_demo_player";
      const actor = await post<Actor>("/actors", {
        name, type: "character", systemId: "dnd-5e-srd", ownerUserId,
        data: {
          class: "Fighter", level: 1, hp: { current: 40, max: 40 }, proficiencyBonus: 2,
          attributes: { strength: 14, dexterity: 12, constitution: 13, intelligence: 10, wisdom: 10, charisma: 11 },
        },
      });
      const token = await placeSceneToken(gm.request, scene.id, {
        name, actorId: actor.id, ownerUserIds: [ownerUserId], x: index ? 100 : 150, y: 250,
        disposition: index ? "hostile" : "friendly",
      });
      combatants.push({ id: "guard-" + index, tokenId: token.id, actorId: actor.id, name, initiative: 18 - index, defeated: false });
    }
    const combat = await post<Combat>("/combats", { combatants });
    const runnerId = combatants[0]!.tokenId;
    const watcher = () => read<Actor>(gm.request.get(tableApi + "/actors/" + combatants[1]!.actorId));
    const runner = async () => (await read<Token[]>(gm.request.get(sceneUrl + "/tokens"))).find(row => row.id === runnerId);
    const review = (seat: Page) => seat.getByRole("dialog", { name: "Opportunity attacks", exact: true });
    const open = async (seat: Page) => {
      await seat.goto(table.live);
      await expectCurrentCampaign(seat, title);
      await expect(seat.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
      await expect(seat.locator("#table-battle-map")).toBeVisible();
    };
    await Promise.all([open(player), open(gm)]);

    const map = player.locator("#table-battle-map");
    const planner = player.getByRole("dialog", { name: "Plan move for Runner" });
    async function plan() {
      await map.locator('button[data-token-id="' + runnerId + '"]').press("Shift+F10");
      await player.getByRole("menuitem", { name: "Plan move" }).click();
      await expect(planner).toBeVisible({ timeout: 20_000 });
    }
    await plan();
    await map.locator(".movement-destination").press("ArrowRight");
    const warning = planner.getByRole("checkbox", { name: /Watcher on step 1/ });
    await expect(warning).toBeVisible();

    const inbox = gm.getByRole("button", { name: "Opportunity attacks · 1" });
    async function pause() {
      await planner.getByRole("button", { name: "Pause for reactions" }).click();
      await review(player).getByRole("button", { name: "Request GM review" }).click();
      await expect(review(player).getByRole("heading", { name: "Waiting for the GM" })).toBeVisible();
      await expect(inbox).toBeVisible();
    }
    await pause();
    // A player can leave even if the GM is unavailable. The host keeps
    // the request, the device keeps the route, and neither commits a move.
    await review(player).getByRole("button", { name: "Back to planner" }).click();
    await planner.getByRole("button", { name: "Close planner" }).click();
    await expect(planner).toHaveCount(0);
    await player.getByRole("button", { name: "Opportunity attacks · 1" }).click();
    await review(player).getByRole("button", { name: "Withdraw request" }).click();
    await expect(review(player)).toContainText("Review closed");
    await expect(inbox).toHaveCount(0);
    await review(player).getByRole("button", { name: "Back to table" }).click();
    await plan();
    await planner.getByRole("button", { name: "Resume plan" }).click();
    await expect(warning).toBeVisible();
    await pause();
    await inbox.click();
    await expect(review(gm).getByLabel("Attack before leaving reach").locator("option:checked")).toHaveText("Step 1 · Watcher · Unarmed Strike");
    await review(gm).getByRole("button", { name: "Roll and review" }).click();
    const outcome = review(gm).locator(".opportunity-outcome");
    await expect(outcome).toContainText("Kept d20 rolled");
    const original = await outcome.innerText();
    await expect(review(player)).not.toContainText("Kept d20 rolled");
    expect((await watcher()).data.rulesEngine ?? {}).not.toMatchObject({ reactions: { [combat.id]: expect.anything() } });
    expect(await runner()).toMatchObject({ x: 150, y: 250 });

    await gm.reload();
    await expectCurrentCampaign(gm, title);
    await inbox.click();
    await expect(outcome).toHaveText(original, { useInnerText: true });
    await review(gm).getByRole("button", { name: /^Spend Reaction/ }).click();
    await expect(review(gm)).toContainText("Reaction spent.");
    expect((await watcher()).data.rulesEngine).toMatchObject({ reactions: { [combat.id]: { round: combat.round } } });
    expect(await runner()).toMatchObject({ x: 150, y: 250 });
    await expect(review(player)).toContainText("This review ended");
    await review(player).getByRole("button", { name: "Back to planner" }).click();
    await warning.check();
    const matches = tableRoute(sceneUrl + "/tokens/move");
    const moved = player.waitForResponse(response => matches(response.url()) && response.request().method() === "POST");
    await planner.getByRole("button", { name: "Confirm move" }).click();
    const response = await moved;
    expect(response.ok(), await response.text()).toBe(true);
    expect(await runner()).toMatchObject({ x: 200, y: 250 });
  } finally {
    await context.close();
    await table.remove();
  }
});
