import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse, type Page } from "@playwright/test";
import type { Actor, Campaign, Combat, Item, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi, tableRoute } from "./table-seats.js";

async function read<T>(result: Promise<APIResponse>): Promise<T> {
  const response = await result;
  await expect(response).toBeOK();
  return response.json();
}

test("a player answers a weapon hit with Shield on a phone and only GM confirmation spends the slot", async ({ page: gm, browser, baseURL }, info) => {
  test.slow();
  const title = "The bridge " + randomUUID().slice(0, 8);
  const table = await temporaryChat(gm, title);
  const context = await browser.newContext({ baseURL, viewport: { width: 385, height: 844 } });
  try {
    const player = await context.newPage();
    await table.invitePlayer(player);
    const create = async <T>(path: string, data: object) => read<T>(gm.request.post(table.url + path, {
      headers: { "idempotency-key": randomUUID() },
      data: { ...data, expectedUpdatedAt: (await read<Campaign>(gm.request.get(table.url))).updatedAt },
    }));
    const scene = (await read<Scene[]>(gm.request.get(table.url + "/scenes"))).find(row => row.active)!;
    const combatants: Combat["combatants"] = [];
    for (const [index, name] of ["Juniper", "Ash"].entries()) {
      const ownerUserId = index === 0 ? "usr_demo_gm" : "usr_demo_player";
      const actor = await create<Actor>("/actors", {
        type: "character", name, ownerUserId, systemId: "dnd-5e-srd",
        data: {
          class: index ? "Wizard" : "Fighter", level: 1, hp: { current: 30, max: 30 },
          attributes: { strength: 14, dexterity: 10, constitution: 12, intelligence: 16, wisdom: 10, charisma: 10 },
          ...(index && { conditions: ["prone"], spellSlots: { level1: { current: 2, max: 2 } },
            spellcasting: { ability: "intelligence", preparedSpells: ["shield"] } }),
        },
      });
      const token = await placeSceneToken(gm.request, scene.id, { name, actorId: actor.id, ownerUserIds: [ownerUserId],
        disposition: index ? "friendly" : "hostile", x: 250 + index * 50, y: 250 });
      combatants.push({ id: "seat-" + index, name, actorId: actor.id, tokenId: token.id, initiative: 17 - index, defeated: false });
    }
    const attacker = combatants[0]!.actorId!, defender = combatants[1]!.actorId!;
    const blade = await create<Item>("/items", {
      type: "item", name: "Star blade", systemId: "dnd-5e-srd", actorId: attacker,
      data: { category: "weapon", weaponKind: "melee", damage: "1d6", damageType: "slashing", ability: "strength",
        attackBonus: 15, equipped: true },
    });
    const shield = await create<Item>("/items", {
      type: "spell", name: "Shield", systemId: "dnd-5e-srd", actorId: defender,
      data: { compendiumId: "shield", level: 1, action: "reaction", effectArmorClassBonus: 5,
        blocksDamageFrom: ["magic-missile"], range: "self", prepared: true, known: true },
    });
    const combat = await create<Combat>("/combats", { combatants });
    const checkSlots = async (current: number) => {
      const actor = await read<Actor>(player.request.get(tableApi + "/actors/" + defender));
      expect(actor.data.spellSlots).toMatchObject({ level1: { current, max: 2 } });
      return actor;
    };
    const open = async (seat: Page) => {
      await seat.goto(table.live);
      await expectCurrentCampaign(seat, title);
      await expect(seat.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    };
    await Promise.all([open(gm), open(player)]);
    await selectInspectorPanel(gm, "Actors");
    await gm.getByRole("region", { name: "Adversaries", exact: true }).getByRole("button", { name: /^Juniper\b/ }).click();
    await gm.getByRole("tab", { name: "Actions", exact: true }).click();
    const sheet = gm.getByRole("region", { name: "Actor action sheet" });
    const preview = sheet.getByRole("region", { name: "Action resolution preview" });
    await sheet.getByLabel("Choose an action", { exact: true }).selectOption("item-" + blade.id + "-attack");
    await preview.getByLabel("Action target actor").selectOption(defender);
    await preview.getByLabel("Check range and cover").check();
    // The attacker’s resource toggle must not hide the defender’s separate costs.
    await preview.getByLabel("Consume action resources").uncheck();
    await preview.getByLabel("Roll damage on a hit").check();
    await preview.getByRole("button", { name: "Continue to final review for previewed action" }).click();
    const review = gm.getByRole("dialog", { name: /^Review / });
    const committed = gm.waitForResponse(response => response.url().endsWith("/actors/" + attacker + "/roll") &&
      response.request().method() === "POST" && !!response.request().postDataJSON().preparedPreviewKey);
    await review.getByRole("button", { name: "Commit exact action" }).click();
    const result = await committed;
    expect(result.ok(), (await result.text()).slice(0, 200)).toBe(true);
    const { combatAction, resolution } = await result.json();
    const inbox = (page: Page) => page.getByRole("button", { name: "Review defense · 1" });
    if (resolution.action.metadata.criticalOutcomes[0].outcome === "miss") {
      // Even a magical blade at Advantage can roll two natural ones.
      expect(combatAction).toBeUndefined();
      await expect(inbox(player)).toHaveCount(0);
      expect((await checkSlots(2)).data.hp).toMatchObject({ current: 30 });
      return;
    }
    expect(combatAction.status).toBe("pending_gm");
    expect(combatAction.consumeResources).toBe(false);
    await inbox(gm).click();
    const pending = gm.getByRole("region", { name: "Pending combat actions" });
    const confirm = pending.getByRole("button", { name: "Confirm", exact: true });
    await expect(confirm).toBeDisabled();
    await expect(pending.getByText("Rule for the defender")).toBeVisible();

    // The fight fills the phone, so the way in is on the map.
    await player.getByRole("button", { name: "Choose a defense" }).click();
    const card = player.getByRole("region", { name: "Defense for Ash" });
    await card.getByRole("radio", { name: "Shield" }).check();
    await expect(card.getByLabel("Shield spell slot")).toHaveValue("1");
    expect(await card.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await card.scrollIntoViewIfNeeded();
      await player.screenshot({ path: info.outputPath("defend-on-phone.png") });
    }
    const actionUrl = tableApi + "/combats/" + combat.id + "/actions/" + combatAction.id;
    const defense = player.waitForResponse(response => tableRoute(actionUrl + "/defense")(response.url()) &&
      response.request().method() === "POST");
    await card.getByRole("button", { name: "Send defense" }).click();
    const answer = await defense;
    expect(answer.ok(), (await answer.text()).slice(0, 190)).toBe(true);
    expect(answer.request().postDataJSON()).toMatchObject({ expectedUserId: "usr_demo_player", choice: "shield", slot: 1 });
    await expect(card).toContainText("Awaiting GM confirmation");
    await expect(card.getByRole("radio")).toHaveCount(0);
    await expect(pending).toContainText("Shield · Level 1 slot");
    await expect(pending).not.toContainText("no resource spend");
    await expect(pending).toContainText("Uses a Reaction");
    await expect(card).toContainText("Uses a Reaction");
    await expect(confirm).toBeEnabled();
    expect((await checkSlots(2)).data.hp).toMatchObject({ current: 30 });
    // Let the GM's write through but lose the follow-up read. Even if the
    // realtime message arrives first, Retry must only recover the Undo receipt.
    let confirmations = 0;
    const confirmation = tableRoute(actionUrl + "/confirm");
    gm.on("request", request => {
      if (request.method() === "POST" && confirmation(request.url())) confirmations++;
    });
    const snapshot = (url: URL) => url.pathname === new URL(table.url).pathname + "/snapshot";
    await gm.route(snapshot, route => route.abort("failed"));
    await confirm.click();
    const interrupted = gm.getByRole("alert").filter({ hasText: "Action confirmed" });
    await expect(interrupted).toContainText("without repeating the action");
    await checkSlots(1);
    await gm.unroute(snapshot);
    await interrupted.getByRole("button", { name: "Retry" }).click();
    await expect(interrupted).toHaveCount(0);
    await expect(pending).toHaveCount(0);
    await expect(card).toHaveCount(0);
    const updated = await checkSlots(1);
    expect(updated.data.rulesEngine).toMatchObject({
      reactions: { [combat.id]: { actorId: defender, rollId: "spell-" + shield.id + "-effect", shield: true } },
    });
    await gm.getByRole("button", { name: "Undo last D&D rules change" }).click();
    await expect.poll(async () => (await read<Actor>(player.request.get(tableApi + "/actors/" + defender))).data.spellSlots)
      .toMatchObject({ level1: { current: 2 } });
    expect((await checkSlots(2)).data.rulesEngine ?? {}).not.toMatchObject({
      reactions: { [combat.id]: expect.anything() },
    });
    expect(confirmations).toBe(1);
  } finally {
    await context.close();
    await table.remove();
  }
});
