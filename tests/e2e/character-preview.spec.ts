import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { expectCurrentCampaign, temporaryCampaign, watchForSentText } from "./table-seats.js";

test("a template character stays local through resume without a D&D preview", async ({ page }) => {
  const name = "Rookery " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "generic-fantasy");
  try {
    const draft = "Kes " + randomUUID().slice(0, 8);
    const sent = watchForSentText(page, draft);
    const lookups: string[] = [];
    page.on("request", (request) => {
      if (/\/(character-origins|characters\/preview)$/.test(request.url())) lookups.push(request.url());
    });
    await page.clock.install();
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    const open = page.getByRole("button", { name: "Open character creator", exact: true });
    const creator = page.getByRole("dialog", { name: "Character creator" });
    const input = creator.getByRole("textbox", { name: "Character name" });
    await open.click();
    await creator.getByRole("button", { name: "Next" }).click();
    // Keep the default template. The first edit is a single paste, before
    // any other action marks the form as touched.
    await input.fill(draft);
    await expect(input).toHaveValue(draft);
    await expect(creator.getByRole("status")).toHaveText("Draft saved in this browser.");
    await page.reload();
    await expectCurrentCampaign(page, name);
    await open.click();
    const recovery = page.getByRole("dialog", { name: "Recover character draft?" });
    await expect(recovery).toContainText(draft);
    await recovery.getByRole("button", { name: "Resume saved draft" }).click();
    await expect(input).toHaveValue(draft);
    await page.clock.fastForward(500); // Include the debounced preview window.
    expect(sent).toEqual([]);
    expect(lookups).toEqual([]);
    await expect(creator.getByRole("alert")).toHaveCount(0);
    const submitted = page.waitForResponse((response) => response.request().method() === "POST"
      && response.url().endsWith("/systems/generic-fantasy/characters"));
    await creator.getByRole("button", { name: "Create character" }).click();
    const response = await submitted;
    expect(response.ok()).toBe(true);
    expect((await response.json()).actor).toMatchObject({ name: draft, ownerUserId: "usr_demo_gm" });
    await expect(creator).toBeHidden();
  } finally {
    await campaign.remove();
  }
});
