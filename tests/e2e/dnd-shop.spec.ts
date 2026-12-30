import { expect, test, type Page } from "@playwright/test";
import type { Actor, Dnd5eInventoryOverview } from "../../packages/core/src/types.js";
import { temporaryChat } from "./chat-fixture.js";
import { expectCurrentCampaign } from "./table-seats.js";

const shop = (page: Page) => page.locator("dialog.shop-dialog");
const launcher = (page: Page) => page.locator(".live-table-actions > .shop-launcher");
const button = (page: Page, name: string | RegExp) => shop(page).getByRole("button", { name, exact: true });

test("a GM opens a shop, a phone player haggles once and pays for a basket, and closing ends the offer", async ({ page: gm, browser }) => {
  test.slow();
  const table = "Market " + crypto.randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, table);
  const player = await browser.newPage({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  try {
    await campaign.invitePlayer(player);
    const response = await gm.request.post(campaign.url + "/systems/dnd-5e-srd/characters", {
      data: { templateId: "fighter", name: "Ash", ownerUserId: "usr_demo_player" },
      headers: { "idempotency-key": crypto.randomUUID() },
    });
    await expect(response).toBeOK();
    const { actor } = await response.json() as { actor: Actor };
    const second = await gm.request.post(campaign.url + "/systems/dnd-5e-srd/characters", {
      data: { templateId: "fighter", name: "Tess", ownerUserId: "usr_demo_gm" },
      headers: { "idempotency-key": crypto.randomUUID() },
    });
    await expect(second).toBeOK();
    const other = (await second.json() as { actor: Actor }).actor;
    const inventory = async () => {
      const result = await player.request.get(campaign.url + "/dnd/inventory?actorId=" + actor.id);
      await expect(result).toBeOK();
      return result.json() as Promise<Dnd5eInventoryOverview>;
    };
    for (const seat of [gm, player]) {
      await seat.goto(campaign.live);
      await expectCurrentCampaign(seat, table);
      await expect(seat.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    }
    await launcher(gm).click();
    await shop(gm).getByLabel("Shop name").fill("The Lantern");
    const preview = shop(gm).getByRole("group", { name: "Discount by roll total" });
    await expect(preview).toContainText("Total 15");
    await expect(preview).toContainText("Total 25+");
    await shop(gm).getByLabel("Bonus per point").fill("3");
    await shop(gm).getByLabel("Maximum (%)").fill("26");
    await expect(preview).toContainText("Total 21+");
    // The DC is deliberately out of reach so the result is deterministic.
    await shop(gm).getByLabel("Shopkeeper DC").fill("40");
    await button(gm, "Supplies").click();
    await button(gm, "Arms").click();
    await button(gm, "Save closed").click();
    await expect(shop(gm)).toContainText("Saved and closed.");
    await expect(launcher(player)).toHaveCount(0);
    expect((await inventory()).merchants).toHaveLength(0);

    await button(gm, "Open shop").click();
    await launcher(player).click();
    await expect(shop(player)).toContainText("Roll Persuasion for 10–26% off");
    const search = shop(player).getByLabel("Search stock");
    await search.fill("Arrows");
    await button(player, "Add Arrows × 20 to basket").click();
    const quantity = shop(player).getByLabel("Quantity of Arrows", { exact: true });
    await quantity.clear();
    await quantity.fill("2");
    await expect(quantity).toHaveValue("2");
    await search.fill("Rope");
    await button(player, "Add Rope to basket").click();
    // Another customer beats this player to the counter on both actions.
    // Neither purchase changes the reviewed basket or consumes Ash's roll.
    const actions: string[] = [];
    await player.route(/\/dnd\/merchants\/[^/]+\/(haggle|checkout)$/, async (route) => {
      const action = route.request().url().split("/").at(-1)!;
      const first = !actions.includes(action);
      actions.push(action);
      if (first) {
        const current = await gm.request.get(campaign.url + "/dnd/inventory?actorId=" + other.id);
        await expect(current).toBeOK();
        const { merchants, actor: shopper } = await current.json() as Dnd5eInventoryOverview;
        const merchant = merchants[0]!;
        const payment = await gm.request.post(campaign.url + "/dnd/merchants/" + merchant.id + "/buy", {
          headers: { "idempotency-key": crypto.randomUUID() },
          data: { actorId: other.id, expectedActorUpdatedAt: shopper!.updatedAt, expectedMerchantUpdatedAt: merchant.updatedAt,
            catalogEntryId: "torch", quantity: 1 },
        });
        await expect(payment).toBeOK();
      }
      await route.continue();
    });
    await button(player, /^Haggle/).click();
    await expect(shop(player)).toContainText("The shopkeeper holds firm.");
    await expect(shop(gm)).toContainText("List price");
    await expect(shop(player)).not.toContainText("DC 40");
    await button(player, "Buy for 3 gp").click();
    await expect(shop(player)).toContainText("Paid 3 gp.");
    expect(actions).toEqual(["haggle", "haggle", "checkout", "checkout"]);
    const after = await inventory();
    expect(after.actorItems.filter((item) => item.data.merchantId === after.merchants[0]!.id)).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "Arrows", data: expect.objectContaining({ quantity: 40 }) }),
      expect.objectContaining({ name: "Rope", data: expect.objectContaining({ quantity: 1 }) }),
    ]));
    await player.reload();
    await launcher(player).click();
    await expect(shop(player)).toContainText("The shopkeeper holds firm.");
    await expect(button(player, /^Haggle/)).toHaveCount(0);
    // Lose the first response after payment, then the next order before
    // delivery. Neither receipt lookup is allowed to place another order.
    const attempts: string[] = [];
    let dropBeforePayment = false;
    await player.route(/\/dnd\/merchants\/[^/]+\/checkout$/, async (route) => {
      const only = route.request().headers()["x-otte-replay-only"];
      attempts.push(only ?? "order");
      if (only) return route.continue();
      if (dropBeforePayment) return route.abort("connectionreset");
      const paid = await route.fetch({ maxRetries: 0 });
      await expect(paid).toBeOK();
      await route.abort("connectionreset");
    });
    await search.fill("Torch");
    await button(player, "Add Torch to basket").click();
    await button(player, "Buy for 1 cp").click();
    await expect(shop(player)).toContainText("Paid 1 cp.");
    expect(attempts).toEqual(["order", "1"]);
    await expect(button(player, "Empty basket")).toBeDisabled();
    await expect(shop(gm)).toContainText("9 in stock");
    const afterPayment = await inventory();
    dropBeforePayment = true;
    await search.fill("Torch");
    await button(player, "Add Torch to basket").click();
    await button(player, "Buy for 1 cp").click();
    await expect(shop(player)).toContainText("Payment unconfirmed. Basket cleared.");
    await expect(button(player, "Empty basket")).toBeDisabled();
    expect(attempts).toEqual(["order", "1", "order", "1"]);
    const remaining = await inventory();
    expect(remaining.actorItems).toEqual(afterPayment.actorItems);
    expect(remaining.actor?.data.currency).toEqual(afterPayment.actor?.data.currency);
    await button(gm, "Close shop").click();
    await expect(shop(player)).toContainText("The shop is closed.");
    await expect(launcher(player)).toHaveCount(0);
    await expect(shop(gm).getByLabel("Rope stock")).toHaveValue("3");
    await expect(shop(gm).getByLabel("Torch stock")).toHaveValue("9");
    await expect(shop(gm).getByLabel("Bonus per point")).toHaveValue("3");
    await expect(shop(gm).getByLabel("Maximum (%)")).toHaveValue("26");
    // Ash's +1 guarantees at least one point over DC 1.
    await shop(gm).getByLabel("Shopkeeper DC").fill("1");
    await button(gm, "Open shop").click();
    await expect(button(player, /^Haggle/)).toBeEnabled();
    await expect(shop(player)).not.toContainText("Paid 1 cp.");
    await expect(shop(player)).not.toContainText("Payment unconfirmed.");
    await search.fill("Rope");
    await button(player, "Add Rope to basket").click();
    await expect(button(player, "Buy for 1 gp")).toBeEnabled();
    await button(player, /^Haggle/).click();
    await expect(shop(player)).toContainText("% off until closing");
    const earned = (await inventory()).shopOffers![0]!;
    const total = earned.result!.total;
    const percent = Math.min(26, 10 + 3 * (total - 1));
    expect(percent).toBeGreaterThan(10);
    expect(earned.discountPercent).toBe(percent);
    await expect(shop(gm)).toContainText(total + " · " + percent + "% off");
    await expect(shop(player)).toContainText(percent + "% off until closing");
    const price = 100 - percent;
    const coins = Math.floor(price / 10) + " sp" + (price % 10 ? " " + price % 10 + " cp" : "");
    await expect(button(player, "Buy for " + coins)).toBeEnabled();
    await player.unrouteAll({ behavior: "wait" });
    await button(player, "Buy for " + coins).click();
    await expect(shop(player)).toContainText("Paid " + coins + ".");
    await button(gm, "Close shop").click();
    await shop(gm).getByLabel("Reward higher rolls").uncheck();
    await button(gm, "Open shop").click();
    await expect(shop(player)).toContainText("Roll Persuasion for 10% off");
  } finally {
    await player.close();
    await campaign.remove();
  }
});
