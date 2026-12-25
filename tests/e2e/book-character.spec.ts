import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { bookKindGuides } from "../../apps/api/src/book-guide.js";
import { temporaryChat } from "./chat-fixture.js";
import { openCreatorStep } from "./creator-steps.js";
import { expectCurrentCampaign } from "./table-seats.js";

async function capture(page: Page, path: string) {
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path, animations: "disabled" });
}

test("a player plans a character from the GM's book on a phone and the GM approves it", async ({ page: gm, browser }, info) => {
  test.setTimeout(120_000);
  const table = "Harbor " + randomUUID().slice(0, 8), name = "Una " + randomUUID().slice(0, 6);
  const campaign = await temporaryChat(gm, table);
  const player = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await campaign.invitePlayer(player);
    for (const kind of ["class", "species", "background", "spell"] as const) {
      const example = bookKindGuides[kind].example;
      const { updatedAt } = await (await gm.request.get(campaign.url)).json() as { updatedAt: string };
      const post = (page: Page) => page.request.post(campaign.url + "/dnd/custom-content", { headers: { "idempotency-key": randomUUID() }, data: {
        kind, name: example.name, summary: example.summary, sourceName: "Book of Tides", sourceVersion: "1", contentVersion: "1", expectedUpdatedAt: updatedAt,
        license: { usage: "private_home_game", name: "Private" }, data: { ...example.data, ...(kind === "spell" && { level: 1 }) },
      } });
      expect((await post(player)).status()).toBe(403);
      await expect(await post(gm)).toBeOK();
    }
    await player.goto(campaign.live);
    await expectCurrentCampaign(player, table);
    await player.getByRole("button", { name: "Sheet · full screen", exact: true }).click();
    await player.getByRole("region", { name: "Character options" }).getByRole("button", { name: "Open character planner", exact: true }).click();
    const planner = player.getByRole("dialog", { name: "Plan a character", exact: true });
    const className = bookKindGuides.class.example.name, speciesName = bookKindGuides.species.example.name, backgroundName = bookKindGuides.background.example.name;
    const choice = (label: string) => planner.getByRole("radio", { name: new RegExp("^" + label) });
    await expect(choice(className)).toHaveAccessibleName(/Book of Tides/);
    await choice(className).click();
    await expect(planner).toContainText("Bonus action, 2 Tide");
    await capture(player, info.outputPath("class.png"));
    await openCreatorStep(planner, "Species");
    await choice(speciesName).click();
    await capture(player, info.outputPath("species.png"));
    await openCreatorStep(planner, "Background");
    await choice(backgroundName).click();
    await capture(player, info.outputPath("background.png"));
    await planner.getByRole("button", { name: "Fill choices", exact: true }).click();
    await planner.getByRole("textbox", { name: "Character name" }).fill(name);
    const sheet = planner.getByRole("region", { name: "Authoritative character sheet preview" });
    await expect(sheet).toContainText("Breaker");
    await capture(player, info.outputPath("finish.png"));
    await planner.getByRole("button", { name: "Send to GM", exact: true }).click();
    await expect(planner).toHaveCount(0);

    await gm.setViewportSize({ width: 1440, height: 900 });
    await gm.goto(campaign.live);
    await expectCurrentCampaign(gm, table);
    await gm.getByRole("button", { name: "Review character plans", exact: true }).click();
    await gm.getByRole("dialog", { name: "Character plans", exact: true }).getByRole("button", { name: "Review " + name, exact: true }).click();
    const review = gm.getByRole("dialog", { name: "Review character plan", exact: true });
    await expect(review.getByRole("region", { name: "Authoritative character sheet preview" })).toContainText("Breaker");
    await capture(gm, info.outputPath("review.png"));
    await review.getByRole("button", { name: /^Approve/ }).click();
    await expect(review).toHaveCount(0);
    await expect(gm.locator(".actor-identity h2")).toHaveText(name);
    await expect(gm.locator(".actor-identity")).toContainText(className);
    await capture(gm, info.outputPath("sheet.png"));
  } finally {
    await player.close();
    await campaign.remove();
  }
});
