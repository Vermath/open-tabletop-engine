import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableRoute } from "./table-seats.js";

test("a GM builds a homebrew hero whose player can use the authored feature", async ({ page: gm, browser }) => {
  test.setTimeout(120_000);
  const title = "Lockkeeper " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, title);
  const player = await browser.newPage({ viewport: { width: 1500, height: 960 } });
  try {
    await campaign.invitePlayer(player);
    await gm.setViewportSize({ width: 1500, height: 960 });
    await gm.goto(campaign.live);
    await expectCurrentCampaign(gm, title);
    await selectInspectorPanel(gm, "Compendium");

    const builder = gm.locator("section.dnd-custom-content");
    const form = builder.locator("form.custom-content-form");
    const examples = {
      class: "Lockkeeper", subclass: "Ninth Lock", species: "Otterfolk", background: "Boater",
      feat: "Steady hands", item: "Reed spear", spell: "River stone",
    };
    for (const [kind, name] of Object.entries(examples)) {
      await form.getByRole("combobox", { name: "Content type" }).selectOption(kind);
      await form.getByRole("button", { name: "Try example · " + name }).click();
      if (kind === "class") await form.getByRole("textbox", { name: "Dice formula" }).fill("2d6+6");
      await form.getByRole("button", { name: "Preview", exact: true }).click();
      await expect(form.getByRole("article", { name: "Custom content preview" })).toContainText(name);
      await form.getByRole("button", { name: "Create reviewed content" }).click();
      await form.getByRole("button", { name: "New", exact: true }).click();
    }

    await builder.getByRole("button", { name: "Build or update a character" }).click();
    const workshop = builder.getByRole("region", { name: "Character workshop" });
    await workshop.getByRole("combobox", { name: "Character owner" }).selectOption("usr_demo_player");
    await workshop.getByRole("textbox", { name: "Character name" }).fill("Neva Finch");
    for (const name of Object.values(examples)) await workshop.getByRole("checkbox", { name }).check();
    await workshop.getByRole("combobox", { name: "Character size" }).selectOption("small");
    await workshop.getByRole("combobox", { name: "Wisdom" }).selectOption("15");
    const skills = workshop.getByRole("group", { name: /Class skills/ });
    await skills.getByRole("checkbox", { name: /Nature/i }).check();
    await skills.getByRole("checkbox", { name: /Perception/i }).check();

    // Recover local selections. A review from the old page grants no authority to save.
    await workshop.getByRole("button", { name: "Preview character" }).click();
    const review = workshop.getByRole("article", { name: "Character review" });
    await expect(review).toContainText("Neva Finch · Lockkeeper 1");
    await gm.reload();
    await expectCurrentCampaign(gm, title);
    await selectInspectorPanel(gm, "Compendium");
    await builder.getByRole("button", { name: "Resume character workshop" }).click();
    await expect(review).toHaveCount(0);
    await expect(workshop.getByRole("combobox", { name: "Character owner" })).toHaveValue("usr_demo_player");
    await workshop.getByRole("button", { name: "Preview character" }).click();
    await expect(review).toContainText("Sound the channel · 2d6+6");
    await expect(review).toContainText("River stone");
    const apply = tableRoute(campaign.url + "/dnd/custom-content/characters/apply");
    const saved = gm.waitForResponse((r) => apply(r.url()) && r.request().method() === "POST");
    await workshop.getByRole("button", { name: "Create reviewed character" }).click();
    const receipt = await saved;
    expect(receipt.ok(), await receipt.text()).toBe(true);
    const { actorId } = await receipt.json();
    await workshop.getByRole("button", { name: "Open character sheet" }).click();
    await expect(gm.locator(".inspector summary").filter({ hasText: "Campaign rules · 7" })).toBeVisible();

    await player.goto(campaign.live);
    await expectCurrentCampaign(player, title);
    await player.getByRole("region", { name: "Party", exact: true }).getByRole("button").filter({ hasText: "Neva Finch" }).click();
    const rules = player.locator(".inspector details").filter({ hasText: "Campaign rules · 7" });
    await rules.locator(":scope > summary").click();
    await expect(rules).toContainText("Lockkeeper option at level 3");
    await expect(rules).toContainText("swim 35 ft.");
    await player.getByRole("tab", { name: "Actions", exact: true }).click();
    const sheet = player.getByRole("region", { name: "Actor action sheet" });
    await expect(sheet.locator(".actor-action-card", { hasText: "Slipstream" })).toHaveCount(0);
    const card = sheet.locator(".actor-action-card", { hasText: "Sound the channel" });
    await expect(card).toContainText("2d6+6");
    await card.getByRole("button", { name: "Preview" }).click();
    const roll = tableRoute(campaign.url + "/systems/dnd-5e-srd/actors/" + actorId + "/roll");
    const committed = player.waitForResponse((r) => roll(r.url()) && r.request().method() === "POST" &&
      r.request().postDataJSON().commit !== false);
    await card.getByRole("button", { name: "Use Sound the channel now" }).click();
    expect(await (await committed).json()).toMatchObject({ roll: { formula: "2d6+6" } });
  } finally {
    await player.close();
    await campaign.remove();
  }
});
