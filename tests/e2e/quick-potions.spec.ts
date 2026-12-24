import { expect, test } from "@playwright/test";
import type { Actor, Combat, Item, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign } from "./table-seats.js";

test("a player drinks a potion from Loadout, undoes it and helps a companion after GM approval", async ({ page: gm, browser }, info) => {
  test.slow();
  const title = "Remedies " + crypto.randomUUID().slice(0, 8);
  const table = await temporaryChat(gm, title);
  const player = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const post = async <T>(path: string, data: object): Promise<T> => {
    const response = await gm.request.post(path, { data, headers: { "idempotency-key": crypto.randomUUID() } });
    await expect(response).toBeOK();
    return response.json();
  };
  const version = async () => (await (await gm.request.get(table.url)).json()).updatedAt;
  try {
    await table.invitePlayer(player);
    const map = (await (await gm.request.get(table.url + "/scenes")).json() as Scene[]).find(scene => scene.active)!;
    const create = async (name: string, ownerUserId: string) => post<Actor>(table.url + "/actors", {
      name, ownerUserId, type: "character", systemId: "dnd-5e-srd", expectedUpdatedAt: await version(),
      data: {
        class: "Fighter", level: 3, hp: { current: 2, max: 28 }, hitDice: { current: 3, max: 3, size: "d10" },
        attributes: { strength: 14, dexterity: 12, constitution: 14, wisdom: 14, intelligence: 10, charisma: 10 },
        currency: { gp: 150 },
      },
    });
    const hero = await create("Cedar", "usr_demo_player");
    const ally = await create("Pearl", "usr_demo_gm");
    const path = table.url + "/systems/dnd-5e-srd/actors/" + hero.id;
    const { item, actor: stocked } = await post<{ item: Item; actor: Actor }>(path + "/purchase", {
      entryId: "potion-of-healing", quantity: 2, expectedUpdatedAt: hero.updatedAt,
    });
    const { item: ward, actor: warded } = await post<{ item: Item; actor: Actor }>(path + "/compendium", {
      entryId: "potion-of-resistance", expectedUpdatedAt: stocked.updatedAt,
    });
    await post(path + "/compendium", { entryId: "potion-of-invisibility", expectedUpdatedAt: warded.updatedAt });
    const combatants: Combat["combatants"] = [];
    for (const [index, actor] of [hero, ally].entries()) {
      const token = await placeSceneToken(gm.request, map.id, { name: actor.name, actorId: actor.id,
        ownerUserIds: [actor.ownerUserId!], disposition: "friendly", x: 200 + index * 50 });
      combatants.push({ id: "watch-" + index, tokenId: token.id, actorId: actor.id, name: actor.name, initiative: 18 - index, defeated: false });
    }
    const records = async () => {
      const state = await gm.request.get(table.url + "/snapshot");
      await expect(state).toBeOK();
      const { actors, items } = await state.json() as { actors: Actor[]; items: Item[] };
      const hp = (actor: Actor) => (actors.find(row => row.id === actor.id)!.data.hp as { current: number }).current;
      return { hero: hp(hero), ally: hp(ally), quantity: items.find(row => row.id === item.id)?.data.quantity };
    };
    for (const page of [gm, player]) {
      await page.goto(table.live);
      await expectCurrentCampaign(page, title);
      await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    }
    await selectInspectorPanel(gm, "Combat");
    await player.getByRole("button", { name: "Sheet · full screen" }).click();
    await player.getByRole("tab", { name: "Loadout" }).click();
    const stack = player.getByRole("article", { name: "Potion of Healing loadout item" });
    const drink = stack.getByRole("button", { name: "Drink now · Potion of Healing" });
    await expect(drink).toBeEnabled();
    await expect(stack).toContainText("2d4+2 HP · 1 dose · Bonus Action");
    await drink.scrollIntoViewIfNeeded();
    if (process.env.OTTE_E2E_EVIDENCE === "true") await player.screenshot({ path: info.outputPath("drink.png"), animations: "disabled" });
    await drink.click();
    const toast = player.locator(".toast").filter({ hasText: /Cedar · HP 2 → .*Potion of Healing · 1 left/ });
    await expect(toast).toBeVisible();
    await expect(player.getByRole("dialog", { name: /^Review / })).toHaveCount(0);
    const drank = await records();
    expect(drank).toMatchObject({ ally: 2, quantity: 1 });
    expect(drank.hero).toBeGreaterThan(2);
    await toast.getByRole("button", { name: "Undo" }).click();
    await expect(toast).toHaveCount(0);
    await expect(drink).toBeEnabled();
    expect(await records()).toEqual({ hero: 2, ally: 2, quantity: 2 });

    const resist = player.getByRole("article", { name: "Potion of Resistance loadout item" });
    const takeWard = resist.getByRole("button", { name: "Drink now · Potion of Resistance" });
    await expect(takeWard).toBeDisabled();
    await resist.getByRole("combobox", { name: "Resistance type", exact: true }).selectOption("fire");
    await takeWard.click();
    const active = player.getByRole("region", { name: "Active potions" });
    await expect(active).toContainText("Resistance to fire · 1 hour");
    await player.reload();
    await expectCurrentCampaign(player, title);
    await player.getByRole("button", { name: "Sheet · full screen" }).click();
    const end = active.getByRole("button", { name: /End effect of Potion of Resistance/ });
    await end.click();
    await active.getByRole("button", { name: "Keep effect" }).click();
    await expect(active).toContainText("Resistance to fire");
    await end.click();
    if (process.env.OTTE_E2E_EVIDENCE === "true") await player.screenshot({ path: info.outputPath("active-drink.png"), animations: "disabled" });
    await active.getByRole("button", { name: "Confirm end" }).click();
    await expect(active).toHaveCount(0);
    const updated = await gm.request.get(table.url + "/snapshot");
    await expect(updated).toBeOK();
    const afterEnding = await updated.json() as { actors: Actor[]; items: Item[] };
    expect(afterEnding.items.find(row => row.id === ward.id)?.data.quantity).toBe(0);
    expect(afterEnding.actors.find(row => row.id === hero.id)?.data.rulesEngine).toMatchObject({ activeEffects: [] });

    await post(table.url + "/combats", { expectedUpdatedAt: await version(), combatants });
    // A fight on a phone opens on the map. The sheet is still where they left it.
    await expect(player.locator(".combat-dock")).toBeVisible();
    await player.getByRole("button", { name: "Show inspector", exact: true }).click();
    await stack.getByText("Administer to another", { exact: true }).click();
    await stack.getByRole("combobox", { name: "Recipient", exact: true }).selectOption(ally.id);
    await stack.getByRole("button", { name: "Review dose" }).click();
    const review = player.getByRole("dialog", { name: /^Review / });
    await expect(review).toContainText(ally.name);
    const layer = (selector: string) => player.locator(selector).evaluate(node => Number(getComputedStyle(node).zIndex));
    expect(await layer(".consequence-review-backdrop")).toBeGreaterThan(await layer(".dice-table-stage"));
    await review.getByRole("button", { name: "Commit exact action" }).click();
    const pending = gm.getByRole("region", { name: "Pending combat actions" });
    await expect(pending).toContainText(/Pearl · \d+ HP restored · 2 → \d+ HP/);
    await expect(pending).toContainText("Potion of Healing · Spend 1 (1 left)");
    const confirm = pending.getByRole("button", { name: "Confirm", exact: true });
    await expect(confirm).toBeEnabled();
    await expect(player.getByRole("button", { name: "Undo last D&D rules change" })).toHaveCount(0);
    expect(await records()).toEqual({ hero: 2, ally: 2, quantity: 2 });
    // A GM inspecting loot on a small screen can jump straight back to the
    // request. The reward forms used to cover the entire pending card.
    await gm.setViewportSize({ width: 390, height: 844 });
    await gm.getByLabel("Combat loot items").scrollIntoViewIfNeeded();
    await gm.getByRole("button", { name: "Review combat actions · 1" }).click();
    await expect(pending).toBeFocused();
    await expect(pending).toBeInViewport();
    await confirm.click();
    await expect(stack).toContainText("Bonus Action already used");
    const after = await records();
    expect(after).toMatchObject({ hero: 2, quantity: 1 });
    expect(after.ally).toBeGreaterThan(2);
    await player.reload();
    await expectCurrentCampaign(player, title);
    await player.getByRole("button", { name: "Sheet · full screen" }).click();
    await expect(stack).toContainText("Bonus Action already used");
    expect(await stack.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);

    // A drink on the next turn should disappear on both sheets and tracker.
    const turn = gm.getByRole("group", { name: "Turn controls" }).getByRole("button", { name: "Next turn" });
    const initiative = gm.getByRole("list", { name: "Initiative order" });
    const vanish = player.getByRole("button", { name: "Drink now · Potion of Invisibility" });
    await turn.click();
    await expect(stack).toContainText("Wait for your turn");
    await turn.click();
    await expect(vanish).toBeEnabled();
    await vanish.click();
    await expect(active).toContainText("Until round 602");
    await expect(initiative).toContainText("invisible:600");
    await active.getByRole("button", { name: /End effect of Potion of Invisibility/ }).click();
    await active.getByRole("button", { name: "Confirm end" }).click();
    await expect(active).toHaveCount(0);
    await expect(initiative).toContainText(hero.name);
    await expect(initiative).not.toContainText("invisible:600");
    await expect(stack).toContainText("Bonus Action already used");
  } finally {
    await player.close();
    await table.remove();
  }
});
