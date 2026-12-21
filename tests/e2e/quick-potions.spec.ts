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
    const { item } = await post<{ item: Item }>(path + "/purchase", {
      entryId: "potion-of-healing", quantity: 2, expectedUpdatedAt: hero.updatedAt,
    });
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
    const drink = stack.getByRole("button", { name: "Drink Potion of Healing" });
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

    await post(table.url + "/combats", { expectedUpdatedAt: await version(), combatants });
    await stack.getByText("Administer to another", { exact: true }).click();
    await stack.getByRole("combobox", { name: "Recipient", exact: true }).selectOption(ally.id);
    await stack.getByRole("button", { name: "Review dose" }).click();
    const review = player.getByRole("dialog", { name: /^Review / });
    await expect(review).toContainText(ally.name);
    await review.getByRole("button", { name: "Commit exact action" }).click();
    const confirm = gm.getByRole("region", { name: "Pending combat actions" }).getByRole("button", { name: "Confirm", exact: true });
    await expect(confirm).toBeEnabled();
    await expect(player.getByRole("button", { name: "Undo last D&D rules change" })).toHaveCount(0);
    expect(await records()).toEqual({ hero: 2, ally: 2, quantity: 2 });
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
  } finally {
    await player.close();
    await table.remove();
  }
});
