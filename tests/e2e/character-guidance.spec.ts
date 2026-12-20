import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { temporaryChat } from "./chat-fixture.js";
import { expectCurrentCampaign, temporaryCampaign, watchForSentText } from "./table-seats.js";

const creator = (page: Page) => page.getByRole("dialog", { name: "Character creator" });
const preview = (panel: Locator) => panel.getByRole("region", { name: "Authoritative character sheet preview" });

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

async function command(page: Page, label: string) {
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "Command palette search" });
  await expect(search).toBeFocused();
  await search.fill(label);
  await search.press("Enter");
}

async function expectPhoneLayout(panel: Locator) {
  await expect.poll(() => panel.evaluate((dialog) => {
    const body = dialog.querySelector(".creator-body")!;
    const bounds = dialog.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= innerWidth + 0.01 && bounds.bottom <= innerHeight + 0.01
      && body.scrollWidth <= body.clientWidth && dialog.scrollWidth <= dialog.clientWidth &&
      Array.from(dialog.querySelectorAll("button")).every((button) => button.getBoundingClientRect().height >= 44);
  })).toBe(true);
}

test("quick build prepares a Wizard, keeps identity local through undo and opens the new owner's sheet", async ({ page, browser }, info) => {
  test.setTimeout(80_000);
  const table = "Moonstone " + randomUUID().slice(0, 8);
  const campaign = await temporaryChat(page, table);
  const player = await browser.newPage();
  try {
    await campaign.invitePlayer(player);
    await page.setViewportSize({ width: 1440, height: 900 });
    const name = "Tamsin " + randomUUID().slice(0, 8);
    const sent = watchForSentText(page, name);
    const previews: object[] = [];
    let creates = 0;
    page.on("request", (request) => {
      if (request.method() !== "POST") return;
      if (request.url().endsWith("/characters/preview")) previews.push(request.postDataJSON());
      if (request.url().endsWith("/characters")) creates++;
    });
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, table);
    await page.getByRole("button", { name: "Open character creator", exact: true }).press("Enter");
    const panel = creator(page);
    await panel.getByRole("radio", { name: /^Fighter/ }).press("End");
    await expect(panel.getByRole("radio", { name: /^Rogue/ })).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(panel.getByRole("radio", { name: /^Wizard/ })).toBeFocused();
    await expect(panel.getByRole("radio", { name: /^Wizard/ })).toHaveAttribute("aria-checked", "true");
    await capture(page, info, "class-cards");
    const quick = panel.getByRole("button", { name: "Quick build" });
    await page.keyboard.press("Tab");
    await expect(quick).toBeFocused();
    await page.keyboard.press("Enter");
    const review = preview(panel);
    await expect(review).toBeVisible();
    const input = panel.getByRole("textbox", { name: "Character name" });
    const owner = panel.getByRole("combobox", { name: "Character owner" });
    await expect(input).not.toHaveValue("");
    await input.fill(name);
    await owner.selectOption("usr_demo_player");
    await panel.getByRole("button", { name: "Undo suggestions" }).press("Enter");
    await expect(panel.getByRole("radio", { name: /^Wizard/ })).toHaveAttribute("aria-checked", "true");
    await quick.press("Enter");
    await expect(input).toHaveValue(name);
    await expect(owner).toHaveValue("usr_demo_player");
    await expect(review).toBeVisible();
    const choices = panel.getByLabel("Character choices", { exact: true });
    await expect(choices.locator("dt", { hasText: /^Spellbook$/ })).toBeVisible();
    await expect(choices.locator("dt:text-is('Prepared') + dd")).toContainText("Magic Missile");
    await capture(page, info, "wizard-review");
    await review.getByText("Actions and rolls", { exact: true }).press("Enter");
    await expect(review.locator("details[open]")).toContainText(/Fire Bolt|Magic Missile/i);
    await capture(page, info, "wizard-actions");
    await review.getByText("How the stats work", { exact: true }).press("Enter");
    await expect(review).toContainText("Initiative");
    expect(previews).toHaveLength(2);
    for (const body of previews) {
      expect(body).not.toHaveProperty("name");
      expect(body).not.toHaveProperty("ownerUserId");
    }
    expect(sent).toEqual([]);
    expect(creates).toBe(0);
    const commit = page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/characters"));
    await panel.getByRole("button", { name: "Create character" }).press("Enter");
    const response = await commit;
    expect(response.ok()).toBe(true);
    const { actor, items } = await response.json();
    expect(actor).toMatchObject({ name, ownerUserId: "usr_demo_player", data: {
      dnd5eCharacterCreation: { templateId: "wizard", options: { wizardSpellbookChoices: expect.any(Array) } }
    } });
    expect(actor.data.dnd5eCharacterCreation.options.wizardSpellbookChoices).toHaveLength(6);
    expect(items.length).toBeGreaterThan(0);
    await expect(panel).toBeHidden();
    await expect(page.locator(".actor-identity h2")).toHaveText(name);
    expect(creates).toBe(1);
  } finally {
    await player.close();
    await campaign.remove();
  }
});

test("a 320px GM can compare score methods, restore a recorded roll and create once", async ({ page }, info) => {
  test.setTimeout(100_000);
  const table = "Briar " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, table, "dnd-5e-srd");
  try {
    await page.setViewportSize({ width: 320, height: 740 });
    const rolls: object[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/dice/roll")) rolls.push(request.postDataJSON());
    });
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, table);
    await command(page, "font size");
    await page.getByRole("combobox", { name: "Text size", exact: true }).selectOption("largest");
    await page.getByRole("region", { name: "Manage workspace panel" }).getByRole("button", { name: "Close", exact: true }).click();
    await command(page, "Create a character");
    const panel = creator(page);
    const button = (name: string) => panel.getByRole("button", { name, exact: true });
    await expect(button("Quick build")).toBeVisible();
    await expectPhoneLayout(panel);
    await capture(page, info, "phone-classes");
    await panel.getByRole("radio", { name: /^Fighter/ }).click();
    await button("Quick build").click();
    await panel.locator(".creator-steps").getByRole("button", { name: /Background$/ }).click();
    await button("Point buy").click();
    await expect(panel).toContainText("27 of 27 points left");
    await button("Use suggested scores").click();
    await expect(panel).toContainText("0 of 27 points left");
    await expect(button("Increase Wisdom")).toBeDisabled();
    await button("Decrease Strength").click();
    await expect(panel).toContainText("2 of 27 points left");
    await button("Increase Wisdom").click();
    await expect(panel).toContainText("1 of 27 points left");
    await expectPhoneLayout(panel);
    await capture(page, info, "phone-point-buy");
    await button("Manual").click();
    const manual = (ability: string) => panel.getByRole("textbox", { name: ability + " manual score" });
    for (const ability of ["Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"]) await manual(ability).fill("12");
    await manual("Constitution").fill("19");
    await expect(manual("Constitution")).toHaveAttribute("aria-invalid", "true");
    await expect(button("Next")).toBeDisabled();
    await manual("Constitution").fill("18");
    await button("Preview stats and actions").click();
    const review = preview(panel);
    await expect(review).toContainText("14/14");
    await review.getByText("How the stats work", { exact: true }).click();
    await manual("Constitution").fill("10");
    await expect(review).toContainText("10/10");
    await expect(review.locator("details[open]")).toContainText("Constitution +0 = 10");
    await button("Rolled").click();
    await expect(panel).toContainText("visible to you and chat moderators");
    expect(rolls).toHaveLength(0);
    const receipt = page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/dice/roll"));
    await button("Roll six scores").click();
    const roll = await (await receipt).json();
    expect(rolls).toEqual([expect.objectContaining({ campaignId: campaign.id, visibility: "whisper" })]);
    await panel.getByText("Show the dice", { exact: true }).click();
    const dice = panel.getByRole("list", { name: "Ability score dice" });
    await expect(dice.locator("s")).toHaveCount(6);
    await expectPhoneLayout(panel);
    await capture(page, info, "phone-dice");
    await expect(review).toBeVisible();
    await page.reload();
    await expectCurrentCampaign(page, table);
    await command(page, "Create a character");
    await page.getByRole("button", { name: "Resume saved draft" }).click();
    await expect(button("Rolled")).toHaveAttribute("aria-pressed", "true");
    await button("Manual").click();
    await expect(manual("Constitution")).toHaveValue("10");
    await button("Point buy").click();
    await expect(panel).toContainText("1 of 27 points left");
    await button("Rolled").click();
    await button("Fill choices").click();
    await expect(review).toBeVisible();
    await expectPhoneLayout(panel);
    await capture(page, info, "phone-review");
    const commit = page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/characters"));
    await button("Create character").click();
    const result = await commit;
    expect(result.ok()).toBe(true);
    const { actor } = await result.json();
    expect(actor.data.origin).toMatchObject({ abilityScoreMethod: "rolled", scoreRoll: { rollId: roll.id } });
    expect(actor.data.origin).not.toHaveProperty("standardArrayAssignment");
    await expect(panel).toBeHidden();
    expect(rolls).toHaveLength(1);
  } finally {
    await campaign.remove();
  }
});
