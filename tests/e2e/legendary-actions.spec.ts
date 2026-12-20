import { expect, test, type Page } from "@playwright/test";
import type { Actor, Combat, Dnd5eSrdLegendaryActionSpendResult, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi, tableRoute } from "./table-seats.js";

test("the GM resolves a last-chance legendary strike in a duel and recharges in the lair", async ({ page, browser }, info) => {
  test.slow();
  const name = "Flooded cave " + crypto.randomUUID().slice(0, 6);
  const table = await temporaryChat(page, name);
  const player = await browser.newPage();
  const post = async <T>(path: string, data: object) => {
    const response = await page.request.post(table.url + path, { data, headers: { "idempotency-key": crypto.randomUUID() } });
    await expect(response).toBeOK();
    return response.json() as Promise<T>;
  };
  const version = async () => (await (await page.request.get(table.url)).json()).updatedAt;
  const open = async (seat: Page) => {
    await seat.goto(table.live);
    await expectCurrentCampaign(seat, name);
    await expect(seat.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await selectInspectorPanel(seat, "Combat");
    await expect(seat.getByLabel("Combat summary")).toContainText("2 combatants");
  };
  try {
    await table.invitePlayer(player);
    const hero = await post<Actor>("/actors", {
      name: "Bran", type: "character", systemId: "dnd-5e-srd", ownerUserId: "usr_demo_player",
      expectedUpdatedAt: await version(), data: { class: "Fighter", level: 3, hp: { current: 40, max: 40 } },
    });
    const { actor: monster } = await post<{ actor: Actor }>("/systems/dnd-5e-srd/monsters", {
      threatId: "aboleth", name: "The Pale One", ownerUserId: "usr_demo_gm",
    });
    const scene = (await (await page.request.get(table.url + "/scenes")).json() as Scene[]).find((row) => row.active)!;
    const combatants: Combat["combatants"] = [];
    for (const [i, actor] of [hero, monster].entries()) {
      const token = await placeSceneToken(page.request, scene.id, {
        name: actor.name, actorId: actor.id, disposition: i ? "hostile" : "friendly", x: 150 + 50 * i, y: 150,
      });
      combatants.push({ id: "duel-" + i, actorId: actor.id, tokenId: token.id, name: actor.name, initiative: 18 - i, defeated: false });
    }
    const combat = await post<Combat>("/combats", { expectedUpdatedAt: await version(), combatants });
    await Promise.all([open(page), open(player)]);
    const title = /The Pale One · Last chance before recharge/;
    await expect(player.getByText(title)).toHaveCount(0);
    await page.getByText(title).click();
    const prompt = page.getByRole("article", { name: "The Pale One legendary action prompt" });
    await prompt.getByRole("checkbox", { name: /In lair/ }).check();
    await prompt.getByLabel("The Pale One legendary action option").selectOption("Lash");
    await prompt.getByRole("combobox", { name: "Resolve", exact: true }).selectOption("Tentacle");
    await prompt.getByRole("combobox", { name: "Attack target" }).selectOption(hero.id);
    await prompt.getByRole("combobox", { name: "Attack roll" }).selectOption("advantage");
    const route = tableRoute(tableApi + "/combats/" + combat.id + "/legendary-actions/" + monster.id + "/spend");
    const receipt = page.waitForResponse((row) => route(row.url()) && row.request().method() === "POST");
    await prompt.getByRole("button", { name: "Spend 1 and roll Tentacle" }).click();
    const response = await receipt;
    expect(response.ok(), await response.text()).toBe(true);
    const { use } = await response.json() as Dnd5eSrdLegendaryActionSpendResult;
    expect(use).toMatchObject({ maximumUses: 4, remainingUses: 3, strike: { targetActorId: hero.id, mode: "advantage" } });
    const strike = use.strike!;
    const result = page.getByRole("article", { name: "Legendary attack result" });
    await expect(result).toContainText(strike.total + " vs AC " + strike.armorClass);
    await expect(page.getByText(title)).toHaveCount(0);
    if (strike.hit) {
      await expect(result.getByLabel("Typed damage amount")).toHaveValue(String(strike.components[0]!.amount));
      await expect(result.getByLabel("Typed damage type")).toHaveValue("bludgeoning");
    } else {
      await expect(result).toContainText("Miss");
      await expect(result.getByLabel("Typed damage amount")).toHaveCount(0);
    }
    await expect(player.getByRole("article", { name: "Legendary attack result" })).toHaveCount(0);
    expect((await (await player.request.get(tableApi + "/actors/" + hero.id)).json()).data.hp.current).toBe(40);
    await result.getByRole("button", { name: /^Close/ }).click();

    const next = page.getByRole("group", { name: "Turn controls" }).getByRole("button", { name: "Next turn" });
    await next.click();
    await expect(player.getByText("The Pale One is up", { exact: true })).toBeVisible();
    await next.click();
    await expect(page.getByRole("heading", { name: "Round 2", exact: true })).toBeVisible();
    await page.getByText(title).click();
    await expect(prompt).toContainText("Legendary action available (4/4)");
    await expect(prompt.getByRole("checkbox", { name: /In lair/ })).toHaveCount(0);
    if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("recharged.png") });
  } finally {
    await player.close();
    await table.remove();
  }
});
