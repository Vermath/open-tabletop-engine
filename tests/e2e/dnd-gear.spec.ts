import { expect, test, type Page } from "@playwright/test";
import type { Actor, Item, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { expectCurrentCampaign } from "./table-seats.js";

const article = (page: Page, name: string) => page.getByRole("article", { name: name + " loadout item", exact: true });
const ready = (page: Page) => expect(page.getByRole("button", { name: "Refresh inventory" })).toBeEnabled();

test("a GM links arrows by dragging, a phone owner packs a split stack and spends two shots on the shared sheet", async ({ page: gm, browser }, info) => {
  test.slow();
  const table = "Quiver " + crypto.randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, table);
  // WebKit can bypass Playwright's request hold when the installed app worker handles a read.
  const player = await browser.newPage({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  try {
    await campaign.invitePlayer(player);
    const post = async (url: string, data: object) => {
      const response = await gm.request.post(url, { data, headers: { "idempotency-key": crypto.randomUUID() } });
      await expect(response).toBeOK();
      return response.json() as Promise<{ actor: Actor; item: Item }>;
    };
    const system = campaign.url + "/systems/dnd-5e-srd";
    const ownerUserId = "usr_demo_player";
    let { actor } = await post(system + "/characters", { templateId: "fighter", name: "Ash Archer", ownerUserId });
    const actorUrl = system + "/actors/" + actor.id;
    const add = async (entryId: string, quantity?: number) => {
      const added = await post(actorUrl + (quantity ? "/purchase" : "/compendium"), {
        entryId, quantity, expectedUpdatedAt: actor.updatedAt,
      });
      actor = added.actor;
      return added.item;
    };
    const bow = await add("shortbow");
    const original = await add("arrows", 2);
    const quiver = await add("quiver");
    await add("gauntlets-of-ogre-power");
    const scenes = await gm.request.get(campaign.url + "/scenes");
    const scene = (await scenes.json() as Scene[]).find((row) => row.active)!;
    await placeSceneToken(gm.request, scene.id, { name: actor.name, actorId: actor.id, ownerUserIds: [ownerUserId] });

    await gm.setViewportSize({ width: 1440, height: 1000 });
    await gm.goto(campaign.live);
    await expectCurrentCampaign(gm, table);
    await gm.getByRole("region", { name: "Party", exact: true }).getByRole("button", { name: /Ash Archer/ }).click();
    await gm.getByRole("tab", { name: "Loadout" }).click();
    await ready(gm);
    await expect(article(gm, "Shortbow")).toContainText("Manual ammunition");
    await expect(article(gm, "Arrows")).toContainText("40 × 0.05 lb");
    await article(gm, "Arrows").dragTo(article(gm, "Shortbow"));
    await expect(article(gm, "Shortbow")).toContainText("40 shots from Arrows");
    await ready(gm);

    // Let the inventory HTTP response arrive before the matching live updates.
    let delayed: Array<() => void> | undefined;
    let splitUpdateHeld = false;
    await player.routeWebSocket(/\/api\/v1\/realtime\?/, (client) => {
      const server = client.connectToServer();
      server.onMessage((message) => {
        if (!delayed) return client.send(message);
        const frame = String(message);
        if (frame.includes("actor.updated") && frame.includes(actor.id)) splitUpdateHeld = true;
        delayed.push(() => client.send(message));
      });
    });
    let held: Promise<void> | undefined;
    let heldReads = 0;
    await player.route("**/dnd/inventory?*", async (route) => {
      if (held) {
        heldReads++;
        await held;
      }
      await route.continue();
    });
    async function duringRefresh(action: () => Promise<void>) {
      const before = heldReads;
      let resume!: () => void;
      held = new Promise<void>((resolve) => { resume = resolve; });
      try {
        await action();
        expect(heldReads).toBeGreaterThan(before);
      } finally {
        held = undefined;
        resume();
      }
    }

    await player.goto(campaign.live);
    await expectCurrentCampaign(player, table);
    await expect(player.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await player.getByRole("button", { name: "Sheet · full screen" }).click();
    await player.getByRole("tab", { name: "Loadout" }).click();
    await ready(player);
    const shots = article(player, "Arrows");
    await shots.getByRole("button", { name: "Manage Arrows" }).press("Enter");
    await shots.getByRole("combobox", { name: "Pack Arrows inside" }).selectOption(quiver.id);
    const pack = shots.getByRole("spinbutton", { name: "Pack quantity of Arrows" });
    await pack.fill("20");
    await expect(shots).toContainText("Weapon links and spent shots stay with the original stack");
    if (process.env.OTTE_E2E_EVIDENCE) await player.screenshot({ path: info.outputPath("pack-gear-phone.png"), animations: "disabled" });
    delayed = [];
    await shots.getByRole("button", { name: "Split stack" }).press("Enter");
    await expect(shots).toHaveCount(2);
    await expect(article(gm, "Quiver")).toContainText("20 / 20 shots inside");
    const weapon = article(player, "Shortbow");
    await expect(weapon).toContainText("20 shots from Arrows");
    await expect.poll(() => splitUpdateHeld).toBe(true);
    const gauntlets = article(player, "Gauntlets of Ogre Power");
    const attune = gauntlets.getByRole("button", { name: "Attune", exact: true });
    await expect(attune).toBeEnabled();
    await ready(player);

    const shot = weapon.getByRole("button", { name: "Record manual shot" });
    const refresh = player.getByRole("button", { name: "Refresh inventory" });
    // The gauntlets match both views. The sheet still has the pre-split arrows.
    await duringRefresh(async () => {
      await refresh.press("Enter");
      await expect(refresh).toBeDisabled();
      await expect(shot).toBeDisabled();
      await expect(attune).toBeEnabled();
      await attune.click();
    });
    await expect(gauntlets.getByRole("button", { name: "Unattune", exact: true })).toBeVisible();
    await expect(gm.getByRole("region", { name: "Carrying capacity", exact: true })).toContainText("1 / 3 active");
    await expect(player.getByRole("region", { name: "Carrying capacity", exact: true })).toContainText("/ 285 lb");
    await ready(player);
    const updates = delayed;
    // Once the split reaches the sheet, even a slow follow-up read should
    // leave a shot available with the exact weapon and ammunition revisions.
    await duringRefresh(async () => {
      for (const send of updates) send();
      delayed = undefined;
      await expect(refresh).toBeDisabled();
      await expect(shot).toBeEnabled();
      await shot.click();
    });
    await expect(weapon).toContainText("19 shots from Arrows");
    await expect(article(gm, "Shortbow")).toContainText("19 shots from Arrows");

    await player.getByRole("tab", { name: "Actions", exact: true }).click();
    await player.getByRole("combobox", { name: "Choose an action" }).selectOption("item-" + bow.id + "-attack");
    const preview = player.getByRole("region", { name: "Action resolution preview" });
    await preview.getByRole("checkbox", { name: "Consume action resources" }).check();
    await expect(preview).toContainText("Arrows 1 (18 left)");
    await preview.getByRole("button", { name: "Continue to final review for previewed action" }).click();
    const review = player.getByRole("dialog", { name: /^Review / });
    await expect(review).toContainText("Arrows");
    await expect(article(gm, "Shortbow")).toContainText("19 shots from Arrows");
    await review.getByRole("button", { name: "Commit exact action" }).click();
    await expect(article(gm, "Shortbow")).toContainText("18 shots from Arrows");
    await player.getByRole("tab", { name: "Loadout" }).click();
    const recovery = shots.filter({ hasText: "2 shots spent" });
    await recovery.getByRole("button", { name: "Recover 1 after search" }).click();
    await expect(weapon).toContainText("19 shots from Arrows");
    await expect(recovery).toHaveCount(0);
    await expect(article(gm, "Shortbow")).toContainText("19 shots from Arrows");

    await player.reload();
    await expectCurrentCampaign(player, table);
    await player.getByRole("button", { name: "Sheet · full screen" }).click();
    await ready(player);
    await expect(weapon).toContainText("19 shots from Arrows");
    await expect(article(player, "Quiver")).toContainText("20 / 20 shots inside");
    await expect(gauntlets.getByRole("button", { name: "Unattune", exact: true })).toBeVisible();
    await expect(shots.filter({ hasText: "In Quiver" })).toHaveCount(1);
    const loaded = player.getByRole("region", { name: "Actor loadout sheet" });
    expect(await loaded.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    const persisted = await player.request.get(campaign.url + "/dnd/inventory", { params: { actorId: actor.id } });
    await expect(persisted).toBeOK();
    const { actorItems } = await persisted.json() as { actorItems: Item[] };
    expect(actorItems.find((item) => item.id === original.id)?.data).toMatchObject({ quantity: 19 });
    expect(actorItems.find((item) => item.id === bow.id)?.data.dnd5eInventory).toMatchObject({ ammunitionSourceItemId: original.id });
  } finally {
    await player.close();
    await campaign.remove();
  }
});
